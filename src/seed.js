import { DB_PATH } from './config.js';
import { nowIso, openDatabase } from './db.js';

export function seedDatabase(db) {
  const count = db.prepare('SELECT COUNT(*) AS count FROM features').get().count;
  if (count > 0) {
    console.log(`Database already has ${count} feature(s). Skipping seed.`);
    return false;
  }

  const now = nowIso();

  const insertFeature = db.prepare(`
    INSERT INTO features (title, description, status, priority, assignee, team, iteration, target_date, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const setFeatureKey = db.prepare(`UPDATE features SET key = 'FEA-' || id WHERE id = ?`);

  const insertPbi = db.prepare(`
    INSERT INTO pbis (feature_id, title, description, acceptance_criteria, status, priority, assignee, team, iteration, story_points, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const setPbiKey = db.prepare(`UPDATE pbis SET key = 'PBI-' || id WHERE id = ?`);

  const insertTask = db.prepare(`
    INSERT INTO tasks (pbi_id, title, description, status, priority, assignee, team, iteration, estimate_hours, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const setTaskKey = db.prepare(`UPDATE tasks SET key = 'TSK-' || id WHERE id = ?`);

  const addFeature = (f, pbis) => {
    const fInfo = insertFeature.run(
      f.title,
      f.description,
      f.status,
      f.priority,
      f.assignee ?? '',
      f.team ?? '',
      f.iteration ?? '',
      f.target_date ?? null,
      f.sort_order ?? 0,
      now,
      now
    );
    const featureId = Number(fInfo.lastInsertRowid);
    setFeatureKey.run(featureId);

    pbis.forEach((p, pIdx) => {
      const pInfo = insertPbi.run(
        featureId,
        p.title,
        p.description,
        p.acceptance_criteria ?? '',
        p.status,
        p.priority,
        p.assignee ?? '',
        p.team ?? '',
        p.iteration ?? '',
        p.story_points ?? null,
        pIdx,
        now,
        now
      );
      const pbiId = Number(pInfo.lastInsertRowid);
      setPbiKey.run(pbiId);

      (p.tasks ?? []).forEach((t, tIdx) => {
        const tInfo = insertTask.run(
          pbiId,
          t.title,
          t.description ?? '',
          t.status,
          t.priority,
          t.assignee ?? '',
          t.team ?? '',
          t.iteration ?? '',
          t.estimate_hours ?? null,
          tIdx,
          now,
          now
        );
        setTaskKey.run(Number(tInfo.lastInsertRowid));
      });
    });
  };

  addFeature(
    {
      title: 'Core Project Hierarchy',
      description: 'Define the relational data model and APIs for Features, PBIs, and Tasks.',
      status: 'in_progress',
      priority: 'critical',
      assignee: 'Alex',
      team: 'Platform',
      iteration: 'Sprint 1',
      target_date: '2027-01-15',
      sort_order: 0,
    },
    [
      {
        title: 'SQLite schema with cascade integrity',
        description: 'Store Features, PBIs, and Tasks in a single embedded database file.',
        acceptance_criteria:
          '- Foreign keys enabled on every connection\n- Deleting a Feature cascades to its PBIs and Tasks\n- Automatic readable keys (FEA-1, PBI-1, TSK-1)',
        status: 'done',
        priority: 'high',
        assignee: 'Alex',
        team: 'Platform',
        iteration: 'Sprint 1',
        story_points: 3,
        tasks: [
          {
            title: 'Create tables and indexes in src/db.js',
            status: 'done',
            priority: 'high',
            assignee: 'Alex',
            team: 'Platform',
            iteration: 'Sprint 1',
            estimate_hours: 2,
          },
          {
            title: 'Verify cascade delete behavior in unit tests',
            status: 'done',
            priority: 'medium',
            assignee: 'Sam',
            team: 'QA',
            iteration: 'Sprint 1',
            estimate_hours: 1.5,
          },
        ],
      },
      {
        title: 'REST API for backlog CRUD',
        description: 'Expose validated JSON endpoints for creating, updating, and removing work items.',
        acceptance_criteria:
          '- /api/tree returns nested hierarchy with rollup metrics\n- Validation returns 400 with actionable error messages',
        status: 'in_progress',
        priority: 'high',
        assignee: 'Jordan',
        team: 'Platform',
        iteration: 'Sprint 1',
        story_points: 5,
        tasks: [
          {
            title: 'Implement feature and PBI endpoints',
            status: 'done',
            priority: 'high',
            assignee: 'Jordan',
            team: 'Platform',
            iteration: 'Sprint 1',
            estimate_hours: 3,
          },
          {
            title: 'Support moving tasks between PBIs',
            status: 'in_progress',
            priority: 'medium',
            assignee: 'Jordan',
            team: 'Platform',
            iteration: 'Sprint 2',
            estimate_hours: 2,
          },
        ],
      },
    ]
  );

  addFeature(
    {
      title: 'Planning & Tracking Interface',
      description: 'Clean web app for browsing, filtering, and editing Features, PBIs, and Tasks.',
      status: 'planned',
      priority: 'high',
      assignee: 'Taylor',
      team: 'Web',
      iteration: 'Sprint 2',
      target_date: '2027-02-01',
      sort_order: 1,
    },
    [
      {
        title: 'Collapsible hierarchy tree view',
        description: 'Scan Features, expand child PBIs, and inspect task progress rollups in one place.',
        acceptance_criteria:
          '- Inline status dropdowns update immediately\n- Progress bars reflect completed child tasks',
        status: 'in_progress',
        priority: 'high',
        assignee: 'Taylor',
        team: 'Web',
        iteration: 'Sprint 2',
        story_points: 5,
        tasks: [
          {
            title: 'Build feature and PBI row templates',
            status: 'done',
            priority: 'high',
            assignee: 'Taylor',
            team: 'Web',
            iteration: 'Sprint 2',
            estimate_hours: 3,
          },
          {
            title: 'Add live search and priority filters',
            status: 'todo',
            priority: 'medium',
            assignee: 'Taylor',
            team: 'Web',
            iteration: 'Sprint 2',
            estimate_hours: 2.5,
          },
        ],
      },
      {
        title: 'Task board grouped by status',
        description: 'Switch between the hierarchy outline and a status board for daily task execution.',
        acceptance_criteria:
          '- Shows To Do, In Progress, Blocked, and Done columns\n- Clicking any card opens the detail editor',
        status: 'planned',
        priority: 'medium',
        assignee: 'Morgan',
        team: 'Web',
        iteration: 'Sprint 2',
        story_points: 3,
        tasks: [
          {
            title: 'Render task columns with counts',
            status: 'todo',
            priority: 'medium',
            assignee: 'Morgan',
            team: 'Web',
            iteration: 'Sprint 2',
            estimate_hours: 2,
          },
        ],
      },
    ]
  );

  addFeature(
    {
      title: 'Export & Backup Workflows',
      description: 'Keep local project data portable and easy to archive.',
      status: 'backlog',
      priority: 'low',
      assignee: '',
      team: 'Platform',
      iteration: 'Backlog',
      target_date: null,
      sort_order: 2,
    },
    [
      {
        title: 'JSON snapshot export',
        description: 'Download the entire project hierarchy for backups or external scripts.',
        acceptance_criteria: '- Exports features, PBIs, and tasks with stable keys',
        status: 'backlog',
        priority: 'low',
        assignee: '',
        team: 'Platform',
        iteration: 'Backlog',
        story_points: 2,
        tasks: [
          {
            title: 'Design export payload schema',
            status: 'todo',
            priority: 'low',
            assignee: '',
            team: 'Platform',
            iteration: 'Backlog',
            estimate_hours: 1,
          },
        ],
      },
    ]
  );

  const standaloneInfo = insertTask.run(
    null,
    'Document local backup command in README',
    'Add a short note explaining how to copy data/project-harness.db safely.',
    'todo',
    'low',
    'Docs',
    'Platform',
    'Sprint 1',
    0.5,
    0,
    now,
    now
  );
  setTaskKey.run(Number(standaloneInfo.lastInsertRowid));

  console.log('Seeded database with sample Features, PBIs, and Tasks.');
  return true;
}

if (import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const db = openDatabase(DB_PATH);
  seedDatabase(db);
  db.close();
}
