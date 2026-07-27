import { AppError } from '../lib/errors.js';

export async function publishPost(request = {}, config = {}, fetchImpl = globalThis.fetch) {
  const normalized = {
    content: request.content || '',
    platform: request.platform || 'instagram',
    integrationId: request.integrationId || '',
    date: new Date(request.date || Date.now()).toISOString(),
    assetUrls: Array.isArray(request.assetUrls) ? request.assetUrls : []
  };

  if (config.dryRun !== false && (!config.baseUrl || !config.apiKey)) {
    return { provider: 'dry-run', status: 'draft', request: normalized };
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
    uploaded.push(data.url || data.path || data.id || url);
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
