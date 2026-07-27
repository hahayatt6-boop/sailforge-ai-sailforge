import { AppError, ValidationError } from '../lib/errors.js';

const STOP_WORDS = new Set(['a', 'an', 'and', 'for', 'of', 'the', 'to', 'with']);

export async function generateText(request = {}, config = {}, fetchImpl = globalThis.fetch) {
  const locale = request.locale || config.locale || 'en-US';
  const topic = String(request.topic || request.title || 'product').trim();
  const productFacts = Array.isArray(request.productFacts) ? request.productFacts : [];

  if (!config.baseUrl || !config.apiKey) {
    const factText = productFacts.join('. ');
    return {
      provider: 'template',
      locale,
      hook: `${topic} that fits ${locale} days`,
      script: `Meet ${topic}.${factText ? ` ${factText}.` : ''}`,
      caption: `${topic} for ${locale}.${productFacts[0] ? ` ${productFacts[0]}.` : ''}`,
      hashtags: hashtagsFor(topic)
    };
  }

  const response = await fetchImpl(config.baseUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: config.model || 'gpt-4o-mini',
      messages: [
        {
          role: 'user',
          content: JSON.stringify({ locale, topic, productFacts })
        }
      ]
    }),
    signal: AbortSignal.timeout(config.timeoutMs || 30000)
  });

  if (!response.ok) {
    throw new AppError('Text provider request failed', { status: response.status, code: 'text_provider_error' });
  }

  const data = await response.json();
  const parsed = JSON.parse(data.choices?.[0]?.message?.content || '{}');
  return {
    provider: config.provider || 'remote',
    locale,
    hook: String(parsed.hook || ''),
    script: String(parsed.script || ''),
    caption: String(parsed.caption || ''),
    hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags : []
  };
}

function hashtagsFor(topic) {
  return topic
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((word) => word && !STOP_WORDS.has(word))
    .slice(0, 3)
    .map((word) => `#${word}`);
}
