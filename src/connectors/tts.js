import { execFile as nodeExecFile } from 'node:child_process';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { AppError, ValidationError } from '../lib/errors.js';
import { resolveInside, safeFileName } from '../lib/files.js';

const execFilePromise = promisify(nodeExecFile);

export async function synthesizeSpeech(request = {}, config = {}, dependencies = {}) {
  if (!config.provider) return dryRunSpeech(request);
  const provider = config.provider || 'local';
  if (provider === 'fish') return synthesizeFish(request, config, dependencies.fetch || globalThis.fetch);
  if (provider === 'minimax') return synthesizeMiniMax(request, config, dependencies.fetch || globalThis.fetch);
  if (provider === 'xiaomi') return synthesizeXiaomi(request, config, dependencies.fetch || globalThis.fetch);
  if (provider === 'local') return synthesizeLocal(request, config, dependencies.execFile || execFilePromise);
  throw new ValidationError(`Unsupported TTS provider: ${provider}`);
}

async function synthesizeFish(request, config, fetchImpl) {
  requireConfig(config, ['apiKey', 'outputDir']);
  const format = config.format || 'mp3';
  const response = await fetchImpl(config.url || 'https://api.fish.audio/v1/tts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
      model: config.model || 's2.1-pro'
    },
    body: JSON.stringify({
      text: request.text || '',
      reference_id: request.voiceId || config.voiceId,
      format
    }),
    signal: AbortSignal.timeout(config.timeoutMs || 30000)
  });
  await assertOk(response, 'Fish Audio request failed');
  const data = Buffer.from(await response.arrayBuffer());
  assertNonEmptyAudio(data, 'Fish Audio returned empty audio');
  return writeAudio({
    provider: 'fish',
    outputDir: config.outputDir,
    fileName: request.fileName || `speech.${format}`,
    contentType: format === 'wav' ? 'audio/wav' : 'audio/mpeg',
    data
  });
}

async function synthesizeMiniMax(request, config, fetchImpl) {
  requireConfig(config, ['apiKey', 'outputDir']);
  const format = config.format || 'wav';
  const response = await fetchImpl(config.url || 'https://api.minimaxi.com/v1/t2a_v2', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: config.model || 'speech-2.8-turbo',
      text: request.text || '',
      stream: false,
      output_format: 'hex',
      voice_setting: { voice_id: request.voiceId || config.voiceId },
      audio_setting: { format }
    }),
    signal: AbortSignal.timeout(config.timeoutMs || 30000)
  });
  await assertOk(response, 'MiniMax request failed');
  const data = await response.json();
  const audioHex = data.data?.audio;
  if (!audioHex) throw new AppError('MiniMax returned missing audio', { status: 502, code: 'provider_error' });
  if (!/^(?:[0-9a-f]{2})+$/iu.test(audioHex)) {
    throw new AppError('MiniMax returned malformed audio', { status: 502, code: 'provider_error' });
  }
  const audio = Buffer.from(audioHex, 'hex');
  assertNonEmptyAudio(audio, 'MiniMax returned empty audio');
  return writeAudio({
    provider: 'minimax',
    outputDir: config.outputDir,
    fileName: request.fileName || `speech.${format}`,
    contentType: format === 'mp3' ? 'audio/mpeg' : 'audio/wav',
    data: audio
  });
}

