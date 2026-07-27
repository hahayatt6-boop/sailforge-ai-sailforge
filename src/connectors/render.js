import { execFile as nodeExecFile } from 'node:child_process';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { AppError } from '../lib/errors.js';
import { resolveInside, safeFileName } from '../lib/files.js';

const execFilePromise = promisify(nodeExecFile);

export async function renderVideo(request = {}, config = {}, dependencies = {}) {
  const outputDir = config.outputDir || process.cwd();
  if (config.ffmpegPath && request.imagePath && request.audioPath) {
    const target = safeOutputPath(outputDir, request.fileName || 'video.mp4');
    await mkdir(path.dirname(target), { recursive: true });
    const args = [
      '-y',
      '-loop',
      '1',
      '-i',
      request.imagePath,
      '-i',
      request.audioPath,
      '-t',
      String(request.duration || 15),
      '-vf',
      'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      '-shortest',
      target
    ];
    await (dependencies.execFile || execFilePromise)(config.ffmpegPath, args, { timeout: config.timeoutMs || 120000 });
    await requireNonEmptyFile(target);
    return { provider: 'ffmpeg', kind: 'video', format: 'mp4', path: target };
  }

  const target = safeOutputPath(outputDir, request.fileName || 'opencut-manifest.json');
  const manifest = {
    version: 1,
    title: request.title || '',
    clips: Array.isArray(request.clips) ? request.clips : [],
    audio: request.audioPath || null,
    caption: request.caption || ''
  };
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, JSON.stringify(manifest, null, 2));
  return { provider: 'opencut', kind: 'manifest', format: 'json', path: target };
}

function safeOutputPath(outputDir, fileName) {
  return resolveInside(outputDir, safeFileName(fileName));
}

async function requireNonEmptyFile(file) {
  let fileStat;
  try {
    fileStat = await stat(file);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new AppError('missing video artifact', { status: 502, code: 'render_error', cause: error });
    }
    throw error;
  }
  if (fileStat.size === 0) {
    throw new AppError('empty video artifact', { status: 502, code: 'render_error' });
  }
}
