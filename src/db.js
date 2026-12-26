import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH } from './config.js';

export function openDatabase(dbPath = DB_PATH) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');

  migrate(db);
  return db;
}

function ensureColumn(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS features (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      key         TEXT UNIQUE,
      title       TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status      TEXT NOT NULL DEFAULT 'backlog'
                  CHECK (status IN ('backlog', 'planned', 'in_progress', 'review', 'done')),
      priority    TEXT NOT NULL DEFAULT 'medium'
                  CHECK (priority IN ('low', 'medium', 'high', 'critical')),
      assignee    TEXT NOT NULL DEFAULT '',
      team        TEXT NOT NULL DEFAULT '',
      iteration   TEXT NOT NULL DEFAULT '',
      target_date TEXT,
      sort_order  INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pbis (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      key                 TEXT UNIQUE,
      feature_id          INTEGER NOT NULL,
      title               TEXT NOT NULL,
      description         TEXT NOT NULL DEFAULT '',
      acceptance_criteria TEXT NOT NULL DEFAULT '',
      status              TEXT NOT NULL DEFAULT 'backlog'
                          CHECK (status IN ('backlog', 'planned', 'in_progress', 'review', 'done')),
      priority            TEXT NOT NULL DEFAULT 'medium'
                          CHECK (priority IN ('low', 'medium', 'high', 'critical')),
      assignee            TEXT NOT NULL DEFAULT '',
      team                TEXT NOT NULL DEFAULT '',
      iteration           TEXT NOT NULL DEFAULT '',
      story_points        INTEGER,
      sort_order          INTEGER NOT NULL DEFAULT 0,
      created_at          TEXT NOT NULL,
      updated_at          TEXT NOT NULL,
      FOREIGN KEY (feature_id) REFERENCES features(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      key            TEXT UNIQUE,
      pbi_id         INTEGER,
      title          TEXT NOT NULL,
      description    TEXT NOT NULL DEFAULT '',
      status         TEXT NOT NULL DEFAULT 'todo'
                     CHECK (status IN ('todo', 'in_progress', 'blocked', 'done')),
      priority       TEXT NOT NULL DEFAULT 'medium'
                     CHECK (priority IN ('low', 'medium', 'high', 'critical')),
      assignee       TEXT NOT NULL DEFAULT '',
      team           TEXT NOT NULL DEFAULT '',
      iteration      TEXT NOT NULL DEFAULT '',
      estimate_hours REAL,
      sort_order     INTEGER NOT NULL DEFAULT 0,
      created_at     TEXT NOT NULL,
      updated_at     TEXT NOT NULL,
      FOREIGN KEY (pbi_id) REFERENCES pbis(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_pbis_feature_id ON pbis(feature_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_pbi_id ON tasks(pbi_id);
    CREATE INDEX IF NOT EXISTS idx_features_status ON features(status);
    CREATE INDEX IF NOT EXISTS idx_pbis_status ON pbis(status);
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
  `);

  // Safe additive migrations for existing databases created before adapter fields
  ensureColumn(db, 'features', 'assignee', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'features', 'team', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'features', 'iteration', "TEXT NOT NULL DEFAULT ''");

  ensureColumn(db, 'pbis', 'assignee', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'pbis', 'team', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'pbis', 'iteration', "TEXT NOT NULL DEFAULT ''");

  ensureColumn(db, 'tasks', 'team', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'tasks', 'iteration', "TEXT NOT NULL DEFAULT ''");

  ensureColumn(db, 'features', 'labels', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, 'pbis', 'labels', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, 'tasks', 'labels', "TEXT NOT NULL DEFAULT '[]'");

  db.exec(`
    CREATE TABLE IF NOT EXISTS comments (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      item_kind  TEXT NOT NULL,
      item_id    TEXT NOT NULL,
      author     TEXT NOT NULL DEFAULT 'Local User',
      body       TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS issue_links (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      source_key TEXT NOT NULL,
      target_key TEXT NOT NULL,
      link_type  TEXT NOT NULL DEFAULT 'Relates',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_comments_item ON comments(item_kind, item_id);
    CREATE INDEX IF NOT EXISTS idx_issue_links_source ON issue_links(source_key);
    CREATE INDEX IF NOT EXISTS idx_issue_links_target ON issue_links(target_key);
  `);
}

export function nowIso() {
  return new Date().toISOString();
}

function groupTasksByPbi(tasks) {
  const tasksByPbi = new Map();
  const standaloneTasks = [];

  for (const task of tasks) {
    if (task.pbi_id === null || task.pbi_id === undefined || task.pbi_id === '') {
      standaloneTasks.push(task);
      continue;
    }
    const pbiKey = String(task.pbi_id);
    if (!tasksByPbi.has(pbiKey)) tasksByPbi.set(pbiKey, []);
    tasksByPbi.get(pbiKey).push(task);
  }
  return { tasksByPbi, standaloneTasks };
}

function groupPbisByFeature(pbis, tasksByPbi) {
  const pbisByFeature = new Map();
  for (const pbi of pbis) {
    const pbiTasks = tasksByPbi.get(String(pbi.id)) ?? [];
    const enrichedPbi = {
      ...pbi,
      tasks: pbiTasks,
      metrics: {
        taskCount: pbiTasks.length,
        taskDoneCount: pbiTasks.filter((t) => t.status === 'done').length,
      },
    };
    const fKey = String(pbi.feature_id);
    if (!pbisByFeature.has(fKey)) pbisByFeature.set(fKey, []);
    pbisByFeature.get(fKey).push(enrichedPbi);
  }
  return pbisByFeature;
}

export function parseLabels(raw) {
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed.map((s) => String(s).trim()).filter(Boolean) : [];
      } catch {
        return [];
      }
    }
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function createItemFilter({
  search = '',
  status = '',
  priority = '',
  iteration = '',
  assignee = '',
  team = '',
  label = '',
}) {
  const q = search.trim().toLowerCase();
  const iterFilter = iteration.trim().toLowerCase();
  const assigneeFilter = assignee.trim().toLowerCase();
  const teamFilter = team.trim().toLowerCase();
  const labelFilter = label.trim().toLowerCase();
  const hasAttributeFilter = Boolean(
    status || priority || iterFilter || assigneeFilter || teamFilter || labelFilter
  );
  const hasFilter = Boolean(q || hasAttributeFilter);

  const matches = (item) => {
    const itemLabels = parseLabels(item.labels);
    if (priority && item.priority !== priority) return false;
    if (status && item.status !== status) return false;
    if (iterFilter && (item.iteration ?? '').trim().toLowerCase() !== iterFilter) return false;
    if (assigneeFilter && (item.assignee ?? '').trim().toLowerCase() !== assigneeFilter) return false;
    if (teamFilter && (item.team ?? '').trim().toLowerCase() !== teamFilter) return false;
    if (labelFilter && !itemLabels.some((l) => l.toLowerCase() === labelFilter)) return false;
    if (!q) return true;
    const hay = [
      item.key,
      item.title,
      item.description,
      item.acceptance_criteria,
      item.assignee,
      item.team,
      item.iteration,
      ...itemLabels,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  };

  return { hasFilter, hasAttributeFilter, matches };
}

function filterFeaturePbis(feature, allPbis, filter) {
  if (!filter.hasFilter) return allPbis;

  const featureSelfMatches = filter.matches(feature);
  const filteredPbis = allPbis
    .map((pbi) => {
      if (filter.matches(pbi)) return pbi;
      const matchingTasks = pbi.tasks.filter(filter.matches);
      if (matchingTasks.length > 0) return { ...pbi, tasks: matchingTasks };
      if (featureSelfMatches && !filter.hasAttributeFilter) return pbi;
      return null;
    })
    .filter(Boolean);

  if (!featureSelfMatches && filteredPbis.length === 0) return null;
  return filteredPbis;
}

function collectUniqueValues(items, field) {
  const values = new Set();
  for (const item of items) {
    const val = item[field]?.trim();
    if (val) values.add(val);
  }
  return [...values].sort((a, b) => a.localeCompare(b));
}

function collectUniqueLabels(items) {
  const values = new Set();
  for (const item of items) {
    for (const label of parseLabels(item.labels)) {
      values.add(label);
    }
  }
  return [...values].sort((a, b) => a.localeCompare(b));
}

function computeWorkspaceStats({ features, pbis, tasks, standaloneCount }) {
  const allItems = [...features, ...pbis, ...tasks];
  return {
    features: {
      total: features.length,
      done: features.filter((f) => f.status === 'done').length,
      inProgress: features.filter((f) => f.status === 'in_progress').length,
    },
    pbis: {
      total: pbis.length,
      done: pbis.filter((p) => p.status === 'done').length,
      inProgress: pbis.filter((p) => p.status === 'in_progress').length,
      storyPoints: pbis.reduce((sum, p) => sum + (p.story_points ?? 0), 0),
    },
    tasks: {
      total: tasks.length,
      done: tasks.filter((t) => t.status === 'done').length,
      inProgress: tasks.filter((t) => t.status === 'in_progress').length,
      blocked: tasks.filter((t) => t.status === 'blocked').length,
      standalone: standaloneCount,
    },
    iterations: collectUniqueValues(allItems, 'iteration'),
    teams: collectUniqueValues(allItems, 'team'),
    assignees: collectUniqueValues(allItems, 'assignee'),
    labels: collectUniqueLabels(allItems),
  };
}

export function buildTreeFromCollections(
  { features = [], pbis = [], tasks = [] },
  filters = {}
) {
  const { tasksByPbi, standaloneTasks } = groupTasksByPbi(tasks);
  const pbisByFeature = groupPbisByFeature(pbis, tasksByPbi);
  const filter = createItemFilter(filters);

  const enrichedFeatures = [];
  for (const feature of features) {
    const allPbis = pbisByFeature.get(String(feature.id)) ?? [];
    const filteredPbis = filterFeaturePbis(feature, allPbis, filter);
    if (filteredPbis === null) continue;

    enrichedFeatures.push({
      ...feature,
      pbis: filteredPbis,
      metrics: {
        pbiCount: allPbis.length,
        pbiDoneCount: allPbis.filter((p) => p.status === 'done').length,
        taskCount: allPbis.reduce((sum, p) => sum + p.metrics.taskCount, 0),
        taskDoneCount: allPbis.reduce((sum, p) => sum + p.metrics.taskDoneCount, 0),
        storyPoints: allPbis.reduce((sum, p) => sum + (p.story_points ?? 0), 0),
      },
    });
  }

  return {
    features: enrichedFeatures,
    standaloneTasks: filter.hasFilter ? standaloneTasks.filter(filter.matches) : standaloneTasks,
    stats: computeWorkspaceStats({ features, pbis, tasks, standaloneCount: standaloneTasks.length }),
  };
}

export function getWorkspaceTree(db, filters = {}) {
  const hydrate = (row) => ({ ...row, labels: parseLabels(row.labels) });
  const features = db
    .prepare('SELECT * FROM features ORDER BY sort_order ASC, id ASC')
    .all()
    .map(hydrate);
  const pbis = db
    .prepare('SELECT * FROM pbis ORDER BY sort_order ASC, id ASC')
    .all()
    .map(hydrate);
  const tasks = db
    .prepare('SELECT * FROM tasks ORDER BY sort_order ASC, id ASC')
    .all()
    .map(hydrate);

  return buildTreeFromCollections({ features, pbis, tasks }, filters);
}
