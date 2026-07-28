import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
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

test('synthesizeSpeech rejects empty remote audio responses', async () => {
  const outputDir = await tempDir('sailforge-empty-audio-');

  await assert.rejects(
    () => synthesizeSpeech(
      { text: 'Hello', fileName: 'empty.mp3' },
      { provider: 'fish', apiKey: 'fish-key', outputDir },
      { fetch: recordingFetch(response({ bytes: '' })) }
    ),
    /empty audio/
  );
  await assert.rejects(
    () => synthesizeSpeech(
      { text: 'Hello', fileName: 'empty.wav' },
      { provider: 'minimax', apiKey: 'mini-key', outputDir },
      { fetch: recordingFetch(response({ json: { data: {} } })) }
    ),
    /missing audio/
  );
  await assert.rejects(
    () => synthesizeSpeech(
      { text: 'Hello', fileName: 'empty.wav' },
      { provider: 'xiaomi', apiKey: 'mimo-key', outputDir },
      { fetch: recordingFetch(response({ json: { choices: [{ message: { audio: {} } }] } })) }
    ),
    /missing audio/
  );
  await assert.rejects(
    () => synthesizeSpeech(
      { text: 'Hello', fileName: 'bad.wav' },
      { provider: 'minimax', apiKey: 'mini-key', outputDir },
      { fetch: recordingFetch(response({ json: { data: { audio: 'not hex' } } })) }
    ),
    /malformed audio/
  );
  await assert.rejects(
    () => synthesizeSpeech(
      { text: 'Hello', fileName: 'bad.wav' },
      { provider: 'xiaomi', apiKey: 'mimo-key', outputDir },
      { fetch: recordingFetch(response({ json: { choices: [{ message: { audio: { data: 'not base64!' } } }] } })) }
    ),
    /malformed audio/
  );
});

test('synthesizeSpeech returns deterministic dry-run audio when TTS is unconfigured', async () => {
  const audio = await synthesizeSpeech({ text: 'Hello world', locale: 'en-US' });

  assert.deepEqual(audio, {
    provider: 'dry-run',
    kind: 'audio',
    contentType: 'text/plain',
    text: 'Hello world',
    locale: 'en-US',
    bytes: 11
  });
});

