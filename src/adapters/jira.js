import { JIRA_CONFIG } from '../config.js';
import { buildTreeFromCollections } from '../db.js';
import { ValidationError } from '../validation.js';
import { SourceOfTruthAdapter } from './base.js';
import {
  filterOptionsByQuery,
  getPriorityOptions,
  getStaticStatusOptions,
  unsupportedOptionsFieldError,
} from './options.js';

function adfToText(node, listDepth = 0) {
  if (!node) return '';
  if (typeof node === 'string') return node;

  if (node.type === 'text') {
    const raw = node.text ?? '';
    const linkMark = Array.isArray(node.marks)
      ? node.marks.find((m) => m?.type === 'link' && m?.attrs?.href)
      : null;
    if (linkMark && linkMark.attrs.href !== raw) {
      return `${raw} (${linkMark.attrs.href})`;
    }
    return raw;
  }

  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return node.attrs?.text ?? `@${node.attrs?.id ?? 'user'}`;
  if (node.type === 'inlineCard') return node.attrs?.url ?? '';

  const children = Array.isArray(node.content) ? node.content : [];

  if (node.type === 'heading') {
    const level = Math.min(Math.max(Number(node.attrs?.level) || 1, 1), 6);
    return `${'#'.repeat(level)} ${children.map((c) => adfToText(c, listDepth)).join('')}`;
  }

  if (node.type === 'codeBlock') {
    const lang = node.attrs?.language ?? '';
    const code = children.map((c) => adfToText(c, listDepth)).join('');
    return `\`\`\`${lang}\n${code}\n\`\`\``;
  }

  if (node.type === 'blockquote') {
    const inner = children.map((c) => adfToText(c, listDepth)).filter(Boolean).join('\n');
    return inner
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
  }

  if (node.type === 'bulletList') {
    const indent = '  '.repeat(listDepth);
    return children
      .map((item) => {
        const inner = Array.isArray(item.content)
          ? item.content.map((c) => adfToText(c, listDepth + 1)).filter(Boolean).join('\n')
          : '';
        return `${indent}- ${inner}`;
      })
      .join('\n');
  }

  if (node.type === 'orderedList') {
    const indent = '  '.repeat(listDepth);
    return children
      .map((item, idx) => {
        const inner = Array.isArray(item.content)
          ? item.content.map((c) => adfToText(c, listDepth + 1)).filter(Boolean).join('\n')
          : '';
        return `${indent}${idx + 1}. ${inner}`;
      })
      .join('\n');
  }

  if (node.type === 'doc') {
    return children
      .map((c) => adfToText(c, listDepth))
      .join('\n\n')
      .trim();
  }

  return children.map((c) => adfToText(c, listDepth)).join('');
}

function paragraphNode(text) {
  return {
    type: 'paragraph',
    content: text ? [{ type: 'text', text }] : [],
  };
}

