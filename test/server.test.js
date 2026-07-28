import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createApp } from '../src/server.js';

async function createTestServer(options = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'sailforge-server-'));
  const publicDir = path.join(root, 'public');
  await mkdir(publicDir);
  await writeFile(path.join(publicDir, 'index.html'), '<h1>SailForge</h1>');
  const app = await createApp({ dataDir: path.join(root, 'data'), publicDir, ...options });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  };
}

async function request(baseUrl, route, options) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const contentType = response.headers.get('content-type') || '';
  return {
    status: response.status,
    headers: response.headers,
    body: contentType.includes('application/json') ? await response.json() : await response.text()
  };
}

test('HTTP API creates material, runs campaign, enforces approval, and creates a dry-run publication', async (t) => {
  const app = await createTestServer();
  t.after(app.close);

  const health = await request(app.url, '/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.body, { ok: true, service: 'sailforge' });

  const note = await request(app.url, '/api/materials', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'note', text: 'Waterproof launch fact', rights: { status: 'owned' } })
  });
  assert.equal(note.status, 201);

  const campaignResponse = await request(app.url, '/api/campaigns', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Rain shell', locales: ['en-US'], materialIds: [note.body.material.id] })
  });
  assert.equal(campaignResponse.status, 201);
  const id = campaignResponse.body.campaign.id;

  const run = await request(app.url, `/api/campaigns/${id}/run`, { method: 'POST' });
  assert.equal(run.status, 200);
  assert.equal(run.body.campaign.status, 'review');

  const blocked = await request(app.url, `/api/campaigns/${id}/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targets: [{ platform: 'instagram', integrationId: 'ig-1' }] })
  });
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.error.message, /approved/);

  const approval = await request(app.url, `/api/campaigns/${id}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reviewer: 'Ava' })
  });
  assert.equal(approval.body.campaign.status, 'approved');

  const published = await request(app.url, `/api/campaigns/${id}/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targets: [{ platform: 'instagram', integrationId: 'ig-1' }] })
  });
  assert.equal(published.status, 200);
  assert.equal(published.body.campaign.status, 'published');
  assert.equal(published.body.campaign.publications[0].receipt.provider, 'dry-run');
});

test('HTTP API imports MediaCrawler JSON, stores raw uploads, redacts settings, and serves static assets', async (t) => {
  const app = await createTestServer({
    environment: { FISH_AUDIO_API_KEY: 'secret-fish', POSTIZ_API_KEY: 'secret-postiz', POSTIZ_BASE_URL: 'https://postiz.example/public/v1' }
  });
  t.after(app.close);

  const imported = await request(app.url, '/api/import/mediacrawler', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [{ url: 'https://social.example/post/1', desc: 'Trend' }] })
  });
  assert.equal(imported.status, 201);
  assert.equal(imported.body.result.imported, 1);

  const upload = await request(app.url, '/api/materials/upload?name=launch.mp4&locale=en-US', {
    method: 'PUT',
    headers: { 'Content-Type': 'video/mp4' },
    body: Buffer.from('video bytes')
  });
  assert.equal(upload.status, 201);
  assert.equal(upload.body.material.file.name, 'launch.mp4');

  const settings = await request(app.url, '/api/settings');
  assert.equal(settings.status, 200);
  assert.equal(settings.body.providers.fish.configured, true);
  assert.equal(settings.body.providers.postiz.configured, true);
  assert.doesNotMatch(JSON.stringify(settings.body), /secret-fish|secret-postiz/);

  const page = await request(app.url, '/');
  assert.equal(page.status, 200);
  assert.equal(page.body, '<h1>SailForge</h1>');
});

test('HTTP API returns structured validation errors and rejects oversized bodies', async (t) => {
  const app = await createTestServer({ maxBodyBytes: 100 });
  t.after(app.close);

  const invalid = await request(app.url, '/api/materials', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'url', url: 'javascript:alert(1)' })
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'validation_error');

  const large = await request(app.url, '/api/materials/upload?name=large.mp4', {
    method: 'PUT',
    body: Buffer.from('this body is intentionally too large '.repeat(4))
  });
  assert.equal(large.status, 413);
  assert.equal(large.body.error.code, 'payload_too_large');
});
