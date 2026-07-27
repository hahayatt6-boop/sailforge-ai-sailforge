import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { publishPost } from '../src/connectors/postiz.js';
import { renderVideo } from '../src/connectors/render.js';
import { generateText } from '../src/connectors/text.js';
import { synthesizeSpeech } from '../src/connectors/tts.js';

async function tempDir(prefix) {
  return mkdtemp(path.join(tmpdir(), prefix));
}

function response({ ok = true, status = 200, json, bytes = 'artifact' } = {}) {
  return {
    ok,
    status,
    async json() {
      return json;
    },
    async text() {
      return JSON.stringify(json);
    },
    async arrayBuffer() {
      const buffer = Buffer.from(bytes);
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    }
  };
}

function recordingFetch(reply) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({
      url,
      ...options,
      body: options?.body ? JSON.parse(options.body) : undefined
    });
    return typeof reply === 'function' ? reply(calls.length, url, options) : reply;
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

test('generateText returns deterministic draft text without remote config', async () => {
  const draft = await generateText({
    topic: 'rain shell',
    locale: 'en-US',
    productFacts: ['packs small', 'reflective trim']
  });

  assert.deepEqual(draft, {
    provider: 'template',
    locale: 'en-US',
    hook: 'rain shell that fits en-US days',
    script: 'Meet rain shell. packs small. reflective trim.',
    caption: 'rain shell for en-US. packs small.',
    hashtags: ['#rain', '#shell']
  });
});

test('synthesizeSpeech maps Fish Audio request and writes binary audio safely', async () => {
  const outputDir = await tempDir('sailforge-fish-');
  const fetchImpl = recordingFetch(response({ bytes: 'fish mp3' }));

  const audio = await synthesizeSpeech(
    { text: 'Hello', voiceId: 'voice-id', fileName: '../fish?.mp3' },
    { provider: 'fish', apiKey: 'fish-key', outputDir },
    { fetch: fetchImpl }
  );

  assert.equal(fetchImpl.calls[0].url, 'https://api.fish.audio/v1/tts');
  assert.deepEqual(fetchImpl.calls[0].headers, {
    Authorization: 'Bearer fish-key',
    'Content-Type': 'application/json',
    model: 's2.1-pro'
  });
  assert.deepEqual(fetchImpl.calls[0].body, {
    text: 'Hello',
    reference_id: 'voice-id',
    format: 'mp3'
  });
  assert.ok(fetchImpl.calls[0].signal);
  assert.deepEqual(audio, {
    provider: 'fish',
    kind: 'audio',
    contentType: 'audio/mpeg',
    path: path.join(outputDir, 'fish-.mp3'),
    bytes: 8
  });
  assert.equal(await readFile(audio.path, 'utf8'), 'fish mp3');
});

test('synthesizeSpeech maps MiniMax hex audio response', async () => {
  const outputDir = await tempDir('sailforge-minimax-');
  const fetchImpl = recordingFetch(response({
    json: { data: { audio: Buffer.from('mini wav').toString('hex') } }
  }));

  const audio = await synthesizeSpeech(
    { text: 'Hello', voiceId: 'voice-a', fileName: 'mini.wav' },
    { provider: 'minimax', apiKey: 'mini-key', outputDir, model: 'speech-02-hd' },
    { fetch: fetchImpl }
  );

  assert.equal(fetchImpl.calls[0].url, 'https://api.minimaxi.com/v1/t2a_v2');
  assert.deepEqual(fetchImpl.calls[0].headers, {
    Authorization: 'Bearer mini-key',
    'Content-Type': 'application/json'
  });
  assert.deepEqual(fetchImpl.calls[0].body, {
    model: 'speech-02-hd',
    text: 'Hello',
    stream: false,
    output_format: 'hex',
    voice_setting: { voice_id: 'voice-a' },
    audio_setting: { format: 'wav' }
  });
  assert.deepEqual(audio, {
    provider: 'minimax',
    kind: 'audio',
    contentType: 'audio/wav',
    path: path.join(outputDir, 'mini.wav'),
    bytes: 8
  });
  assert.equal(await readFile(audio.path, 'utf8'), 'mini wav');
});

test('synthesizeSpeech maps Xiaomi MiMo base64 audio response', async () => {
  const outputDir = await tempDir('sailforge-xiaomi-');
  const fetchImpl = recordingFetch(response({
    json: {
      choices: [
        { message: { audio: { data: Buffer.from('mimo wav').toString('base64') } } }
      ]
    }
  }));

  const audio = await synthesizeSpeech(
    { text: 'Launch line', prompt: 'warm voice', fileName: 'mimo.wav' },
    { provider: 'xiaomi', apiKey: 'mimo-key', outputDir, auth: 'api-key' },
    { fetch: fetchImpl }
  );

  assert.equal(fetchImpl.calls[0].url, 'https://api.xiaomimimo.com/v1/chat/completions');
  assert.deepEqual(fetchImpl.calls[0].headers, {
    'api-key': 'mimo-key',
    'Content-Type': 'application/json'
  });
  assert.deepEqual(fetchImpl.calls[0].body, {
    model: 'mimo-v2.5-tts',
    messages: [
      { role: 'user', content: 'warm voice' },
      { role: 'assistant', content: 'Launch line' }
    ],
    audio: { format: 'wav', voice: 'mimo_default' }
  });
  assert.deepEqual(audio, {
    provider: 'xiaomi',
    kind: 'audio',
    contentType: 'audio/wav',
    path: path.join(outputDir, 'mimo.wav'),
    bytes: 8
  });
  assert.equal(await readFile(audio.path, 'utf8'), 'mimo wav');
});