function textToAdf(text) {
  const value = String(text ?? '');
  const lines = value.split('\n');
  const content = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fenceMatch = line.match(/^```([\w-]*)\s*$/);
    if (fenceMatch) {
      const codeLines = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      content.push({
        type: 'codeBlock',
        attrs: fenceMatch[1] ? { language: fenceMatch[1] } : {},
        content: [{ type: 'text', text: codeLines.join('\n') }],
      });
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      content.push({
        type: 'heading',
        attrs: { level: headingMatch[1].length },
        content: [{ type: 'text', text: headingMatch[2] }],
      });
      i += 1;
      continue;
    }

    // Bullet list
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push({
          type: 'listItem',
          content: [paragraphNode(lines[i].replace(/^\s*[-*]\s+/, ''))],
        });
        i += 1;
      }
      content.push({ type: 'bulletList', content: items });
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push({
          type: 'listItem',
          content: [paragraphNode(lines[i].replace(/^\s*\d+\.\s+/, ''))],
        });
        i += 1;
      }
      content.push({ type: 'orderedList', content: items });
      continue;
    }

    // Blank line separator between blocks
    if (line === '') {
      i += 1;
      continue;
    }

    content.push(paragraphNode(line));
    i += 1;
  }

  return {
    type: 'doc',
    version: 1,
    content: content.length > 0 ? content : [paragraphNode('')],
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
  constructor({
    config = JIRA_CONFIG,
    fetchImpl = globalThis.fetch,
    cacheTtlMs = undefined,
    maxRetries = 3,
    sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {}) {
    const baseUrl = (config.baseUrl ?? '').replace(/\/+$/, '');
    const configured = Boolean(baseUrl && config.email && config.apiToken && config.projectKey);
    super({ type: 'jira', label: 'Jira', configured });
    this.config = { ...JIRA_CONFIG, ...config, baseUrl };
    this.fetchImpl = fetchImpl;
    this.cacheTtlMs = cacheTtlMs ?? (Number.isFinite(this.config.cacheTtlMs) ? this.config.cacheTtlMs : 15000);
    this.maxRetries = maxRetries;
    this.sleepImpl = sleepImpl;
    this._issuesCache = null;
    this._sprintsCache = null;
  }

  invalidateCache() {
    this._issuesCache = null;
    this._sprintsCache = null;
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

  computeRetryDelayMs(res, attempt) {
    const retryAfter = res.headers?.get?.('retry-after');
    if (retryAfter) {
      const secs = Number(retryAfter);
      if (Number.isFinite(secs) && secs >= 0) {
        return Math.min(secs * 1000, 30000);
      }
    }
    return Math.min(250 * 2 ** attempt, 8000);
  }

  async request(path, { method = 'GET', body = undefined } = {}) {
    this.assertConfigured();
    const url = `${this.config.baseUrl}${path}`;

    let attempt = 0;
    while (true) {
      const res = await this.fetchImpl(url, {
        method,
        headers: {
          Authorization: this.authHeader(),
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

      if (res.status === 429 && attempt < this.maxRetries) {
        const delayMs = this.computeRetryDelayMs(res, attempt);
        attempt += 1;
        await this.sleepImpl(delayMs);
        continue;
      }

      if (method !== 'GET' && !path.includes('/search/jql') && res.ok) {
        this.invalidateCache();
      }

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
        throw new ValidationError(
          msg,
          res.status === 404 ? 404 : res.status >= 400 && res.status < 500 ? res.status : 502
        );
      }
      return json;
    }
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

  mapIssue(issue, kind, sortIndex = 0) {
    const f = issue.fields ?? {};
    const common = {
      id: issue.key,
      key: issue.key,
      issue_type: f.issuetype?.name ?? '',
      title: f.summary ?? '',
      description: adfToText(f.description),
      status: normalizeStatusFromJira(f.status, kind),
      priority: normalizePriorityFromJira(f.priority),
      assignee: extractAssignee(f.assignee),
      team: extractTeam(f[this.config.teamField]),
      iteration: extractIteration(f[this.config.sprintField]),
      sort_order: sortIndex,
      created_at: f.created ?? new Date().toISOString(),
      updated_at: f.updated ?? new Date().toISOString(),
      external_url: `${this.config.baseUrl}/browse/${issue.key}`,
    };

    if (kind === 'feature') {
      return { ...common, target_date: f.duedate ?? null };
    }
    if (kind === 'pbi') {
      const rawAc = this.config.acceptanceCriteriaField
        ? f[this.config.acceptanceCriteriaField]
        : '';
      return {
        ...common,
        feature_id: f.parent?.key ?? '',
        acceptance_criteria: adfToText(rawAc),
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

  async fetchBoardSprints({ forceRefresh = false } = {}) {
    if (
      !forceRefresh &&
      this.cacheTtlMs > 0 &&
      this._sprintsCache &&
      Date.now() < this._sprintsCache.expiresAt
    ) {
      return this._sprintsCache.data;
    }

    let boardId = this.config.boardId;
    if (!boardId) {
      const boards = await this.request(
        `/rest/agile/1.0/board?projectKeyOrId=${encodeURIComponent(this.config.projectKey)}`
      );
      boardId = boards?.values?.[0]?.id;
    }
    if (!boardId) return [];

    const pageSize = 50;
    let startAt = 0;
    const allSprints = [];
    while (true) {
      const page = await this.request(
        `/rest/agile/1.0/board/${boardId}/sprint?startAt=${startAt}&maxResults=${pageSize}`
      );
      const values = page?.values ?? [];
      allSprints.push(...values);
      if (page?.isLast === true || values.length < pageSize) break;
      startAt += values.length;
      if (allSprints.length >= 1000) break;
    }

    if (this.cacheTtlMs > 0) {
      this._sprintsCache = { data: allSprints, expiresAt: Date.now() + this.cacheTtlMs };
    }
    return allSprints;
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

  async searchAssigneeOptions(query) {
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

  async searchIterationOptions(query) {
    const sprints = await this.fetchBoardSprints();
    return filterOptionsByQuery(
      sprints.map((s) => ({
        value: s.name,
        label: s.name,
        id: s.id,
        meta: s.state ?? undefined,
      })),
      query
    );
  }

  async searchTeamOptions(query) {
    const issues = await this.fetchProjectIssues();
    const teams = new Set();
    for (const issue of issues) {
      const team = extractTeam(issue?.fields?.[this.config.teamField]);
      if (team) teams.add(team);
    }
    return filterOptionsByQuery(
      [...teams]
        .sort((a, b) => a.localeCompare(b))
        .map((t) => ({ value: t, label: t })),
      query
    );
  }

  async searchStatusOptions(query, kind, id) {
    if (!id) return getStaticStatusOptions(kind, query);
    const res = await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}/transitions`);
    const transitions = res?.transitions ?? [];
    return filterOptionsByQuery(
      transitions.map((t) => ({
        value: t.to?.name ?? t.name,
        label: t.name,
        id: t.id,
        meta: t.to?.statusCategory?.name ?? undefined,
      })),
      query
    );
  }

  async searchOptions({ field, query = '', kind = '', id = '' } = {}) {
    const handlers = {
      assignee: () => this.searchAssigneeOptions(query),
      iteration: () => this.searchIterationOptions(query),
      team: () => this.searchTeamOptions(query),
      status: () => this.searchStatusOptions(query, kind, id),
      priority: () => getPriorityOptions(query),
    };
    const handler = handlers[field];
    if (!handler) throw unsupportedOptionsFieldError(field);
    return handler();
  }

  resolveIssueTypeName(kind, data = {}) {
    if (kind === 'task' && !data.pbi_id) {
      return this.config.standaloneTaskIssueType ?? 'Task';
    }
    const typeMap = {
      feature: this.config.featureIssueType,
      pbi: this.config.pbiIssueType,
      task: this.config.taskIssueType,
    };
    return typeMap[kind] ?? this.config.taskIssueType;
  }

  async applyJiraRelations(fields, data) {
    if (data.assignee !== undefined) {
      fields.assignee = data.assignee
        ? { accountId: await this.resolveAccountId(data.assignee) }
        : null;
    }
    if (data.team !== undefined && this.config.teamField) {
      fields[this.config.teamField] = data.team ? { name: data.team } : null;
    }
    if (data.iteration !== undefined && this.config.sprintField) {
      fields[this.config.sprintField] = data.iteration
        ? await this.resolveSprintId(data.iteration)
        : null;
    }
  }

  applyKindSpecificFields(fields, data, kind) {
    if (kind === 'feature' && data.target_date !== undefined) {
      fields.duedate = data.target_date;
      return;
    }
    if (kind === 'pbi') {
      if (data.feature_id) fields.parent = { key: String(data.feature_id) };
      if (data.story_points !== undefined && this.config.storyPointsField) {
        fields[this.config.storyPointsField] = data.story_points;
      }
      if (data.acceptance_criteria !== undefined && this.config.acceptanceCriteriaField) {
        fields[this.config.acceptanceCriteriaField] = data.acceptance_criteria
          ? textToAdf(data.acceptance_criteria)
          : null;
      }
      return;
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
  }

  async buildFieldsPayload(data, kind, { isCreate = false } = {}) {
    const fields = {};
    if (isCreate) {
      fields.project = { key: this.config.projectKey };
      fields.issuetype = { name: this.resolveIssueTypeName(kind, data) };
    }
    if (data.title !== undefined) fields.summary = data.title;
    if (data.description !== undefined) fields.description = textToAdf(data.description);
    if (data.priority !== undefined) fields.priority = { name: priorityToJiraName(data.priority) };
    if (data.labels !== undefined) fields.labels = Array.isArray(data.labels) ? data.labels : [];

    await this.applyJiraRelations(fields, data);
    this.applyKindSpecificFields(fields, data, kind);
    return fields;
  }

  async applyStatusTransition(issueKey, targetStatus, transitionId = null) {
    if (transitionId) {
      await this.request(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`, {
        method: 'POST',
        body: { transition: { id: String(transitionId) } },
      });
      return;
    }
    const res = await this.request(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`);
    const transitions = res?.transitions ?? [];
    const targetLower = String(targetStatus ?? '').trim().toLowerCase();
    const match =
      transitions.find(
        (t) =>
          String(t.id) === String(targetStatus) ||
          (t.name ?? '').toLowerCase() === targetLower ||
          (t.to?.name ?? '').toLowerCase() === targetLower
      ) ?? transitions.find((t) => matchesTransition(targetStatus, t));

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

  async rankIssue(issueKey, { rankBefore = null, rankAfter = null } = {}) {
    if (!rankBefore && !rankAfter) return;
    const body = { issues: [String(issueKey)] };
    if (rankBefore) body.rankBeforeIssue = String(rankBefore);
    else if (rankAfter) body.rankAfterIssue = String(rankAfter);
    await this.request('/rest/agile/1.0/issue/rank', {
      method: 'PUT',
      body,
    });
  }

  async applyPostUpdateActions(issueKey, data) {
    if (data.transition_id || data.status) {
      await this.applyStatusTransition(issueKey, data.status, data.transition_id ?? null);
    }
    if (data.rank_before || data.rank_after) {
      await this.rankIssue(issueKey, {
        rankBefore: data.rank_before ?? null,
        rankAfter: data.rank_after ?? null,
      });
    }
  }

  async fetchProjectIssues({ forceRefresh = false } = {}) {
    if (
      !forceRefresh &&
      this.cacheTtlMs > 0 &&
      this._issuesCache &&
      Date.now() < this._issuesCache.expiresAt
    ) {
      return this._issuesCache.data;
    }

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
      'labels',
      'components',
      'issuelinks',
      this.config.teamField,
      this.config.sprintField,
      this.config.storyPointsField,
      this.config.acceptanceCriteriaField,
    ].filter(Boolean);

    const allIssues = [];
    let nextPageToken = undefined;
    const maxResults = 100;

    while (true) {
      const payload = { jql, fields, maxResults };
      if (nextPageToken) payload.nextPageToken = nextPageToken;

      const data = await this.request('/rest/api/3/search/jql', {
        method: 'POST',
        body: payload,
      });
      const issues = data?.issues ?? [];
      allIssues.push(...issues);

      if (!data?.nextPageToken || data?.isLast === true || issues.length === 0) {
        break;
      }
      nextPageToken = data.nextPageToken;
      if (allIssues.length >= 2000) break;
    }

    if (this.cacheTtlMs > 0) {
      this._issuesCache = { data: allIssues, expiresAt: Date.now() + this.cacheTtlMs };
    }
    return allIssues;
  }

  async getTree(filters = {}) {
    const issues = await this.fetchProjectIssues({ forceRefresh: Boolean(filters.refresh) });
    const features = [];
    const pbis = [];
    const tasks = [];

    for (let i = 0; i < issues.length; i += 1) {
      const issue = issues[i];
      const kind = this.classifyKind(issue);
      const mapped = this.mapIssue(issue, kind, i);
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
    await this.applyPostUpdateActions(id, data);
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
    await this.applyPostUpdateActions(id, data);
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
    await this.applyPostUpdateActions(id, data);
    const issue = await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`);
    return this.mapIssue(issue, 'task');
  }

  async deleteTask(id) {
    await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return { deleted: true, id };
  }

  async listComments(_kind, id) {
    const res = await this.request(
      `/rest/api/3/issue/${encodeURIComponent(id)}/comment?orderBy=created`
    );
    const comments = res?.comments ?? [];
    return comments.map((c) => ({
      id: String(c.id),
      item_id: String(id),
      author: extractAssignee(c.author) || 'Unknown',
      body: adfToText(c.body),
      created_at: c.created ?? new Date().toISOString(),
    }));
  }

  async addComment(_kind, id, body) {
    const text = String(body ?? '').trim();
    if (!text) {
      throw new ValidationError('Comment body cannot be empty.');
    }
    const created = await this.request(`/rest/api/3/issue/${encodeURIComponent(id)}/comment`, {
      method: 'POST',
      body: { body: textToAdf(text) },
    });
    return {
      id: String(created.id),
      item_id: String(id),
      author: extractAssignee(created.author) || 'You',
      body: adfToText(created.body ?? text),
      created_at: created.created ?? new Date().toISOString(),
    };
  }

  async listIssueLinks(_kind, id) {
    const issue = await this.request(
      `/rest/api/3/issue/${encodeURIComponent(id)}?fields=issuelinks`
    );
    const links = issue?.fields?.issuelinks ?? [];
    return links
      .map((l) => {
        if (l.outwardIssue) {
          return {
            id: String(l.id),
            type: l.type?.outward ?? l.type?.name ?? 'Relates',
            direction: 'outward',
            targetKey: l.outwardIssue.key,
            targetTitle: l.outwardIssue.fields?.summary ?? '',
          };
        }
        if (l.inwardIssue) {
          return {
            id: String(l.id),
            type: l.type?.inward ?? l.type?.name ?? 'Relates',
            direction: 'inward',
            targetKey: l.inwardIssue.key,
            targetTitle: l.inwardIssue.fields?.summary ?? '',
          };
        }
        return null;
      })
      .filter(Boolean);
  }

  async addIssueLink(_kind, id, data = {}) {
    const targetKey = String(data.targetKey ?? '').trim();
    const linkType = String(data.type ?? 'Relates').trim() || 'Relates';
    if (!targetKey) {
      throw new ValidationError('targetKey is required.');
    }
    await this.request('/rest/api/3/issueLink', {
      method: 'POST',
      body: {
        type: { name: linkType },
        outwardIssue: { key: String(id) },
        inwardIssue: { key: targetKey },
      },
    });
    return { type: linkType, direction: 'outward', targetKey };
  }

  async removeIssueLink(_kind, _id, linkId) {
    await this.request(`/rest/api/3/issueLink/${encodeURIComponent(linkId)}`, {
      method: 'DELETE',
    });
    return { deleted: true, id: String(linkId) };
  }
}
