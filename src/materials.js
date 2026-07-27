import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { ValidationError } from './lib/errors.js';
import { resolveInside, safeFileName } from './lib/files.js';

const collection = 'materials';
const defaultRights = () => ({ status: 'needs_review', note: '' });

export function createMaterialService({ repository, filesDir }) {
  if (!repository || !filesDir) {
    throw new ValidationError('Material service requires repository and filesDir');
  }

  return {
    addNote(input) {
      const note = objectInput(input);
      const text = stringValue(note.text);
      if (!text) {
        throw new ValidationError('Note text is required');
      }

      return repository.insert(collection, baseRecord('note', note, {
        title: stringValue(note.title) || text.slice(0, 80),
        text
      }));
    },

    addUrl(input) {
      const urlInput = objectInput(input);
      const url = normalizeUrl(urlInput.url);

      return repository.insert(collection, baseRecord('url', urlInput, {
        title: stringValue(urlInput.title) || url,
        sourceUrl: url
      }));
    },

    async addUpload(input) {
      const upload = objectInput(input);
      const originalName = stringValue(upload.name);
      if (!originalName) {
        throw new ValidationError('Upload name is required');
      }

      const data = toBuffer(upload.data);
      await mkdir(filesDir, { recursive: true });
      const fileName = await availableFileName(filesDir, safeFileName(originalName));
      const filePath = resolveInside(filesDir, fileName);
      await writeFile(filePath, data, { flag: 'wx' });

      return repository.insert(collection, baseRecord('upload', upload, {
        title: stringValue(upload.title) || safeFileName(originalName),
        file: {
          name: fileName,
          originalName,
          contentType: stringValue(upload.contentType) || 'application/octet-stream',
          size: data.byteLength
        }
      }));
    },

    async importMediaCrawler(input) {
      const payload = await readCrawlerInput(input);
      const seen = new Set(
        (await repository.list(collection))
          .map((material) => material.sourceUrl)
          .filter(Boolean)
      );
      const materials = [];
      let skipped = 0;

      for (const item of crawlerItems(payload)) {
        const sourceUrl = normalizeOptionalUrl(
          item.url ?? item.source_url ?? item.sourceUrl ?? item.share_url ?? item.shareUrl
        );
        if (!sourceUrl || seen.has(sourceUrl)) {
          skipped += 1;
          continue;
        }

        seen.add(sourceUrl);
        materials.push(await repository.insert(collection, crawlerRecord(item, sourceUrl)));
      }

      return { imported: materials.length, skipped, materials };
    }
  };
}

function baseRecord(kind, input, values) {
  return {
    kind,
    title: stringValue(values.title),
    locale: stringValue(input.locale),
    tags: tags(input.tags),
    rights: rights(input.rights),
    ...values
  };
}

function crawlerRecord(item, sourceUrl) {
  const title = stringValue(item.title ?? item.desc ?? item.description ?? item.content) || sourceUrl;

  return baseRecord('mediacrawler', item, {
    title,
    text: stringValue(item.desc ?? item.description ?? item.content),
    sourceUrl,
    tags: tags(item.tags ?? item),
    source: {
      provider: 'mediacrawler',
      externalId: stringValue(item.aweme_id ?? item.id ?? item.note_id ?? item.noteId),
      author: stringValue(item.nickname ?? item.author ?? item.user?.nickname ?? item.user?.name)
    }
  });
}

function crawlerItems(payload) {
  if (Array.isArray(payload)) {
    return payload.filter(isObject);
  }

  if (!isObject(payload)) {
    throw new ValidationError('MediaCrawler JSON must be an object or array');
  }

  for (const value of [
    payload.items,
    payload.list,
    payload.results,
    payload.posts,
    payload.data,
    payload.data?.items,
    payload.data?.list,
    payload.data?.results,
    payload.data?.posts
  ]) {
    if (Array.isArray(value)) {
      return value.filter(isObject);
    }
  }

  throw new ValidationError('MediaCrawler JSON does not contain an item list');
}

async function readCrawlerInput(input) {
  if (typeof input !== 'string') {
    return input;
  }

  const text = input.trimStart();
  if (!text.startsWith('{') && !text.startsWith('[')) {
    throw new ValidationError('MediaCrawler import expects parsed JSON or JSON text');
  }

  return JSON.parse(input);
}

async function availableFileName(filesDir, name) {
  const extension = path.extname(name);
  const base = name.slice(0, name.length - extension.length);

  for (let index = 0; ; index += 1) {
    const candidate = index === 0 ? name : `${base}-${index}${extension}`;
    try {
      await access(resolveInside(filesDir, candidate));
    } catch (error) {
      if (error.code === 'ENOENT') {
        return candidate;
      }
      throw error;
    }
  }
}

function rights(value) {
  if (!isObject(value)) {
    return defaultRights();
  }

  return {
    status: stringValue(value.status) || 'needs_review',
    note: stringValue(value.note)
  };
}

function tags(value) {
  if (Array.isArray(value)) {
    return value.map(stringValue).filter(Boolean);
  }
  if (typeof value === 'string') {
    return [value.trim()].filter(Boolean);
  }
  if (Array.isArray(value?.tag_list)) {
    return value.tag_list.map((tag) => stringValue(tag.tag_name ?? tag.name)).filter(Boolean);
  }
  return [];
}

function normalizeUrl(value) {
  const url = normalizeOptionalUrl(value);
  if (!url) {
    throw new ValidationError('URL is required');
  }
  return url;
}

function normalizeOptionalUrl(value) {
  const text = stringValue(value);
  if (!text) {
    return '';
  }

  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new ValidationError('URL must use http or https');
    }
    return url.href;
  } catch (error) {
    if (error instanceof ValidationError) {
      throw error;
    }
    throw new ValidationError('Invalid URL');
  }
}

function objectInput(value) {
  if (!isObject(value)) {
    throw new ValidationError('Expected object input');
  }
  return value;
}

function isObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value);
}

function stringValue(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function toBuffer(value) {
  if (Buffer.isBuffer(value)) {
    return value;
  }
  if (value instanceof Uint8Array) {
    return Buffer.from(value);
  }
  if (typeof value === 'string') {
    return Buffer.from(value);
  }
  throw new ValidationError('Upload data is required');
}
