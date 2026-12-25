import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLAUDE_CONFIG } from '../config.js';
import { nowIso } from '../db.js';
import {
  detectIdleSignal,
  detectImmediateSignal,
  isMissingResumedSession,
} from './detector.js';
import {
  buildClaudeCliArgs,
  buildStagePrompt,
  isClaudeStage,
  sanitizeSessionName,
} from './prompts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PTY_BRIDGE_PATH = path.join(__dirname, 'pty-bridge.py');

const MAX_BUFFER_CHARS = 262_144;
const MAX_TURN_CHARS = 8_192;
const DEFAULT_IDLE_MS = 2_200;

function trimTail(text, maxLen) {
  return text.length > maxLen ? text.slice(text.length - maxLen) : text;
}

function defaultSpawnPty({ bin, args, cwd, cols = 120, rows = 36, env = {} }) {
  const child = spawn('python3', ['-u', PTY_BRIDGE_PATH, bin, ...args], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      CLAUDE_CODE_FORCE_SESSION_PERSISTENCE: '1',
      FORCE_COLOR: '1',
      PTY_COLS: String(cols),
      PTY_ROWS: String(rows),
      ...env,
    },
  });

  return {
    pid: child.pid ?? null,
    stdout: child.stdio[1],
    stderr: child.stdio[2],
    write(data) {
      if (child.stdio[0] && !child.stdio[0].destroyed) {
        child.stdio[0].write(data);
      }
    },
    resize(nextCols, nextRows) {
      const ctrl = child.stdio[3];
      if (ctrl && !ctrl.destroyed) {
        ctrl.write(`${JSON.stringify({ cols: nextCols, rows: nextRows })}\n`);
      }
    },
    kill(signal = 'SIGTERM') {
      try {
        child.kill(signal);
      } catch {
        // Ignore already-exited child
      }
    },
    onExit(cb) {
      child.on('close', (code, signal) => cb(code ?? (signal ? 1 : 0), signal));
      child.on('error', (err) => cb(127, null, err));
    },
  };
}

function toPublicSession(entry) {
  if (!entry) return null;
  return {
    taskId: entry.taskId,
    taskKey: entry.taskKey,
    taskTitle: entry.taskTitle,
    stage: entry.stage,
    sessionName: entry.sessionName,
    state: entry.state,
    reason: entry.reason,
    active: entry.active,
    pid: entry.pid,
    exitCode: entry.exitCode,
    command: entry.commandPreview,
    startedAt: entry.startedAt,
    updatedAt: entry.updatedAt,
  };
}

function isQuickMenuResponse(data) {
  return data.includes('\r') || data.includes('\n') || /^[123yYnN]$/.test(data);
}

export class ClaudeSessionManager {
  constructor({
    db = null,
    bin = CLAUDE_CONFIG.bin,
    workdir = CLAUDE_CONFIG.workdir,
    extraArgs = CLAUDE_CONFIG.extraArgs,
    idleMs = DEFAULT_IDLE_MS,
    spawnPty = defaultSpawnPty,
  } = {}) {
    this.db = db;
    this.bin = bin;
    this.workdir = workdir;
    this.extraArgs = extraArgs;
    this.idleMs = idleMs;
    this.spawnPty = spawnPty;

    this.sessions = new Map();
    this.boardListeners = new Set();
    this.taskListeners = new Map();
    this.loadPersistedMetadata();
  }

  loadPersistedMetadata() {
    if (!this.db) return;
    try {
      const rows = this.db.prepare('SELECT * FROM claude_task_sessions').all();
      for (const row of rows) {
        this.sessions.set(String(row.task_id), {
          taskId: String(row.task_id),
          taskKey: '',
          taskTitle: '',
          stage: row.stage,
          sessionName: row.session_name,
          hasHistory: Boolean(row.has_history),
          state: 'stopped',
          reason: 'Previous session saved; click Restart or move stage to resume.',
          active: false,
          pid: null,
          exitCode: null,
          commandPreview: '',
          buffer: '',
          turnOutput: '',
          startedAt: row.updated_at,
          updatedAt: row.updated_at,
          handle: null,
          idleTimer: null,
          stopIntent: null,
          usedResume: false,
          retriedFresh: false,
          typingDraft: false,
        });
      }
    } catch {
      // Ignore if table not present on custom non-sqlite adapter
    }
  }

