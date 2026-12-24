import { JIRA_CONFIG } from '../config.js';
import { buildTreeFromCollections } from '../db.js';
import { ValidationError } from '../validation.js';
import { SourceOfTruthAdapter } from './base.js';

function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  if (Array.isArray(node.content)) {
    const joined = node.content.map(adfToText).join(node.type === 'doc' ? '\n' : '');
    return joined.trim();
  }
  return '';
}

function textToAdf(text) {
  const value = String(text ?? '');
  const lines = value.split('\n');
  return {
    type: 'doc',
    version: 1,
    content: lines.map((line) => ({
      type: 'paragraph',
      content: line ? [{ type: 'text', text: line }] : [],
    })),
  };
}

function normalizeStatusFromJira(statusObj, kind) {
  const name = (statusObj?.name ?? '').toLowerCase();
  const cat = (statusObj?.statusCategory?.key ?? '').toLowerCase();

  if (name.includes('block')) return kind === 'task' ? 'blocked' : 'in_progress';
  if (name.includes('review') || name.includes('qa')) return kind === 'task' ? 'in_progress' : 'review';
  if (name.includes('progress') || name.includes('doing') || cat === 'indeterminate') {
    return 'in_progress';
  }
  if (name.includes('done') || name.includes('closed') || name.includes('resolved') || cat === 'done') {
    return 'done';
  }
  if (kind === 'task') return 'todo';
  if (name.includes('plan') || name.includes('ready') || name.includes('selected')) return 'planned';
  return 'backlog';
}

function normalizePriorityFromJira(priorityObj) {
  const name = (priorityObj?.name ?? '').toLowerCase();
  if (name.includes('highest') || name.includes('blocker') || name.includes('critical')) return 'critical';
  if (name.includes('high')) return 'high';
  if (name.includes('low')) return 'low';
  return 'medium';
}

function priorityToJiraName(priority) {
  switch (priority) {
    case 'critical':
      return 'Highest';
    case 'high':
      return 'High';
    case 'low':
      return 'Low';
    default:
      return 'Medium';
  }
}

function extractTeam(rawTeam) {
  if (!rawTeam) return '';
  if (typeof rawTeam === 'string') return rawTeam;
  if (typeof rawTeam === 'object') return rawTeam.name ?? rawTeam.title ?? rawTeam.value ?? rawTeam.id ?? '';
  return String(rawTeam);
}

function extractIteration(rawSprint) {
  if (!rawSprint) return '';
  if (typeof rawSprint === 'string') return rawSprint;
  if (Array.isArray(rawSprint) && rawSprint.length > 0) {
    const active = rawSprint.find((s) => s?.state === 'active') ?? rawSprint[rawSprint.length - 1];
    return active?.name ?? String(active ?? '');
  }
  if (typeof rawSprint === 'object') return rawSprint.name ?? '';
  return String(rawSprint);
}

function extractAssignee(rawAssignee) {
  if (!rawAssignee) return '';
  if (typeof rawAssignee === 'string') return rawAssignee;
  return rawAssignee.displayName ?? rawAssignee.name ?? rawAssignee.emailAddress ?? rawAssignee.accountId ?? '';
}

function matchesTransition(targetStatus, transition) {
  const name = `${transition?.name ?? ''} ${transition?.to?.name ?? ''}`.toLowerCase();
  switch (targetStatus) {
    case 'done':
      return name.includes('done') || name.includes('complete') || name.includes('close') || name.includes('resolve');
    case 'in_progress':
      return name.includes('progress') || name.includes('start') || name.includes('doing');
    case 'review':
      return name.includes('review') || name.includes('qa');
    case 'blocked':
      return name.includes('block');
    case 'planned':
      return name.includes('plan') || name.includes('ready') || name.includes('selected');
    case 'todo':
      return name.includes('to do') || name.includes('todo') || name.includes('open');
    case 'backlog':
    default:
      return name.includes('backlog') || name.includes('open');
  }
}