test('synthesizeSpeech maps MiniMax hex audio response', async () => {
  const outputDir = await tempDir('sailforge-minimax-');
  const fetchImpl = recordingFetch(response({
    json: { data: { audio: Buffer.from('mini wav').toString('hex') } }
  }));

  const audio = await synthesizeSpeech(
    { text: 'Hello', voiceId: 'voice-a', fileName: 'mini.wav' },
    { provider: 'minimax', apiKey: 'mini-key', outputDir },
    { fetch: fetchImpl }
  );

  assert.equal(fetchImpl.calls[0].url, 'https://api.minimaxi.com/v1/t2a_v2');
  assert.deepEqual(fetchImpl.calls[0].headers, {
    Authorization: 'Bearer mini-key',
    'Content-Type': 'application/json'
  });
  assert.deepEqual(fetchImpl.calls[0].body, {
    model: 'speech-2.8-turbo',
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
    await writeFile(path.join(outputDir, 'local.wav'), 'local artifact');
    return { stdout: Buffer.from('ignored stdout') };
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
  assert.equal(await readFile(audio.path, 'utf8'), 'local artifact');
});

test('synthesizeSpeech local output mode requires a nonzero artifact at configured output path', async () => {
  const outputDir = await tempDir('sailforge-local-empty-');

  await assert.rejects(
    () => synthesizeSpeech(
      { text: 'Hello', fileName: 'local.wav' },
      {
        provider: 'local',
        outputDir,
        executable: '/usr/bin/say',
        args: ['-o', '{output}', '{text}']
      },
      { execFile: async () => ({ stdout: Buffer.from('should not be written') }) }
    ),
    /missing audio artifact/
  );
});

test('synthesizeSpeech local stdout mode writes stdout when no output placeholder is used', async () => {
  const outputDir = await tempDir('sailforge-local-stdout-');
  const audio = await synthesizeSpeech(
    { text: 'Hello', fileName: 'stdout.wav' },
    {
      provider: 'local',
      outputDir,
      executable: '/usr/bin/tts',
      args: ['{text}']
    },
    { execFile: async () => ({ stdout: Buffer.from('stdout audio') }) }
  );

  assert.equal(await readFile(audio.path, 'utf8'), 'stdout audio');
  assert.equal(audio.bytes, 12);
});

test('renderVideo uses FFmpeg when configured and falls back to OpenCut manifest otherwise', async () => {
  const outputDir = await tempDir('sailforge-render-');
  const calls = [];
  const execFile = async (file, args, options) => {
    calls.push({ file, args, options });
    await writeFile(path.join(outputDir, 'video.mp4'), 'mp4');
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

test('renderVideo rejects FFmpeg success when MP4 artifact is missing or empty', async () => {
  const outputDir = await tempDir('sailforge-render-empty-');

  await assert.rejects(
    () => renderVideo(
      { imagePath: '/tmp/frame.png', audioPath: '/tmp/voice.mp3', fileName: 'missing.mp4' },
      { outputDir, ffmpegPath: '/usr/bin/ffmpeg' },
      { execFile: async () => ({ stdout: Buffer.alloc(0) }) }
    ),
    /missing video artifact/
  );

  await assert.rejects(
    () => renderVideo(
      { imagePath: '/tmp/frame.png', audioPath: '/tmp/voice.mp3', fileName: 'empty.mp4' },
      { outputDir, ffmpegPath: '/usr/bin/ffmpeg' },
      {
        execFile: async () => {
          await writeFile(path.join(outputDir, 'empty.mp4'), '');
          return { stdout: Buffer.alloc(0) };
        }
      }
    ),
    /empty video artifact/
  );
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
      assetUrls: ['https://cdn.example/video.mp4'],
      assetPaths: []
    }
  });
});

test('publishPost maps Postiz upload and post creation requests', async () => {
  const fetchImpl = recordingFetch((call) => response({
    json: call === 1 ? { id: 'asset-1', path: '/uploads/video.mp4' } : { id: 'post-1' }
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
    { dryRun: false, baseUrl: 'https://postiz.example/public/v1', apiKey: 'postiz-key' },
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
        value: [{ content: 'Hello', image: [{ id: 'asset-1', path: '/uploads/video.mp4' }] }],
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

test('publishPost uploads local media before creating a Postiz post', async () => {
  const root = await tempDir('sailforge-postiz-file-');
  const localVideo = path.join(root, 'launch.mp4');
  await writeFile(localVideo, 'video bytes');
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return response({ json: calls.length === 1 ? { id: 'asset-file', path: '/uploads/launch.mp4' } : [{ postId: 'post-1' }] });
  };

  await publishPost(
    {
      content: 'Hello',
      platform: 'instagram',
      integrationId: 'ig-1',
      date: '2026-07-28T10:00:00.000Z',
      assetPaths: [localVideo]
    },
    { dryRun: false, baseUrl: 'https://postiz.example/public/v1', apiKey: 'postiz-key' },
    fetchImpl
  );

  assert.equal(calls[0].url, 'https://postiz.example/public/v1/upload');
  assert.equal(calls[0].options.headers.Authorization, 'postiz-key');
  assert.ok(calls[0].options.body instanceof FormData);
  assert.equal(calls[0].options.body.get('file').name, 'launch.mp4');
  assert.deepEqual(JSON.parse(calls[1].options.body).posts[0].value[0].image, [
    { id: 'asset-file', path: '/uploads/launch.mp4' }
  ]);
});

test('publishPost dryRun true never calls network and dryRun false requires config', async () => {
  const fetchImpl = recordingFetch(response({ json: { id: 'unexpected' } }));

  const dryRun = await publishPost(
    { content: 'Hello', date: '2026-07-28T10:00:00.000Z' },
    { dryRun: true, baseUrl: 'https://postiz.example/public/v1', apiKey: 'postiz-key' },
    fetchImpl
  );

  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(dryRun.provider, 'dry-run');

  await assert.rejects(
    () => publishPost({ content: 'Hello' }, { dryRun: false }, fetchImpl),
    /Missing Postiz config/
  );
});
