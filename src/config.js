import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
export const DATA_DIR = path.join(ROOT_DIR, 'data');

export const PORT = Number.parseInt(process.env.PORT ?? '3000', 10);
export const HOST = process.env.HOST ?? '127.0.0.1';
export const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(DATA_DIR, 'project-harness.db');

export const FEATURE_STATUSES = ['backlog', 'planned', 'in_progress', 'review', 'done'];
export const PBI_STATUSES = ['backlog', 'planned', 'in_progress', 'review', 'done'];
export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done'];
export const PRIORITIES = ['low', 'medium', 'high', 'critical'];

export const STATUS_LABELS = {
  backlog: 'Backlog',
  planned: 'Planned',
  todo: 'To Do',
  in_progress: 'In Progress',
  review: 'In Review',
  blocked: 'Blocked',
  done: 'Done',
};
