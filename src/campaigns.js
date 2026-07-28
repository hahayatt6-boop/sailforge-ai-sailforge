import { AppError, NotFoundError, ValidationError } from './lib/errors.js';

const collection = 'campaigns';

export function createCampaignService({
  repository,
  generateText,
  synthesizeSpeech,
  renderVideo,
  publishPost,
  connectorConfig = {}
} = {}) {
  if (!repository || !generateText || !synthesizeSpeech || !renderVideo || !publishPost) {
    throw new ValidationError('Campaign service requires repository and connector functions');
  }

  return {
    async create(input) {
      const value = objectInput(input);
      const locales = uniqueStrings(value.locales, ['en-US']);
      const materialIds = uniqueStrings(value.materialIds, []);
      return repository.insert(collection, {
        title: requiredString(value.title, 'Campaign title is required'),
        topic: stringValue(value.topic) || stringValue(value.title),
        productFacts: strings(value.productFacts),
        locales,
        materialIds,
        ttsProvider: stringValue(value.ttsProvider),
        status: 'draft',
        variants: [],
        failure: null,
        approval: null,
        publications: []
      });
    },

    async get(id) {
      return campaignFor(repository, id);
    },

    async run(id) {
      const campaign = await campaignFor(repository, id);
      if (!['draft', 'failed', 'review'].includes(campaign.status)) {
        throw new ValidationError(`Campaign cannot run from ${campaign.status}`);
      }

      await repository.update(collection, id, { status: 'processing', failure: null });
      try {
        const materials = await selectedMaterials(repository, campaign.materialIds);
        const variants = [];
        for (const locale of campaign.locales) {
          const draft = await generateText({
            locale,
            topic: campaign.topic,
            title: campaign.title,
            productFacts: campaign.productFacts,
            materials
          }, connectorConfig.text || {});
          const speech = await synthesizeSpeech({
            text: draft.script,
            locale,
            fileName: `${safeSlug(campaign.title)}-${locale}.mp3`
          }, ttsConfig(campaign, connectorConfig));
          const video = await renderVideo({
            locale,
            title: campaign.title,
            caption: draft.caption,
            audioPath: speech.path,
            clips: materials.map(toClip),
            fileName: `${safeSlug(campaign.title)}-${locale}.json`
          }, connectorConfig.render || {});
          variants.push({
            locale,
            hook: draft.hook,
            script: draft.script,
            caption: draft.caption,
            hashtags: strings(draft.hashtags),
            speech,
            video
          });
        }
        return repository.update(collection, id, {
          status: 'review',
          variants,
          failure: null,
          approval: null,
          publications: []
        });
      } catch (error) {
        await repository.update(collection, id, {
          status: 'failed',
          failure: { message: safeErrorMessage(error), at: new Date().toISOString() }
        });
        throw error;
      }
    },

    async approve(id, input = {}) {
      const campaign = await campaignFor(repository, id);
      if (campaign.status !== 'review') {
        throw new ValidationError('Campaign must be in review before approval');
      }
      const value = objectInput(input);
      return repository.update(collection, id, {
        status: 'approved',
        approval: {
          reviewer: stringValue(value.reviewer) || 'Workspace reviewer',
          note: stringValue(value.note),
          at: new Date().toISOString()
        }
      });
    },

    async publish(id, input = {}) {
      const campaign = await campaignFor(repository, id);
      if (campaign.status !== 'approved') {
        throw new ValidationError('Campaign must be approved before publication');
      }
      const value = objectInput(input);
      const targets = Array.isArray(value.targets) ? value.targets : [];
      if (!targets.length) {
        throw new ValidationError('At least one publication target is required');
      }
      const publications = [];
      for (const target of targets) {
        const targetValue = objectInput(target);
        const variant = pickVariant(campaign.variants, targetValue.locale);
        const assetPaths = variant.video?.format === 'mp4' && variant.video.path ? [variant.video.path] : [];
        const request = {
          content: [variant.caption, ...variant.hashtags].filter(Boolean).join(' '),
          platform: requiredString(targetValue.platform, 'Publication platform is required'),
          integrationId: stringValue(targetValue.integrationId),
          date: value.date || new Date().toISOString(),
          type: stringValue(value.type) || 'draft',
          assetUrls: [],
          assetPaths
        };
        const receipt = await publishPost(request, connectorConfig.postiz || {});
        publications.push({
          ...request,
          locale: variant.locale,
          receipt,
          at: new Date().toISOString()
        });
      }
      return repository.update(collection, id, { status: 'published', publications });
    }
  };
}

async function campaignFor(repository, id) {
  const campaign = await repository.get(collection, id);
  if (!campaign) throw new NotFoundError('Campaign not found');
  return campaign;
}

async function selectedMaterials(repository, ids) {
  const materials = [];
  for (const id of ids) {
    const material = await repository.get('materials', id);
    if (!material) throw new ValidationError(`Selected material not found: ${id}`);
    materials.push(material);
  }
  return materials;
}

function ttsConfig(campaign, config) {
  const requested = campaign.ttsProvider;
  if (!requested) return config.tts || {};
  const providerConfig = config.tts?.[requested] || config.tts || {};
  return { ...providerConfig, provider: requested };
}

function toClip(material) {
  return {
    title: material.title,
    path: material.file?.name || material.sourceUrl || null,
    sourceUrl: material.sourceUrl || null,
    kind: material.kind
  };
}

function pickVariant(variants, locale) {
  const requested = stringValue(locale);
  const variant = variants.find((item) => item.locale === requested) || variants[0];
  if (!variant) throw new AppError('Campaign has no generated variants', { status: 409, code: 'campaign_state_error' });
  return variant;
}

function objectInput(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('Expected object input');
  }
  return value;
}

function requiredString(value, message) {
  const result = stringValue(value);
  if (!result) throw new ValidationError(message);
  return result;
}

function stringValue(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function strings(value) {
  return Array.isArray(value) ? value.map(stringValue).filter(Boolean) : [];
}

function uniqueStrings(value, fallback) {
  const result = [...new Set(strings(value))];
  return result.length ? result : fallback;
}

function safeSlug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '') || 'campaign';
}

function safeErrorMessage(error) {
  return error instanceof Error ? error.message.slice(0, 500) : 'Campaign processing failed';
}