  persistMetadata(entry) {
    if (!this.db) return;
    try {
      this.db
        .prepare(
          `INSERT INTO claude_task_sessions (task_id, session_name, stage, has_history, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(task_id) DO UPDATE SET
             session_name = excluded.session_name,
             stage = excluded.stage,
             has_history = excluded.has_history,
             updated_at = excluded.updated_at`
        )
        .run(
          entry.taskId,
          entry.sessionName,
          entry.stage,
          entry.hasHistory ? 1 : 0,
          entry.updatedAt
        );
    } catch {
      // Ignore DB persistence errors if DB closed during shutdown
    }
  }

  deletePersistedMetadata(taskId) {
    if (!this.db) return;
    try {
      this.db.prepare('DELETE FROM claude_task_sessions WHERE task_id = ?').run(String(taskId));
    } catch {
      // Ignore if closed
    }
  }

  listSessions() {
    const list = [];
    for (const entry of this.sessions.values()) {
      if (entry.commandPreview || entry.active || entry.state !== 'stopped') {
        list.push(toPublicSession(entry));
      }
    }
    return list;
  }

  getSession(taskId) {
    return toPublicSession(this.sessions.get(String(taskId)) ?? null);
  }

  getSessionSnapshot(taskId) {
    const entry = this.sessions.get(String(taskId)) ?? null;
    return {
      session: toPublicSession(entry),
      buffer: entry?.buffer ?? '',
    };
  }

  subscribeBoardEvents(listener) {
    this.boardListeners.add(listener);
    return () => this.boardListeners.delete(listener);
  }

