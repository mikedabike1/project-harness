import { ValidationError } from '../validation.js';
import { isClaudeStage } from './prompts.js';

const openSseResponses = new Set();

export function closeAllClaudeSseStreams() {
  for (const res of openSseResponses) {
    try {
      res.end();
    } catch {
      // Ignore already-closed stream
    }
  }
  openSseResponses.clear();
}

function sendSseEvent(res, event, payload) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

function openSseStream(req, res, onCleanup) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  openSseResponses.add(res);
  const heartbeat = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) {
      res.write(': ping\n\n');
    }
  }, 15_000);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearInterval(heartbeat);
    openSseResponses.delete(res);
    onCleanup();
  };

  req.on('close', cleanup);
  res.on('close', cleanup);
}

export async function resolveTaskParentContext(adapter, task) {
  if (!task?.pbi_id) return {};
  try {
    const pbi = await adapter.getPbi(task.pbi_id);
    let feature = null;
    if (pbi?.feature_id) {
      feature = await adapter.getFeature(pbi.feature_id).catch(() => null);
    }
    return {
      pbiKey: pbi?.key ?? '',
      pbiTitle: pbi?.title ?? '',
      acceptanceCriteria: pbi?.acceptance_criteria ?? '',
      featureKey: feature?.key ?? '',
      featureTitle: feature?.title ?? '',
    };
  } catch {
    return {};
  }
}

function handleBoardEventsStream(req, res, claudeManager) {
  const unsubscribe = claudeManager.subscribeBoardEvents((evt) => {
    sendSseEvent(res, evt.type, evt);
  });
  openSseStream(req, res, unsubscribe);
  sendSseEvent(res, 'init', { sessions: claudeManager.listSessions() });
}

function handleTaskTerminalStream(req, res, claudeManager, taskId) {
  const unsubscribe = claudeManager.subscribeTaskStream(taskId, (evt) => {
    sendSseEvent(res, evt.type, evt);
  });
  openSseStream(req, res, unsubscribe);
  sendSseEvent(res, 'snapshot', claudeManager.getSessionSnapshot(taskId));
}

async function handleStartAction(req, res, adapter, claudeManager, taskId, readJsonBody, sendJson) {
  const body = await readJsonBody(req);
  const task = await adapter.getTask(taskId);
  const requestedStage = body.stage ?? task.status;
  const stage = isClaudeStage(requestedStage) ? requestedStage : 'implementation';
  const parentContext = await resolveTaskParentContext(adapter, task);
  const session = claudeManager.startSession(task, {
    stage,
    forceFresh: Boolean(body.forceFresh),
    parentContext,
  });
  return sendJson(res, 200, { session });
}

async function handleInputAction(req, res, claudeManager, taskId, readJsonBody, sendJson) {
  const body = await readJsonBody(req);
  if (typeof body.data !== 'string') {
    throw new ValidationError('Field "data" must be a string.');
  }
  const active = claudeManager.writeInput(taskId, body.data);
  return sendJson(res, 200, { ok: true, active });
}

async function handleResizeAction(req, res, claudeManager, taskId, readJsonBody, sendJson) {
  const body = await readJsonBody(req);
  const cols = Number(body.cols ?? 120);
  const rows = Number(body.rows ?? 36);
  if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols < 10 || rows < 5) {
    throw new ValidationError('Invalid terminal dimensions.');
  }
  const active = claudeManager.resizeSession(taskId, Math.floor(cols), Math.floor(rows));
  return sendJson(res, 200, { ok: true, active });
}

function dispatchSessionAction(ctx, method, action) {
  const { req, res, adapter, claudeManager, taskId, readJsonBody, sendJson } = ctx;
  const handlers = {
    'GET:stream': () => {
      handleTaskTerminalStream(req, res, claudeManager, taskId);
      return true;
    },
    'POST:start': () =>
      handleStartAction(req, res, adapter, claudeManager, taskId, readJsonBody, sendJson),
    'POST:input': () => handleInputAction(req, res, claudeManager, taskId, readJsonBody, sendJson),
    'POST:resize': () =>
      handleResizeAction(req, res, claudeManager, taskId, readJsonBody, sendJson),
    'POST:stop': () => sendJson(res, 200, { session: claudeManager.stopSession(taskId) }),
  };
  const handler = handlers[`${method}:${action}`];
  return handler ? handler() : false;
}

export async function handleClaudeRoute(
  req,
  res,
  url,
  adapter,
  claudeManager,
  { sendJson, readJsonBody }
) {
  const method = req.method ?? 'GET';
  const { pathname } = url;

  if (!pathname.startsWith('/api/claude/')) return false;
  if (!claudeManager) {
    throw new ValidationError('Claude Code sessions are disabled on this server.', 503);
  }

  if (method === 'GET' && pathname === '/api/claude/sessions') {
    return sendJson(res, 200, { sessions: claudeManager.listSessions() });
  }
  if (method === 'GET' && pathname === '/api/claude/events') {
    handleBoardEventsStream(req, res, claudeManager);
    return true;
  }

  const snapMatch = pathname.match(/^\/api\/claude\/sessions\/([^/]+)$/);
  if (snapMatch && method === 'GET') {
    return sendJson(res, 200, claudeManager.getSessionSnapshot(decodeURIComponent(snapMatch[1])));
  }

  const actionMatch = pathname.match(/^\/api\/claude\/sessions\/([^/]+)\/([a-z]+)$/);
  if (!actionMatch) return false;

  return dispatchSessionAction(
    {
      req,
      res,
      adapter,
      claudeManager,
      taskId: decodeURIComponent(actionMatch[1]),
      readJsonBody,
      sendJson,
    },
    method,
    actionMatch[2]
  );
}
