import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createCampaignService } from '../src/campaigns.js';
import { createRepository } from '../src/repository.js';

async function createService(overrides = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'sailforge-campaigns-'));
  const repository = await createRepository({ dataDir: path.join(root, 'data') });
  const materials = [
    await repository.insert('materials', {
      kind: 'note',
      title: 'Rain shell facts',
      text: 'Waterproof, packs small.',
      rights: { status: 'owned', note: 'Product brief' }
    })
  ];
  const calls = { text: [], tts: [], render: [], publish: [] };
  const dependencies = {
    repository,
    generateText: async (request) => {
      calls.text.push(request);
      return {
        provider: 'template',
        locale: request.locale,
        hook: `Hook ${request.locale}`,
        script: `Script ${request.locale}`,
        caption: `Caption ${request.locale}`,
        hashtags: ['#rain']
      };
    },
    synthesizeSpeech: async (request) => {
      calls.tts.push(request);
      return { provider: 'dry-run', kind: 'audio', contentType: 'text/plain', text: request.text, bytes: request.text.length };
    },
    renderVideo: async (request) => {
      calls.render.push(request);
      return { provider: 'opencut', kind: 'manifest', format: 'json', path: `/tmp/${request.locale}.json` };
    },
    publishPost: async (request) => {
      calls.publish.push(request);
      return { provider: 'dry-run', status: 'draft', request };
    },
    ...overrides
  };
  return { repository, materials, calls, service: createCampaignService(dependencies) };
}

test('campaign creation begins as a draft with selected materials and locales', async () => {
  const { materials, service } = await createService();
  const campaign = await service.create({
    title: 'Rain shell launch',
    topic: 'rain shell',
    productFacts: ['Waterproof'],
    locales: ['en-US', 'ja-JP'],
    materialIds: [materials[0].id]
  });

  assert.equal(campaign.status, 'draft');
  assert.deepEqual(campaign.locales, ['en-US', 'ja-JP']);
  assert.deepEqual(campaign.materialIds, [materials[0].id]);
  assert.deepEqual(campaign.variants, []);
  assert.deepEqual(campaign.approval, null);
});

test('campaign run creates one localized variant per locale and enters review', async () => {
  const { materials, calls, service } = await createService();
  const campaign = await service.create({
    title: 'Rain shell launch',
    topic: 'rain shell',
    locales: ['en-US', 'ja-JP'],
    materialIds: [materials[0].id]
  });

  const completed = await service.run(campaign.id);

  assert.equal(completed.status, 'review');
  assert.equal(completed.variants.length, 2);
  assert.deepEqual(completed.variants.map((variant) => variant.locale), ['en-US', 'ja-JP']);
  assert.equal(calls.text.length, 2);
  assert.equal(calls.tts.length, 2);
  assert.equal(calls.render.length, 2);
  assert.equal(calls.text[0].materials[0].title, 'Rain shell facts');
  assert.equal(completed.variants[0].caption, 'Caption en-US');
  assert.equal(completed.variants[1].video.path, '/tmp/ja-JP.json');
});

test('campaign run records a retryable failure and can be run again', async () => {
  let attempts = 0;
  const { materials, service } = await createService({
    synthesizeSpeech: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('TTS unavailable');
      return { provider: 'dry-run', kind: 'audio', text: 'ok', bytes: 2 };
    }
  });
  const campaign = await service.create({ title: 'Retry campaign', locales: ['en-US'], materialIds: [materials[0].id] });

  await assert.rejects(() => service.run(campaign.id), /TTS unavailable/);
  const failed = await service.get(campaign.id);
  assert.equal(failed.status, 'failed');
  assert.match(failed.failure.message, /TTS unavailable/);

  const retried = await service.run(campaign.id);
  assert.equal(retried.status, 'review');
  assert.equal(retried.failure, null);
});

test('campaign requires approval before publication and stores publication receipts', async () => {
  const { materials, calls, service } = await createService();
  const campaign = await service.create({ title: 'Publish campaign', locales: ['en-US'], materialIds: [materials[0].id] });
  await service.run(campaign.id);

  await assert.rejects(
    () => service.publish(campaign.id, { targets: [{ platform: 'instagram', integrationId: 'ig-1' }] }),
    /approved/
  );

  const approved = await service.approve(campaign.id, { reviewer: 'Ava', note: 'Ready' });
  assert.equal(approved.status, 'approved');
  assert.equal(approved.approval.reviewer, 'Ava');

  const published = await service.publish(campaign.id, {
    type: 'schedule',
    date: '2026-08-01T10:00:00.000Z',
    targets: [{ platform: 'instagram', integrationId: 'ig-1' }]
  });

  assert.equal(published.status, 'published');
  assert.equal(published.publications.length, 1);
  assert.equal(calls.publish.length, 1);
  assert.equal(calls.publish[0].content, 'Caption en-US #rain');
  assert.equal(calls.publish[0].platform, 'instagram');
  assert.equal(calls.publish[0].integrationId, 'ig-1');
  assert.equal(calls.publish[0].type, 'schedule');
});

test('campaign publication forwards rendered MP4 files as local Postiz upload inputs', async () => {
  const { materials, calls, service } = await createService({
    renderVideo: async () => ({ provider: 'ffmpeg', kind: 'video', format: 'mp4', path: '/tmp/launch.mp4' })
  });
  const campaign = await service.create({ title: 'Video campaign', locales: ['en-US'], materialIds: [materials[0].id] });
  await service.run(campaign.id);
  await service.approve(campaign.id);
  await service.publish(campaign.id, { targets: [{ platform: 'tiktok', integrationId: 'tt-1' }] });

  assert.deepEqual(calls.publish[0].assetUrls, []);
  assert.deepEqual(calls.publish[0].assetPaths, ['/tmp/launch.mp4']);
});

test('campaign chooses the matching configured TTS provider', async () => {
  const configs = [];
  const { materials, service } = await createService({
    connectorConfig: {
      tts: {
        fish: { provider: 'fish', apiKey: 'fish-key', outputDir: '/tmp/audio' },
        minimax: { provider: 'minimax', apiKey: 'mini-key', outputDir: '/tmp/audio' }
      }
    },
    synthesizeSpeech: async (_request, config) => {
      configs.push(config);
      return { provider: config.provider, kind: 'audio', bytes: 1 };
    }
  });
  const campaign = await service.create({
    title: 'Japanese launch',
    locales: ['ja-JP'],
    materialIds: [materials[0].id],
    ttsProvider: 'minimax'
  });

  await service.run(campaign.id);

  assert.deepEqual(configs, [{ provider: 'minimax', apiKey: 'mini-key', outputDir: '/tmp/audio' }]);
});
