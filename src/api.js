import { getWorkspaceTree, nowIso } from './db.js';
import {
  ValidationError,
  parseId,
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

function buildUpdate(table, id, data) {
  const keys = Object.keys(data).filter((k) => data[k] !== undefined);
  if (keys.length === 0) {
    throw new ValidationError('No valid fields provided to update.');
  }
  const sets = keys.map((k) => `${k} = ?`);
  const values = keys.map((k) => data[k]);
  sets.push('updated_at = ?');
  values.push(nowIso());
  values.push(id);
  return {
    sql: `UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`,
    values,
  };
}

function assertExists(db, table, id, label) {
  const row = db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id);
  if (!row) {
    throw new ValidationError(`${label} not found.`, 404);
  }
}

export async function handleApiRequest(req, res, url, db) {
  const method = req.method ?? 'GET';
  const pathname = url.pathname;

  try {
    // Health check
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { status: 'ok', timestamp: nowIso() });
    }

    // Full hierarchy tree
    if (method === 'GET' && pathname === '/api/tree') {
      const tree = getWorkspaceTree(db, {
        search: url.searchParams.get('search') ?? '',
        status: url.searchParams.get('status') ?? '',
        priority: url.searchParams.get('priority') ?? '',
      });
      return sendJson(res, 200, tree);
    }

    // ---------------- FEATURES ----------------
    if (pathname === '/api/features') {
      if (method === 'GET') {
        const rows = db
          .prepare('SELECT * FROM features ORDER BY sort_order ASC, id ASC')
          .all();
        return sendJson(res, 200, { features: rows });
      }
      if (method === 'POST') {
        const body = await readJsonBody(req);
        const data = validateFeatureInput(body, { partial: false });
        const now = nowIso();
        const maxOrder = db
          .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM features')
          .get().max_order;

        const info = db
          .prepare(
            `INSERT INTO features (title, description, status, priority, target_date, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            data.title,
            data.description ?? '',
            data.status,
            data.priority,
            data.target_date ?? null,
            data.sort_order ?? maxOrder + 1,
            now,
            now
          );
        const id = Number(info.lastInsertRowid);
        db.prepare(`UPDATE features SET key = 'FEA-' || id WHERE id = ?`).run(id);
        const created = db.prepare('SELECT * FROM features WHERE id = ?').get(id);
        return sendJson(res, 201, { feature: created });
      }
    }

    const featureMatch = pathname.match(/^\/api\/features\/([^/]+)$/);
    if (featureMatch) {
      const id = parseId(featureMatch[1], 'feature ID');
      if (method === 'GET') {
        const feature = db.prepare('SELECT * FROM features WHERE id = ?').get(id);
        if (!feature) throw new ValidationError('Feature not found.', 404);
        const pbis = db
          .prepare('SELECT * FROM pbis WHERE feature_id = ? ORDER BY sort_order ASC, id ASC')
          .all(id);
        const enrichedPbis = pbis.map((pbi) => ({
          ...pbi,
          tasks: db
            .prepare('SELECT * FROM tasks WHERE pbi_id = ? ORDER BY sort_order ASC, id ASC')
            .all(pbi.id),
        }));
        return sendJson(res, 200, { feature: { ...feature, pbis: enrichedPbis } });
      }
      if (method === 'PATCH') {
        assertExists(db, 'features', id, 'Feature');
        const body = await readJsonBody(req);
        const data = validateFeatureInput(body, { partial: true });
        const { sql, values } = buildUpdate('features', id, data);
        db.prepare(sql).run(...values);
        const updated = db.prepare('SELECT * FROM features WHERE id = ?').get(id);
        return sendJson(res, 200, { feature: updated });
      }
      if (method === 'DELETE') {
        const info = db.prepare('DELETE FROM features WHERE id = ?').run(id);
        if (info.changes === 0) throw new ValidationError('Feature not found.', 404);
        return sendJson(res, 200, { deleted: true, id });
      }
    }

    // ---------------- PBIS ----------------
    if (pathname === '/api/pbis') {
      if (method === 'GET') {
        const featureIdParam = url.searchParams.get('feature_id');
        let rows;
        if (featureIdParam) {
          const featureId = parseId(featureIdParam, 'feature_id');
          rows = db
            .prepare('SELECT * FROM pbis WHERE feature_id = ? ORDER BY sort_order ASC, id ASC')
            .all(featureId);
        } else {
          rows = db.prepare('SELECT * FROM pbis ORDER BY sort_order ASC, id ASC').all();
        }
        return sendJson(res, 200, { pbis: rows });
      }
      if (method === 'POST') {
        const body = await readJsonBody(req);
        const data = validatePbiInput(body, { partial: false });
        assertExists(db, 'features', data.feature_id, 'Parent feature');
        const now = nowIso();
        const maxOrder = db
          .prepare(
            'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM pbis WHERE feature_id = ?'
          )
          .get(data.feature_id).max_order;

        const info = db
          .prepare(
            `INSERT INTO pbis (feature_id, title, description, acceptance_criteria, status, priority, story_points, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            data.feature_id,
            data.title,
            data.description ?? '',
            data.acceptance_criteria ?? '',
            data.status,
            data.priority,
            data.story_points ?? null,
            data.sort_order ?? maxOrder + 1,
            now,
            now
          );
        const id = Number(info.lastInsertRowid);
        db.prepare(`UPDATE pbis SET key = 'PBI-' || id WHERE id = ?`).run(id);
        const created = db.prepare('SELECT * FROM pbis WHERE id = ?').get(id);
        return sendJson(res, 201, { pbi: created });
      }
    }

    const pbiMatch = pathname.match(/^\/api\/pbis\/([^/]+)$/);
    if (pbiMatch) {
      const id = parseId(pbiMatch[1], 'PBI ID');
      if (method === 'GET') {
        const pbi = db.prepare('SELECT * FROM pbis WHERE id = ?').get(id);
        if (!pbi) throw new ValidationError('PBI not found.', 404);
        const tasks = db
          .prepare('SELECT * FROM tasks WHERE pbi_id = ? ORDER BY sort_order ASC, id ASC')
          .all(id);
        return sendJson(res, 200, { pbi: { ...pbi, tasks } });
      }
      if (method === 'PATCH') {
        assertExists(db, 'pbis', id, 'PBI');
        const body = await readJsonBody(req);
        const data = validatePbiInput(body, { partial: true });
        if (data.feature_id !== undefined) {
          assertExists(db, 'features', data.feature_id, 'Parent feature');
        }
        const { sql, values } = buildUpdate('pbis', id, data);
        db.prepare(sql).run(...values);
        const updated = db.prepare('SELECT * FROM pbis WHERE id = ?').get(id);
        return sendJson(res, 200, { pbi: updated });
      }
      if (method === 'DELETE') {
        const info = db.prepare('DELETE FROM pbis WHERE id = ?').run(id);
        if (info.changes === 0) throw new ValidationError('PBI not found.', 404);
        return sendJson(res, 200, { deleted: true, id });
      }
    }

    // ---------------- TASKS ----------------
    if (pathname === '/api/tasks') {
      if (method === 'GET') {
        const pbiIdParam = url.searchParams.get('pbi_id');
        let rows;
        if (pbiIdParam === 'null') {
          rows = db
            .prepare('SELECT * FROM tasks WHERE pbi_id IS NULL ORDER BY sort_order ASC, id ASC')
            .all();
        } else if (pbiIdParam) {
          const pbiId = parseId(pbiIdParam, 'pbi_id');
          rows = db
            .prepare('SELECT * FROM tasks WHERE pbi_id = ? ORDER BY sort_order ASC, id ASC')
            .all(pbiId);
        } else {
          rows = db.prepare('SELECT * FROM tasks ORDER BY sort_order ASC, id ASC').all();
        }
        return sendJson(res, 200, { tasks: rows });
      }
      if (method === 'POST') {
        const body = await readJsonBody(req);
        const data = validateTaskInput(body, { partial: false });
        if (data.pbi_id !== null) {
          assertExists(db, 'pbis', data.pbi_id, 'Parent PBI');
        }
        const now = nowIso();
        const maxOrder =
          data.pbi_id === null
            ? db
                .prepare(
                  'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM tasks WHERE pbi_id IS NULL'
                )
                .get().max_order
            : db
                .prepare(
                  'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM tasks WHERE pbi_id = ?'
                )
                .get(data.pbi_id).max_order;

        const info = db
          .prepare(
            `INSERT INTO tasks (pbi_id, title, description, status, priority, assignee, estimate_hours, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            data.pbi_id,
            data.title,
            data.description ?? '',
            data.status,
            data.priority,
            data.assignee ?? '',
            data.estimate_hours ?? null,
            data.sort_order ?? maxOrder + 1,
            now,
            now
          );
        const id = Number(info.lastInsertRowid);
        db.prepare(`UPDATE tasks SET key = 'TSK-' || id WHERE id = ?`).run(id);
        const created = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
        return sendJson(res, 201, { task: created });
      }
    }

    const taskMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
    if (taskMatch) {
      const id = parseId(taskMatch[1], 'task ID');
      if (method === 'GET') {
        const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
        if (!task) throw new ValidationError('Task not found.', 404);
        return sendJson(res, 200, { task });
      }
      if (method === 'PATCH') {
        assertExists(db, 'tasks', id, 'Task');
        const body = await readJsonBody(req);
        const data = validateTaskInput(body, { partial: true });
        if (data.pbi_id !== undefined && data.pbi_id !== null) {
          assertExists(db, 'pbis', data.pbi_id, 'Parent PBI');
        }
        const { sql, values } = buildUpdate('tasks', id, data);
        db.prepare(sql).run(...values);
        const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
        return sendJson(res, 200, { task: updated });
      }
      if (method === 'DELETE') {
        const info = db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
        if (info.changes === 0) throw new ValidationError('Task not found.', 404);
        return sendJson(res, 200, { deleted: true, id });
      }
    }

    return sendJson(res, 404, { error: `Unknown API endpoint: ${method} ${pathname}` });
  } catch (err) {
    if (err instanceof ValidationError) {
      return sendJson(res, err.statusCode, { error: err.message });
    }
    console.error('[API error]', err);
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
}
