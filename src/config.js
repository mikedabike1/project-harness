import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
export const PUBLIC_DIR = fs.existsSync(DIST_DIR) ? DIST_DIR : path.join(ROOT_DIR, 'public');
export const DATA_DIR = path.join(ROOT_DIR, 'data');

export const PORT = Number.parseInt(process.env.PORT ?? '3000', 10);
export const HOST = process.env.HOST ?? '127.0.0.1';
export const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(DATA_DIR, 'project-harness.db');

export const SOURCE_OF_TRUTH = (process.env.SOURCE_OF_TRUTH ?? 'local').trim().toLowerCase();

export const JIRA_CONFIG = {
  baseUrl: process.env.JIRA_BASE_URL ?? '',
  email: process.env.JIRA_EMAIL ?? '',
  apiToken: process.env.JIRA_API_TOKEN ?? '',
  projectKey: process.env.JIRA_PROJECT_KEY ?? '',
  boardId: process.env.JIRA_BOARD_ID ?? '',
  featureIssueType: process.env.JIRA_FEATURE_ISSUE_TYPE ?? 'Epic',
  pbiIssueType: process.env.JIRA_PBI_ISSUE_TYPE ?? 'Story',
  taskIssueType: process.env.JIRA_TASK_ISSUE_TYPE ?? 'Sub-task',
  sprintField: process.env.JIRA_SPRINT_FIELD ?? 'customfield_10020',
  teamField: process.env.JIRA_TEAM_FIELD ?? 'customfield_10001',
  storyPointsField: process.env.JIRA_STORY_POINTS_FIELD ?? 'customfield_10016',
};

export const GITLAB_CONFIG = {
  baseUrl: process.env.GITLAB_BASE_URL ?? 'https://gitlab.com',
  token: process.env.GITLAB_TOKEN ?? '',
  projectId: process.env.GITLAB_PROJECT_ID ?? '',
  groupId: process.env.GITLAB_GROUP_ID ?? '',
  featureLabel: process.env.GITLAB_FEATURE_LABEL ?? 'type::feature',
  pbiLabel: process.env.GITLAB_PBI_LABEL ?? 'type::pbi',
  taskLabel: process.env.GITLAB_TASK_LABEL ?? 'type::task',
  statusPrefix: process.env.GITLAB_STATUS_PREFIX ?? 'status::',
  priorityPrefix: process.env.GITLAB_PRIORITY_PREFIX ?? 'priority::',
  teamPrefix: process.env.GITLAB_TEAM_PREFIX ?? 'team::',
  parentPrefix: process.env.GITLAB_PARENT_PREFIX ?? 'parent::',
};

export const FEATURE_STATUSES = ['backlog', 'planned', 'in_progress', 'review', 'done'];
export const PBI_STATUSES = ['backlog', 'planned', 'in_progress', 'review', 'done'];
export const TASK_STATUSES = [
  'todo',
  'in_planning',
  'implementation',
  'ready_for_review',
  'blocked',
  'done',
];
export const CLAUDE_TASK_STATUSES = ['in_planning', 'implementation', 'ready_for_review'];
export const PRIORITIES = ['low', 'medium', 'high', 'critical'];

export const STATUS_LABELS = {
  backlog: 'Backlog',
  planned: 'Planned',
  todo: 'To Do',
  in_progress: 'In Progress',
  in_planning: 'In Planning',
  implementation: 'Implementation',
  ready_for_review: 'Ready for Review',
  review: 'In Review',
  blocked: 'Blocked',
  done: 'Done',
};

export const CLAUDE_CONFIG = {
  bin: process.env.CLAUDE_BIN ?? 'claude',
  workdir: process.env.CLAUDE_WORKDIR ? path.resolve(process.env.CLAUDE_WORKDIR) : ROOT_DIR,
  extraArgs: (process.env.CLAUDE_ARGS ?? '').split(/\s+/).filter(Boolean),
};
