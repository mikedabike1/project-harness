import {
  DB_PATH,
  FEATURE_STATUSES,
  PBI_STATUSES,
  PRIORITIES,
  STATUS_LABELS,
  TASK_STATUSES,
} from '../config.js';
import { getWorkspaceTree, nowIso, openDatabase, parseLabels } from '../db.js';
import { ValidationError, parseId } from '../validation.js';
import { SourceOfTruthAdapter } from './base.js';

const TRANSIENT_UPDATE_FIELDS = new Set(['transition_id', 'rank_before', 'rank_after']);

function serializeValue(key, val) {
  if (key === 'labels' && Array.isArray(val)) {
    return JSON.stringify(val);
  }
  return val;
}

function hydrateRow(row) {
  if (!row) return row;
  return { ...row, labels: parseLabels(row.labels) };
}

function buildUpdate(table, id, data) {
  const keys = Object.keys(data).filter(
    (k) => data[k] !== undefined && !TRANSIENT_UPDATE_FIELDS.has(k)
  );
  if (keys.length === 0) {
    throw new ValidationError('No valid fields provided to update.');
  }
  const sets = keys.map((k) => `${k} = ?`);
  const values = keys.map((k) => serializeValue(k, data[k]));
  sets.push('updated_at = ?');
  values.push(nowIso());
  values.push(id);
  return {
    sql: `UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`,
    values,
  };
}

export class LocalSqliteAdapter extends SourceOfTruthAdapter {
  constructor({ dbPath = DB_PATH, db = null } = {}) {
    super({ type: 'local', label: 'Local SQLite', configured: true });
    this.dbPath = dbPath;
    this.db = db ?? openDatabase(dbPath);
  }

  getMetadata() {
    return {
      ...super.getMetadata(),
      database: this.dbPath,
    };
  }

