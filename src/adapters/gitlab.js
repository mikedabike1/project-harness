import { GITLAB_CONFIG } from '../config.js';
import { buildTreeFromCollections } from '../db.js';
import { ValidationError } from '../validation.js';
import { SourceOfTruthAdapter } from './base.js';

function getScopedLabel(labels, prefix) {
  const found = (labels ?? []).find((l) => l.startsWith(prefix));
  return found ? found.slice(prefix.length) : '';
}

function replaceScopedLabel(labels, prefix, value) {
  const filtered = (labels ?? []).filter((l) => !l.startsWith(prefix));
  if (value !== undefined && value !== null && String(value).trim() !== '') {
    filtered.push(`${prefix}${String(value).trim()}`);
  }
  return filtered;
}

export class GitLabAdapter extends SourceOfTruthAdapter {
  constructor({ config = GITLAB_CONFIG, fetchImpl = globalThis.fetch } = {}) {
    const baseUrl = (config.baseUrl ?? 'https://gitlab.com').replace(/\/+$/, '');
    const configured = Boolean(baseUrl && config.token && config.projectId);
    super({ type: 'gitlab', label: 'GitLab', configured });
    this.config = { ...GITLAB_CONFIG, ...config, baseUrl };
    this.fetchImpl = fetchImpl;
  }

  getMetadata() {
    return {
      ...super.getMetadata(),
      baseUrl: this.config.baseUrl || null,
      projectId: this.config.projectId || null,
    };
  }

  assertConfigured() {
    if (!this.configured) {
      throw new ValidationError(
        'GitLab adapter is not fully configured. Set GITLAB_TOKEN and GITLAB_PROJECT_ID (plus optional GITLAB_BASE_URL).',
        503
      );
    }
  }

  projectPath() {
    return `/api/v4/projects/${encodeURIComponent(this.config.projectId)}`;
  }

