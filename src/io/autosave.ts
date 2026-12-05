/** Crash-safe session recovery in IndexedDB. Failures are swallowed: autosave must never break editing. */
const DB = 'dungeon-studio-pro';
const STORE = 'kv';
const KEY = 'autosave';

export interface AutosaveRecord { text: string; dirty: boolean; fileName: string | null; savedAt: number }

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