  subscribeTaskStream(taskId, listener) {
    const key = String(taskId);
    if (!this.taskListeners.has(key)) {
      this.taskListeners.set(key, new Set());
    }
    const set = this.taskListeners.get(key);
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.taskListeners.delete(key);
    };
  }

  emitBoardUpdate(entry) {
    const summary = toPublicSession(entry);
    for (const listener of this.boardListeners) {
      listener({ type: 'session_updated', session: summary });
    }
    const taskSet = this.taskListeners.get(entry.taskId);
    if (taskSet) {
      for (const listener of taskSet) {
        listener({ type: 'state', session: summary });
      }
    }
  }

  emitTaskOutput(taskId, chunk) {
    const taskSet = this.taskListeners.get(String(taskId));
    if (!taskSet) return;
    for (const listener of taskSet) {
      listener({ type: 'output', data: chunk });
    }
  }

  clearIdleTimer(entry) {
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer);
      entry.idleTimer = null;
    }
  }

  scheduleIdleCheck(entry) {
    this.clearIdleTimer(entry);
    if (!entry.active || entry.typingDraft) return;

    entry.idleTimer = setTimeout(() => {
      entry.idleTimer = null;
      if (!entry.active || entry.typingDraft) return;
      const signal = detectIdleSignal(entry.turnOutput);
      if (!signal) return;
      if (signal.state === 'completed') entry.hasHistory = true;
      this.transitionEntryState(entry, signal.state, signal.reason);
    }, this.idleMs);

    if (typeof entry.idleTimer.unref === 'function') {
      entry.idleTimer.unref();
    }
  }

  transitionEntryState(entry, nextState, reason = '') {
    const changed = entry.state !== nextState || entry.reason !== reason;
    entry.state = nextState;
    entry.reason = reason;
    entry.updatedAt = nowIso();
    this.persistMetadata(entry);
    if (changed) this.emitBoardUpdate(entry);
  }

  appendOutput(entry, rawChunk) {
    const text = typeof rawChunk === 'string' ? rawChunk : rawChunk.toString('utf8');
    if (!text) return;

    entry.buffer = trimTail(entry.buffer + text, MAX_BUFFER_CHARS);
    entry.turnOutput = trimTail(entry.turnOutput + text, MAX_TURN_CHARS);
    entry.updatedAt = nowIso();
    this.emitTaskOutput(entry.taskId, text);

    const immediate = detectImmediateSignal(entry.turnOutput);
    if (immediate) {
      this.clearIdleTimer(entry);
      this.transitionEntryState(entry, immediate.state, immediate.reason);
      return;
    }

    if (entry.active && entry.state === 'running') {
      this.scheduleIdleCheck(entry);
    }
  }

  terminateActiveHandle(entry, intent) {
    this.clearIdleTimer(entry);
    if (!entry.handle || !entry.active) return;
    entry.stopIntent = intent;
    entry.handle.kill('SIGTERM');
    entry.handle = null;
    entry.active = false;
  }

  startSession(task, { stage = task.status, forceFresh = false, parentContext = {} } = {}) {
    const taskId = String(task.id);
    const existing = this.sessions.get(taskId) ?? null;
    const canResume = Boolean(!forceFresh && existing && existing.hasHistory && existing.sessionName);

    if (existing) {
      this.terminateActiveHandle(existing, 'stage_switch');
    }

    const shortSuffix = crypto.randomBytes(2).toString('hex');
    const sessionName = canResume
      ? existing.sessionName
      : sanitizeSessionName(task.key || `TSK-${taskId}`, shortSuffix);

    const prompt = buildStagePrompt(task, stage, { resume: canResume, parentContext });
    const args = buildClaudeCliArgs({
      stage,
      sessionName,
      resume: canResume,
      prompt,
      extraArgs: this.extraArgs,
    });

    const banner = `\r\n\x1b[1;36m━━━ Claude Code · ${task.key || `TSK-${taskId}`} · ${stage.replaceAll('_', ' ').toUpperCase()} ${canResume ? '(resumed)' : '(new session)'} ━━━\x1b[0m\r\n`;
    const now = nowIso();

    const entry = {
      taskId,
      taskKey: task.key || `TSK-${taskId}`,
      taskTitle: task.title || '',
      stage,
      sessionName,
      hasHistory: canResume,
      state: 'running',
      reason: `Running Claude Code (${stage.replaceAll('_', ' ')})`,
      active: true,
      pid: null,
      exitCode: null,
      commandPreview: `${this.bin} ${args.slice(0, -1).join(' ')} "<prompt>"`,
      buffer: trimTail((existing?.buffer ?? '') + banner, MAX_BUFFER_CHARS),
      turnOutput: '',
      startedAt: now,
      updatedAt: now,
      handle: null,
      idleTimer: null,
      stopIntent: null,
      usedResume: canResume,
      retriedFresh: Boolean(existing?.retriedFresh && forceFresh),
      typingDraft: false,
      lastTaskSnapshot: task,
      lastParentContext: parentContext,
    };

    this.sessions.set(taskId, entry);
    this.emitTaskOutput(taskId, banner);
    this.persistMetadata(entry);

    this.launchProcessForEntry(entry, args);
    return toPublicSession(entry);
  }

  launchProcessForEntry(entry, args) {
    let handle;
    try {
      handle = this.spawnPty({
        bin: this.bin,
        args,
        cwd: this.workdir,
      });
    } catch (err) {
      const msg = `\x1b[1;31m[claude-error] Failed to spawn session: ${err.message}\x1b[0m\r\n`;
      entry.active = false;
      entry.exitCode = 127;
      this.appendOutput(entry, msg);
      this.transitionEntryState(entry, 'error', err.message);
      return;
    }

    entry.handle = handle;
    entry.pid = handle.pid;
    this.emitBoardUpdate(entry);

    if (handle.stdout) {
      handle.stdout.on('data', (chunk) => {
        if (this.sessions.get(entry.taskId) !== entry) return;
        this.appendOutput(entry, chunk);
      });
    }
    if (handle.stderr) {
      handle.stderr.on('data', (chunk) => {
        if (this.sessions.get(entry.taskId) !== entry) return;
        this.appendOutput(entry, chunk);
      });
    }

    handle.onExit((code, _signal, err) => {
      this.handleProcessExit(entry, handle, code, err);
    });
  }

  resolveExitOutcome(entry, code, err) {
    if (err || code !== 0) {
      const reason =
        entry.state === 'error' && entry.reason
          ? entry.reason
          : err?.message || `Claude Code exited with code ${code}.`;
      return { state: 'error', reason, markHistory: false };
    }

    const finalSignal = detectImmediateSignal(entry.turnOutput);
    if (finalSignal?.state === 'error') {
      return { state: 'error', reason: finalSignal.reason, markHistory: true };
    }
    return {
      state: 'completed',
      reason: 'Claude Code session completed.',
      markHistory: true,
    };
  }

  shouldRetryFreshAfterResume(entry) {
    return Boolean(
      entry.usedResume && !entry.retriedFresh && isMissingResumedSession(entry.turnOutput)
    );
  }

  handleProcessExit(entry, exitedHandle, code, err) {
    this.clearIdleTimer(entry);
    if (this.sessions.get(entry.taskId) !== entry) return;
    if (entry.handle && entry.handle !== exitedHandle) return;

    entry.active = false;
    entry.handle = null;
    entry.exitCode = code;

    if (entry.stopIntent === 'stage_switch' || entry.stopIntent === 'shutdown') return;
    if (entry.stopIntent === 'manual_stop') {
      this.transitionEntryState(entry, 'stopped', 'Session stopped by user.');
      return;
    }

    if (this.shouldRetryFreshAfterResume(entry)) {
      entry.hasHistory = false;
      entry.retriedFresh = true;
      this.startSession(entry.lastTaskSnapshot, {
        stage: entry.stage,
        forceFresh: true,
        parentContext: entry.lastParentContext,
      });
      return;
    }

    const outcome = this.resolveExitOutcome(entry, code, err);
    if (outcome.markHistory) entry.hasHistory = true;
    this.transitionEntryState(entry, outcome.state, outcome.reason);
  }

  handleTaskLifecycle(prevTask, nextTask, parentContext = {}) {
    if (!nextTask) return null;
    const prevStatus = prevTask?.status ?? null;
    const nextStatus = nextTask.status;

    if (isClaudeStage(nextStatus)) {
      if (prevStatus !== nextStatus) {
        return this.startSession(nextTask, { stage: nextStatus, parentContext });
      }
      const existing = this.sessions.get(String(nextTask.id));
      if (existing) {
        existing.taskKey = nextTask.key || existing.taskKey;
        existing.taskTitle = nextTask.title || existing.taskTitle;
      }
      return toPublicSession(existing);
    }

    const existing = this.sessions.get(String(nextTask.id));
    if (existing && existing.active) {
      this.stopSession(nextTask.id);
    }
    return toPublicSession(existing);
  }

  handleTaskDeleted(taskId) {
    const key = String(taskId);
    const existing = this.sessions.get(key);
    if (existing) {
      this.terminateActiveHandle(existing, 'shutdown');
      this.sessions.delete(key);
    }
    this.deletePersistedMetadata(key);
    for (const listener of this.boardListeners) {
      listener({ type: 'session_removed', taskId: key });
    }
  }

  writeInput(taskId, data) {
    const entry = this.sessions.get(String(taskId));
    if (!entry || !entry.active || !entry.handle) {
      return false;
    }

    const text = String(data ?? '');
    if (!text) return true;
    entry.handle.write(text);

    if (entry.state === 'needs_input' && isQuickMenuResponse(text)) {
      entry.typingDraft = false;
      entry.turnOutput = '';
      this.transitionEntryState(entry, 'running', 'Processing response...');
      this.scheduleIdleCheck(entry);
      return true;
    }

    if (text.includes('\r') || text.includes('\n')) {
      entry.typingDraft = false;
      entry.turnOutput = '';
      this.transitionEntryState(entry, 'running', 'Running Claude Code...');
      this.scheduleIdleCheck(entry);
    } else {
      entry.typingDraft = true;
      this.clearIdleTimer(entry);
    }
    return true;
  }

  resizeSession(taskId, cols, rows) {
    const entry = this.sessions.get(String(taskId));
    if (!entry || !entry.active || !entry.handle) return false;
    entry.handle.resize(cols, rows);
    return true;
  }

  stopSession(taskId) {
    const entry = this.sessions.get(String(taskId));
    if (!entry) return null;
    if (entry.active && entry.handle) {
      entry.stopIntent = 'manual_stop';
      this.clearIdleTimer(entry);
      entry.handle.kill('SIGTERM');
      entry.active = false;
      entry.handle = null;
    }
    this.transitionEntryState(entry, 'stopped', 'Session stopped.');
    return toPublicSession(entry);
  }

  shutdown() {
    for (const entry of this.sessions.values()) {
      this.terminateActiveHandle(entry, 'shutdown');
    }
    this.boardListeners.clear();
    this.taskListeners.clear();
  }
}
