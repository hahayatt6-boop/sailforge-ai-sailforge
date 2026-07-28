import { createReadStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

import { createCampaignService } from './campaigns.js';
import { generateText } from './connectors/text.js';
import { publishPost } from './connectors/postiz.js';
import { renderVideo } from './connectors/render.js';
import { synthesizeSpeech } from './connectors/tts.js';
import { AppError, NotFoundError, ValidationError } from './lib/errors.js';
import { resolveInside } from './lib/files.js';
import { createMaterialService } from './materials.js';
import { createRepository } from './repository.js';

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

export async function createApp({
  dataDir = path.join(process.cwd(), 'data'),
  publicDir = path.join(process.cwd(), 'public'),
  environment = process.env,
  maxBodyBytes = 10 * 1024 * 1024
} = {}) {
  const filesDir = path.join(dataDir, 'files');
  const generatedDir = path.join(filesDir, 'generated');
  await mkdir(filesDir, { recursive: true });
  const repository = await createRepository({ dataDir });
  const materials = createMaterialService({ repository, filesDir });
  const connectorConfig = configsFrom(environment, generatedDir);
  const campaigns = createCampaignService({
    repository,
    generateText,
    synthesizeSpeech,
    renderVideo,
    publishPost,
    connectorConfig
  });

  return async function app(request, response) {
    try {
      const url = new URL(request.url || '/', 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        await api({ request, response, url, repository, materials, campaigns, connectorConfig, maxBodyBytes });
        return;
      }
      if (url.pathname.startsWith('/files/')) {
        await serveFile(response, filesDir, decodeURIComponent(url.pathname.slice('/files/'.length)));
        return;
      }
      await serveStatic(response, publicDir, url.pathname);
    } catch (error) {
      sendError(response, error);
    }
  };
}

export async function startServer(options = {}) {
  const listener = await createApp(options);
  const server = createServer(listener);
  const port = options.port ?? Number(process.env.PORT || 3000);
  await new Promise((resolve) => server.listen(port, resolve));
  return server;
}

async function api(context) {
  const { request, response, url, repository, materials, campaigns, connectorConfig, maxBodyBytes } = context;
  const { method = 'GET' } = request;
  const segments = url.pathname.split('/').filter(Boolean);

  if (method === 'GET' && url.pathname === '/api/health') {
    return sendJson(response, 200, { ok: true, service: 'sailforge' });
  }
  if (url.pathname === '/api/materials') {
    if (method === 'GET') return sendJson(response, 200, { materials: await repository.list('materials') });
    if (method === 'POST') {
      const body = await readJson(request, maxBodyBytes);
      const material = await addMaterial(materials, body);
      return sendJson(response, 201, { material });
    }
  }
  if (method === 'PUT' && url.pathname === '/api/materials/upload') {
    const name = url.searchParams.get('name') || '';
    const data = await readBody(request, maxBodyBytes);
    const material = await materials.addUpload({
      name,
      data,
      locale: url.searchParams.get('locale') || '',
      title: url.searchParams.get('title') || '',
      contentType: request.headers['content-type'] || ''
    });
    return sendJson(response, 201, { material });
  }
  if (method === 'POST' && url.pathname === '/api/import/mediacrawler') {
    const body = await readJson(request, maxBodyBytes);
    const result = await materials.importMediaCrawler(body);
    return sendJson(response, 201, { result });
  }
  if (url.pathname === '/api/campaigns') {
    if (method === 'GET') return sendJson(response, 200, { campaigns: await repository.list('campaigns') });
    if (method === 'POST') return sendJson(response, 201, { campaign: await campaigns.create(await readJson(request, maxBodyBytes)) });
  }
  if (segments[0] === 'api' && segments[1] === 'campaigns' && segments[2]) {
    const id = segments[2];
    if (method === 'GET' && segments.length === 3) return sendJson(response, 200, { campaign: await campaigns.get(id) });
    if (method === 'POST' && segments[3] === 'run') return sendJson(response, 200, { campaign: await campaigns.run(id) });
    if (method === 'POST' && segments[3] === 'approve') return sendJson(response, 200, { campaign: await campaigns.approve(id, await readJson(request, maxBodyBytes)) });
    if (method === 'POST' && segments[3] === 'publish') return sendJson(response, 200, { campaign: await campaigns.publish(id, await readJson(request, maxBodyBytes)) });
  }
  if (url.pathname === '/api/settings') {
    if (method === 'GET') {
      return sendJson(response, 200, {
        settings: await repository.settings.get(),
        providers: providerStatus(connectorConfig)
      });
    }
    if (method === 'PUT') return sendJson(response, 200, { settings: await repository.settings.update(await readJson(request, maxBodyBytes)) });
  }
  throw new NotFoundError('API route not found');
}

async function addMaterial(materials, body) {
  const kind = body?.kind || 'note';
  if (kind === 'note') return materials.addNote(body);
  if (kind === 'url') return materials.addUrl(body);
  throw new ValidationError('Material kind must be note or url');
}

async function readJson(request, maxBytes) {
  const buffer = await readBody(request, maxBytes);
  if (!buffer.length) return {};
  try {
    return JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new ValidationError('Request body must be valid JSON');
  }
}

async function readBody(request, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) {
      request.resume();
      throw new AppError('Request body is too large', { status: 413, code: 'payload_too_large' });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function serveStatic(response, publicDir, pathname) {
  const requested = pathname === '/' ? 'index.html' : pathname.slice(1);
  return serveFile(response, publicDir, decodeURIComponent(requested));
}

async function serveFile(response, root, name) {
  const target = resolveInside(root, name);
  let info;
  try {
    info = await stat(target);
  } catch (error) {
    if (error.code === 'ENOENT') throw new NotFoundError('File not found');
    throw error;
  }
  if (!info.isFile()) throw new NotFoundError('File not found');
  response.writeHead(200, {
    'Content-Type': MIME_TYPES[path.extname(target).toLowerCase()] || 'application/octet-stream',
    'Content-Length': info.size,
    'X-Content-Type-Options': 'nosniff'
  });
  await new Promise((resolve, reject) => createReadStream(target).on('error', reject).pipe(response).on('finish', resolve));
}

function sendJson(response, status, body) {
  if (response.writableEnded) return;
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(text);
}

function sendError(response, error) {
  if (response.writableEnded || response.destroyed) return;
  const status = error instanceof AppError ? error.status : 500;
  const code = error instanceof AppError ? error.code : 'internal_error';
  const message = error instanceof AppError ? error.message : 'Internal server error';
  sendJson(response, status, { error: { code, message } });
}

function configsFrom(environment, generatedDir) {
  const value = (name) => environment[name] || '';
  return {
    text: { baseUrl: value('TEXT_PROVIDER_BASE_URL'), apiKey: value('TEXT_PROVIDER_API_KEY'), model: value('TEXT_PROVIDER_MODEL') },
    tts: {
      fish: { provider: 'fish', apiKey: value('FISH_AUDIO_API_KEY'), outputDir: generatedDir, voiceId: value('FISH_AUDIO_VOICE_ID'), model: value('FISH_AUDIO_MODEL') || 's2.1-pro', url: value('FISH_AUDIO_URL') },
      minimax: { provider: 'minimax', apiKey: value('MINIMAX_API_KEY'), outputDir: generatedDir, voiceId: value('MINIMAX_VOICE_ID'), model: value('MINIMAX_TTS_MODEL') || 'speech-2.8-turbo', url: value('MINIMAX_TTS_URL') },
      xiaomi: { provider: 'xiaomi', apiKey: value('XIAOMI_MIMO_API_KEY'), outputDir: generatedDir, voiceId: value('XIAOMI_MIMO_VOICE_ID'), model: value('XIAOMI_MIMO_TTS_MODEL') || 'mimo-v2.5-tts', url: value('XIAOMI_MIMO_TTS_URL') },
      local: { provider: 'local', outputDir: generatedDir, executable: value('LOCAL_TTS_EXECUTABLE'), args: splitArgs(value('LOCAL_TTS_ARGS')) }
    },
    render: { outputDir: generatedDir, ffmpegPath: value('FFMPEG_PATH') },
    postiz: { baseUrl: value('POSTIZ_BASE_URL'), apiKey: value('POSTIZ_API_KEY'), dryRun: value('POSTIZ_DRY_RUN') !== 'false' }
  };
}

function providerStatus(config) {
  return {
    fish: { configured: Boolean(config.tts.fish.apiKey) },
    minimax: { configured: Boolean(config.tts.minimax.apiKey) },
    xiaomi: { configured: Boolean(config.tts.xiaomi.apiKey) },
    local: { configured: Boolean(config.tts.local.executable) },
    postiz: { configured: Boolean(config.postiz.baseUrl && config.postiz.apiKey), dryRun: config.postiz.dryRun }
  };
}

function splitArgs(value) {
  return value ? value.split(/\s+/u).filter(Boolean) : [];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startServer().then((server) => {
    const { port } = server.address();
    console.log(`SailForge listening on http://localhost:${port}`);
  }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
