import fs from 'node:fs';
import path from 'node:path';
import type { ChatMessage, Poe2Build } from '../src/types/poe2';
import { SEED_BUILDS } from '../src/data/seedBuilds';
import { POE2_PATCH_INFO } from '../src/data/poe2Compendium';

export interface StoreData {
  builds: Poe2Build[];
  chats: Record<string, ChatMessage[]>;
  gameDataMeta: {
    version: string;
    leagueName: string;
    lastCheckedAt: string;
    liveLeagues: string[];
  };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'exileforge-store.json');

// Confine path strictly inside DATA_DIR
if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration');
}

function createInitialStore(): StoreData {
  return {
    builds: structuredClone(SEED_BUILDS),
    chats: {
      'build-vaelith-stormweaver': [
        {
          id: 'seed-msg-1',
          role: 'assistant',
          content:
            '### Vaelith_Tempest Ready for Analysis\n\nI loaded your Level 94 **Stormweaver** setup (Spark + Archmage + Grim Feast, 140/190 Spirit used). Notice two immediate wins for **Waystone T15+ Mapping**: you have **50 unspent Spirit** and **Overcharge Precision** allocated while running *Controlled Destruction*. Ask me about item upgrades, passive tree swaps, or paste an item from PoE 2.',
          providerUsed: 'ExileForge Built-in Theorycraft Engine',
          timestamp: '2026-12-31T19:45:00Z',
        },
      ],
    },
    gameDataMeta: {
      version: POE2_PATCH_INFO.version,
      leagueName: POE2_PATCH_INFO.leagueName,
      lastCheckedAt: new Date().toISOString(),
      liveLeagues: ['Dawn of the Hunt', 'Hardcore Dawn of the Hunt', 'Standard', 'Hardcore'],
    },
  };
}

let cachedStore: StoreData | null = null;

export function readStore(): StoreData {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as StoreData;
      if (parsed && Array.isArray(parsed.builds) && parsed.builds.length > 0) {
        cachedStore = parsed;
        return cachedStore;
      }
    }
  } catch (err) {
    console.warn('Could not read existing store file, initializing defaults:', err);
  }
  cachedStore = createInitialStore();
  writeStore(cachedStore);
  return cachedStore;
}

export function writeStore(data: StoreData): void {
  cachedStore = data;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.warn('Failed to persist store file:', err);
  }
}
