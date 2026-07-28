import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { AppError, ValidationError } from '../lib/errors.js';

export async function publishPost(request = {}, config = {}, fetchImpl = globalThis.fetch) {
  const normalized = {
    content: request.content || '',
    platform: request.platform || 'instagram',
    integrationId: request.integrationId || '',
    date: new Date(request.date || Date.now()).toISOString(),
    assetUrls: Array.isArray(request.assetUrls) ? request.assetUrls : [],
    assetPaths: Array.isArray(request.assetPaths) ? request.assetPaths : []
  };

  if (config.dryRun !== false) {
    return { provider: 'dry-run', status: 'draft', request: normalized };
  }
  if (!config.baseUrl || !config.apiKey) {
    throw new ValidationError('Missing Postiz config: baseUrl and apiKey are required when dryRun is false');
  }

  const baseUrl = String(config.baseUrl).replace(/\/+$/u, '');
  const headers = {
    Authorization: config.apiKey,
    'Content-Type': 'application/json'
  };
  const uploaded = [];

  for (const url of normalized.assetUrls) {
    const response = await fetchImpl(`${baseUrl}/upload-from-url`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(config.timeoutMs || 30000)
    });
    await assertOk(response, 'Postiz upload failed');
    const data = await response.json();
    uploaded.push(normalizeUpload(data, url));
  }
  for (const filePath of normalized.assetPaths) {
    const file = await readFile(filePath);
    const form = new FormData();
    form.append('file', new Blob([file]), path.basename(filePath));
    const response = await fetchImpl(`${baseUrl}/upload`, {
      method: 'POST',
      headers: { Authorization: config.apiKey },
      body: form,
      signal: AbortSignal.timeout(config.timeoutMs || 30000)
    });
    await assertOk(response, 'Postiz upload failed');
    uploaded.push(normalizeUpload(await response.json(), filePath));
  }

  const response = await fetchImpl(`${baseUrl}/posts`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      type: request.type || 'draft',
      date: normalized.date,
      shortLink: false,
      tags: Array.isArray(request.tags) ? request.tags : [],
      posts: [
        {
          integration: { id: normalized.integrationId },
          value: [{ content: normalized.content, image: uploaded }],
          settings: { __type: normalized.platform, post_type: request.postType || 'post' }
        }
      ]
    }),
    signal: AbortSignal.timeout(config.timeoutMs || 30000)
  });
  await assertOk(response, 'Postiz create post failed');
  return { provider: 'postiz', status: 'submitted', response: await response.json() };
}

async function assertOk(response, message) {
  if (response?.ok) return;
  throw new AppError(message, { status: response?.status || 502, code: 'postiz_error' });
}

function normalizeUpload(data, fallbackUrl) {
  if (data?.id || data?.path) {
    return { id: data.id, path: data.path };
  }
  return data?.url || fallbackUrl;
}
