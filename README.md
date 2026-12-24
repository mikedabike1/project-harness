# Project Harness

An all-in-one project tracking webserver, web app, and embedded SQLite database for organizing **Features**, **PBIs** (Product Backlog Items), and **Tasks**.

Designed as a clean, zero-dependency Node.js 22 foundation that can later host agentic harness workflows. Agentic features are intentionally left out for now.

## Stack

- **Webserver**: Node.js 22 built-in `node:http` (serves both `/api/*` and static frontend assets from `public/`)
- **Database**: Embedded SQLite via Node.js 22 built-in `node:sqlite` (stored at `data/project-harness.db` with WAL mode and foreign-key cascades)
- **Web App**: Vanilla HTML, CSS, and ES-module JavaScript — no build step required
- **Tests**: Node.js built-in test runner (`node --test`)

## Quick Start

Requires **Node.js 22.5+**.

```bash
# Start the server (creates data/project-harness.db automatically)
npm start

# Optional: populate sample Features, PBIs, and Tasks
npm run seed

# Development mode (auto-reloads on file changes)
npm run dev

# Run API integration tests
npm test
```

Open **http://127.0.0.1:3000** in your browser.

### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port for the HTTP server |
| `HOST` | `127.0.0.1` | Host interface to bind |
| `DB_PATH` | `data/project-harness.db` | Path to the SQLite database file |

## Data Model

```
Feature (FEA-x)
 └── PBI (PBI-x)      [belongs to a Feature; ON DELETE CASCADE]
      └── Task (TSK-x) [belongs to a PBI, or nullable for standalone tasks]
```

- **Features**: title, description, status (`backlog`, `planned`, `in_progress`, `review`, `done`), priority, target date
- **PBIs**: parent feature, title, description, acceptance criteria, status, priority, story points
- **Tasks**: optional parent PBI, title, description, status (`todo`, `in_progress`, `blocked`, `done`), priority, assignee, estimate hours

## REST API

- `GET /api/health` — server health check
- `GET /api/tree?search=&status=&priority=` — full nested hierarchy, standalone tasks, and rollup stats
- **Features**: `GET/POST /api/features`, `GET/PATCH/DELETE /api/features/:id`
- **PBIs**: `GET/POST /api/pbis?feature_id=`, `GET/PATCH/DELETE /api/pbis/:id`
- **Tasks**: `GET/POST /api/tasks?pbi_id=`, `GET/PATCH/DELETE /api/tasks/:id`
