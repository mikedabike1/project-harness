import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createAppServer } from '../src/server.js';

describe('Project Harness REST API', () => {
  let server;
  let baseUrl;

  before(async () => {
    const app = createAppServer({ dbPath: ':memory:' });
    server = app.server;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  async function req(method, path, body) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, json };
  }

  it('serves health check, source metadata, and static index.html', async () => {
    const health = await req('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.status, 'ok');
    assert.equal(health.json.source, 'local');

    const source = await req('GET', '/api/source');
    assert.equal(source.status, 200);
    assert.equal(source.json.source.type, 'local');
    assert.equal(source.json.source.label, 'Local SQLite');
    assert.deepEqual(source.json.source.capabilities.fields, [
      'title',
      'description',
      'assignee',
      'status',
      'team',
      'iteration',
    ]);

    const page = await fetch(`${baseUrl}/`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Project Harness/);
  });

  it('creates, reads, updates, and filters Features -> PBIs -> Tasks with team/iteration/assignee', async () => {
    // Create feature
    const fRes = await req('POST', '/api/features', {
      title: 'User Authentication',
      description: 'Core login flow',
      status: 'planned',
      priority: 'high',
      assignee: 'Alex',
      team: 'Platform',
      iteration: 'Sprint 1',
      target_date: '2027-03-01',
    });
    assert.equal(fRes.status, 201);
    const featureId = fRes.json.feature.id;
    assert.equal(fRes.json.feature.key, `FEA-${featureId}`);
    assert.equal(fRes.json.feature.assignee, 'Alex');
    assert.equal(fRes.json.feature.team, 'Platform');
    assert.equal(fRes.json.feature.iteration, 'Sprint 1');

    // Create PBI under feature
    const pRes = await req('POST', '/api/pbis', {
      feature_id: featureId,
      title: 'Passwordless login',
      acceptance_criteria: '- Sends one-time link',
      status: 'in_progress',
      priority: 'high',
      assignee: 'Jordan',
      team: 'Identity',
      iteration: 'Sprint 2',
      story_points: 5,
    });
    assert.equal(pRes.status, 201);
    const pbiId = pRes.json.pbi.id;
    assert.equal(pRes.json.pbi.key, `PBI-${pbiId}`);
    assert.equal(pRes.json.pbi.team, 'Identity');
    assert.equal(pRes.json.pbi.iteration, 'Sprint 2');

    // Create task under PBI
    const tRes = await req('POST', '/api/tasks', {
      pbi_id: pbiId,
      title: 'Build email template',
      status: 'todo',
      priority: 'medium',
      assignee: 'Sam',
      team: 'Identity',
      iteration: 'Sprint 2',
      estimate_hours: 2.5,
    });
    assert.equal(tRes.status, 201);
    const taskId = tRes.json.task.id;
    assert.equal(tRes.json.task.key, `TSK-${taskId}`);
    assert.equal(tRes.json.task.team, 'Identity');
    assert.equal(tRes.json.task.iteration, 'Sprint 2');

    // Create standalone task
    const sRes = await req('POST', '/api/tasks', {
      pbi_id: null,
      title: 'Set up local backups',
      priority: 'low',
      iteration: 'Sprint 1',
    });
    assert.equal(sRes.status, 201);
    assert.equal(sRes.json.task.pbi_id, null);

    // Update task status and team
    const patchRes = await req('PATCH', `/api/tasks/${taskId}`, {
      status: 'done',
      team: 'Core',
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json.task.status, 'done');
    assert.equal(patchRes.json.task.team, 'Core');

    // Verify tree metrics and collected iterations/teams
    const tree = await req('GET', '/api/tree');
    assert.equal(tree.status, 200);
    assert.equal(tree.json.features.length, 1);
    assert.equal(tree.json.features[0].metrics.pbiCount, 1);
    assert.equal(tree.json.features[0].metrics.taskCount, 1);
    assert.equal(tree.json.features[0].metrics.taskDoneCount, 1);
    assert.equal(tree.json.features[0].metrics.storyPoints, 5);
    assert.equal(tree.json.standaloneTasks.length, 1);
    assert.deepEqual(tree.json.stats.iterations, ['Sprint 1', 'Sprint 2']);
    assert.deepEqual(tree.json.stats.teams, ['Core', 'Identity', 'Platform']);

    // Filter by search
    const filtered = await req('GET', '/api/tree?search=email');
    assert.equal(filtered.json.features.length, 1);
    assert.equal(filtered.json.features[0].pbis.length, 1);
    assert.equal(filtered.json.features[0].pbis[0].tasks.length, 1);
    assert.equal(filtered.json.standaloneTasks.length, 0);

    // Filter by iteration
    const byIter = await req('GET', '/api/tree?iteration=Sprint%202');
    assert.equal(byIter.json.features.length, 1);
    assert.equal(byIter.json.features[0].pbis.length, 1);
    assert.equal(byIter.json.standaloneTasks.length, 0);

    // Search valid options within local source
    const teamOpts = await req('GET', '/api/options?field=team&q=plat');
    assert.equal(teamOpts.status, 200);
    assert.equal(teamOpts.json.source, 'local');
    assert.deepEqual(
      teamOpts.json.options.map((o) => o.value),
      ['Platform']
    );

    const iterOpts = await req('GET', '/api/options?field=iteration');
    assert.equal(iterOpts.status, 200);
    assert.deepEqual(
      iterOpts.json.options.map((o) => o.value),
      ['Sprint 1', 'Sprint 2']
    );

    const badOpts = await req('GET', '/api/options?field=unknown');
    assert.equal(badOpts.status, 400);
    assert.ok(Array.isArray(badOpts.json.details?.validOptions));

    // Validation error checks
    const badFeature = await req('POST', '/api/features', { title: '' });
    assert.equal(badFeature.status, 400);

    const orphanPbi = await req('POST', '/api/pbis', {
      feature_id: 99999,
      title: 'Missing parent',
    });
    assert.equal(orphanPbi.status, 404);

    // Cascade delete feature -> PBI -> Task
    const delRes = await req('DELETE', `/api/features/${featureId}`);
    assert.equal(delRes.status, 200);

    const afterDel = await req('GET', '/api/tree');
    assert.equal(afterDel.json.features.length, 0);
    assert.equal(afterDel.json.stats.pbis.total, 0);
    assert.equal(afterDel.json.stats.tasks.total, 1);
  });
});
