import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import { JiraAdapter } from '../src/adapters/jira.js';
import {
  detectIdleSignal,
  detectImmediateSignal,
  isMissingResumedSession,
  stripAnsi,
} from '../src/claude/detector.js';
import {
  buildClaudeCliArgs,
  buildStagePrompt,
  isClaudeStage,
  sanitizeSessionName,
} from '../src/claude/prompts.js';
import { migrate } from '../src/db.js';
import { createAppServer } from '../src/server.js';

function waitFor(predicate, timeoutMs = 4000, intervalMs = 25) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = async () => {
      try {
        const val = await predicate();
        if (val) {
          resolve(val);
          return;
        }
      } catch {
        // Keep polling until timeout
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error('Timed out waiting for condition'));
        return;
      }
      setTimeout(check, intervalMs);
    };
    void check();
  });
}

describe('Claude Code Task Board Sessions & PTY Integration', () => {
  let tmpDir;
  let mockClaudePath;
  let argsLogPath;
  let server;
  let baseUrl;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ph-claude-test-'));
    argsLogPath = path.join(tmpDir, 'invocations.jsonl');
    mockClaudePath = path.join(tmpDir, 'mock-claude.py');

    // Mock interactive Claude CLI running inside real POSIX PTY via pty-bridge.py
    fs.writeFileSync(
      mockClaudePath,
      `#!/usr/bin/env python3
import json, os, sys, time

log_path = os.environ.get("MOCK_CLAUDE_LOG", "")
if log_path:
    with open(log_path, "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"argv": sys.argv[1:], "isatty": os.isatty(0)}) + "\\n")

joined = " ".join(sys.argv[1:])

if "MISSING_RESUME_TEST" in joined and "--resume" in sys.argv:
    sys.stdout.write("No conversation found with session ID: stale\\r\\n")
    sys.stdout.flush()
    sys.exit(1)

if "TRIGGER_ERROR" in joined:
    sys.stdout.write("\\x1b[31mAPI Error: simulated failure\\x1b[0m\\r\\n")
    sys.stdout.flush()
    sys.exit(1)

if "TRIGGER_PERMISSION" in joined:
    sys.stdout.write("\\x1b[33mAllow Claude to edit src/app.js? Do you want to proceed? [y/n]\\x1b[0m ")
    sys.stdout.flush()
    line = sys.stdin.readline()
    if "y" in line.lower():
        sys.stdout.write("\\r\\n\\x1b[32mApplied edit and tests pass.\\x1b[0m\\r\\n")
        sys.stdout.flush()
        sys.exit(0)
    sys.stdout.write("\\r\\nAborted by user.\\r\\n")
    sys.stdout.flush()
    sys.exit(1)

if "INTERACTIVE_IDLE" in joined:
    sys.stdout.write("\\x1b[36mDrafted plan for ticket.\\x1b[0m\\r\\n? for shortcuts\\r\\n❯ ")
    sys.stdout.flush()
    line = sys.stdin.readline()
    sys.stdout.write(f"\\r\\nFollow-up processed: {line.strip()}\\r\\n")
    sys.stdout.flush()
    sys.exit(0)

sys.stdout.write("\\x1b[32mStage work complete.\\x1b[0m\\r\\n")
sys.stdout.flush()
sys.exit(0)
`,
      { mode: 0o755 }
    );

    process.env.MOCK_CLAUDE_LOG = argsLogPath;
    const app = createAppServer({
      dbPath: ':memory:',
      claude: {
        bin: mockClaudePath,
        workdir: tmpDir,
        idleMs: 180,
      },
    });
    server = app.server;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    delete process.env.MOCK_CLAUDE_LOG;
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function req(method, urlPath, body) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, json };
  }

  it('migrates legacy tasks tables with old CHECK constraint and converts in_progress -> implementation', () => {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec(`
        CREATE TABLE features (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          key TEXT UNIQUE,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'backlog',
          priority TEXT NOT NULL DEFAULT 'medium',
          target_date TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE pbis (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          key TEXT UNIQUE,
          feature_id INTEGER NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          acceptance_criteria TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'backlog',
          priority TEXT NOT NULL DEFAULT 'medium',
          story_points INTEGER,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE tasks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          key TEXT UNIQUE,
          pbi_id INTEGER,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'todo'
                 CHECK (status IN ('todo', 'in_progress', 'blocked', 'done')),
          priority TEXT NOT NULL DEFAULT 'medium',
          assignee TEXT NOT NULL DEFAULT '',
          estimate_hours REAL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO tasks (key, title, status, created_at, updated_at)
        VALUES ('TSK-1', 'Legacy active task', 'in_progress', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      `);

      migrate(db);
      const row = db.prepare('SELECT status FROM tasks WHERE id = 1').get();
      assert.equal(row.status, 'implementation');

      db.prepare(
        `INSERT INTO tasks (key, title, status, created_at, updated_at)
         VALUES ('TSK-2', 'Plan task', 'in_planning', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
      ).run();
      const inserted = db.prepare('SELECT status FROM tasks WHERE key = ?').get('TSK-2');
      assert.equal(inserted.status, 'in_planning');
    } finally {
      db.close();
    }
  });

  it('unit-tests detector and prompt helpers for ANSI stripping, permission, question, completion, and errors', () => {
    assert.equal(stripAnsi('\x1b[32mHello\x1b[0m\r\n'), 'Hello\n');
    assert.equal(isClaudeStage('in_planning'), true);
    assert.equal(isClaudeStage('implementation'), true);
    assert.equal(isClaudeStage('ready_for_review'), true);
    assert.equal(isClaudeStage('todo'), false);
    assert.equal(sanitizeSessionName('TSK-12', 'ab'), 'ph-TSK-12-ab');

    const errSig = detectImmediateSignal('\x1b[31mAPI Error: rate limit\x1b[0m');
    assert.equal(errSig?.state, 'error');

    const permSig = detectImmediateSignal('Do you want to make this edit to server.js? [y/n]');
    assert.equal(permSig?.state, 'needs_input');

    const questionIdle = detectIdleSignal('I found two auth strategies.\nWhich one should we use?\n❯ ');
    assert.equal(questionIdle?.state, 'needs_input');

    const doneIdle = detectIdleSignal('Implemented all endpoints and verified tests pass.\n? for shortcuts\n❯ ');
    assert.equal(doneIdle?.state, 'completed');

    assert.equal(detectIdleSignal('   '), null);
    assert.equal(isMissingResumedSession('No conversation found with session ID: abc'), true);

    const prompt = buildStagePrompt(
      { id: 5, key: 'TSK-5', title: 'Add board', description: 'Details', priority: 'high' },
      'in_planning',
      {
        resume: false,
        parentContext: {
          featureKey: 'FEA-1',
          featureTitle: 'Board Feature',
          pbiKey: 'PBI-2',
          pbiTitle: 'Kanban columns',
          acceptanceCriteria: '- Has 6 columns',
        },
      }
    );
    assert.match(prompt, /FEA-1/);
    assert.match(prompt, /PBI-2/);
    assert.match(prompt, /In Planning/);

    const freshArgs = buildClaudeCliArgs({
      stage: 'in_planning',
      sessionName: 'ph-TSK-5',
      resume: false,
      prompt: 'go',
    });
    assert.deepEqual(freshArgs, ['--name', 'ph-TSK-5', '--permission-mode', 'plan', 'go']);

    const resumedArgs = buildClaudeCliArgs({
      stage: 'implementation',
      sessionName: 'ph-TSK-5',
      resume: true,
      prompt: 'implement',
    });
    assert.deepEqual(resumedArgs, ['--resume', 'ph-TSK-5', '--permission-mode', 'default', 'implement']);
  });

  it('starts a PTY session on In Planning, completes (green), and resumes with --resume across Implementation and Ready for Review', async () => {
    const fRes = await req('POST', '/api/features', { title: 'Agentic Board' });
    const pRes = await req('POST', '/api/pbis', {
      feature_id: fRes.json.feature.id,
      title: 'Claude workflow stages',
      acceptance_criteria: '- Starts session automatically',
    });

    const created = await req('POST', '/api/tasks', {
      pbi_id: pRes.json.pbi.id,
      title: 'Build planning flow',
      status: 'todo',
    });
    assert.equal(created.status, 201);
    const taskId = created.json.task.id;

    // Move to in_planning -> starts session and finishes -> state: completed (green)
    const planPatch = await req('PATCH', `/api/tasks/${taskId}`, { status: 'in_planning' });
    assert.equal(planPatch.status, 200);
    assert.equal(planPatch.json.task.status, 'in_planning');

    const completedPlan = await waitFor(async () => {
      const snap = await req('GET', `/api/claude/sessions/${taskId}`);
      return snap.json.session?.state === 'completed' ? snap.json : null;
    });
    assert.equal(completedPlan.session.stage, 'in_planning');
    assert.match(completedPlan.buffer, /Stage work complete/);
    const sessionName = completedPlan.session.sessionName;

    // Advance to implementation -> resumes same sessionName
    await req('PATCH', `/api/tasks/${taskId}`, { status: 'implementation' });
    const completedImpl = await waitFor(async () => {
      const snap = await req('GET', `/api/claude/sessions/${taskId}`);
      return snap.json.session?.stage === 'implementation' &&
        snap.json.session?.state === 'completed'
        ? snap.json
        : null;
    });
    assert.equal(completedImpl.session.sessionName, sessionName);

    // Advance to ready_for_review -> resumes same sessionName
    await req('PATCH', `/api/tasks/${taskId}`, { status: 'ready_for_review' });
    const completedReview = await waitFor(async () => {
      const snap = await req('GET', `/api/claude/sessions/${taskId}`);
      return snap.json.session?.stage === 'ready_for_review' &&
        snap.json.session?.state === 'completed'
        ? snap.json
        : null;
    });
    assert.equal(completedReview.session.sessionName, sessionName);

    // Verify PTY isatty=True and --name -> --resume CLI flags in recorded invocations
    const logs = fs
      .readFileSync(argsLogPath, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.ok(logs.length >= 3);
    assert.equal(logs[0].isatty, true);
    assert.ok(logs[0].argv.includes('--name'));
    assert.ok(logs[1].argv.includes('--resume'));
    assert.ok(logs[1].argv.includes(sessionName));
    assert.ok(logs[2].argv.includes('--resume'));
  });

  it('transitions to needs_input (yellow) on permission prompt, accepts terminal input, and completes (green)', async () => {
    const created = await req('POST', '/api/tasks', {
      title: 'TRIGGER_PERMISSION edit file',
      status: 'implementation',
    });
    const taskId = created.json.task.id;

    // Wait for yellow needs_input state
    const waiting = await waitFor(async () => {
      const snap = await req('GET', `/api/claude/sessions/${taskId}`);
      return snap.json.session?.state === 'needs_input' ? snap.json : null;
    });
    assert.match(waiting.buffer, /Do you want to proceed/);

    // Resize active PTY
    const resizeRes = await req('POST', `/api/claude/sessions/${taskId}/resize`, {
      cols: 100,
      rows: 32,
    });
    assert.equal(resizeRes.status, 200);
    assert.equal(resizeRes.json.ok, true);

    // Send approval input ('y\n') into PTY terminal
    const inputRes = await req('POST', `/api/claude/sessions/${taskId}/input`, { data: 'y\n' });
    assert.equal(inputRes.status, 200);

    // Should now complete and turn green!
    const finished = await waitFor(async () => {
      const snap = await req('GET', `/api/claude/sessions/${taskId}`);
      return snap.json.session?.state === 'completed' ? snap.json : null;
    });
    assert.match(finished.buffer, /Applied edit and tests pass/);
  });

  it('marks interactive idle sessions as completed (green) while keeping PTY open for follow-up input, and stops on move to Done', async () => {
    const created = await req('POST', '/api/tasks', {
      title: 'INTERACTIVE_IDLE planning session',
      status: 'in_planning',
    });
    const taskId = created.json.task.id;

    const idleDone = await waitFor(async () => {
      const snap = await req('GET', `/api/claude/sessions/${taskId}`);
      return snap.json.session?.state === 'completed' && snap.json.session?.active
        ? snap.json
        : null;
    });
    assert.equal(idleDone.session.active, true);

    // Partial keystroke typing followed by Enter submission
    await req('POST', `/api/claude/sessions/${taskId}/input`, { data: 'looks ' });
    await req('POST', `/api/claude/sessions/${taskId}/input`, { data: 'good\n' });
    const afterFollowup = await waitFor(async () => {
      const snap = await req('GET', `/api/claude/sessions/${taskId}`);
      return !snap.json.session?.active && snap.json.session?.state === 'completed'
        ? snap.json
        : null;
    });
    assert.match(afterFollowup.buffer, /Follow-up processed: looks good/);

    // Restart interactive session and move out of Claude stages to Done -> stops active PTY cleanly
    await req('POST', `/api/claude/sessions/${taskId}/start`, { forceFresh: true });
    await req('PATCH', `/api/tasks/${taskId}`, { status: 'done' });
    const stopped = await waitFor(async () => {
      const snap = await req('GET', `/api/claude/sessions/${taskId}`);
      return snap.json.session?.state === 'stopped' ? snap.json : null;
    });
    assert.equal(stopped.session.active, false);
  });

  it('highlights card in red (error) on session failure, supports SSE streams, fallback resume, validation, and task deletion', async () => {
    // Subscribe briefly to board SSE stream
    const ac = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/claude/events`, { signal: ac.signal });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') ?? '', /text\/event-stream/);
    const reader = sseRes.body.getReader();
    const firstChunk = await reader.read();
    const initText = new TextDecoder().decode(firstChunk.value);
    assert.match(initText, /event: init/);
    ac.abort();

    // Error session -> state: error (red)
    const errTask = await req('POST', '/api/tasks', {
      title: 'TRIGGER_ERROR broken run',
      status: 'ready_for_review',
    });
    const errTaskId = errTask.json.task.id;

    const errored = await waitFor(async () => {
      const snap = await req('GET', `/api/claude/sessions/${errTaskId}`);
      return snap.json.session?.state === 'error' ? snap.json : null;
    });
    assert.equal(errored.session.state, 'error');

    // Per-task SSE stream snapshot
    const taskAc = new AbortController();
    const taskSse = await fetch(`${baseUrl}/api/claude/sessions/${errTaskId}/stream`, {
      signal: taskAc.signal,
    });
    assert.equal(taskSse.status, 200);
    const taskReader = taskSse.body.getReader();
    const snapChunk = await taskReader.read();
    const snapText = new TextDecoder().decode(snapChunk.value);
    assert.match(snapText, /event: snapshot/);
    taskAc.abort();

    // Fallback when --resume reports missing conversation
    const resumeFallbackTask = await req('POST', '/api/tasks', {
      title: 'Initial turn before missing resume',
      status: 'in_planning',
    });
    const fallbackId = resumeFallbackTask.json.task.id;
    await waitFor(async () => {
      const snap = await req('GET', `/api/claude/sessions/${fallbackId}`);
      return snap.json.session?.state === 'completed' ? snap.json : null;
    });
    await req('PATCH', `/api/tasks/${fallbackId}`, {
      title: 'MISSING_RESUME_TEST recover with fresh session',
      status: 'implementation',
    });
    const recovered = await waitFor(async () => {
      const snap = await req('GET', `/api/claude/sessions/${fallbackId}`);
      return snap.json.session?.stage === 'implementation' &&
        snap.json.session?.state === 'completed'
        ? snap.json
        : null;
    });
    assert.equal(recovered.session.state, 'completed');

    // Validation checks on input/resize/start/stop/list
    const listRes = await req('GET', '/api/claude/sessions');
    assert.equal(listRes.status, 200);
    assert.ok(Array.isArray(listRes.json.sessions));

    const badInput = await req('POST', `/api/claude/sessions/${errTaskId}/input`, { data: 123 });
    assert.equal(badInput.status, 400);

    const badResize = await req('POST', `/api/claude/sessions/${errTaskId}/resize`, {
      cols: 2,
      rows: 2,
    });
    assert.equal(badResize.status, 400);

    const manualStart = await req('POST', `/api/claude/sessions/${fallbackId}/start`, {
      forceFresh: true,
    });
    assert.equal(manualStart.status, 200);

    const manualStop = await req('POST', `/api/claude/sessions/${fallbackId}/stop`, {});
    assert.equal(manualStop.status, 200);

    // Delete task cleans up session
    const del = await req('DELETE', `/api/tasks/${errTaskId}`);
    assert.equal(del.status, 200);
    const afterDel = await req('GET', `/api/claude/sessions/${errTaskId}`);
    assert.equal(afterDel.json.session, null);
  });

  it('returns 503 when claude sessions are disabled and maps new Jira task statuses', async () => {
    const disabledApp = createAppServer({ dbPath: ':memory:', claude: false });
    await new Promise((resolve) => disabledApp.server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${disabledApp.server.address().port}`;
    try {
      const res = await fetch(`${url}/api/claude/sessions`);
      assert.equal(res.status, 503);
    } finally {
      await new Promise((resolve) => disabledApp.server.close(resolve));
    }

    const jira = new JiraAdapter({
      config: {
        baseUrl: 'https://example.atlassian.net',
        email: 'a@b.com',
        apiToken: 'tok',
        projectKey: 'PH',
      },
      fetchImpl: async () => new Response(JSON.stringify({ issues: [] }), { status: 200 }),
    });
    assert.equal(
      jira.mapIssue({ key: 'PH-10', fields: { status: { name: 'In Planning' } } }, 'task').status,
      'in_planning'
    );
    assert.equal(
      jira.mapIssue({ key: 'PH-11', fields: { status: { name: 'In Progress' } } }, 'task').status,
      'implementation'
    );
    assert.equal(
      jira.mapIssue({ key: 'PH-12', fields: { status: { name: 'Ready for Review' } } }, 'task').status,
      'ready_for_review'
    );
    assert.equal(
      jira.mapIssue({ key: 'PH-13', fields: { status: { name: 'Blocked' } } }, 'task').status,
      'blocked'
    );
  });
});
