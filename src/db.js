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
}

export function nowIso() {
  return new Date().toISOString();
}

export function getWorkspaceTree(db, { search = '', status = '', priority = '' } = {}) {
  const features = db
    .prepare('SELECT * FROM features ORDER BY sort_order ASC, id ASC')
    .all();
  const pbis = db
    .prepare('SELECT * FROM pbis ORDER BY sort_order ASC, id ASC')
    .all();
  const tasks = db
    .prepare('SELECT * FROM tasks ORDER BY sort_order ASC, id ASC')
    .all();

  const tasksByPbi = new Map();
  const standaloneTasks = [];

  for (const task of tasks) {
    if (task.pbi_id === null || task.pbi_id === undefined) {
      standaloneTasks.push(task);
    } else {
      if (!tasksByPbi.has(task.pbi_id)) {
        tasksByPbi.set(task.pbi_id, []);
      }
      tasksByPbi.get(task.pbi_id).push(task);
    }
  }

  const pbisByFeature = new Map();
  for (const pbi of pbis) {
    const pbiTasks = tasksByPbi.get(pbi.id) ?? [];
    const doneCount = pbiTasks.filter((t) => t.status === 'done').length;
    const enrichedPbi = {
      ...pbi,
      tasks: pbiTasks,
      metrics: {
        taskCount: pbiTasks.length,
        taskDoneCount: doneCount,
      },
    };
    if (!pbisByFeature.has(pbi.feature_id)) {
      pbisByFeature.set(pbi.feature_id, []);
    }
    pbisByFeature.get(pbi.feature_id).push(enrichedPbi);
  }

  const q = search.trim().toLowerCase();
  const matchesFilters = (item, kind) => {
    if (priority && item.priority !== priority) return false;
    if (status) {
      if (kind === 'task') {
        if (item.status !== status) return false;
      } else if (item.status !== status) {
        return false;
      }
    }
    if (q) {
      const hay = [
        item.key,
        item.title,
        item.description,
        item.acceptance_criteria,
        item.assignee,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  const hasFilter = Boolean(q || status || priority);

  const enrichedFeatures = [];
  for (const feature of features) {
    const allPbis = pbisByFeature.get(feature.id) ?? [];
    const totalTasks = allPbis.reduce((sum, p) => sum + p.metrics.taskCount, 0);
    const totalTasksDone = allPbis.reduce((sum, p) => sum + p.metrics.taskDoneCount, 0);
    const totalPoints = allPbis.reduce((sum, p) => sum + (p.story_points ?? 0), 0);

    let filteredPbis = allPbis;
    if (hasFilter) {
      const featureSelfMatches = matchesFilters(feature, 'feature');
      filteredPbis = allPbis
        .map((pbi) => {
          const pbiSelfMatches = matchesFilters(pbi, 'pbi');
          const matchingTasks = pbi.tasks.filter((t) => matchesFilters(t, 'task'));
          if (pbiSelfMatches) {
            return pbi;
          }
          if (matchingTasks.length > 0) {
            return { ...pbi, tasks: matchingTasks };
          }
          if (featureSelfMatches && !status && !priority) {
            return pbi;
          }
          return null;
        })
        .filter(Boolean);

      if (!featureSelfMatches && filteredPbis.length === 0) {
        continue;
      }
    }

    enrichedFeatures.push({
      ...feature,
      pbis: filteredPbis,
      metrics: {
        pbiCount: allPbis.length,
        pbiDoneCount: allPbis.filter((p) => p.status === 'done').length,
        taskCount: totalTasks,
        taskDoneCount: totalTasksDone,
        storyPoints: totalPoints,
      },
    });
  }

  const filteredStandaloneTasks = hasFilter
    ? standaloneTasks.filter((t) => matchesFilters(t, 'task'))
    : standaloneTasks;

  const stats = {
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
      standalone: standaloneTasks.length,
    },
  };

  return {
    features: enrichedFeatures,
    standaloneTasks: filteredStandaloneTasks,
    stats,
  };
}
