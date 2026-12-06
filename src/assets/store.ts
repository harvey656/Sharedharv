import type { SerializedAsset } from './asset';

/**
 * Persistent imported-art library (IndexedDB).
 *   meta  : id -> everything about an asset except its pixels (small, loaded at launch)
 *   blob  : id -> the original image file (read only when the art is drawn, exported or saved)
 *   thumb : id -> small preview data URL (read only for the cards on screen)
 * Thousands of assets therefore cost almost no memory until they are actually used.
 */
export type StoredMeta = Omit<SerializedAsset, 'src'>;

const DB = 'dungeon-studio-pro';
const VERSION = 2;
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((res, rej) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      for (const n of ['kv', 'meta', 'blob', 'thumb']) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n);
    };
    req.onsuccess = () => { req.result.onversionchange = () => { req.result.close(); dbp = null; }; res(req.result); };
    req.onerror = () => rej(req.error);
  });
  return dbp;
}

const done = (t: IDBTransaction) => new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export interface StoredAsset { meta: StoredMeta; blob: Blob; thumb?: string }

/** Writes a batch in one transaction. */
export async function putAssets(list: StoredAsset[]): Promise<void> {
  try {
    const d = await db();
    const t = d.transaction(['meta', 'blob', 'thumb'], 'readwrite');
    for (const a of list) {
      t.objectStore('meta').put(a.meta, a.meta.id);
      t.objectStore('blob').put(a.blob, a.meta.id);
      if (a.thumb) t.objectStore('thumb').put(a.thumb, a.meta.id);
    }
    await done(t);
  } catch { /* quota or private mode: the art just will not be there next launch */ }
}

export async function putMeta(list: StoredMeta[]): Promise<void> {
  try {
    const d = await db(); const t = d.transaction('meta', 'readwrite');
    for (const m of list) t.objectStore('meta').put(m, m.id);
    await done(t);
  } catch { /* ignore */ }
}

export async function deleteAssets(ids: string[]): Promise<void> {
  try {
    const d = await db();
    for (let i = 0; i < ids.length; i += 500) {
      const t = d.transaction(['meta', 'blob', 'thumb'], 'readwrite');
      for (const id of ids.slice(i, i + 500)) for (const s of ['meta', 'blob', 'thumb']) t.objectStore(s).delete(id);
      await done(t);
    }
  } catch { /* ignore */ }
}

export async function getBlob(id: string): Promise<Blob | null> {
  try { return ((await req((await db()).transaction('blob').objectStore('blob').get(id))) as Blob | undefined) ?? null; } catch { return null; }
}

export async function getThumbs(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    const t = (await db()).transaction('thumb'); const s = t.objectStore('thumb');
    await Promise.all(ids.map(async (id) => { const v = (await req(s.get(id))) as string | undefined; if (v) out.set(id, v); }));
  } catch { /* ignore */ }
  return out;
}
export async function putThumb(id: string, thumb: string): Promise<void> {
  try { const t = (await db()).transaction('thumb', 'readwrite'); t.objectStore('thumb').put(thumb, id); await done(t); } catch { /* ignore */ }
}

/** Streams every asset's metadata in chunks. */
export async function loadAllMeta(onBatch: (list: StoredMeta[]) => void | Promise<void>): Promise<void> {
  try {
    const d = await db();
    let last: IDBValidKey | undefined;
    for (;;) {
      const range = last === undefined ? undefined : IDBKeyRange.lowerBound(last, true);
      const batch = (await req(d.transaction('meta').objectStore('meta').getAll(range, 2000))) as StoredMeta[];
      if (!batch.length) break;
      await onBatch(batch);
      last = batch[batch.length - 1].id;
      if (batch.length < 2000) break;
    }
  } catch { /* ignore */ }
}

export async function saveFolders(folders: unknown[]): Promise<void> {
  try { const t = (await db()).transaction('kv', 'readwrite'); t.objectStore('kv').put(folders, 'library-folders'); await done(t); } catch { /* ignore */ }
}
export async function loadFolders(): Promise<unknown[]> {
  try { return ((await req((await db()).transaction('kv').objectStore('kv').get('library-folders'))) as unknown[] | undefined) ?? []; } catch { return []; }
}

/** One-time move of the earlier format (whole data-URL records under "lib:") into the new stores. */
export async function migrateLegacy(): Promise<number> {
  let moved = 0;
  try {
    const d = await db();
    const range = IDBKeyRange.bound('lib:', 'lib:￿');
    for (;;) {
      const keys = (await req(d.transaction('kv').objectStore('kv').getAllKeys(range, 25))) as IDBValidKey[];
      if (!keys.length) break;
      const recs = (await Promise.all(keys.map((k) => req(d.transaction('kv').objectStore('kv').get(k))))) as SerializedAsset[];
      const items: StoredAsset[] = [];
      for (const r of recs) {
        try {
          const { src, ...meta } = r;
          items.push({ meta, blob: await (await fetch(src)).blob() });
        } catch { /* skip an unreadable record */ }
      }
      await putAssets(items);
      const t = d.transaction('kv', 'readwrite');
      for (const k of keys) t.objectStore('kv').delete(k);
      await done(t);
      moved += items.length;
    }
  } catch { /* ignore */ }
  return moved;
}

// ---- generic key/value (autosave of the open map)
export async function kvGet<T>(key: string): Promise<T | null> {
  try { return ((await req((await db()).transaction('kv').objectStore('kv').get(key))) as T | undefined) ?? null; } catch { return null; }
}
export async function kvPut(key: string, value: unknown): Promise<void> {
  try { const t = (await db()).transaction('kv', 'readwrite'); t.objectStore('kv').put(value, key); await done(t); } catch { /* quota/private mode */ }
}
export async function kvDelete(key: string): Promise<void> {
  try { const t = (await db()).transaction('kv', 'readwrite'); t.objectStore('kv').delete(key); await done(t); } catch { /* ignore */ }
}
