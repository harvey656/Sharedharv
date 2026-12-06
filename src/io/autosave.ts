import type { SerializedAsset } from '../assets/asset';

/** Crash-safe session recovery in IndexedDB. Failures are swallowed: autosave must never break editing. */
const DB = 'dungeon-studio-pro';
const STORE = 'kv';
const KEY = 'autosave';

export interface AutosaveRecord { text: string; dirty: boolean; fileName: string | null; savedAt: number;  }

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((res, rej) => {
      const r = fn(db.transaction(STORE, mode).objectStore(STORE));
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  } finally { db.close(); }
}

export async function writeAutosave(rec: AutosaveRecord): Promise<void> {
  try { await tx('readwrite', (s) => s.put(rec, KEY)); } catch { /* quota/private mode */ }
}
export async function readAutosave(): Promise<AutosaveRecord | null> {
  try { return ((await tx('readonly', (s) => s.get(KEY))) as AutosaveRecord | undefined) ?? null; } catch { return null; }
}
export async function clearAutosave(): Promise<void> {
  try { await tx('readwrite', (s) => s.delete(KEY)); } catch { /* ignore */ }
}

const LIB = 'lib:';
const LIB_RANGE = (from?: string) => IDBKeyRange.bound(from ?? LIB, LIB + '\uffff', !!from, false);
const FOLDERS_KEY = 'library-folders';
const stored = new Map<string, string>(); // id -> metadata signature of what is already in IndexedDB
const sigOf = (a: SerializedAsset) => { const { src: _src, ...meta } = a; return JSON.stringify(meta); }; // eslint-disable-line @typescript-eslint/no-unused-vars

const run = (db: IDBDatabase, fn: (s: IDBObjectStore) => void) => new Promise<void>((res, rej) => {
  const t = db.transaction(STORE, 'readwrite');
  fn(t.objectStore(STORE));
  t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
});

/**
 * The imported-art library lives in IndexedDB, one record per asset, independent of any project.
 * Only changed assets are written, in small batches, so editing never re-serialises thousands of images.
 */
export async function saveLibrary(list: SerializedAsset[], folders: unknown[]): Promise<void> {
  try {
    const db = await open();
    try {
      const keep = new Set(list.map((a) => a.id));
      const fresh = list.filter((a) => { const sig = sigOf(a); if (stored.get(a.id) === sig) return false; stored.set(a.id, sig); return true; });
      const gone = [...stored.keys()].filter((id) => !keep.has(id));
      for (let i = 0; i < fresh.length; i += 20) {
        const batch = fresh.slice(i, i + 20);
        await run(db, (s) => { for (const a of batch) s.put(a, LIB + a.id); });
      }
      await run(db, (s) => { for (const id of gone) s.delete(LIB + id); s.put(folders, FOLDERS_KEY); });
      gone.forEach((id) => stored.delete(id));
    } finally { db.close(); }
  } catch { /* quota or private mode: the art just will not be there next launch */ }
}

/** Streams the stored library in small batches (never all in memory at once). */
export async function loadLibrary(onBatch: (list: SerializedAsset[]) => Promise<void> | void): Promise<unknown[]> {
  try {
    const db = await open();
    try {
      let last: string | undefined;
      for (;;) {
        const keys = (await new Promise<IDBValidKey[]>((res, rej) => { const r = db.transaction(STORE).objectStore(STORE).getAllKeys(LIB_RANGE(last), 40); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
        if (!keys.length) break;
        const vals = await new Promise<SerializedAsset[]>((res, rej) => { const r = db.transaction(STORE).objectStore(STORE).getAll(IDBKeyRange.bound(keys[0], keys[keys.length - 1]), 40); r.onsuccess = () => res(r.result as SerializedAsset[]); r.onerror = () => rej(r.error); });
        for (const a of vals) stored.set(a.id, sigOf(a));
        await onBatch(vals);
        last = String(keys[keys.length - 1]);
        if (keys.length < 40) break;
      }
      return await new Promise<unknown[]>((res) => { const r = db.transaction(STORE).objectStore(STORE).get(FOLDERS_KEY); r.onsuccess = () => res((r.result as unknown[]) ?? []); r.onerror = () => res([]); });
    } finally { db.close(); }
  } catch { return []; }
}