  async request(path, { method = 'GET', body = undefined } = {}) {
    this.assertConfigured();
    const url = `${this.config.baseUrl}${path}`;
    const res = await this.fetchImpl(url, {
      method,
      headers: {
        'PRIVATE-TOKEN': this.config.token,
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
        (typeof json?.message === 'string' ? json.message : '') ||
        json?.error ||
        `GitLab API error (${res.status})`;
      throw new ValidationError(
        msg,
        res.status === 404 ? 404 : res.status >= 400 && res.status < 500 ? res.status : 502
      );
    }
    return json;
  }

  classifyKind(issue) {
    const labels = issue.labels ?? [];
    if (labels.includes(this.config.featureLabel)) return 'feature';
    if (labels.includes(this.config.pbiLabel)) return 'pbi';
    return 'task';
  }

  mapIssue(issue, kind) {
    const labels = issue.labels ?? [];
    const statusLabel = getScopedLabel(labels, this.config.statusPrefix);
    const defaultStatus = kind === 'task' ? 'todo' : 'backlog';
    const status = issue.state === 'closed' ? 'done' : statusLabel || defaultStatus;
    const priority = getScopedLabel(labels, this.config.priorityPrefix) || 'medium';
    const team = getScopedLabel(labels, this.config.teamPrefix);
    const parentIid = getScopedLabel(labels, this.config.parentPrefix);
    const assigneeObj = issue.assignees?.[0] ?? issue.assignee ?? null;
    const assignee = assigneeObj ? assigneeObj.name ?? assigneeObj.username ?? '' : '';
    const iteration = issue.iteration?.title ?? issue.milestone?.title ?? '';

    const common = {
      id: String(issue.iid),
      key: `#${issue.iid}`,
      title: issue.title ?? '',
      description: issue.description ?? '',
      status,
      priority,
      assignee,
      team,
      iteration,
      sort_order: 0,
      created_at: issue.created_at ?? new Date().toISOString(),
      updated_at: issue.updated_at ?? new Date().toISOString(),
      external_url: issue.web_url ?? '',
    };

    if (kind === 'feature') {
      return { ...common, target_date: issue.due_date ?? null };
    }
    if (kind === 'pbi') {
      return {
        ...common,
        feature_id: parentIid || '',
        acceptance_criteria: '',
        story_points: issue.weight ?? null,
      };
    }
    const seconds = issue.time_stats?.time_estimate;
    return {
      ...common,
      pbi_id: parentIid || null,
      estimate_hours:
        typeof seconds === 'number' && seconds > 0
          ? Math.round((seconds / 3600) * 100) / 100
          : null,
    };
  }

  async resolveAssigneeId(assignee) {
    if (!assignee) return [];
    const users = await this.request(
      `/api/v4/users?search=${encodeURIComponent(assignee)}&per_page=10`
    );
    const list = Array.isArray(users) ? users : [];
    const target = assignee.trim().toLowerCase();
    const exact = list.find(
      (u) =>
        (u.username ?? '').toLowerCase() === target ||
        (u.name ?? '').toLowerCase() === target
    );
    if (exact?.id) return [exact.id];
    if (list.length === 1 && list[0]?.id) return [list[0].id];

    const validOptions = list.map((u) => u.name || u.username).filter(Boolean);
    throw new ValidationError(
      validOptions.length > 0
        ? `GitLab assignee "${assignee}" did not match uniquely. Valid matches: ${validOptions.join(', ')}.`
        : `GitLab assignee "${assignee}" was not found. Use /api/options?field=assignee&q=... to search valid users.`,
      422,
      { field: 'assignee', value: assignee, validOptions }
    );
  }

  async fetchProjectMilestones(search = '') {
    const query = search ? `&search=${encodeURIComponent(search)}` : '';
    const milestones = await this.request(
      `${this.projectPath()}/milestones?per_page=50${query}`
    );
    return Array.isArray(milestones) ? milestones : [];
  }

  async resolveMilestoneId(iterationName) {
    if (!iterationName) return 0;
    const milestones = await this.fetchProjectMilestones();
    const match = milestones.find(
      (m) => (m.title ?? '').toLowerCase() === iterationName.trim().toLowerCase()
    );
    if (match?.id !== undefined) return match.id;

    const validOptions = milestones.map((m) => m.title).filter(Boolean);
    throw new ValidationError(
      validOptions.length > 0
        ? `GitLab milestone/iteration "${iterationName}" was not found. Valid milestones: ${validOptions.join(', ')}.`
        : `GitLab milestone/iteration "${iterationName}" was not found and no milestones exist in this project.`,
      422,
      { field: 'iteration', value: iterationName, validOptions }
    );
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

    if (field === 'assignee') {
      const users = await this.request(
        `/api/v4/users?search=${encodeURIComponent(query)}&per_page=20`
      );
      return (Array.isArray(users) ? users : []).map((u) => ({
        value: u.username || u.name,
        label: u.name ? `${u.name} (@${u.username})` : u.username,
        id: u.id,
      }));
    }

    if (field === 'iteration') {
      const milestones = await this.fetchProjectMilestones(query);
      return filterByQuery(
        milestones.map((m) => ({
          value: m.title,
          label: m.title,
          id: m.id,
          meta: m.state ?? undefined,
        }))
      );
    }

    if (field === 'team') {
      const labels = (await this.request(
        `${this.projectPath()}/labels?search=${encodeURIComponent(this.config.teamPrefix)}&per_page=100`
      )) ?? [];
      const teams = (Array.isArray(labels) ? labels : [])
        .map((l) => l.name ?? '')
        .filter((name) => name.startsWith(this.config.teamPrefix))
        .map((name) => name.slice(this.config.teamPrefix.length))
        .filter(Boolean);
      return filterByQuery(teams.map((t) => ({ value: t, label: t })));
    }

    if (field === 'status') {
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

  async buildIssuePayload(data, kind, existingLabels = []) {
    let labels = [...existingLabels];
    const typeLabel =
      kind === 'feature'
        ? this.config.featureLabel
        : kind === 'pbi'
          ? this.config.pbiLabel
          : this.config.taskLabel;

    if (!labels.includes(typeLabel)) {
      labels = labels.filter(
        (l) =>
          l !== this.config.featureLabel &&
          l !== this.config.pbiLabel &&
          l !== this.config.taskLabel
      );
      labels.push(typeLabel);
    }

    const payload = {};
    if (data.title !== undefined) payload.title = data.title;
    if (data.description !== undefined) payload.description = data.description;

    if (data.status !== undefined) {
      labels = replaceScopedLabel(labels, this.config.statusPrefix, data.status);
      payload.state_event = data.status === 'done' ? 'close' : 'reopen';
    }
    if (data.priority !== undefined) {
      labels = replaceScopedLabel(labels, this.config.priorityPrefix, data.priority);
    }
    if (data.team !== undefined) {
      labels = replaceScopedLabel(labels, this.config.teamPrefix, data.team);
    }

    if (kind === 'pbi' && data.feature_id !== undefined) {
      labels = replaceScopedLabel(labels, this.config.parentPrefix, data.feature_id);
    }
    if (kind === 'task' && data.pbi_id !== undefined) {
      labels = replaceScopedLabel(labels, this.config.parentPrefix, data.pbi_id ?? '');
    }

    payload.labels = labels.join(',');

    if (data.assignee !== undefined) {
      payload.assignee_ids = await this.resolveAssigneeId(data.assignee);
    }

    if (data.iteration !== undefined) {
      const milestoneId = await this.resolveMilestoneId(data.iteration);
      payload.milestone_id = milestoneId;
    }

    if (kind === 'feature' && data.target_date !== undefined) {
      payload.due_date = data.target_date;
    }
    if (kind === 'pbi' && data.story_points !== undefined) {
      payload.weight = data.story_points;
    }

    return payload;
  }

  async fetchIssues() {
    return (await this.request(`${this.projectPath()}/issues?state=all&per_page=100`)) ?? [];
  }

  async getTree(filters = {}) {
    const issues = await this.fetchIssues();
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
    const issues = await this.fetchIssues();
    return issues
      .filter((i) => this.classifyKind(i) === 'feature')
      .map((i) => this.mapIssue(i, 'feature'));
  }

  async getFeature(id) {
    const issue = await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`);
    const tree = await this.getTree();
    const match = tree.features.find((f) => f.id === String(issue.iid));
    return match ?? { ...this.mapIssue(issue, 'feature'), pbis: [] };
  }

  async createFeature(data) {
    const body = await this.buildIssuePayload(data, 'feature', []);
    const created = await this.request(`${this.projectPath()}/issues`, { method: 'POST', body });
    return this.mapIssue(created, 'feature');
  }

  async updateFeature(id, data) {
    const existing = await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`);
    const body = await this.buildIssuePayload(data, 'feature', existing.labels ?? []);
    const updated = await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body,
    });
    return this.mapIssue(updated, 'feature');
  }

  async deleteFeature(id) {
    await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return { deleted: true, id };
  }

  async listPbis({ featureId = null } = {}) {
    const issues = await this.fetchIssues();
    const pbis = issues
      .filter((i) => this.classifyKind(i) === 'pbi')
      .map((i) => this.mapIssue(i, 'pbi'));
    if (featureId) return pbis.filter((p) => String(p.feature_id) === String(featureId));
    return pbis;
  }

  async getPbi(id) {
    const issue = await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`);
    const mapped = this.mapIssue(issue, 'pbi');
    const tasks = await this.listTasks({ pbiId: String(issue.iid) });
    return { ...mapped, tasks };
  }

  async createPbi(data) {
    const body = await this.buildIssuePayload(data, 'pbi', []);
    const created = await this.request(`${this.projectPath()}/issues`, { method: 'POST', body });
    return this.mapIssue(created, 'pbi');
  }

  async updatePbi(id, data) {
    const existing = await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`);
    const body = await this.buildIssuePayload(data, 'pbi', existing.labels ?? []);
    const updated = await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body,
    });
    return this.mapIssue(updated, 'pbi');
  }

  async deletePbi(id) {
    await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return { deleted: true, id };
  }

  async listTasks({ pbiId = undefined } = {}) {
    const issues = await this.fetchIssues();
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
    const issue = await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`);
    return this.mapIssue(issue, 'task');
  }

  async createTask(data) {
    const body = await this.buildIssuePayload(data, 'task', []);
    const created = await this.request(`${this.projectPath()}/issues`, { method: 'POST', body });
    return this.mapIssue(created, 'task');
  }

  async updateTask(id, data) {
    const existing = await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`);
    const body = await this.buildIssuePayload(data, 'task', existing.labels ?? []);
    const updated = await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body,
    });
    return this.mapIssue(updated, 'task');
  }

  async deleteTask(id) {
    await this.request(`${this.projectPath()}/issues/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return { deleted: true, id };
  }
}
