import { handleClaudeRoute, resolveTaskParentContext } from './claude/routes.js';
import { nowIso } from './db.js';
import {
  ValidationError,
  validateFeatureInput,
  validatePbiInput,
  validateTaskInput,
} from './validation.js';

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new ValidationError('Request body too large.', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new ValidationError('Request body must be a JSON object.'));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new ValidationError('Invalid JSON payload.'));
      }
    });

    req.on('error', (err) => reject(err));
  });
}

const RESOURCE_CONFIGS = [
  {
    basePath: '/api/features',
    pattern: /^\/api\/features\/([^/]+)$/,
    listKey: 'features',
    itemKey: 'feature',
    validate: validateFeatureInput,
    list: (adapter) => adapter.listFeatures(),
    get: (adapter, id) => adapter.getFeature(id),
    create: (adapter, data) => adapter.createFeature(data),
    update: (adapter, id, data) => adapter.updateFeature(id, data),
    remove: (adapter, id) => adapter.deleteFeature(id),
  },
  {
    basePath: '/api/pbis',
    pattern: /^\/api\/pbis\/([^/]+)$/,
    listKey: 'pbis',
    itemKey: 'pbi',
    validate: validatePbiInput,
    list: (adapter, url) => adapter.listPbis({ featureId: url.searchParams.get('feature_id') }),
    get: (adapter, id) => adapter.getPbi(id),
    create: (adapter, data) => adapter.createPbi(data),
    update: (adapter, id, data) => adapter.updatePbi(id, data),
    remove: (adapter, id) => adapter.deletePbi(id),
  },
  {
    basePath: '/api/tasks',
    pattern: /^\/api\/tasks\/([^/]+)$/,
    listKey: 'tasks',
    itemKey: 'task',
    validate: validateTaskInput,
    list: (adapter, url) => {
      const pbiIdParam = url.searchParams.get('pbi_id');
      return adapter.listTasks({ pbiId: pbiIdParam === null ? undefined : pbiIdParam });
    },
    get: (adapter, id) => adapter.getTask(id),
    create: (adapter, data) => adapter.createTask(data),
    update: (adapter, id, data) => adapter.updateTask(id, data),
    remove: (adapter, id) => adapter.deleteTask(id),
  },
];

async function syncTaskClaudeLifecycle(adapter, claudeManager, prevTask, nextTask) {
  if (!claudeManager || !nextTask) return;
  const parentContext = await resolveTaskParentContext(adapter, nextTask);
  claudeManager.handleTaskLifecycle(prevTask, nextTask, parentContext);
}

async function handleGetOptions(res, url, adapter) {
  const field = (url.searchParams.get('field') ?? '').trim().toLowerCase();
  if (!field) {
    throw new ValidationError(
      'Query parameter "field" is required. Allowed: assignee, team, iteration, status, priority.',
      400,
      { validOptions: ['assignee', 'team', 'iteration', 'status', 'priority'] }
    );
  }
  const query = url.searchParams.get('q') ?? '';
  const kind = url.searchParams.get('kind') ?? '';
  const id = url.searchParams.get('id') ?? '';
  const options = await adapter.searchOptions({ field, query, kind, id });
  return sendJson(res, 200, { source: adapter.type, field, query, options });
}

async function handleGetTree(res, url, adapter) {
  const tree = await adapter.getTree({
    search: url.searchParams.get('search') ?? '',
    status: url.searchParams.get('status') ?? '',
    priority: url.searchParams.get('priority') ?? '',
    iteration: url.searchParams.get('iteration') ?? '',
  });
  return sendJson(res, 200, { ...tree, source: adapter.getMetadata() });
}

async function handleCollectionRoute(req, res, url, method, adapter, config, claudeManager) {
  if (method === 'GET') {
    const items = await config.list(adapter, url);
    return sendJson(res, 200, { [config.listKey]: items });
  }
  if (method === 'POST') {
    const body = await readJsonBody(req);
    const data = config.validate(body, { partial: false });
    const created = await config.create(adapter, data);
    if (config.itemKey === 'task') {
      await syncTaskClaudeLifecycle(adapter, claudeManager, null, created);
    }
    return sendJson(res, 201, { [config.itemKey]: created });
  }
  return false;
}

async function handleItemRoute(req, res, method, adapter, config, id, claudeManager) {
  if (method === 'GET') {
    const item = await config.get(adapter, id);
    return sendJson(res, 200, { [config.itemKey]: item });
  }
  if (method === 'PATCH') {
    const body = await readJsonBody(req);
    const data = config.validate(body, { partial: true });
    const prevTask =
      config.itemKey === 'task' && claudeManager && data.status !== undefined
        ? await adapter.getTask(id)
        : null;
    const updated = await config.update(adapter, id, data);
    if (config.itemKey === 'task') {
      await syncTaskClaudeLifecycle(adapter, claudeManager, prevTask, updated);
    }
    return sendJson(res, 200, { [config.itemKey]: updated });
  }
  if (method === 'DELETE') {
    const result = await config.remove(adapter, id);
    if (config.itemKey === 'task' && claudeManager) {
      claudeManager.handleTaskDeleted(id);
    }
    return sendJson(res, 200, result);
  }
  return false;
}

async function handleResourceRequest(req, res, url, method, adapter, config, claudeManager) {
  if (url.pathname === config.basePath) {
    return handleCollectionRoute(req, res, url, method, adapter, config, claudeManager);
  }
  const match = url.pathname.match(config.pattern);
  if (!match) return false;
  const id = decodeURIComponent(match[1]);
  return handleItemRoute(req, res, method, adapter, config, id, claudeManager);
}

function handleApiError(res, err) {
  if (err instanceof ValidationError) {
    const payload = { error: err.message };
    if (err.details) payload.details = err.details;
    return sendJson(res, err.statusCode, payload);
  }
  console.error('[API error]', err);
  return sendJson(res, 500, { error: 'Internal server error.' });
}

export async function handleApiRequest(req, res, url, adapter, claudeManager = null) {
  const method = req.method ?? 'GET';
  const pathname = url.pathname;

  try {
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        status: 'ok',
        source: adapter.type,
        timestamp: nowIso(),
      });
    }
    if (method === 'GET' && pathname === '/api/source') {
      return sendJson(res, 200, { source: adapter.getMetadata() });
    }
    if (method === 'GET' && pathname === '/api/options') {
      return await handleGetOptions(res, url, adapter);
    }
    if (method === 'GET' && pathname === '/api/tree') {
      return await handleGetTree(res, url, adapter);
    }

    const claudeHandled = await handleClaudeRoute(req, res, url, adapter, claudeManager, {
      sendJson,
      readJsonBody,
    });
    if (claudeHandled !== false) return claudeHandled;

    for (const config of RESOURCE_CONFIGS) {
      const handled = await handleResourceRequest(
        req,
        res,
        url,
        method,
        adapter,
        config,
        claudeManager
      );
      if (handled !== false) return handled;
    }

    return sendJson(res, 404, { error: `Unknown API endpoint: ${method} ${pathname}` });
  } catch (err) {
    return handleApiError(res, err);
  }
}
