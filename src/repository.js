import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { NotFoundError, ValidationError } from './lib/errors.js';

const unsafeCollectionNames = new Set(['__proto__', 'constructor', 'prototype']);
const emptyDb = () => ({ settings: {}, records: Object.create(null) });

export async function createRepository({ dataDir }) {
  const dbPath = path.join(dataDir, 'db.json');
  await mkdir(dataDir, { recursive: true });

  let db = normalizeDb(await readJson(dbPath));
  const now = createClock();

  async function save() {
    await writeJsonAtomic(dbPath, db);
  }

  return {
    async list(collection) {
      return Object.values(getCollection(db, collection) ?? {}).map(clone);
    },

    async get(collection, id) {
      const records = getCollection(db, collection);
      return Object.hasOwn(records ?? {}, id) ? clone(records[id]) : null;
    },

    async insert(collection, record) {
      const timestamp = now();
      const saved = {
        ...clone(record),
        id: randomUUID(),
        createdAt: timestamp,
        updatedAt: timestamp
      };

      getCollection(db, collection, { create: true })[saved.id] = clone(saved);
      await save();
      return clone(saved);
    },

    async update(collection, id, patch) {
      const records = getCollection(db, collection);
      const existing = Object.hasOwn(records ?? {}, id) ? records[id] : null;
      if (!existing) {
        throw new NotFoundError();
      }

      const changes = typeof patch === 'function' ? patch(clone(existing)) : patch;
      const updated = {
        ...existing,
        ...clone(changes),
        id,
        createdAt: existing.createdAt,
        updatedAt: now()
      };

      records[id] = clone(updated);
      await save();
      return clone(updated);
    },

    settings: {
      async get() {
        return clone(db.settings);
      },

      async update(patch) {
        db.settings = { ...db.settings, ...clone(patch) };
        await save();
        return clone(db.settings);
      }
    }
  };
}

function getCollection(db, collection, { create = false } = {}) {
  assertCollectionName(collection);

  if (!Object.hasOwn(db.records, collection)) {
    if (!create) {
      return undefined;
    }
    db.records[collection] = Object.create(null);
  }

  return db.records[collection];
}

function assertCollectionName(collection) {
  if (typeof collection !== 'string' || !collection || unsafeCollectionNames.has(collection)) {
    throw new ValidationError('Unsafe collection name');
  }
}

function normalizeDb(db) {
  const records = Object.create(null);

  for (const [collection, values] of Object.entries(db.records ?? {})) {
    if (!unsafeCollectionNames.has(collection)) {
      records[collection] = Object.assign(Object.create(null), values);
    }
  }

  return {
    settings: db.settings ?? {},
    records
  };
}

function clone(value) {
  return structuredClone(value);
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return emptyDb();
    }
    throw error;
  }
}

async function writeJsonAtomic(file, value) {
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temporary, file);
}

function createClock() {
  let previous = 0;

  return () => {
    previous = Math.max(Date.now(), previous + 1);
    return new Date(previous).toISOString();
  };
}
