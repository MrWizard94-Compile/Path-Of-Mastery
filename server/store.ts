import fs from 'node:fs';
import path from 'node:path';
import type { Poe2Build } from '../src/types/poe2.ts';

export interface LeagueMeta {
  lastCheckedAt: string;
  liveLeagues: string[];
}

export interface StoreData {
  builds: Poe2Build[];
  leagueMeta: LeagueMeta;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'path-of-mastery-store.json');

// Confine path strictly inside DATA_DIR
if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration');
}

function createInitialStore(): StoreData {
  return {
    builds: [],
    leagueMeta: {
      lastCheckedAt: '',
      liveLeagues: [],
    },
  };
}

let cachedStore: StoreData | null = null;

export function readStore(): StoreData {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      if (parsed && Array.isArray(parsed.builds)) {
        cachedStore = {
          builds: parsed.builds,
          leagueMeta:
            parsed.leagueMeta && Array.isArray(parsed.leagueMeta.liveLeagues)
              ? parsed.leagueMeta
              : createInitialStore().leagueMeta,
        };
        return cachedStore;
      }
    }
  } catch (err) {
    console.warn('Could not read existing store file, initializing empty store:', err);
  }
  cachedStore = createInitialStore();
  writeStore(cachedStore);
  return cachedStore;
}

export function writeStore(data: StoreData): void {
  cachedStore = data;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.warn('Failed to persist store file:', err);
  }
}