async function synthesizeXiaomi(request, config, fetchImpl) {
  requireConfig(config, ['apiKey', 'outputDir']);
  const format = config.format || 'wav';
  const authHeader = config.auth === 'api-key'
    ? { 'api-key': config.apiKey }
    : { Authorization: `Bearer ${config.apiKey}` };
  const response = await fetchImpl(config.url || 'https://api.xiaomimimo.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      ...authHeader,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: config.model || 'mimo-v2.5-tts',
      messages: [
        { role: 'user', content: request.prompt || config.prompt || 'voice style' },
        { role: 'assistant', content: request.text || '' }
      ],
      audio: { format, voice: request.voiceId || config.voiceId || 'mimo_default' }
    }),
    signal: AbortSignal.timeout(config.timeoutMs || 30000)
  });
  await assertOk(response, 'Xiaomi MiMo request failed');
  const data = await response.json();
  const audioBase64 = data.choices?.[0]?.message?.audio?.data;
  if (!audioBase64) throw new AppError('Xiaomi MiMo returned missing audio', { status: 502, code: 'provider_error' });
  if (!/^[0-9a-z+/]+={0,2}$/iu.test(audioBase64)) {
    throw new AppError('Xiaomi MiMo returned malformed audio', { status: 502, code: 'provider_error' });
  }
  const audio = Buffer.from(audioBase64, 'base64');
  assertNonEmptyAudio(audio, 'Xiaomi MiMo returned empty audio');
  return writeAudio({
    provider: 'xiaomi',
    outputDir: config.outputDir,
    fileName: request.fileName || `speech.${format}`,
    contentType: format === 'mp3' ? 'audio/mpeg' : 'audio/wav',
    data: audio
  });
}

async function synthesizeLocal(request, config, execFile) {
  requireConfig(config, ['outputDir', 'executable']);
  const target = safeOutputPath(config.outputDir, request.fileName || 'speech.wav');
  const args = (config.args || []).map((arg) => String(arg)
    .replaceAll('{text}', request.text || '')
    .replaceAll('{output}', target));
  const writesOutput = (config.args || []).some((arg) => String(arg).includes('{output}'));
  await mkdir(path.dirname(target), { recursive: true });
  const result = await execFile(config.executable, args, { timeout: config.timeoutMs || 30000 });
  if (writesOutput) {
    const bytes = await requireNonEmptyFile(target, 'missing audio artifact', 'empty audio artifact');
    return {
      provider: 'local',
      kind: 'audio',
      contentType: contentTypeFor(target),
      path: target,
      bytes
    };
  }
  const data = Buffer.isBuffer(result?.stdout) ? result.stdout : Buffer.from(result?.stdout || '');
  assertNonEmptyAudio(data, 'Local TTS returned empty stdout');
  await writeFile(target, data);
  return {
    provider: 'local',
    kind: 'audio',
    contentType: contentTypeFor(target),
    path: target,
    bytes: data.byteLength
  };
}

function dryRunSpeech(request) {
  const text = request.text || '';
  return {
    provider: 'dry-run',
    kind: 'audio',
    contentType: 'text/plain',
    text,
    locale: request.locale || 'und',
    bytes: Buffer.byteLength(text)
  };
}

async function writeAudio({ provider, outputDir, fileName, contentType, data }) {
  const target = safeOutputPath(outputDir, fileName);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, data);
  return {
    provider,
    kind: 'audio',
    contentType,
    path: target,
    bytes: data.byteLength
  };
}

function safeOutputPath(outputDir, fileName) {
  return resolveInside(outputDir, safeFileName(fileName));
}

function contentTypeFor(file) {
  return path.extname(file).toLowerCase() === '.mp3' ? 'audio/mpeg' : 'audio/wav';
}

function requireConfig(config, keys) {
  for (const key of keys) {
    if (!config[key]) throw new ValidationError(`Missing connector config: ${key}`);
  }
}

async function assertOk(response, message) {
  if (response?.ok) return;
  throw new AppError(message, { status: response?.status || 502, code: 'provider_error' });
}

function assertNonEmptyAudio(data, message) {
  if (Buffer.isBuffer(data) && data.byteLength > 0) return;
  throw new AppError(message, { status: 502, code: 'provider_error' });
}

async function requireNonEmptyFile(file, missingMessage, emptyMessage) {
  let fileStat;
  try {
    fileStat = await stat(file);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new AppError(missingMessage, { status: 502, code: 'provider_error', cause: error });
    }
    throw error;
  }
  if (fileStat.size === 0) {
    throw new AppError(emptyMessage, { status: 502, code: 'provider_error' });
  }
  return fileStat.size;
}