  assertExists(table, id, label) {
    const row = this.db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id);
    if (!row) {
      throw new ValidationError(`${label} not found.`, 404);
    }
  }

  async searchOptions({ field, query = '', kind = '' } = {}) {
    const q = String(query ?? '').trim().toLowerCase();
    const filterByQuery = (items) =>
      q
        ? items.filter(
            (opt) =>
              opt.value.toLowerCase().includes(q) ||
              opt.label.toLowerCase().includes(q)
          )
        : items;

    if (field === 'status') {
      const list =
        kind === 'task'
          ? TASK_STATUSES
          : kind === 'pbi'
            ? PBI_STATUSES
            : FEATURE_STATUSES;
      return filterByQuery(
        list.map((value) => ({ value, label: STATUS_LABELS[value] ?? value }))
      );
    }

    if (field === 'priority') {
      return filterByQuery(
        PRIORITIES.map((value) => ({
          value,
          label: value.charAt(0).toUpperCase() + value.slice(1),
        }))
      );
    }

    if (field === 'assignee' || field === 'team' || field === 'iteration') {
      const rows = this.db
        .prepare(
          `SELECT DISTINCT ${field} AS val FROM (
             SELECT ${field} FROM features
             UNION
             SELECT ${field} FROM pbis
             UNION
             SELECT ${field} FROM tasks
           )
           WHERE TRIM(${field}) <> ''
           ORDER BY LOWER(${field}) ASC`
        )
        .all();
      return filterByQuery(
        rows.map((r) => ({ value: r.val, label: r.val }))
      );
    }

    throw new ValidationError(
      `Unsupported options field "${field}". Allowed: assignee, team, iteration, status, priority.`,
      400,
      { field, validOptions: ['assignee', 'team', 'iteration', 'status', 'priority'] }
    );
  }

  async getTree(filters = {}) {
    return getWorkspaceTree(this.db, filters);
  }

  // ---------------- FEATURES ----------------
  async listFeatures() {
    return this.db
      .prepare('SELECT * FROM features ORDER BY sort_order ASC, id ASC')
      .all();
  }

  async getFeature(rawId) {
    const id = parseId(rawId, 'feature ID');
    const feature = this.db.prepare('SELECT * FROM features WHERE id = ?').get(id);
    if (!feature) throw new ValidationError('Feature not found.', 404);

    const pbis = this.db
      .prepare('SELECT * FROM pbis WHERE feature_id = ? ORDER BY sort_order ASC, id ASC')
      .all(id);
    const enrichedPbis = pbis.map((pbi) => ({
      ...pbi,
      tasks: this.db
        .prepare('SELECT * FROM tasks WHERE pbi_id = ? ORDER BY sort_order ASC, id ASC')
        .all(pbi.id),
    }));
    return { ...feature, pbis: enrichedPbis };
  }

  async createFeature(data) {
    const now = nowIso();
    const maxOrder = this.db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM features')
      .get().max_order;

    const info = this.db
      .prepare(
        `INSERT INTO features (title, description, status, priority, assignee, team, iteration, target_date, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        data.title,
        data.description ?? '',
        data.status,
        data.priority,
        data.assignee ?? '',
        data.team ?? '',
        data.iteration ?? '',
        data.target_date ?? null,
        data.sort_order ?? maxOrder + 1,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    this.db.prepare(`UPDATE features SET key = 'FEA-' || id WHERE id = ?`).run(id);
    return this.db.prepare('SELECT * FROM features WHERE id = ?').get(id);
  }

  async updateFeature(rawId, data) {
    const id = parseId(rawId, 'feature ID');
    this.assertExists('features', id, 'Feature');
    const { sql, values } = buildUpdate('features', id, data);
    this.db.prepare(sql).run(...values);
    return hydrateRow(this.db.prepare('SELECT * FROM features WHERE id = ?').get(id));
  }

  async deleteFeature(rawId) {
    const id = parseId(rawId, 'feature ID');
    const info = this.db.prepare('DELETE FROM features WHERE id = ?').run(id);
    if (info.changes === 0) throw new ValidationError('Feature not found.', 404);
    return { deleted: true, id };
  }

  // ---------------- PBIS ----------------
  async listPbis({ featureId = null } = {}) {
    if (featureId !== null && featureId !== undefined && featureId !== '') {
      const parsed = parseId(featureId, 'feature_id');
      return this.db
        .prepare('SELECT * FROM pbis WHERE feature_id = ? ORDER BY sort_order ASC, id ASC')
        .all(parsed);
    }
    return this.db.prepare('SELECT * FROM pbis ORDER BY sort_order ASC, id ASC').all();
  }

  async getPbi(rawId) {
    const id = parseId(rawId, 'PBI ID');
    const pbi = this.db.prepare('SELECT * FROM pbis WHERE id = ?').get(id);
    if (!pbi) throw new ValidationError('PBI not found.', 404);
    const tasks = this.db
      .prepare('SELECT * FROM tasks WHERE pbi_id = ? ORDER BY sort_order ASC, id ASC')
      .all(id);
    return { ...pbi, tasks };
  }

  async createPbi(data) {
    const featureId = parseId(data.feature_id, 'feature_id');
    this.assertExists('features', featureId, 'Parent feature');
    const now = nowIso();
    const maxOrder = this.db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM pbis WHERE feature_id = ?')
      .get(featureId).max_order;

    const info = this.db
      .prepare(
        `INSERT INTO pbis (feature_id, title, description, acceptance_criteria, status, priority, assignee, team, iteration, story_points, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        featureId,
        data.title,
        data.description ?? '',
        data.acceptance_criteria ?? '',
        data.status,
        data.priority,
        data.assignee ?? '',
        data.team ?? '',
        data.iteration ?? '',
        data.story_points ?? null,
        data.sort_order ?? maxOrder + 1,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    this.db.prepare(`UPDATE pbis SET key = 'PBI-' || id WHERE id = ?`).run(id);
    return this.db.prepare('SELECT * FROM pbis WHERE id = ?').get(id);
  }

  async updatePbi(rawId, data) {
    const id = parseId(rawId, 'PBI ID');
    this.assertExists('pbis', id, 'PBI');
    const next = { ...data };
    if (next.feature_id !== undefined) {
      next.feature_id = parseId(next.feature_id, 'feature_id');
      this.assertExists('features', next.feature_id, 'Parent feature');
    }
    const { sql, values } = buildUpdate('pbis', id, next);
    this.db.prepare(sql).run(...values);
    return this.db.prepare('SELECT * FROM pbis WHERE id = ?').get(id);
  }

  async deletePbi(rawId) {
    const id = parseId(rawId, 'PBI ID');
    const info = this.db.prepare('DELETE FROM pbis WHERE id = ?').run(id);
    if (info.changes === 0) throw new ValidationError('PBI not found.', 404);
    return { deleted: true, id };
  }

  // ---------------- TASKS ----------------
  async listTasks({ pbiId = undefined } = {}) {
    if (pbiId === 'null' || pbiId === null) {
      return this.db
        .prepare('SELECT * FROM tasks WHERE pbi_id IS NULL ORDER BY sort_order ASC, id ASC')
        .all();
    }
    if (pbiId !== undefined && pbiId !== '') {
      const parsed = parseId(pbiId, 'pbi_id');
      return this.db
        .prepare('SELECT * FROM tasks WHERE pbi_id = ? ORDER BY sort_order ASC, id ASC')
        .all(parsed);
    }
    return this.db.prepare('SELECT * FROM tasks ORDER BY sort_order ASC, id ASC').all();
  }

  async getTask(rawId) {
    const id = parseId(rawId, 'task ID');
    const task = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!task) throw new ValidationError('Task not found.', 404);
    return task;
  }

  async createTask(data) {
    const pbiId = data.pbi_id === null || data.pbi_id === undefined ? null : parseId(data.pbi_id, 'pbi_id');
    if (pbiId !== null) {
      this.assertExists('pbis', pbiId, 'Parent PBI');
    }
    const now = nowIso();
    const maxOrder =
      pbiId === null
        ? this.db
            .prepare(
              'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM tasks WHERE pbi_id IS NULL'
            )
            .get().max_order
        : this.db
            .prepare(
              'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM tasks WHERE pbi_id = ?'
            )
            .get(pbiId).max_order;

    const info = this.db
      .prepare(
        `INSERT INTO tasks (pbi_id, title, description, status, priority, assignee, team, iteration, estimate_hours, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        pbiId,
        data.title,
        data.description ?? '',
        data.status,
        data.priority,
        data.assignee ?? '',
        data.team ?? '',
        data.iteration ?? '',
        data.estimate_hours ?? null,
        data.sort_order ?? maxOrder + 1,
        now,
        now
      );
    const id = Number(info.lastInsertRowid);
    this.db.prepare(`UPDATE tasks SET key = 'TSK-' || id WHERE id = ?`).run(id);
    return this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  }

  async updateTask(rawId, data) {
    const id = parseId(rawId, 'task ID');
    this.assertExists('tasks', id, 'Task');
    const next = { ...data };
    if (next.pbi_id !== undefined && next.pbi_id !== null) {
      next.pbi_id = parseId(next.pbi_id, 'pbi_id');
      this.assertExists('pbis', next.pbi_id, 'Parent PBI');
    }
    const { sql, values } = buildUpdate('tasks', id, next);
    this.db.prepare(sql).run(...values);
    return hydrateRow(this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
  }

  async deleteTask(rawId) {
    const id = parseId(rawId, 'task ID');
    const info = this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    if (info.changes === 0) throw new ValidationError('Task not found.', 404);
    return { deleted: true, id };
  }

  // ---------------- COMMENTS ----------------
  async listComments(kind, rawId) {
    return this.db
      .prepare(
        'SELECT id, item_kind, item_id, author, body, created_at FROM comments WHERE item_kind = ? AND item_id = ? ORDER BY id ASC'
      )
      .all(String(kind), String(rawId));
  }

  async addComment(kind, rawId, body) {
    const text = String(body ?? '').trim();
    if (!text) {
      throw new ValidationError('Comment body cannot be empty.');
    }
    const createdAt = nowIso();
    const info = this.db
      .prepare(
        'INSERT INTO comments (item_kind, item_id, author, body, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(String(kind), String(rawId), 'Local User', text, createdAt);
    return this.db
      .prepare('SELECT id, item_kind, item_id, author, body, created_at FROM comments WHERE id = ?')
      .get(Number(info.lastInsertRowid));
  }

  // ---------------- ISSUE LINKS ----------------
  async listIssueLinks(_kind, rawId) {
    const key = String(rawId);
    const rows = this.db
      .prepare(
        'SELECT id, source_key, target_key, link_type, created_at FROM issue_links WHERE source_key = ? OR target_key = ? ORDER BY id ASC'
      )
      .all(key, key);
    return rows.map((row) => ({
      id: String(row.id),
      type: row.link_type,
      direction: row.source_key === key ? 'outward' : 'inward',
      targetKey: row.source_key === key ? row.target_key : row.source_key,
      created_at: row.created_at,
    }));
  }

  async addIssueLink(_kind, rawId, data = {}) {
    const targetKey = String(data.targetKey ?? '').trim();
    const linkType = String(data.type ?? 'Relates').trim() || 'Relates';
    if (!targetKey) {
      throw new ValidationError('targetKey is required.');
    }
    const createdAt = nowIso();
    const info = this.db
      .prepare(
        'INSERT INTO issue_links (source_key, target_key, link_type, created_at) VALUES (?, ?, ?, ?)'
      )
      .run(String(rawId), targetKey, linkType, createdAt);
    return {
      id: String(info.lastInsertRowid),
      type: linkType,
      direction: 'outward',
      targetKey,
      created_at: createdAt,
    };
  }

  async removeIssueLink(_kind, _rawId, linkId) {
    const id = parseId(linkId, 'link ID');
    const info = this.db.prepare('DELETE FROM issue_links WHERE id = ?').run(id);
    if (info.changes === 0) throw new ValidationError('Issue link not found.', 404);
    return { deleted: true, id: String(id) };
  }

  async close() {
    try {
      this.db.close();
    } catch {
      // Ignore if already closed
    }
  }
}