test('synthesizeSpeech local provider executes configured binary without shell interpolation', async () => {
  const outputDir = await tempDir('sailforge-local-');
  const calls = [];
  const execFile = async (file, args, options) => {
    calls.push({ file, args, options });
    return { stdout: Buffer.from('local audio') };
  };

  const audio = await synthesizeSpeech(
    { text: 'Hello; rm -rf /', fileName: 'local.wav' },
    {
      provider: 'local',
      outputDir,
      executable: '/usr/bin/say',
      args: ['-o', '{output}', '{text}']
    },
    { execFile }
  );

  assert.deepEqual(calls, [
    {
      file: '/usr/bin/say',
      args: ['-o', path.join(outputDir, 'local.wav'), 'Hello; rm -rf /'],
      options: { timeout: 30000 }
    }
  ]);
  assert.equal(await readFile(audio.path, 'utf8'), 'local audio');
});

test('renderVideo uses FFmpeg when configured and falls back to OpenCut manifest otherwise', async () => {
  const outputDir = await tempDir('sailforge-render-');
  const calls = [];
  const execFile = async (file, args, options) => {
    calls.push({ file, args, options });
    return { stdout: Buffer.alloc(0) };
  };
  const rendered = await renderVideo(
    {
      imagePath: '/tmp/frame.png',
      audioPath: '/tmp/voice.mp3',
      caption: 'Launch',
      fileName: 'video.mp4'
    },
    { outputDir, ffmpegPath: '/usr/bin/ffmpeg' },
    { execFile }
  );

  assert.deepEqual(calls, [
    {
      file: '/usr/bin/ffmpeg',
      args: [
        '-y',
        '-loop',
        '1',
        '-i',
        '/tmp/frame.png',
        '-i',
        '/tmp/voice.mp3',
        '-t',
        '15',
        '-vf',
        'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-shortest',
        path.join(outputDir, 'video.mp4')
      ],
      options: { timeout: 120000 }
    }
  ]);
  assert.deepEqual(rendered, {
    provider: 'ffmpeg',
    kind: 'video',
    format: 'mp4',
    path: path.join(outputDir, 'video.mp4')
  });
  await stat(rendered.path);

  const fallback = await renderVideo(
    { title: 'Launch', clips: [{ path: '/tmp/frame.png' }], fileName: '../handoff.json' },
    { outputDir },
    {}
  );

  assert.equal(fallback.provider, 'opencut');
  assert.equal(fallback.kind, 'manifest');
  assert.equal(fallback.path, path.join(outputDir, 'handoff.json'));
  assert.deepEqual(JSON.parse(await readFile(fallback.path, 'utf8')), {
    version: 1,
    title: 'Launch',
    clips: [{ path: '/tmp/frame.png' }],
    audio: null,
    caption: ''
  });
});

test('publishPost returns deterministic dry-run receipt when Postiz is not configured', async () => {
  const receipt = await publishPost({
    content: 'Hello',
    platform: 'instagram',
    integrationId: 'ig-1',
    date: '2026-07-28T10:00:00.000Z',
    assetUrls: ['https://cdn.example/video.mp4']
  });

  assert.deepEqual(receipt, {
    provider: 'dry-run',
    status: 'draft',
    request: {
      content: 'Hello',
      platform: 'instagram',
      integrationId: 'ig-1',
      date: '2026-07-28T10:00:00.000Z',
      assetUrls: ['https://cdn.example/video.mp4']
    }
  });
});

test('publishPost maps Postiz upload and post creation requests', async () => {
  const fetchImpl = recordingFetch((call) => response({
    json: call === 1 ? { url: 'https://postiz.example/uploaded.mp4' } : { id: 'post-1' }
  }));

  const result = await publishPost(
    {
      content: 'Hello',
      platform: 'instagram',
      integrationId: 'ig-1',
      date: '2026-07-28T10:00:00.000Z',
      assetUrls: ['https://cdn.example/video.mp4'],
      type: 'schedule'
    },
    { baseUrl: 'https://postiz.example/public/v1', apiKey: 'postiz-key' },
    fetchImpl
  );

  assert.equal(fetchImpl.calls[0].url, 'https://postiz.example/public/v1/upload-from-url');
  assert.deepEqual(fetchImpl.calls[0].headers, {
    Authorization: 'postiz-key',
    'Content-Type': 'application/json'
  });
  assert.deepEqual(fetchImpl.calls[0].body, { url: 'https://cdn.example/video.mp4' });
  assert.ok(fetchImpl.calls[0].signal);
  assert.equal(fetchImpl.calls[1].url, 'https://postiz.example/public/v1/posts');
  assert.deepEqual(fetchImpl.calls[1].body, {
    type: 'schedule',
    date: '2026-07-28T10:00:00.000Z',
    shortLink: false,
    tags: [],
    posts: [
      {
        integration: { id: 'ig-1' },
        value: [{ content: 'Hello', image: ['https://postiz.example/uploaded.mp4'] }],
        settings: { __type: 'instagram', post_type: 'post' }
      }
    ]
  });
  assert.deepEqual(result, {
    provider: 'postiz',
    status: 'submitted',
    response: { id: 'post-1' }
  });
});