export class JiraAdapter extends SourceOfTruthAdapter {
  constructor({ config = JIRA_CONFIG, fetchImpl = globalThis.fetch } = {}) {
    const baseUrl = (config.baseUrl ?? '').replace(/\/+$/, '');
    const configured = Boolean(baseUrl && config.email && config.apiToken && config.projectKey);
    super({ type: 'jira', label: 'Jira', configured });
    this.config = { ...JIRA_CONFIG, ...config, baseUrl };
    this.fetchImpl = fetchImpl;
  }

  getMetadata() {
    return {
      ...super.getMetadata(),
      baseUrl: this.config.baseUrl || null,
      projectKey: this.config.projectKey || null,
    };
  }

  assertConfigured() {
    if (!this.configured) {
      throw new ValidationError(
        'Jira adapter is not fully configured. Set JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, and JIRA_PROJECT_KEY.',
        503
      );
    }
  }

  authHeader() {
    const token = Buffer.from(`${this.config.email}:${this.config.apiToken}`).toString('base64');
    return `Basic ${token}`;
  }

  async request(path, { method = 'GET', body = undefined } = {}) {
    this.assertConfigured();
    const url = `${this.config.baseUrl}${path}`;
    const res = await this.fetchImpl(url, {
      method,
      headers: {
        Authorization: this.authHeader(),
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (res.status === 204) return null;
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    if (!res.ok) {
      const msg =
        json?.errorMessages?.join('; ') ||
        (json?.errors ? Object.values(json.errors).join('; ') : '') ||
        `Jira API error (${res.status})`;
      throw new ValidationError(msg, res.status === 404 ? 404 : res.status >= 400 && res.status < 500 ? res.status : 502);
    }
    return json;
  }

  classifyKind(issue) {
    const typeName = (issue?.fields?.issuetype?.name ?? '').toLowerCase();
    if (typeName === this.config.featureIssueType.toLowerCase() || typeName === 'epic') {
      return 'feature';
    }
    if (typeName === this.config.pbiIssueType.toLowerCase() || typeName === 'story') {
      return 'pbi';
    }
    return 'task';
  }

  mapIssue(issue, kind) {
    const f = issue.fields ?? {};
    const common = {
      id: issue.key,
      key: issue.key,
      title: f.summary ?? '',
      description: adfToText(f.description),
      status: normalizeStatusFromJira(f.status, kind),
      priority: normalizePriorityFromJira(f.priority),
      assignee: extractAssignee(f.assignee),
      team: extractTeam(f[this.config.teamField]),
      iteration: extractIteration(f[this.config.sprintField]),
      sort_order: 0,
      created_at: f.created ?? new Date().toISOString(),
      updated_at: f.updated ?? new Date().toISOString(),
      external_url: `${this.config.baseUrl}/browse/${issue.key}`,
    };

    if (kind === 'feature') {
      return { ...common, target_date: f.duedate ?? null };
    }
    if (kind === 'pbi') {
      return {
        ...common,
        feature_id: f.parent?.key ?? '',
        acceptance_criteria: '',
        story_points:
          f[this.config.storyPointsField] !== undefined && f[this.config.storyPointsField] !== null
            ? Number(f[this.config.storyPointsField])
            : null,
      };
    }
    return {
      ...common,
      pbi_id: f.parent?.key ?? null,
      estimate_hours:
        typeof f.timeoriginalestimate === 'number'
          ? Math.round((f.timeoriginalestimate / 3600) * 100) / 100
          : null,
    };
  }

  async resolveAccountId(assignee) {
    if (!assignee) return null;
    const users = await this.request(
      `/rest/api/3/user/search?query=${encodeURIComponent(assignee)}&maxResults=10`
    );
    const list = Array.isArray(users) ? users : [];
    const target = assignee.trim().toLowerCase();
    const exact = list.find(
      (u) =>
        (u.accountId ?? '').toLowerCase() === target ||
        (u.displayName ?? '').toLowerCase() === target ||
        (u.emailAddress ?? '').toLowerCase() === target
    );
    if (exact?.accountId) return exact.accountId;
    if (list.length === 1 && list[0]?.accountId) return list[0].accountId;

    const validOptions = list.map((u) => u.displayName || u.emailAddress || u.accountId).filter(Boolean);
    throw new ValidationError(
      validOptions.length > 0
        ? `Jira assignee "${assignee}" did not match uniquely. Valid matches: ${validOptions.join(', ')}.`
        : `Jira assignee "${assignee}" was not found. Use /api/options?field=assignee&q=... to search valid users.`,
      422,
      { field: 'assignee', value: assignee, validOptions }
    );
  }

  async fetchBoardSprints() {
    let boardId = this.config.boardId;
    if (!boardId) {
      const boards = await this.request(
        `/rest/agile/1.0/board?projectKeyOrId=${encodeURIComponent(this.config.projectKey)}`
      );
      boardId = boards?.values?.[0]?.id;
    }
    if (!boardId) return [];
    const sprints = await this.request(`/rest/agile/1.0/board/${boardId}/sprint?maxResults=50`);
    return sprints?.values ?? [];
  }

  async resolveSprintId(iterationName) {
    if (!iterationName) return null;
    if (/^\d+$/.test(String(iterationName))) {
      return Number(iterationName);
    }
    const sprints = await this.fetchBoardSprints();
    const match = sprints.find(
      (s) => (s.name ?? '').toLowerCase() === iterationName.trim().toLowerCase()
    );
    if (match?.id !== undefined) return match.id;

    const validOptions = sprints.map((s) => s.name).filter(Boolean);
    throw new ValidationError(
      validOptions.length > 0
        ? `Jira sprint "${iterationName}" was not found. Valid sprints: ${validOptions.join(', ')}.`
        : `Jira sprint "${iterationName}" was not found and no sprints are available on the configured board.`,
      422,
      { field: 'iteration', value: iterationName, validOptions }
    );
  }

  async searchOptions({ field, query = '', kind = '', id = '' } = {}) {
    const q = String(query ?? '').trim().toLowerCase();
    const filterByQuery = (items) =>
      q
        ? items.filter(
            (opt) =>
              opt.value.toLowerCase().includes(q) ||
              opt.label.toLowerCase().includes(q)
          )
        : items;

    if (field === 'assignee') {
      const users = await this.request(
        `/rest/api/3/user/search?query=${encodeURIComponent(query)}&maxResults=20`
      );
      return (Array.isArray(users) ? users : []).map((u) => ({
        value: u.displayName || u.emailAddress || u.accountId,
        label: u.displayName || u.emailAddress || u.accountId,
        id: u.accountId,
        meta: u.emailAddress ?? undefined,
      }));
    }

    if (field === 'iteration') {
      const sprints = await this.fetchBoardSprints();
      return filterByQuery(
        sprints.map((s) => ({
          value: s.name,
          label: s.name,
          id: s.id,
          meta: s.state ?? undefined,
        }))
      );
    }

    if (field === 'team') {
      const issues = await this.fetchProjectIssues();
      const teams = new Set();
      for (const issue of issues) {
        const team = extractTeam(issue?.fields?.[this.config.teamField]);
        if (team) teams.add(team);
      }
      return filterByQuery(
        [...teams]
          .sort((a, b) => a.localeCompare(b))
          .map((t) => ({ value: t, label: t }))
      );
    }

    if (field === 'status') {
      if (id) {
        const res = await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}/transitions`);
        const transitions = res?.transitions ?? [];
        return filterByQuery(
          transitions.map((t) => ({
            value: t.to?.name ?? t.name,
            label: t.name,
            id: t.id,
            meta: t.to?.statusCategory?.name ?? undefined,
          }))
        );
      }
      const list =
        kind === 'task'
          ? ['todo', 'in_progress', 'blocked', 'done']
          : ['backlog', 'planned', 'in_progress', 'review', 'done'];
      return filterByQuery(list.map((value) => ({ value, label: value.replace('_', ' ') })));
    }

    if (field === 'priority') {
      return filterByQuery(
        ['low', 'medium', 'high', 'critical'].map((value) => ({
          value,
          label: value.charAt(0).toUpperCase() + value.slice(1),
        }))
      );
    }

    throw new ValidationError(
      `Unsupported options field "${field}". Allowed: assignee, team, iteration, status, priority.`,
      400,
      { field, validOptions: ['assignee', 'team', 'iteration', 'status', 'priority'] }
    );
  }

  async buildFieldsPayload(data, kind, { isCreate = false } = {}) {
    const fields = {};
    if (isCreate) {
      fields.project = { key: this.config.projectKey };
      fields.issuetype = {
        name:
          kind === 'feature'
            ? this.config.featureIssueType
            : kind === 'pbi'
              ? this.config.pbiIssueType
              : this.config.taskIssueType,
      };
    }

    if (data.title !== undefined) fields.summary = data.title;
    if (data.description !== undefined) fields.description = textToAdf(data.description);
    if (data.priority !== undefined) fields.priority = { name: priorityToJiraName(data.priority) };

    if (data.assignee !== undefined) {
      if (!data.assignee) {
        fields.assignee = null;
      } else {
        const accountId = await this.resolveAccountId(data.assignee);
        fields.assignee = { accountId };
      }
    }

    if (data.team !== undefined && this.config.teamField) {
      fields[this.config.teamField] = data.team ? { name: data.team } : null;
    }

    if (data.iteration !== undefined && this.config.sprintField) {
      if (!data.iteration) {
        fields[this.config.sprintField] = null;
      } else {
        const sprintId = await this.resolveSprintId(data.iteration);
        fields[this.config.sprintField] = sprintId;
      }
    }

    if (kind === 'feature' && data.target_date !== undefined) {
      fields.duedate = data.target_date;
    }

    if (kind === 'pbi') {
      if (data.feature_id !== undefined && data.feature_id) {
        fields.parent = { key: String(data.feature_id) };
      }
      if (data.story_points !== undefined && this.config.storyPointsField) {
        fields[this.config.storyPointsField] = data.story_points;
      }
    }

    if (kind === 'task') {
      if (data.pbi_id !== undefined) {
        fields.parent = data.pbi_id ? { key: String(data.pbi_id) } : null;
      }
      if (data.estimate_hours !== undefined) {
        fields.timetracking = {
          originalEstimate: data.estimate_hours === null ? '0m' : `${data.estimate_hours}h`,
        };
      }
    }

    return fields;
  }

  async applyStatusTransition(issueKey, targetStatus) {
    const res = await this.request(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`);
    const transitions = res?.transitions ?? [];
    const match = transitions.find((t) => matchesTransition(targetStatus, t));
    if (!match) {
      const validOptions = transitions.map((t) => t.to?.name ?? t.name).filter(Boolean);
      throw new ValidationError(
        validOptions.length > 0
          ? `No Jira transition on ${issueKey} matches status "${targetStatus}". Valid transitions: ${validOptions.join(', ')}.`
          : `No Jira transitions are available for ${issueKey} to reach status "${targetStatus}".`,
        422,
        { field: 'status', value: targetStatus, issueKey, validOptions }
      );
    }
    await this.request(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`, {
      method: 'POST',
      body: { transition: { id: match.id } },
    });
  }

  async fetchProjectIssues() {
    const jql = `project = "${this.config.projectKey}" ORDER BY created ASC`;
    const fields = [
      'summary',
      'description',
      'status',
      'priority',
      'assignee',
      'issuetype',
      'parent',
      'duedate',
      'created',
      'updated',
      'timeoriginalestimate',
      this.config.teamField,
      this.config.sprintField,
      this.config.storyPointsField,
    ]
      .filter(Boolean)
      .join(',');

    const data = await this.request(
      `/rest/api/3/search?jql=${encodeURIComponent(jql)}&maxResults=100&fields=${encodeURIComponent(fields)}`
    );
    return data?.issues ?? [];
  }

  async getTree(filters = {}) {
    const issues = await this.fetchProjectIssues();
    const features = [];
    const pbis = [];
    const tasks = [];

    for (const issue of issues) {
      const kind = this.classifyKind(issue);
      const mapped = this.mapIssue(issue, kind);
      if (kind === 'feature') features.push(mapped);
      else if (kind === 'pbi') pbis.push(mapped);
      else tasks.push(mapped);
    }

    return buildTreeFromCollections({ features, pbis, tasks }, filters);
  }

  async listFeatures() {
    const tree = await this.getTree();
    return tree.features.map(({ pbis: _p, metrics: _m, ...f }) => f);
  }

  async getFeature(id) {
    const issue = await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`);
    const tree = await this.getTree();
    const match = tree.features.find((f) => f.id === issue.key);
    return match ?? { ...this.mapIssue(issue, 'feature'), pbis: [] };
  }

  async createFeature(data) {
    const fields = await this.buildFieldsPayload(data, 'feature', { isCreate: true });
    const created = await this.request('/rest/api/3/issue', { method: 'POST', body: { fields } });
    if (data.status && data.status !== 'backlog') {
      await this.applyStatusTransition(created.key, data.status);
    }
    const issue = await this.request(`/rest/api/3/issue/${encodeURIComponent(created.key)}`);
    return this.mapIssue(issue, 'feature');
  }

  async updateFeature(id, data) {
    const fields = await this.buildFieldsPayload(data, 'feature');
    if (Object.keys(fields).length > 0) {
      await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { fields },
      });
    }
    if (data.status) {
      await this.applyStatusTransition(id, data.status);
    }
    const issue = await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`);
    return this.mapIssue(issue, 'feature');
  }

  async deleteFeature(id) {
    await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return { deleted: true, id };
  }

  async listPbis({ featureId = null } = {}) {
    const issues = await this.fetchProjectIssues();
    const pbis = issues
      .filter((i) => this.classifyKind(i) === 'pbi')
      .map((i) => this.mapIssue(i, 'pbi'));
    if (featureId) return pbis.filter((p) => String(p.feature_id) === String(featureId));
    return pbis;
  }

  async getPbi(id) {
    const issue = await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`);
    const mapped = this.mapIssue(issue, 'pbi');
    const tasks = await this.listTasks({ pbiId: issue.key });
    return { ...mapped, tasks };
  }

