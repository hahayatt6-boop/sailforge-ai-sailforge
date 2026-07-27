import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { safeFileName, resolveInside } from '../src/lib/files.js';
import { createRepository } from '../src/repository.js';

async function tempDataDir() {
  return mkdtemp(path.join(tmpdir(), 'sailforge-repo-'));
}

test('safeFileName strips path traversal and unsafe characters', () => {
  assert.equal(safeFileName('../Summer Drop?.mp4'), 'Summer Drop-.mp4');
  assert.equal(safeFileName('   '), 'file');
});

test('resolveInside rejects names outside the root directory', () => {
  const root = path.join(tmpdir(), 'sailforge-root');

  assert.equal(resolveInside(root, 'clips/demo.mp4'), path.join(root, 'clips/demo.mp4'));
  assert.throws(() => resolveInside(root, '../secrets.env'), /outside data directory/);
  assert.throws(() => resolveInside(root, path.resolve(tmpdir(), 'escape.txt')), /outside data directory/);
});

test('repository inserts, lists, gets, updates, and persists records', async () => {
  const dataDir = await tempDataDir();
  const repository = await createRepository({ dataDir });

  const inserted = await repository.insert('materials', {
    title: 'Launch clip',
    tags: ['launch']
  });

  assert.match(inserted.id, /^[0-9a-f-]{36}$/);
  assert.equal(inserted.title, 'Launch clip');
  assert.equal(inserted.createdAt, inserted.updatedAt);
  assert.deepEqual(await repository.list('materials'), [inserted]);
  assert.deepEqual(await repository.get('materials', inserted.id), inserted);

  const updated = await repository.update('materials', inserted.id, { tags: ['launch', 'reviewed'] });

  assert.equal(updated.id, inserted.id);
  assert.deepEqual(updated.tags, ['launch', 'reviewed']);
  assert.notEqual(updated.updatedAt, inserted.updatedAt);

  const reloaded = await createRepository({ dataDir });
  assert.deepEqual(await reloaded.get('materials', inserted.id), updated);
});

test('repository stores settings separately from records', async () => {
  const dataDir = await tempDataDir();
  const repository = await createRepository({ dataDir });

  assert.deepEqual(await repository.settings.get(), {});

  const settings = await repository.settings.update({
    postizBaseUrl: 'https://postiz.example',
    defaultMarkets: ['en-US', 'ja-JP']
  });

  assert.deepEqual(settings, {
    postizBaseUrl: 'https://postiz.example',
    defaultMarkets: ['en-US', 'ja-JP']
  });

  const saved = JSON.parse(await readFile(path.join(dataDir, 'db.json'), 'utf8'));
  assert.deepEqual(saved.settings, settings);
});

test('repository collection names cannot mutate object prototypes', async () => {
  const dataDir = await tempDataDir();
  const repository = await createRepository({ dataDir });

  await assert.rejects(
    () => repository.insert('__proto__', { title: 'Prototype payload' }),
    /Unsafe collection name/
  );
  await assert.rejects(
    () => repository.insert('constructor', { title: 'Constructor payload' }),
    /Unsafe collection name/
  );

  const inserted = await repository.insert('materials', { title: 'Normal payload' });
  assert.equal(inserted.title, 'Normal payload');
  assert.equal(Object.prototype.title, undefined);
});

test('repository returns detached record copies', async () => {
  const dataDir = await tempDataDir();
  const repository = await createRepository({ dataDir });
  const inserted = await repository.insert('materials', {
    title: 'Launch clip',
    tags: ['launch']
  });

  inserted.title = 'Mutated insert';
  inserted.tags.push('outside');
  assert.equal((await repository.get('materials', inserted.id)).title, 'Launch clip');
  assert.deepEqual((await repository.get('materials', inserted.id)).tags, ['launch']);

  const listed = await repository.list('materials');
  listed[0].title = 'Mutated list';
  assert.equal((await repository.get('materials', inserted.id)).title, 'Launch clip');

  const updated = await repository.update('materials', inserted.id, { tags: ['reviewed'] });
  updated.tags.push('outside');
  assert.deepEqual((await repository.get('materials', inserted.id)).tags, ['reviewed']);
});
