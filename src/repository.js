import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { NotFoundError } from './lib/errors.js';

const emptyDb = () => ({ settings: {}, records: {} });

export async function createRepository({ dataDir }) {
  const dbPath = path.join(dataDir, 'db.json');
  await mkdir(dataDir, { recursive: true });

  let db = await readJson(dbPath);
  const now = createClock();

  async function save() {
    await writeJsonAtomic(dbPath, db);
  }

  return {
    async list(collection) {
      return Object.values(db.records[collection] ?? {});
    },

    async get(collection, id) {
      return db.records[collection]?.[id] ?? null;
    },

    async insert(collection, record) {
      const timestamp = now();
      const saved = {
        ...structuredClone(record),
        id: randomUUID(),
        createdAt: timestamp,
        updatedAt: timestamp
      };

      db.records[collection] ??= {};
      db.records[collection][saved.id] = saved;
      await save();
      return saved;
    },

    async update(collection, id, patch) {
      const existing = db.records[collection]?.[id];
      if (!existing) {
        throw new NotFoundError();
      }

      const changes = typeof patch === 'function' ? patch(structuredClone(existing)) : patch;
      const updated = {
        ...existing,
        ...structuredClone(changes),
        id,
        createdAt: existing.createdAt,
        updatedAt: now()
      };

      db.records[collection][id] = updated;
      await save();
      return updated;
    },

    settings: {
      async get() {
        return structuredClone(db.settings);
      },

      async update(patch) {
        db.settings = { ...db.settings, ...structuredClone(patch) };
        await save();
        return structuredClone(db.settings);
      }
    }
  };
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
