import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GitLabAdapter, JiraAdapter, createAdapter } from '../src/adapters/index.js';

function jsonResponse(body, status = 200) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Source of Truth Adapters', () => {
  it('selects adapters via factory and rejects unknown sources', () => {
    const jira = createAdapter({
      source: 'jira',
      jira: { baseUrl: 'https://example.atlassian.net', email: 'a@b.com', apiToken: 'tok', projectKey: 'PH' },
    });
    assert.equal(jira.type, 'jira');
    assert.equal(jira.configured, true);

    const gitlab = createAdapter({
      source: 'gitlab',
      gitlab: { baseUrl: 'https://gitlab.example.com', token: 'tok', projectId: '42' },
    });
    assert.equal(gitlab.type, 'gitlab');
    assert.equal(gitlab.configured, true);

    assert.throws(() => createAdapter({ source: 'notion' }), /Unsupported SOURCE_OF_TRUTH/);
  });

  it('JiraAdapter maps hierarchy and passes through title, description, assignee, status, team, and iteration', async () => {
    const calls = [];
    const sampleIssues = [
      {
        key: 'PH-1',
        fields: {
          summary: 'Core Hierarchy',
          description: {
            type: 'doc',
            version: 1,
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Epic description' }] }],
          },
          issuetype: { name: 'Epic' },
          status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
          priority: { name: 'High' },
          assignee: { displayName: 'Alice' },
          customfield_10001: { name: 'Platform' },
          customfield_10020: [{ id: 10, name: 'Sprint 4', state: 'active' }],
          duedate: '2027-02-01',
        },
      },
      {
        key: 'PH-2',
        fields: {
          summary: 'Adapter Layer',
          description: null,
          issuetype: { name: 'Story' },
          parent: { key: 'PH-1' },
          status: { name: 'In Review', statusCategory: { key: 'indeterminate' } },
          priority: { name: 'Medium' },
          assignee: { displayName: 'Bob' },
          customfield_10001: { name: 'Platform' },
          customfield_10020: [{ id: 10, name: 'Sprint 4', state: 'active' }],
          customfield_10016: 5,
        },
      },
      {
        key: 'PH-3',
        fields: {
          summary: 'Implement Jira mapper',
          description: null,
          issuetype: { name: 'Sub-task' },
          parent: { key: 'PH-2' },
          status: { name: 'Done', statusCategory: { key: 'done' } },
          priority: { name: 'High' },
          assignee: { displayName: 'Carol' },
          customfield_10001: { name: 'Integrations' },
          customfield_10020: [{ id: 10, name: 'Sprint 4', state: 'active' }],
          timeoriginalestimate: 7200,
        },
      },
    ];

    const fetchImpl = async (url, init = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });

      if (url.includes('/rest/api/3/search')) {
        return jsonResponse({ issues: sampleIssues });
      }
      if (url.includes('/rest/api/3/user/search')) {
        return jsonResponse([{ accountId: 'acc-123' }]);
      }
      if (url.includes('/rest/agile/1.0/board/7/sprint')) {
        return jsonResponse({ values: [{ id: 10, name: 'Sprint 4' }] });
      }
      if (url.endsWith('/rest/api/3/issue') && init.method === 'POST') {
        return jsonResponse({ key: 'PH-4' }, 201);
      }
      if (url.includes('/rest/api/3/issue/PH-4/transitions') && (init.method ?? 'GET') === 'GET') {
        return jsonResponse({ transitions: [{ id: '31', name: 'Start Progress', to: { name: 'In Progress' } }] });
      }
      if (url.includes('/rest/api/3/issue/PH-4/transitions') && init.method === 'POST') {
        return jsonResponse(null, 204);
      }
      if (url.endsWith('/rest/api/3/issue/PH-4')) {
        return jsonResponse({
          key: 'PH-4',
          fields: {
            summary: 'New Feature',
            description: {
              type: 'doc',
              version: 1,
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Details here' }] }],
            },
            issuetype: { name: 'Epic' },
            status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
            priority: { name: 'High' },
            assignee: { displayName: 'Alice' },
            customfield_10001: { name: 'Platform' },
            customfield_10020: [{ id: 10, name: 'Sprint 4', state: 'active' }],
          },
        });
      }
      return jsonResponse({ error: `Unexpected URL: ${url}` }, 500);
    };

    const adapter = new JiraAdapter({
      config: {
        baseUrl: 'https://example.atlassian.net',
        email: 'dev@example.com',
        apiToken: 'secret',
        projectKey: 'PH',
        boardId: '7',
      },
      fetchImpl,
    });

    const tree = await adapter.getTree();
    assert.equal(tree.features.length, 1);
    assert.equal(tree.features[0].title, 'Core Hierarchy');
    assert.equal(tree.features[0].description, 'Epic description');
    assert.equal(tree.features[0].assignee, 'Alice');
    assert.equal(tree.features[0].status, 'in_progress');
    assert.equal(tree.features[0].team, 'Platform');
    assert.equal(tree.features[0].iteration, 'Sprint 4');
    assert.equal(tree.features[0].pbis.length, 1);
    assert.equal(tree.features[0].pbis[0].tasks.length, 1);
    assert.equal(tree.features[0].pbis[0].tasks[0].estimate_hours, 2);

    const created = await adapter.createFeature({
      title: 'New Feature',
      description: 'Details here',
      assignee: 'Alice',
      status: 'in_progress',
      team: 'Platform',
      iteration: 'Sprint 4',
      priority: 'high',
    });
    assert.equal(created.key, 'PH-4');
    const postCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/rest/api/3/issue'));
    assert.equal(postCall.body.fields.summary, 'New Feature');
    assert.equal(postCall.body.fields.assignee.accountId, 'acc-123');
    assert.equal(postCall.body.fields.customfield_10001.name, 'Platform');
    assert.equal(postCall.body.fields.customfield_10020, 10);
    assert.equal(postCall.body.fields.description.type, 'doc');
    const transitionPost = calls.find(
      (c) => c.method === 'POST' && c.url.includes('/transitions')
    );
    assert.equal(transitionPost.body.transition.id, '31');
  });

  it('JiraAdapter returns 503 when unconfigured', async () => {
    const adapter = new JiraAdapter({ config: {} });
    assert.equal(adapter.configured, false);
    await assert.rejects(() => adapter.getTree(), (err) => err.statusCode === 503);
  });

  it('GitLabAdapter maps hierarchy and passes through title, description, assignee, status, team, and iteration', async () => {
    const calls = [];
    const sampleIssues = [
      {
        iid: 1,
        title: 'GitLab Epic Feature',
        description: 'Feature details',
        state: 'opened',
        labels: ['type::feature', 'status::in_progress', 'priority::high', 'team::Platform'],
        assignees: [{ id: 7, name: 'Dana' }],
        iteration: { title: 'Sprint 5' },
        due_date: '2027-02-15',
        web_url: 'https://gitlab.example.com/group/proj/-/issues/1',
      },
      {
        iid: 2,
        title: 'Sync issues',
        description: 'PBI details',
        state: 'opened',
        labels: ['type::pbi', 'parent::1', 'status::review', 'priority::medium', 'team::Platform'],
        assignees: [{ id: 8, name: 'Eli' }],
        milestone: { title: 'Sprint 5' },
        weight: 3,
      },
      {
        iid: 3,
        title: 'Map labels',
        description: 'Task details',
        state: 'closed',
        labels: ['type::task', 'parent::2', 'priority::low', 'team::Integrations'],
        assignees: [{ id: 9, name: 'Fay' }],
        iteration: { title: 'Sprint 5' },
        time_stats: { time_estimate: 5400 },
      },
    ];

    const fetchImpl = async (url, init = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });

      if (url.includes('/issues?state=all')) {
        return jsonResponse(sampleIssues);
      }
      if (url.includes('/api/v4/users')) {
        return jsonResponse([{ id: 7, name: 'Dana' }]);
      }
      if (url.includes('/milestones')) {
        return jsonResponse([{ id: 55, title: 'Sprint 5' }]);
      }
      if (url.endsWith('/issues') && init.method === 'POST') {
        const body = JSON.parse(init.body);
        return jsonResponse({
          iid: 4,
          title: body.title,
          description: body.description,
          state: 'opened',
          labels: body.labels.split(','),
          assignees: [{ id: 7, name: 'Dana' }],
          milestone: { title: 'Sprint 5' },
          weight: body.weight,
        }, 201);
      }
      return jsonResponse({ error: `Unexpected URL: ${url}` }, 500);
    };

    const adapter = new GitLabAdapter({
      config: {
        baseUrl: 'https://gitlab.example.com',
        token: 'glpat-secret',
        projectId: 'group/proj',
      },
      fetchImpl,
    });

    const tree = await adapter.getTree();
    assert.equal(tree.features.length, 1);
    assert.equal(tree.features[0].key, '#1');
    assert.equal(tree.features[0].title, 'GitLab Epic Feature');
    assert.equal(tree.features[0].assignee, 'Dana');
    assert.equal(tree.features[0].status, 'in_progress');
    assert.equal(tree.features[0].team, 'Platform');
    assert.equal(tree.features[0].iteration, 'Sprint 5');
    assert.equal(tree.features[0].pbis.length, 1);
    assert.equal(tree.features[0].pbis[0].tasks.length, 1);
    assert.equal(tree.features[0].pbis[0].tasks[0].status, 'done');
    assert.equal(tree.features[0].pbis[0].tasks[0].estimate_hours, 1.5);

    const created = await adapter.createPbi({
      feature_id: '1',
      title: 'New GitLab PBI',
      description: 'Scope notes',
      assignee: 'Dana',
      status: 'planned',
      priority: 'high',
      team: 'Platform',
      iteration: 'Sprint 5',
      story_points: 5,
    });
    assert.equal(created.key, '#4');
    const postCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/issues'));
    assert.equal(postCall.body.title, 'New GitLab PBI');
    assert.deepEqual(postCall.body.assignee_ids, [7]);
    assert.equal(postCall.body.milestone_id, 55);
    assert.match(postCall.body.labels, /type::pbi/);
    assert.match(postCall.body.labels, /parent::1/);
    assert.match(postCall.body.labels, /team::Platform/);
    assert.match(postCall.body.labels, /status::planned/);
  });

  it('GitLabAdapter returns 503 when unconfigured', async () => {
    const adapter = new GitLabAdapter({ config: {} });
    assert.equal(adapter.configured, false);
    await assert.rejects(() => adapter.getTree(), (err) => err.statusCode === 503);
  });

  it('JiraAdapter serves 422 errors with valid options on unmatched user, sprint, or transition and supports searchOptions', async () => {
    const fetchImpl = async (url) => {
      if (url.includes('/rest/api/3/user/search?query=Nobody')) {
        return jsonResponse([]);
      }
      if (url.includes('/rest/api/3/user/search')) {
        return jsonResponse([{ accountId: 'a1', displayName: 'Alice', emailAddress: 'alice@example.com' }]);
      }
      if (url.includes('/rest/agile/1.0/board/7/sprint')) {
        return jsonResponse({ values: [{ id: 10, name: 'Sprint 4', state: 'active' }, { id: 11, name: 'Sprint 5', state: 'future' }] });
      }
      if (url.includes('/rest/api/3/issue/PH-1/transitions')) {
        return jsonResponse({ transitions: [{ id: '1', name: 'Move to QA', to: { name: 'In Review' } }] });
      }
      return jsonResponse({ issues: [] });
    };

    const adapter = new JiraAdapter({
      config: { baseUrl: 'https://example.atlassian.net', email: 'a@b.com', apiToken: 'tok', projectKey: 'PH', boardId: '7' },
      fetchImpl,
    });

    await assert.rejects(
      () => adapter.createFeature({ title: 'X', assignee: 'Nobody', priority: 'medium', status: 'backlog' }),
      (err) => err.statusCode === 422 && err.details?.field === 'assignee'
    );

    await assert.rejects(
      () => adapter.createFeature({ title: 'X', iteration: 'Sprint 99', priority: 'medium', status: 'backlog' }),
      (err) => err.statusCode === 422 && err.details?.validOptions.includes('Sprint 4')
    );

    await assert.rejects(
      () => adapter.updateFeature('PH-1', { status: 'done' }),
      (err) => err.statusCode === 422 && err.details?.validOptions.includes('In Review')
    );

    const sprintOpts = await adapter.searchOptions({ field: 'iteration', query: '5' });
    assert.deepEqual(sprintOpts.map((o) => o.value), ['Sprint 5']);

    const statusOpts = await adapter.searchOptions({ field: 'status', id: 'PH-1' });
    assert.deepEqual(statusOpts.map((o) => o.value), ['In Review']);

    const staticStatus = await adapter.searchOptions({ field: 'status', kind: 'task' });
    assert.ok(staticStatus.some((o) => o.value === 'blocked'));

    const priorityOpts = await adapter.searchOptions({ field: 'priority', query: 'hi' });
    assert.deepEqual(priorityOpts.map((o) => o.value), ['high']);

    const assigneeOpts = await adapter.searchOptions({ field: 'assignee', query: 'al' });
    assert.equal(assigneeOpts[0].value, 'Alice');

    const teamOpts = await adapter.searchOptions({ field: 'team' });
    assert.deepEqual(teamOpts, []);

    await assert.rejects(
      () => adapter.searchOptions({ field: 'invalid' }),
      (err) => err.statusCode === 400
    );

    const pbiFields = await adapter.buildFieldsPayload(
      { feature_id: 'PH-1', story_points: 3, assignee: '', iteration: '' },
      'pbi'
    );
    assert.deepEqual(pbiFields.parent, { key: 'PH-1' });
    assert.equal(pbiFields.assignee, null);

    const taskFields = await adapter.buildFieldsPayload(
      { pbi_id: null, estimate_hours: 4, target_date: '2027-01-01' },
      'task'
    );
    assert.equal(taskFields.parent, null);
    assert.deepEqual(taskFields.timetracking, { originalEstimate: '4h' });
  });

  it('GitLabAdapter serves 422 errors with valid options on unmatched user/milestone and supports searchOptions', async () => {
    const fetchImpl = async (url) => {
      if (url.includes('/api/v4/users?search=Nobody')) {
        return jsonResponse([]);
      }
      if (url.includes('/api/v4/users')) {
        return jsonResponse([{ id: 7, name: 'Dana', username: 'dana' }]);
      }
      if (url.includes('/milestones')) {
        return jsonResponse([{ id: 55, title: 'Sprint 5', state: 'active' }]);
      }
      if (url.includes('/labels')) {
        return jsonResponse([{ name: 'team::Platform' }, { name: 'team::Web' }, { name: 'type::task' }]);
      }
      return jsonResponse({ iid: 1, labels: [] });
    };

    const adapter = new GitLabAdapter({
      config: { baseUrl: 'https://gitlab.example.com', token: 'tok', projectId: 'group/proj' },
      fetchImpl,
    });

    await assert.rejects(
      () => adapter.createTask({ title: 'X', assignee: 'Nobody', priority: 'medium', status: 'todo' }),
      (err) => err.statusCode === 422 && err.details?.field === 'assignee'
    );

    await assert.rejects(
      () => adapter.createTask({ title: 'X', iteration: 'Missing', priority: 'medium', status: 'todo' }),
      (err) => err.statusCode === 422 && err.details?.validOptions.includes('Sprint 5')
    );

    const teamOpts = await adapter.searchOptions({ field: 'team' });
    assert.deepEqual(teamOpts.map((o) => o.value), ['Platform', 'Web']);

    const userOpts = await adapter.searchOptions({ field: 'assignee', query: 'da' });
    assert.deepEqual(userOpts.map((o) => o.value), ['dana']);

    const iterOpts = await adapter.searchOptions({ field: 'iteration', query: '5' });
    assert.deepEqual(iterOpts.map((o) => o.value), ['Sprint 5']);

    const statusOpts = await adapter.searchOptions({ field: 'status', kind: 'pbi' });
    assert.ok(statusOpts.some((o) => o.value === 'review'));

    const priorityOpts = await adapter.searchOptions({ field: 'priority', query: 'crit' });
    assert.deepEqual(priorityOpts.map((o) => o.value), ['critical']);

    await assert.rejects(
      () => adapter.searchOptions({ field: 'invalid' }),
      (err) => err.statusCode === 400
    );
  });

  it('JiraAdapter paginates /search/jql and board sprints, preserves ADF structure, handles standalone Tasks, and supports transition_id + rank', async () => {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ url, method: init.method ?? 'GET', body });

      if (url.includes('/rest/api/3/search/jql')) {
        if (!body?.nextPageToken) {
          return jsonResponse({
            issues: [
              {
                key: 'PH-10',
                fields: {
                  summary: 'Rich Epic',
                  issuetype: { name: 'Epic' },
                  status: { name: 'Backlog', statusCategory: { key: 'new' } },
                  priority: { name: 'Medium' },
                  description: {
                    type: 'doc',
                    version: 1,
                    content: [
                      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Overview' }] },
                      {
                        type: 'bulletList',
                        content: [
                          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item one' }] }] },
                        ],
                      },
                    ],
                  },
                },
              },
            ],
            nextPageToken: 'page-2',
            isLast: false,
          });
        }
        return jsonResponse({
          issues: [
            {
              key: 'PH-11',
              fields: {
                summary: 'Second page task',
                issuetype: { name: 'Bug' },
                status: { name: 'To Do', statusCategory: { key: 'new' } },
                priority: { name: 'High' },
              },
            },
          ],
          isLast: true,
        });
      }

      if (url.includes('/rest/agile/1.0/board/7/sprint?startAt=0')) {
        return jsonResponse({
          values: Array.from({ length: 50 }, (_, i) => ({ id: i + 1, name: `Sprint ${i + 1}`, state: 'closed' })),
          isLast: false,
        });
      }
      if (url.includes('/rest/agile/1.0/board/7/sprint?startAt=50')) {
        return jsonResponse({
          values: [{ id: 51, name: 'Sprint 51', state: 'active' }],
          isLast: true,
        });
      }
      if (url.endsWith('/rest/api/3/issue') && init.method === 'POST') {
        return jsonResponse({ key: 'PH-12' }, 201);
      }
      if (url.endsWith('/rest/api/3/issue/PH-12')) {
        return jsonResponse({
          key: 'PH-12',
          fields: {
            summary: 'Standalone',
            issuetype: { name: 'Task' },
            status: { name: 'To Do', statusCategory: { key: 'new' } },
            priority: { name: 'Medium' },
          },
        });
      }
      if (url.includes('/rest/api/3/issue/PH-12/transitions') && init.method === 'POST') {
        return jsonResponse(null, 204);
      }
      if (url.endsWith('/rest/agile/1.0/issue/rank') && init.method === 'PUT') {
        return jsonResponse(null, 204);
      }
      return jsonResponse({ error: `Unexpected URL: ${url}` }, 500);
    };

    const adapter = new JiraAdapter({
      config: {
        baseUrl: 'https://example.atlassian.net',
        email: 'a@b.com',
        apiToken: 'tok',
        projectKey: 'PH',
        boardId: '7',
        acceptanceCriteriaField: 'customfield_10099',
      },
      fetchImpl,
    });

    const tree = await adapter.getTree();
    assert.equal(tree.features.length, 1);
    assert.match(tree.features[0].description, /## Overview/);
    assert.match(tree.features[0].description, /- Item one/);
    assert.equal(tree.standaloneTasks.length, 1);
    assert.equal(tree.standaloneTasks[0].issue_type, 'Bug');
    assert.equal(tree.standaloneTasks[0].sort_order, 1);

    const sprints = await adapter.fetchBoardSprints();
    assert.equal(sprints.length, 51);

    await adapter.createTask({ title: 'Standalone', pbi_id: null, status: 'todo', priority: 'medium' });
    const createCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/rest/api/3/issue'));
    assert.equal(createCall.body.fields.issuetype.name, 'Task');

    await adapter.updateTask('PH-12', { transition_id: '99', rank_before: 'PH-11' });
    const transCall = calls.find((c) => c.url.includes('/PH-12/transitions'));
    assert.equal(transCall.body.transition.id, '99');
    const rankCall = calls.find((c) => c.url.endsWith('/rest/agile/1.0/issue/rank'));
    assert.deepEqual(rankCall.body, { issues: ['PH-12'], rankBeforeIssue: 'PH-11' });
  });

  it('JiraAdapter caches reads within TTL, invalidates on writes, bypasses on refresh, and retries 429 with Retry-After', async () => {
    let searchCalls = 0;
    let firstAttempt = true;
    const sleeps = [];

    const fetchImpl = async (url, init = {}) => {
      if (url.includes('/rest/api/3/search/jql')) {
        searchCalls += 1;
        if (firstAttempt) {
          firstAttempt = false;
          return new Response(JSON.stringify({ errorMessages: ['Rate limited'] }), {
            status: 429,
            headers: { 'Content-Type': 'application/json', 'Retry-After': '1' },
          });
        }
        return jsonResponse({ issues: [], isLast: true });
      }
      if (url.endsWith('/rest/api/3/issue/PH-1') && init.method === 'DELETE') {
        return jsonResponse(null, 204);
      }
      return jsonResponse({ error: `Unexpected URL: ${url}` }, 500);
    };

    const adapter = new JiraAdapter({
      config: { baseUrl: 'https://example.atlassian.net', email: 'a@b.com', apiToken: 'tok', projectKey: 'PH' },
      fetchImpl,
      cacheTtlMs: 60_000,
      sleepImpl: async (ms) => {
        sleeps.push(ms);
      },
    });

    await adapter.getTree();
    assert.equal(searchCalls, 2);
    assert.deepEqual(sleeps, [1000]);

    // Second read hits cache
    await adapter.getTree();
    assert.equal(searchCalls, 2);

    // Explicit refresh bypasses cache
    await adapter.getTree({ refresh: true });
    assert.equal(searchCalls, 3);

    // Mutation invalidates cache
    await adapter.deleteTask('PH-1');
    await adapter.getTree();
    assert.equal(searchCalls, 4);
  });

  it('JiraAdapter maps labels/components and supports comments and issue links', async () => {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ url, method: init.method ?? 'GET', body });

      if (url.includes('/rest/api/3/issue/PH-1/comment') && (init.method ?? 'GET') === 'GET') {
        return jsonResponse({
          comments: [
            {
              id: 'c1',
              author: { displayName: 'Alice' },
              body: {
                type: 'doc',
                version: 1,
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Looks good!' }] }],
              },
              created: '2026-01-01T00:00:00Z',
            },
          ],
        });
      }
      if (url.includes('/rest/api/3/issue/PH-1/comment') && init.method === 'POST') {
        return jsonResponse(
          { id: 'c2', author: { displayName: 'Bob' }, body: body.body, created: '2026-01-02T00:00:00Z' },
          201
        );
      }
      if (url.includes('/rest/api/3/issue/PH-1?fields=issuelinks')) {
        return jsonResponse({
          fields: {
            issuelinks: [
              {
                id: 'l1',
                type: { name: 'Blocks', outward: 'blocks', inward: 'is blocked by' },
                outwardIssue: { key: 'PH-2', fields: { summary: 'Downstream' } },
              },
            ],
          },
        });
      }
      if (url.endsWith('/rest/api/3/issueLink') && init.method === 'POST') {
        return jsonResponse(null, 201);
      }
      if (url.endsWith('/rest/api/3/issueLink/l1') && init.method === 'DELETE') {
        return jsonResponse(null, 204);
      }
      return jsonResponse({ error: `Unexpected URL: ${url}` }, 500);
    };

    const adapter = new JiraAdapter({
      config: { baseUrl: 'https://example.atlassian.net', email: 'a@b.com', apiToken: 'tok', projectKey: 'PH' },
      fetchImpl,
    });

    const comments = await adapter.listComments('feature', 'PH-1');
    assert.equal(comments.length, 1);
    assert.equal(comments[0].body, 'Looks good!');

    const created = await adapter.addComment('feature', 'PH-1', 'Ship it');
    assert.equal(created.id, 'c2');
    assert.equal(created.body, 'Ship it');

    const links = await adapter.listIssueLinks('feature', 'PH-1');
    assert.equal(links.length, 1);
    assert.equal(links[0].targetKey, 'PH-2');
    assert.equal(links[0].type, 'blocks');

    await adapter.addIssueLink('feature', 'PH-1', { targetKey: 'PH-3', type: 'Relates' });
    const linkPost = calls.find((c) => c.method === 'POST' && c.url.endsWith('/rest/api/3/issueLink'));
    assert.deepEqual(linkPost.body, {
      type: { name: 'Relates' },
      outwardIssue: { key: 'PH-1' },
      inwardIssue: { key: 'PH-3' },
    });

    await adapter.removeIssueLink('feature', 'PH-1', 'l1');
    assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/rest/api/3/issueLink/l1')));
  });
});
