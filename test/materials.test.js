import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createMaterialService } from '../src/materials.js';
import { createRepository } from '../src/repository.js';

async function createService() {
  const root = await mkdtemp(path.join(tmpdir(), 'sailforge-materials-'));
  const repository = await createRepository({ dataDir: path.join(root, 'data') });
  const filesDir = path.join(root, 'files');

  return {
    root,
    filesDir,
    service: createMaterialService({ repository, filesDir })
  };
}

test('addUpload stores file content and metadata safely', async () => {
  const { filesDir, service } = await createService();
  const upload = await service.addUpload({
    name: '../Launch Clip?.mp4',
    contentType: 'video/mp4',
    data: Buffer.from('video bytes'),
    locale: 'en-US',
    tags: ['launch'],
    rights: { status: 'owned', note: 'shot in-house' }
  });

  assert.equal(upload.kind, 'upload');
  assert.equal(upload.title, 'Launch Clip-.mp4');
  assert.equal(upload.locale, 'en-US');
  assert.deepEqual(upload.tags, ['launch']);
  assert.deepEqual(upload.rights, { status: 'owned', note: 'shot in-house' });
  assert.equal(upload.file.originalName, '../Launch Clip?.mp4');
  assert.equal(upload.file.name, 'Launch Clip-.mp4');
  assert.equal(upload.file.contentType, 'video/mp4');
  assert.equal(upload.file.size, 11);
  assert.equal(await readFile(path.join(filesDir, upload.file.name), 'utf8'), 'video bytes');
});

test('addUrl records source URLs with default rights review state', async () => {
  const { service } = await createService();
  const material = await service.addUrl({
    url: 'https://example.com/trend/1',
    title: 'Trend reference',
    locale: 'ja-JP',
    tags: ['trend']
  });

  assert.equal(material.kind, 'url');
  assert.equal(material.title, 'Trend reference');
  assert.equal(material.sourceUrl, 'https://example.com/trend/1');
  assert.equal(material.locale, 'ja-JP');
  assert.deepEqual(material.tags, ['trend']);
  assert.deepEqual(material.rights, { status: 'needs_review', note: '' });
});

test('addUrl rejects non-http URL schemes', async () => {
  const { service } = await createService();

  for (const url of ['javascript:alert(1)', 'data:text/plain,hello', 'file:///tmp/crawler.json']) {
    assert.throws(() => service.addUrl({ url }), /URL must use http or https/);
  }
});

test('addNote stores text notes with default rights review state', async () => {
  const { service } = await createService();
  const material = await service.addNote({
    text: 'Waterproof shell for commute footage.',
    title: 'Product fact',
    tags: 'product'
  });

  assert.equal(material.kind, 'note');
  assert.equal(material.title, 'Product fact');
  assert.equal(material.text, 'Waterproof shell for commute footage.');
  assert.deepEqual(material.tags, ['product']);
  assert.deepEqual(material.rights, { status: 'needs_review', note: '' });
});

test('importMediaCrawler accepts common list and data-list JSON shapes', async () => {
  const { service } = await createService();
  const direct = await service.importMediaCrawler([
    {
      url: 'https://social.example/post/1',
      title: 'Direct post',
      desc: 'First caption',
      nickname: 'creator-a'
    }
  ]);
  const nested = await service.importMediaCrawler({
    data: {
      list: [
        {
          aweme_id: '42',
          share_url: 'https://social.example/post/2',
          desc: 'Nested caption',
          user: { nickname: 'creator-b' },
          tag_list: [{ tag_name: 'outdoor' }]
        }
      ]
    }
  });

  assert.equal(direct.imported, 1);
  assert.equal(nested.imported, 1);
  assert.equal(direct.materials[0].kind, 'mediacrawler');
  assert.equal(direct.materials[0].title, 'Direct post');
  assert.equal(direct.materials[0].sourceUrl, 'https://social.example/post/1');
  assert.equal(direct.materials[0].source.author, 'creator-a');
  assert.equal(nested.materials[0].title, 'Nested caption');
  assert.equal(nested.materials[0].source.externalId, '42');
  assert.deepEqual(nested.materials[0].tags, ['outdoor']);
});

test('importMediaCrawler skips duplicate source URLs already in the library', async () => {
  const { service } = await createService();
  await service.addUrl({ url: 'https://social.example/post/1', title: 'Existing' });

  const result = await service.importMediaCrawler({
    items: [
      { url: 'https://social.example/post/1', title: 'Duplicate' },
      { url: 'https://social.example/post/2', title: 'New' },
      { url: 'https://social.example/post/2', title: 'Repeated in import' }
    ]
  });

  assert.equal(result.imported, 1);
  assert.equal(result.skipped, 2);
  assert.deepEqual(
    result.materials.map((material) => material.sourceUrl),
    ['https://social.example/post/2']
  );
});

test('importMediaCrawler rejects non-http source URL schemes', async () => {
  const { service } = await createService();

  await assert.rejects(
    () => service.importMediaCrawler({
      items: [
        { url: 'https://social.example/post/1', title: 'Valid first' },
        { url: 'javascript:alert(1)', title: 'Invalid second' }
      ]
    }),
    /URL must use http or https/
  );
});

test('upload file names do not overwrite earlier uploads with the same safe name', async () => {
  const { filesDir, service } = await createService();

  const first = await service.addUpload({ name: 'clip.mp4', data: 'first' });
  const second = await service.addUpload({ name: 'clip.mp4', data: 'second' });

  assert.equal(first.file.name, 'clip.mp4');
  assert.equal(second.file.name, 'clip-1.mp4');
  assert.equal(await readFile(path.join(filesDir, first.file.name), 'utf8'), 'first');
  assert.equal(await readFile(path.join(filesDir, second.file.name), 'utf8'), 'second');
});

test('importMediaCrawler accepts JSON text', async () => {
  const { service } = await createService();

  const result = await service.importMediaCrawler(
    JSON.stringify({ list: [{ url: 'https://example.com/from-text' }] })
  );

  assert.equal(result.imported, 1);
  assert.equal(result.materials[0].sourceUrl, 'https://example.com/from-text');
});

test('importMediaCrawler rejects filesystem paths', async () => {
  const { root, service } = await createService();
  const file = path.join(root, 'crawler.json');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ list: [{ url: 'https://example.com/from-file' }] }));

  await assert.rejects(
    () => service.importMediaCrawler(file),
    /MediaCrawler import expects parsed JSON or JSON text/
  );
});