  async createPbi(data) {
    const fields = await this.buildFieldsPayload(data, 'pbi', { isCreate: true });
    const created = await this.request('/rest/api/3/issue', { method: 'POST', body: { fields } });
    if (data.status && data.status !== 'backlog') {
      await this.applyStatusTransition(created.key, data.status);
    }
    const issue = await this.request(`/rest/api/3/issue/${encodeURIComponent(created.key)}`);
    return this.mapIssue(issue, 'pbi');
  }

  async updatePbi(id, data) {
    const fields = await this.buildFieldsPayload(data, 'pbi');
    if (Object.keys(fields).length > 0) {
      await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { fields },
      });
    }
    if (data.status) {
      await this.applyStatusTransition(id, data.status);
    }
    const issue = await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`);
    return this.mapIssue(issue, 'pbi');
  }

  async deletePbi(id) {
    await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return { deleted: true, id };
  }

  async listTasks({ pbiId = undefined } = {}) {
    const issues = await this.fetchProjectIssues();
    const tasks = issues
      .filter((i) => this.classifyKind(i) === 'task')
      .map((i) => this.mapIssue(i, 'task'));
    if (pbiId === 'null' || pbiId === null) {
      return tasks.filter((t) => !t.pbi_id);
    }
    if (pbiId !== undefined && pbiId !== '') {
      return tasks.filter((t) => String(t.pbi_id) === String(pbiId));
    }
    return tasks;
  }

  async getTask(id) {
    const issue = await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`);
    return this.mapIssue(issue, 'task');
  }

  async createTask(data) {
    const fields = await this.buildFieldsPayload(data, 'task', { isCreate: true });
    const created = await this.request('/rest/api/3/issue', { method: 'POST', body: { fields } });
    if (data.status && data.status !== 'todo') {
      await this.applyStatusTransition(created.key, data.status);
    }
    const issue = await this.request(`/rest/api/3/issue/${encodeURIComponent(created.key)}`);
    return this.mapIssue(issue, 'task');
  }

  async updateTask(id, data) {
    const fields = await this.buildFieldsPayload(data, 'task');
    if (Object.keys(fields).length > 0) {
      await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { fields },
      });
    }
    if (data.status) {
      await this.applyStatusTransition(id, data.status);
    }
    const issue = await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`);
    return this.mapIssue(issue, 'task');
  }

  async deleteTask(id) {
    await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return { deleted: true, id };
  }
}
