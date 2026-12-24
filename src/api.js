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

export async function handleApiRequest(req, res, url, adapter) {
  const method = req.method ?? 'GET';
  const pathname = url.pathname;

  try {
    // Health check
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        status: 'ok',
        source: adapter.type,
        timestamp: nowIso(),
      });
    }

    // Active source of truth metadata
    if (method === 'GET' && pathname === '/api/source') {
      return sendJson(res, 200, { source: adapter.getMetadata() });
    }

    // Search valid field options within the active source of truth
    if (method === 'GET' && pathname === '/api/options') {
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
      return sendJson(res, 200, {
        source: adapter.type,
        field,
        query,
        options,
      });
    }

    // Full hierarchy tree
    if (method === 'GET' && pathname === '/api/tree') {
      const tree = await adapter.getTree({
        search: url.searchParams.get('search') ?? '',
        status: url.searchParams.get('status') ?? '',
        priority: url.searchParams.get('priority') ?? '',
        iteration: url.searchParams.get('iteration') ?? '',
      });
      return sendJson(res, 200, { ...tree, source: adapter.getMetadata() });
    }

    // ---------------- FEATURES ----------------
    if (pathname === '/api/features') {
      if (method === 'GET') {
        const features = await adapter.listFeatures();
        return sendJson(res, 200, { features });
      }
      if (method === 'POST') {
        const body = await readJsonBody(req);
        const data = validateFeatureInput(body, { partial: false });
        const created = await adapter.createFeature(data);
        return sendJson(res, 201, { feature: created });
      }
    }

    const featureMatch = pathname.match(/^\/api\/features\/([^/]+)$/);
    if (featureMatch) {
      const id = decodeURIComponent(featureMatch[1]);
      if (method === 'GET') {
        const feature = await adapter.getFeature(id);
        return sendJson(res, 200, { feature });
      }
      if (method === 'PATCH') {
        const body = await readJsonBody(req);
        const data = validateFeatureInput(body, { partial: true });
        const updated = await adapter.updateFeature(id, data);
        return sendJson(res, 200, { feature: updated });
      }
      if (method === 'DELETE') {
        const result = await adapter.deleteFeature(id);
        return sendJson(res, 200, result);
      }
    }

    // ---------------- PBIS ----------------
    if (pathname === '/api/pbis') {
      if (method === 'GET') {
        const featureId = url.searchParams.get('feature_id');
        const pbis = await adapter.listPbis({ featureId });
        return sendJson(res, 200, { pbis });
      }
      if (method === 'POST') {
        const body = await readJsonBody(req);
        const data = validatePbiInput(body, { partial: false });
        const created = await adapter.createPbi(data);
        return sendJson(res, 201, { pbi: created });
      }
    }

    const pbiMatch = pathname.match(/^\/api\/pbis\/([^/]+)$/);
    if (pbiMatch) {
      const id = decodeURIComponent(pbiMatch[1]);
      if (method === 'GET') {
        const pbi = await adapter.getPbi(id);
        return sendJson(res, 200, { pbi });
      }
      if (method === 'PATCH') {
        const body = await readJsonBody(req);
        const data = validatePbiInput(body, { partial: true });
        const updated = await adapter.updatePbi(id, data);
        return sendJson(res, 200, { pbi: updated });
      }
      if (method === 'DELETE') {
        const result = await adapter.deletePbi(id);
        return sendJson(res, 200, result);
      }
    }

    // ---------------- TASKS ----------------
    if (pathname === '/api/tasks') {
      if (method === 'GET') {
        const pbiIdParam = url.searchParams.get('pbi_id');
        const pbiId = pbiIdParam === null ? undefined : pbiIdParam;
        const tasks = await adapter.listTasks({ pbiId });
        return sendJson(res, 200, { tasks });
      }
      if (method === 'POST') {
        const body = await readJsonBody(req);
        const data = validateTaskInput(body, { partial: false });
        const created = await adapter.createTask(data);
        return sendJson(res, 201, { task: created });
      }
    }

    const taskMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
    if (taskMatch) {
      const id = decodeURIComponent(taskMatch[1]);
      if (method === 'GET') {
        const task = await adapter.getTask(id);
        return sendJson(res, 200, { task });
      }
      if (method === 'PATCH') {
        const body = await readJsonBody(req);
        const data = validateTaskInput(body, { partial: true });
        const updated = await adapter.updateTask(id, data);
        return sendJson(res, 200, { task: updated });
      }
      if (method === 'DELETE') {
        const result = await adapter.deleteTask(id);
        return sendJson(res, 200, result);
      }
    }

    return sendJson(res, 404, { error: `Unknown API endpoint: ${method} ${pathname}` });
  } catch (err) {
    if (err instanceof ValidationError) {
      const payload = { error: err.message };
      if (err.details) payload.details = err.details;
      return sendJson(res, err.statusCode, payload);
    }
    console.error('[API error]', err);
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
}
