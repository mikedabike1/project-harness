import { DB_PATH, GITLAB_CONFIG, JIRA_CONFIG, SOURCE_OF_TRUTH } from '../config.js';
import { GitLabAdapter } from './gitlab.js';
import { JiraAdapter } from './jira.js';
import { LocalSqliteAdapter } from './local.js';

export const SUPPORTED_SOURCES = ['local', 'jira', 'gitlab'];

export function createAdapter({
  source = SOURCE_OF_TRUTH,
  dbPath = DB_PATH,
  jira = JIRA_CONFIG,
  gitlab = GITLAB_CONFIG,
  fetchImpl = globalThis.fetch,
} = {}) {
  const normalized = String(source ?? 'local').trim().toLowerCase();

  switch (normalized) {
    case 'local':
    case 'sqlite':
      return new LocalSqliteAdapter({ dbPath });
    case 'jira':
      return new JiraAdapter({ config: jira, fetchImpl });
    case 'gitlab':
      return new GitLabAdapter({ config: gitlab, fetchImpl });
    default:
      throw new Error(
        `Unsupported SOURCE_OF_TRUTH "${source}". Expected one of: ${SUPPORTED_SOURCES.join(', ')}.`
      );
  }
}

export { SourceOfTruthAdapter } from './base.js';
export { LocalSqliteAdapter } from './local.js';
export { JiraAdapter } from './jira.js';
export { GitLabAdapter } from './gitlab.js';
