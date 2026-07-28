import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { startServer } from '../src/server.js';

async function call(baseUrl, route, body) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}

test('SailForge completes a local material-to-approved-publication flow on an ephemeral port', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'sailforge-e2e-'));
  const server = await startServer({ port: 0, dataDir: path.join(root, 'data'), publicDir: path.resolve('public') });
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const { port } = server.address();
  assert.notEqual(port, 3000);
  const baseUrl = `http://127.0.0.1:${port}`;

  const material = await call(baseUrl, '/api/materials', { kind: 'note', text: 'Lightweight waterproof rain shell', rights: { status: 'owned' } });
  assert.equal(material.status, 201);
  const campaign = await call(baseUrl, '/api/campaigns', { title: 'Rain shell launch', locales: ['en-US', 'ja-JP'], materialIds: [material.body.material.id] });
  assert.equal(campaign.status, 201);
  const id = campaign.body.campaign.id;

  const run = await call(baseUrl, `/api/campaigns/${id}/run`);
  assert.equal(run.body.campaign.status, 'review');
  assert.equal(run.body.campaign.variants.length, 2);
  const approval = await call(baseUrl, `/api/campaigns/${id}/approve`, { reviewer: 'QA' });
  assert.equal(approval.body.campaign.status, 'approved');
  const publication = await call(baseUrl, `/api/campaigns/${id}/publish`, { targets: [{ platform: 'instagram', integrationId: 'ig-demo' }] });
  assert.equal(publication.body.campaign.status, 'published');
  assert.equal(publication.body.campaign.publications[0].receipt.provider, 'dry-run');
});
