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

  it('serves health check and static index.html', async () => {
    const health = await req('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.status, 'ok');

    const page = await fetch(`${baseUrl}/`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Project Harness/);
  });

  it('creates, reads, updates, and filters Features -> PBIs -> Tasks', async () => {
    // Create feature
    const fRes = await req('POST', '/api/features', {
      title: 'User Authentication',
      description: 'Core login flow',
      status: 'planned',
      priority: 'high',
      target_date: '2027-03-01',
    });
    assert.equal(fRes.status, 201);
    const featureId = fRes.json.feature.id;
    assert.equal(fRes.json.feature.key, `FEA-${featureId}`);

    // Create PBI under feature
    const pRes = await req('POST', '/api/pbis', {
      feature_id: featureId,
      title: 'Passwordless login',
      acceptance_criteria: '- Sends one-time link',
      status: 'in_progress',
      priority: 'high',
      story_points: 5,
    });
    assert.equal(pRes.status, 201);
    const pbiId = pRes.json.pbi.id;
    assert.equal(pRes.json.pbi.key, `PBI-${pbiId}`);

    // Create task under PBI
    const tRes = await req('POST', '/api/tasks', {
      pbi_id: pbiId,
      title: 'Build email template',
      status: 'todo',
      priority: 'medium',
      assignee: 'Alex',
      estimate_hours: 2.5,
    });
    assert.equal(tRes.status, 201);
    const taskId = tRes.json.task.id;
    assert.equal(tRes.json.task.key, `TSK-${taskId}`);

    // Create standalone task
    const sRes = await req('POST', '/api/tasks', {
      pbi_id: null,
      title: 'Set up local backups',
      priority: 'low',
    });
    assert.equal(sRes.status, 201);
    assert.equal(sRes.json.task.pbi_id, null);

    // Update task status
    const patchRes = await req('PATCH', `/api/tasks/${taskId}`, { status: 'done' });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json.task.status, 'done');

    // Verify tree metrics
    const tree = await req('GET', '/api/tree');
    assert.equal(tree.status, 200);
    assert.equal(tree.json.features.length, 1);
    assert.equal(tree.json.features[0].metrics.pbiCount, 1);
    assert.equal(tree.json.features[0].metrics.taskCount, 1);
    assert.equal(tree.json.features[0].metrics.taskDoneCount, 1);
    assert.equal(tree.json.features[0].metrics.storyPoints, 5);
    assert.equal(tree.json.standaloneTasks.length, 1);
    assert.equal(tree.json.stats.tasks.done, 1);
    assert.equal(tree.json.stats.tasks.standalone, 1);

    // Filter by search
    const filtered = await req('GET', '/api/tree?search=email');
    assert.equal(filtered.json.features.length, 1);
    assert.equal(filtered.json.features[0].pbis.length, 1);
    assert.equal(filtered.json.features[0].pbis[0].tasks.length, 1);
    assert.equal(filtered.json.standaloneTasks.length, 0);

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
    assert.equal(afterDel.json.stats.tasks.total, 1); // only standalone remains
  });
});
