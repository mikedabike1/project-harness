# Project Harness

An all-in-one project tracking webserver, web app, and pluggable **Source of Truth** backend for organizing **Features**, **PBIs** (Product Backlog Items), and **Tasks**.

Designed as a clean, zero-dependency Node.js 22 foundation that can later host agentic harness workflows. Agentic features are intentionally left out for now.

## Stack

- **Webserver**: Node.js 22 built-in `node:http` (serves both `/api/*` and static frontend assets from `public/`)
- **Source of Truth Adapters** (`src/adapters/`):
  - `local` (**default**): Embedded SQLite via Node.js 22 built-in `node:sqlite` (`data/project-harness.db` with WAL mode and foreign-key cascades)
  - `jira`: Jira Cloud REST API v3 + Agile API (Epics → Stories → Sub-tasks)
  - `gitlab`: GitLab REST API v4 (scoped type/parent/status/team/priority labels + milestones/iterations)
- **Web App**: Vanilla HTML, CSS, and ES-module JavaScript — no build step required
- **Tests**: Node.js built-in test runner (`node --test`)

## Unified Fields

All three adapters pass through the core project-tracking fields on **Features**, **PBIs**, and **Tasks**:

- `title`
- `description`
- `assignee` (assignment)
- `status`
- `team` (team assignment)
- `iteration` (sprint / iteration name)

Additional hierarchy fields: `priority`, `target_date` (features), `acceptance_criteria` & `story_points` (PBIs), `estimate_hours` (tasks).

## Quick Start

Requires **Node.js 22.5+**.

```bash
# Start with Local SQLite (default)
npm start

# Optional: populate sample Features, PBIs, and Tasks
npm run seed

# Development mode (auto-reloads on file changes)
npm run dev

# Run API and adapter tests
npm test
```

Open **http://127.0.0.1:3000** in your browser.

## Configuration

### Common

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port for the HTTP server |
| `HOST` | `127.0.0.1` | Host interface to bind |
| `SOURCE_OF_TRUTH` | `local` | Active adapter: `local`, `jira`, or `gitlab` |
| `DB_PATH` | `data/project-harness.db` | SQLite file path (when `SOURCE_OF_TRUTH=local`) |
| `CLAUDE_BIN` | `claude` | Local Claude Code CLI binary invoked for Task Board sessions |
| `CLAUDE_WORKDIR` | repo root | Working directory for spawned Claude Code PTY sessions |
| `CLAUDE_ARGS` | `""` | Optional extra CLI flags appended when launching `claude` |

### Jira Adapter (`SOURCE_OF_TRUTH=jira`)

| Variable | Default | Description |
| --- | --- | --- |
| `JIRA_BASE_URL` | — | Jira instance URL (e.g. `https://your-org.atlassian.net`) |
| `JIRA_EMAIL` | — | Atlassian account email |
| `JIRA_API_TOKEN` | — | Atlassian API token |
| `JIRA_PROJECT_KEY` | — | Target Jira project key (e.g. `PH`) |
| `JIRA_BOARD_ID` | auto | Optional Agile board ID for sprint lookups |
| `JIRA_FEATURE_ISSUE_TYPE` | `Epic` | Issue type mapped to Features |
| `JIRA_PBI_ISSUE_TYPE` | `Story` | Issue type mapped to PBIs |
| `JIRA_TASK_ISSUE_TYPE` | `Sub-task` | Issue type mapped to Tasks |
| `JIRA_SPRINT_FIELD` | `customfield_10020` | Custom field ID for Sprint / Iteration |
| `JIRA_TEAM_FIELD` | `customfield_10001` | Custom field ID for Team |
| `JIRA_STORY_POINTS_FIELD` | `customfield_10016` | Custom field ID for Story Points |

### GitLab Adapter (`SOURCE_OF_TRUTH=gitlab`)

| Variable | Default | Description |
| --- | --- | --- |
| `GITLAB_BASE_URL` | `https://gitlab.com` | GitLab instance URL |
| `GITLAB_TOKEN` | — | GitLab personal/project access token |
| `GITLAB_PROJECT_ID` | — | Numeric project ID or URL-encoded path (`group/project`) |
| `GITLAB_GROUP_ID` | — | Optional group ID |
| `GITLAB_FEATURE_LABEL` | `type::feature` | Label identifying Feature issues |
| `GITLAB_PBI_LABEL` | `type::pbi` | Label identifying PBI issues |
| `GITLAB_TASK_LABEL` | `type::task` | Label identifying Task issues |
| `GITLAB_STATUS_PREFIX` | `status::` | Scoped label prefix for status |
| `GITLAB_PRIORITY_PREFIX` | `priority::` | Scoped label prefix for priority |
| `GITLAB_TEAM_PREFIX` | `team::` | Scoped label prefix for team assignment |
| `GITLAB_PARENT_PREFIX` | `parent::` | Scoped label prefix linking child issues to parent IID |

## REST API

- `GET /api/health` — server health check and active source type
- `GET /api/source` — active source-of-truth adapter metadata and supported fields
- `GET /api/options?field=<field>&q=<query>&kind=<kind>&id=<id>` — search valid options within the active source (`assignee`, `team`, `iteration`, `status`, `priority`). Passing an Jira issue key in `id` with `field=status` returns live workflow transitions.
- `GET /api/tree?search=&status=&priority=&iteration=` — full nested hierarchy, standalone tasks, and rollup stats
- **Features**: `GET/POST /api/features`, `GET/PATCH/DELETE /api/features/:id`
- **PBIs**: `GET/POST /api/pbis?feature_id=`, `GET/PATCH/DELETE /api/pbis/:id`
- **Tasks**: `GET/POST /api/tasks?pbi_id=`, `GET/PATCH/DELETE /api/tasks/:id`
- **Claude Code Sessions**: `GET /api/claude/sessions`, `GET /api/claude/events` (SSE), `GET /api/claude/sessions/:taskId`, `GET /api/claude/sessions/:taskId/stream` (SSE), `POST /api/claude/sessions/:taskId/{start,input,resize,stop}`

Validation and unmatched remote reference errors (e.g. unknown Jira assignee, sprint, or transition; unknown GitLab assignee or milestone) fail loudly with HTTP `422` and include `{ error, details: { field, value, validOptions } }` so clients can surface valid choices directly.
