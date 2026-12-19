import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

const DATA_DIR = path.resolve(env.dataDir);

/** Default content for each JSON file (PRD bagian 4). */
const DEFAULTS = {
  config: () => ({
    paymentLink: 'https://whatsapp.com/channel/CONTOH_LINK_SALURAN',
    storeName: env.storeName,
  }),
  lists: () => ({
    netflix: {
      content:
        '*NETFLIX PREMIUM*\n- Sharing 1P1U 1 Bulan : Rp35.000 (Ready)\n- Sharing 1P2U 1 Bulan : Rp25.000 (Ready)\n- Private 1 Bulan : Rp120.000 (Kosong)',
      updatedAt: new Date().toISOString(),
    },
  }),
  orders: () => ({
    lastDate: '',
    dailyCounter: 0,
    orders: [],
  }),
};

/** Per-file serialized queues to avoid race conditions. */
const queues = new Map();

function filePath(name) {
  if (!Object.hasOwn(DEFAULTS, name)) throw new Error(`Unknown store: ${name}`);
  return path.join(DATA_DIR, `${name}.json`);
}

async function atomicWrite(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  await fsp.rename(tmp, file);
}

async function readRaw(name) {
  const file = filePath(name);
  try {
    const text = await fsp.readFile(file, 'utf8');
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    throw new Error('root must be an object');
  } catch (err) {
    if (err.code === 'ENOENT') {
      const data = DEFAULTS[name]();
      await atomicWrite(file, data);
      return data;
    }
    // Corrupt file: back it up and reset to defaults so the bot keeps running.
    const backup = `${file}.corrupt-${Date.now()}`;
    try {
      await fsp.rename(file, backup);
      console.error(`[storage] ${name}.json rusak (${err.message}). Backup: ${backup}. Reset ke default.`);
    } catch {
      /* ignore */
    }
    const data = DEFAULTS[name]();
    await atomicWrite(file, data);
    return data;
  }
}

function enqueue(name, task) {
  const prev = queues.get(name) || Promise.resolve();
  const next = prev.then(task, task);
  queues.set(
    name,
    next.catch(() => {})
  );
  return next;
}

/** Ensure data dir & all JSON files exist (auto-init). */
export async function initStorage() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const name of Object.keys(DEFAULTS)) {
    await enqueue(name, () => readRaw(name));
  }
  return DATA_DIR;
}

/** Read a store (serialized with writes). */
export function read(name) {
  return enqueue(name, () => readRaw(name));
}

/**
 * Atomically read-modify-write a store.
 * @template T
 * @param {string} name
 * @param {(data: any) => T | Promise<T>} mutator mutate `data` in place, return value is passed back
 * @returns {Promise<T>}
 */
export function update(name, mutator) {
  return enqueue(name, async () => {
    const data = await readRaw(name);
    const result = await mutator(data);
    await atomicWrite(filePath(name), data);
    return result;
  });
}

export const dataDir = DATA_DIR;
