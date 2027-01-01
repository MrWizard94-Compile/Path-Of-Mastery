import crypto from 'node:crypto';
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

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');
const DEFAULT_STORE_PATH = path.resolve(DEFAULT_DATA_DIR, 'path-of-mastery-store.json');

if (!DEFAULT_STORE_PATH.startsWith(DEFAULT_DATA_DIR + path.sep)) {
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

/**
 * Atomic, mutex-serialized JSON store placing temp files in the same directory and calling fsync()
 * before atomic rename() to prevent partial writes or concurrent write corruption.
 */
export class AtomicBuildStore {
  private readonly storePath: string;
  private readonly dataDir: string;
  private cached: StoreData | null = null;
  private lockChain: Promise<void> = Promise.resolve();
  public lastQuarantinedPath: string | null = null;

  constructor(storePath = DEFAULT_STORE_PATH) {
    this.storePath = path.resolve(storePath);
    this.dataDir = path.dirname(this.storePath);
  }

  /** Serializes all read-modify-write mutations through an in-process async mutex. */
  async withLock<T>(task: () => T | Promise<T>): Promise<T> {
    const prev = this.lockChain;
    let release!: () => void;
    this.lockChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await task();
    } finally {
      release();
    }
  }

  private quarantineCorruptStore(reason: unknown): void {
    if (!fs.existsSync(this.storePath)) return;
    const quarantinePath = `${this.storePath}.corrupt.${Date.now()}`;
    try {
      fs.renameSync(this.storePath, quarantinePath);
      this.lastQuarantinedPath = quarantinePath;
      console.warn(
        `Quarantined corrupted store file to ${path.basename(quarantinePath)}:`,
        reason instanceof Error ? reason.message : String(reason),
      );
    } catch (renameErr) {
      console.warn('Could not quarantine corrupted store file:', renameErr);
    }
  }

  read(): StoreData {
    if (this.cached) return this.cached;
    if (fs.existsSync(this.storePath)) {
      try {
        const raw = fs.readFileSync(this.storePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<StoreData>;
        if (parsed && Array.isArray(parsed.builds)) {
          this.cached = {
            builds: parsed.builds,
            leagueMeta:
              parsed.leagueMeta && Array.isArray(parsed.leagueMeta.liveLeagues)
                ? parsed.leagueMeta
                : createInitialStore().leagueMeta,
          };
          return this.cached;
        }
        this.quarantineCorruptStore('Store JSON missing builds array');
      } catch (err) {
        this.quarantineCorruptStore(err);
      }
    }
    this.cached = createInitialStore();
    this.writeAtomicSync(this.cached);
    return this.cached;
  }

  writeAtomicSync(data: StoreData): void {
    this.cached = data;
    fs.mkdirSync(this.dataDir, { recursive: true });
    // Temp file strictly in the SAME directory as target so renameSync is atomic on POSIX filesystems
    const tmpName = `.${path.basename(this.storePath)}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const tmpPath = path.join(this.dataDir, tmpName);
    const payload = JSON.stringify(data, null, 2);

    let fd: number | null = null;
    try {
      fd = fs.openSync(tmpPath, 'w', 0o600);
      fs.writeFileSync(fd, payload, 'utf8');
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = null;
      fs.renameSync(tmpPath, this.storePath);
    } catch (err) {
      if (fd !== null) {
        try {
          fs.closeSync(fd);
        } catch {
          // ignore close error
        }
      }
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup error
      }
      throw err;
    }
  }
}

export const defaultStore = new AtomicBuildStore(DEFAULT_STORE_PATH);

export function readStore(): StoreData {
  return defaultStore.read();
}

export function writeStore(data: StoreData): void {
  try {
    defaultStore.writeAtomicSync(data);
  } catch (err) {
    console.warn('Failed to persist store file:', err);
  }
}

export function withStoreLock<T>(task: (store: StoreData) => T | Promise<T>): Promise<T> {
  return defaultStore.withLock(async () => {
    const store = defaultStore.read();
    return await task(store);
  });
}
