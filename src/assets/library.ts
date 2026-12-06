import { diag } from '../core/diag';
import { perf } from '../core/perf';
import type { AssetCategory, EmitterEl, FxRecipe, Material } from '../core/types';
import { CUSTOM_FX, recipeOf } from '../core/fx';
import { FX_PRESETS } from '../core/fx-presets';
const FX_KEY = 'fxdefaults';
import type { AssetLookup, AssetMeta } from '../core/elements';
import { uid } from '../core/ids';
import type { Asset, SerializedAsset } from './asset';
import { writeZip } from '../core/zip';
import { buildDefaultAssets } from './builtin';
import { detectCategory, makeThumb, mimeFor, prettify, readAsDataURL, traceFrom, type ImportEntry } from './importing';
import * as store from './store';
import type { StoredMeta } from './store';

const META_KEYS = ['name', 'w', 'h', 'defaultHeight', 'blocksLight', 'shadowShape', 'contour', 'isDoor', 'tileSize', 'color', 'radius', 'lightSize', 'fx', 'material'] as const;
function applyMeta(asset: Asset, meta: Record<string, unknown>): void {
  for (const k of META_KEYS) if (meta[k] !== undefined && meta[k] !== null) (asset as unknown as Record<string, unknown>)[k] = meta[k];
}

const MAX_IMAGES = 500;   // decoded full-size images kept in memory
const MAX_THUMBS = 4000;  // preview strings kept in memory

/** A decoded picture we can draw from, plus its size. Done off the main thread where the browser allows. */
interface Decoded { src: CanvasImageSource; w: number; h: number; close(): void }
async function decode(blob: Blob): Promise<Decoded> {
  try {
    const bmp = await createImageBitmap(blob);
    return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
  } catch { // SVG and a few odd formats: go through an <img>
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('Could not decode image')); img.src = url; });
      return { src: img, w: img.naturalWidth || 140, h: img.naturalHeight || 140, close: () => undefined };
    } finally { URL.revokeObjectURL(url); }
  }
}

interface Part { name: string; blob: Blob; dec: Decoded; sliced: boolean }

/** One image per file, or several when the file is a sprite sheet (atlas rectangles or a cols×rows grid). */
async function sliceSources(file: File, hint: ImportEntry['hint'], opts: ImportOptions): Promise<Part[]> {
  const blob = file.type.startsWith('image/') ? file : new Blob([file], { type: mimeFor(file.name) }); // files from archives carry no MIME type
  const dec = await decode(blob);
  const { w: nw, h: nh } = dec;
  let rects: { name: string; x: number; y: number; w: number; h: number }[] | null = hint?.atlas ?? null;
  const grid = opts.slice && opts.slice.cols * opts.slice.rows > 1 ? opts.slice : null;
  if (!rects && grid) {
    const cw = Math.floor(nw / grid.cols), ch = Math.floor(nh / grid.rows);
    rects = [];
    for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) rects.push({ name: `${r * grid.cols + c + 1}`, x: c * cw, y: r * ch, w: cw, h: ch });
  }
  if (!rects) return [{ name: '', blob, dec, sliced: false }];
  const base = file.name.replace(/\.[^/.]+$/, '');
  const out: Part[] = [];
  for (const r of rects) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(r.w)); c.height = Math.max(1, Math.round(r.h));
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(dec.src, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    if (!grid || hint?.atlas) { /* atlas frames are always kept */ } else if (!g.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 8)) continue; // empty grid cell
    const cell = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
    if (!cell) continue;
    out.push({ name: hint?.atlas ? prettify(r.name) : `${prettify(base)} ${r.name}`, blob: cell, dec: { src: c, w: c.width, h: c.height, close: () => undefined }, sliced: true });
  }
  dec.close();
  if (!out.length) throw new Error('sheet has no visible cells');
  return out;
}

export interface ImportOptions {
  slice?: { cols: number; rows: number };
  category: AssetCategory;
  folder: string;          // override of the target folder ('' = derive from paths)
  autoDetect: boolean;     // sniff category from folder names
  force?: boolean;         // the caller chose the category: never override it from folder or pack hints
  blocksLight: boolean;
  tileSquares: number;     // tiles/walls: squares covered by one texture repeat
  gridSize: number;
  name?: string;           // single-file rename
  onProgress?: (done: number, total: number) => void;
}

/** Placeholder returned while an imported image is still being read from storage. */
const PLACEHOLDER = (() => { const c = document.createElement('canvas'); c.width = c.height = 1; return c; })();

/** Registry of built-in and imported assets. Also the AssetLookup the core engine reads. */
export class AssetLibrary implements AssetLookup {
  private byId = new Map<string, Asset>();
  private patterns = new Map<string, CanvasPattern>();
  private scratch: CanvasRenderingContext2D | null = null;
  /** Folders created by the user before anything was imported into them. */
  emptyFolders: { category: AssetCategory; path: string }[] = [];
  /** Bumped when anything a cache might depend on changes (art finished loading, assets added/removed). */
  version = 0;
  /** Bumped only when the set of assets or their details change. */
  revision = 0;
  private listeners = new Set<() => void>();
  private thumbListeners = new Set<() => void>();
  private lists = new Map<AssetCategory, { rev: number; list: Asset[] }>();

  // Full-size art is loaded on demand and kept in a small LRU; previews likewise.
  private imgs = new Map<string, HTMLImageElement | HTMLCanvasElement>();
  private imgPixels = 0;
  private revs = new Map<string, number>();
  stats(): LibraryStats {
    return { assets: this.byId.size, custom: this.custom().length, images: this.imgs.size, imagePixels: this.imgPixels, patterns: this.patterns.size, queued: this.queue.length, loading: this.loading.size, thumbs: this.thumbs.size };
  }
  /** Changes only when this asset's own art or settings change (cheap cache key for painted terrain). */
  artRev(id: string): number { return this.revs.get(id) ?? 0; }
  private bump(id: string) { this.revs.set(id, (this.revs.get(id) ?? 0) + 1); }
  private loading = new Set<string>();
  private failed = new Set<string>();
  private queue: string[] = [];
  private active = 0;
  private waiters = new Map<string, (() => void)[]>();
  private fresh = new Map<string, Blob>();           // imported but not yet written to storage
  private thumbs = new Map<string, string>();
  private thumbWanted = new Set<string>();
  private thumbTimer = 0;
  private readyTimer = 0;

  constructor() {
    for (const a of buildDefaultAssets()) this.byId.set(a.id, a);
  }

  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  /** Fires when previews arrive (cheap; does not invalidate the map canvas). */
  onThumbs(fn: () => void): () => void { this.thumbListeners.add(fn); return () => this.thumbListeners.delete(fn); }
  private notify() { this.listeners.forEach((l) => l()); }
  private changed() { this.version++; this.revision++; this.lists.clear(); this.notify(); }

  get(id: string): Asset | undefined { return this.byId.get(id); }
  meta(id: string): AssetMeta | undefined { return this.byId.get(id); }
  all(): Asset[] { return [...this.byId.values()]; }
  list(category: AssetCategory): Asset[] {
    const hit = this.lists.get(category);
    if (hit && hit.rev === this.revision) return hit.list;
    const list = [...this.byId.values()].filter((a) => a.category === category);
    this.lists.set(category, { rev: this.revision, list });
    return list;
  }
  custom(): Asset[] { return this.all().filter((a) => !a.builtin); }

  private makeCustom(meta: StoredMeta): Asset {
    const a = { ...meta, builtin: false, thumbUrl: '', image: PLACEHOLDER } as Asset;
    Object.defineProperty(a, 'image', { get: () => this.imageNow(a), enumerable: false, configurable: true });
    return a;
  }

  // ---- full-size art, on demand
  private imageNow(a: Asset): HTMLImageElement | HTMLCanvasElement {
    const hit = this.imgs.get(a.id);
    if (hit) { this.imgs.delete(a.id); this.imgs.set(a.id, hit); return hit; }
    this.request(a.id);
    return PLACEHOLDER;
  }
  private request(id: string) {
    if (this.loading.has(id) || this.failed.has(id)) return;
    this.loading.add(id); this.queue.push(id); this.pump();
  }
  private pump() {
    while (this.active < 8 && this.queue.length) {
      const id = this.queue.shift()!;
      this.active++;
      void this.loadOne(id).finally(() => { this.active--; this.loading.delete(id); this.waiters.get(id)?.forEach((f) => f()); this.waiters.delete(id); this.pump(); });
    }
  }
  private async loadOne(id: string) {
    const t0 = diag.on ? performance.now() : 0;
    try {
      const blob = await this.blobOf(id);
      if (!blob) { this.failed.add(id); return; }
      const url = URL.createObjectURL(blob);
      const img = new Image();
      try {
        await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('decode')); img.src = url; });
      } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
      const fitted = this.fit(id, img);
      this.keep(id, fitted);
      this.bump(id);
      if (diag.on) diag.add('asset', `loaded ${this.byId.get(id)?.name ?? id} ${img.naturalWidth}×${img.naturalHeight}${fitted.width === img.naturalWidth ? '' : ` → ${fitted.width}×${fitted.height}`} · cache ${this.imgs.size} images, ${(this.imgPixels / 1e6).toFixed(1)} Mpx`, performance.now() - t0);
      this.imageReady();
    } catch { this.failed.add(id); }
  }
  /** Oversized art (4K textures are common) is shrunk to what the map can show, so it draws fast and uses little memory. */
  private fit(id: string, img: HTMLImageElement): HTMLImageElement | HTMLCanvasElement {
    const a = this.byId.get(id);
    const nw = img.naturalWidth, nh = img.naturalHeight;
    if (!a || !nw || !nh) return img;
    const tiled = a.category === 'tiles' || a.category === 'walls';
    const limit = tiled ? Math.min(1024, Math.max(256, (a.tileSize ?? 140) * 3)) : Math.min(2048, Math.max(256, Math.max(a.w ?? 0, a.h ?? 0) * 4));
    const k = limit / Math.max(nw, nh);
    // Always hand out a canvas: browsers re-decode <img> sources on every transformed pattern fill, canvases stay resident as textures.
    const kk = k >= 0.75 ? 1 : k;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(nw * kk)); c.height = Math.max(1, Math.round(nh * kk));
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }
  private keep(id: string, img: HTMLImageElement | HTMLCanvasElement) {
    const px = (i: HTMLImageElement | HTMLCanvasElement) => ((i as HTMLImageElement).naturalWidth || i.width) * ((i as HTMLImageElement).naturalHeight || i.height);
    const old = this.imgs.get(id);
    if (old) this.imgPixels -= px(old);
    this.imgs.set(id, img); this.imgPixels += px(img);
    while ((this.imgs.size > MAX_IMAGES || this.imgPixels > perf.caps.imagePixels) && this.imgs.size > 1) {
      const k = this.imgs.keys().next().value as string;
      this.imgPixels -= px(this.imgs.get(k)!); this.imgs.delete(k); this.patterns.delete(k);
    }
  }
  /** A background-loaded image finished: repaint anything that was waiting for it. */
  private imageReady() {
    clearTimeout(this.readyTimer);
    this.readyTimer = window.setTimeout(() => { this.patterns.clear(); this.version++; this.notify(); }, 80);
  }
  /** Resolves with the decoded image (loading it if needed). */
  async ensureImage(a: Asset): Promise<HTMLImageElement | HTMLCanvasElement> {
    if (a.builtin) return a.image;
    const hit = this.imgs.get(a.id);
    if (hit) return hit;
    this.failed.delete(a.id);
    await new Promise<void>((res) => { (this.waiters.get(a.id) ?? this.waiters.set(a.id, []).get(a.id)!).push(res); this.request(a.id); });
    return this.imgs.get(a.id) ?? PLACEHOLDER;
  }
  /** Loads everything a map uses (before exporting or printing, which draw synchronously). */
  async preloadFor(docJson: string): Promise<void> {
    const ids = new Set(docJson.match(/custom_[0-9a-z]+/g) ?? []);
    await Promise.all([...ids].map((id) => this.byId.get(id)).filter((a): a is Asset => !!a && !a.builtin).map((a) => this.ensureImage(a)));
  }
  /** Ids of imported art mentioned in a map. */
  usedIds(docJson: string): Set<string> {
    return new Set((docJson.match(/custom_[0-9a-z]+/g) ?? []).filter((id) => this.byId.has(id)));
  }
  async blobOf(id: string): Promise<Blob | null> { return this.fresh.get(id) ?? (await store.getBlob(id)); }

  // ---- previews
  /** Cached preview, or '' while it is being fetched (listen with onThumbs). */
  thumb(a: Asset): string {
    if (a.builtin) return a.thumbUrl;
    const hit = this.thumbs.get(a.id);
    if (hit) return hit;
    if (!this.thumbWanted.has(a.id)) { this.thumbWanted.add(a.id); if (!this.thumbTimer) this.thumbTimer = window.setTimeout(() => void this.fetchThumbs(), 30); }
    return '';
  }
  private async fetchThumbs() {
    this.thumbTimer = 0;
    const ids = [...this.thumbWanted]; this.thumbWanted.clear();
    const got = await store.getThumbs(ids);
    for (const [id, t] of got) this.thumbs.set(id, t);
    const missing = ids.filter((id) => !got.has(id) && this.byId.has(id));
    this.trimThumbs();
    this.thumbListeners.forEach((l) => l());
    // Not stored yet (older imports): build from the image, a few at a time.
    let i = 0;
    const work = async () => {
      for (;;) {
        const id = missing[i++];
        if (!id) return;
        try {
          const blob = await this.blobOf(id);
          if (!blob) continue;
          const d = await decode(blob);
          const t = makeThumb(d.src as CanvasImageSource & { width: number; height: number }, 112, d.w, d.h);
          d.close();
          this.thumbs.set(id, t); void store.putThumb(id, t);
          this.thumbListeners.forEach((l) => l());
        } catch { /* leave blank */ }
      }
    };
    await Promise.all([work(), work(), work()]);
    this.trimThumbs();
  }
  private trimThumbs() { while (this.thumbs.size > MAX_THUMBS) this.thumbs.delete(this.thumbs.keys().next().value as string); }

  /** Repeating pattern for tiles/walls, scaled so one repeat covers `tileSize` world px. */
  pattern(id: string | undefined): CanvasPattern | null {
    if (!id) return null;
    const hit = this.patterns.get(id);
    if (hit) return hit;
    const a = this.byId.get(id);
    if (!a) return null;
    const img = a.builtin ? a.image : this.imgs.get(id);
    if (!img) { this.request(id); return null; } // drawn again once it has loaded
    this.scratch ??= document.createElement('canvas').getContext('2d')!;
    const p = this.scratch.createPattern(img, 'repeat');
    if (!p) return null;
    const iw = (img as HTMLImageElement).naturalWidth || img.width;
    if (a.tileSize && iw && a.tileSize !== iw) p.setTransform(new DOMMatrix().scale(a.tileSize / iw));
    this.patterns.set(id, p);
    return p;
  }

  add(asset: Asset): void {
    this.byId.set(asset.id, asset);
    this.patterns.delete(asset.id); this.bump(asset.id);
    this.changed();
  }

  /** Stores a placed emitter's recipe as a reusable FX asset (same sprite, current settings). */
  async savePreset(el: EmitterEl, name: string): Promise<Asset | null> {
    const sprite = this.byId.get(el.assetId);
    if (!sprite) return null;
    const img = await this.ensureImage(sprite);
    const iw = (img as HTMLImageElement).naturalWidth || img.width, ih = (img as HTMLImageElement).naturalHeight || img.height;
    const full = document.createElement('canvas'); full.width = iw; full.height = ih;
    full.getContext('2d')!.drawImage(img, 0, 0);
    const blob = await new Promise<Blob | null>((r) => full.toBlob(r, 'image/png'));
    if (!blob) return null;
    const t = document.createElement('canvas'); t.width = t.height = 64;
    const g = t.getContext('2d')!;
    g.fillStyle = '#16181d'; g.fillRect(0, 0, 64, 64);
    g.drawImage(img, 4, 4, 56, 56);
    if (el.tint) { g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.6; g.fillStyle = el.colorA; g.fillRect(0, 0, 64, 64); }
    const meta: StoredMeta = { id: uid('custom'), name: name.trim() || 'My Effect', category: 'fx', folder: 'My Effects', fx: recipeOf(el) };
    const asset = this.makeCustom(meta);
    const thumb = t.toDataURL();
    this.thumbs.set(meta.id, thumb);
    this.fresh.set(meta.id, blob);
    this.add(asset);
    void store.putAssets([{ meta, blob, thumb }]).then(() => this.fresh.delete(meta.id));
    return asset;
  }

  /** Sets an FX asset's default recipe. Built-ins keep their changes in a separate store so the factory values can come back. */
  setFxDefaults(id: string, recipe: FxRecipe): void {
    const a = this.byId.get(id);
    if (!a || a.category !== 'fx') return;
    a.fx = structuredClone(recipe);
    if (a.builtin) {
      this.fxOverrides[id] = structuredClone(recipe);
      void store.kvPut(FX_KEY, this.fxOverrides);
    } else {
      void store.putMeta([{ id: a.id, name: a.name, category: a.category, folder: a.folder, w: a.w, h: a.h, defaultHeight: a.defaultHeight, blocksLight: a.blocksLight, shadowShape: a.shadowShape, contour: a.contour, isDoor: a.isDoor, tileSize: a.tileSize, color: a.color, radius: a.radius, lightSize: a.lightSize, fx: a.fx, material: a.material } as StoredMeta]);
    }
    this.changed();
  }
  /** Built-in effects that were edited, and the factory recipe to go back to. */
  fxOverrides: Record<string, FxRecipe> = {};
  fxFactory(id: string): FxRecipe | null { const p = FX_PRESETS.find((x) => x.id === id); return p ? structuredClone(p.params) : null; }
  isFxEdited(id: string): boolean { return id in this.fxOverrides; }
  resetFxDefaults(id: string): FxRecipe | null {
    const f = this.fxFactory(id), a = this.byId.get(id);
    if (!f || !a) return null;
    delete this.fxOverrides[id];
    void store.kvPut(FX_KEY, this.fxOverrides);
    a.fx = f;
    this.changed();
    return f;
  }

  /** Sets an asset's default material (null clears it). Saved with the library. */
  setMaterial(id: string, m: Material | null): void {
    const a = this.byId.get(id);
    if (!a) return;
    a.material = m && Object.keys(m).length ? m : undefined;
    if (!a.builtin) {
      void store.putMeta([{ id: a.id, name: a.name, category: a.category, folder: a.folder, w: a.w, h: a.h, defaultHeight: a.defaultHeight, blocksLight: a.blocksLight, shadowShape: a.shadowShape, contour: a.contour, isDoor: a.isDoor, tileSize: a.tileSize, color: a.color, radius: a.radius, lightSize: a.lightSize, fx: a.fx, material: a.material } as StoredMeta]);
    }
    this.changed();
  }

  remove(id: string): void {
    const a = this.byId.get(id);
    if (!a || a.builtin) return;
    this.drop([id]);
    this.changed();
  }
  private drop(ids: string[]) {
    for (const id of ids) { this.byId.delete(id); this.patterns.delete(id); this.imgs.delete(id); this.thumbs.delete(id); this.fresh.delete(id); }
    void store.deleteAssets(ids);
  }

  addFolder(category: AssetCategory, path: string): void {
    if (!this.emptyFolders.some((f) => f.category === category && f.path === path)) this.emptyFolders.push({ category, path });
    void store.saveFolders(this.emptyFolders);
    this.changed();
  }

  removeFolder(category: AssetCategory, path: string): number {
    const ids = this.custom().filter((a) => a.category === category && (a.folder === path || a.folder.startsWith(path + '/'))).map((a) => a.id);
    this.drop(ids);
    this.emptyFolders = this.emptyFolders.filter((f) => !(f.category === category && (f.path === path || f.path.startsWith(path + '/'))));
    void store.saveFolders(this.emptyFolders);
    this.changed();
    return ids.length;
  }

  /** Imports image files; failures are collected instead of aborting the batch. Art is written to storage as it goes. */
  importEntries(entries: ImportEntry[], opts: ImportOptions): Promise<{ added: Asset[]; failed: string[] }> {
    return diag.timeAsync('import', () => this.importEntriesInner(entries, opts), 0, () => `${entries.length} files`);
  }
  private async importEntriesInner(entries: ImportEntry[], opts: ImportOptions): Promise<{ added: Asset[]; failed: string[] }> {
    const added: Asset[] = [];
    const failed: string[] = [];
    const grid = opts.gridSize;
    const slots: Asset[][] = entries.map(() => []);
    let pending: { meta: StoredMeta; blob: Blob; thumb: string }[] = [];
    const flush = async () => {
      const batch = pending; pending = [];
      if (!batch.length) return;
      await store.putAssets(batch);
      for (const b of batch) this.fresh.delete(b.meta.id);
    };
    const one = async ({ file, path, hint }: ImportEntry, slot: Asset[]): Promise<void> => {
      try {
        const detected = hint ? { category: opts.force ? opts.category : hint.category, segments: hint.folder } : detectCategory(path.length ? path : [], opts.category, !opts.force && opts.autoDetect && path.length > 0);
        const category = detected.category;
        let folder = opts.folder.trim();
        const derived = hint ? hint.folder.join('/') : detected.segments.map(prettify).filter(Boolean).join('/');
        if (!folder) folder = derived || 'Imported Art';
        else if (hint) folder = derived ? `${folder}/${derived}` : folder;
        else if (detected.segments.length > 1) folder = [folder, ...detected.segments.slice(1).map(prettify)].join('/');
        const base = file.name.replace(/\.[^/.]+$/, '');
        const parts = await sliceSources(file, hint, opts);
        for (const part of parts) {
          const nw = part.dec.w || 140, nh = part.dec.h || 140;
          const meta: StoredMeta = {
            id: uid('custom'), name: (parts.length === 1 && opts.name?.trim()) || part.name || prettify(base) || 'Asset', category, folder,
          };
          const ppg = hint?.ppg;
          if (category === 'tiles' || category === 'walls') {
            meta.tileSize = Math.max(16, Math.round(hint?.tileSquares ? hint.tileSquares * grid : ppg ? (nw * grid) / ppg : opts.tileSquares * grid));
            meta.defaultHeight = category === 'walls' ? 10 : 0;
          } else if (category === 'objects') {
            const k = hint?.fit ? (hint.fit * grid) / Math.max(nw, nh) : ppg ? grid / ppg : Math.min(1, (grid * 4) / Math.max(nw, nh));
            meta.w = Math.max(8, Math.round(nw * k)); meta.h = Math.max(8, Math.round(nh * k));
            meta.defaultHeight = 5;
            meta.blocksLight = opts.blocksLight;
            const kk = Math.min(1, 128 / Math.max(nw, nh));
            meta.contour = traceFrom(part.dec.src, Math.max(2, Math.round(nw * kk)), Math.max(2, Math.round(nh * kk)), 20);
            meta.shadowShape = meta.contour ? 'custom' : 'rect';
          } else if (category === 'fx') {
            meta.fx = { ...CUSTOM_FX };
          } else if (category === 'portals') { // door art: one grid square wide unless the pack says otherwise
            const w = ppg ? (nw * grid) / ppg : grid;
            meta.w = Math.round(w); meta.h = Math.max(6, Math.round((w * nh) / nw));
          } else if (category === 'stairs') {
            const w = ppg ? (nw * grid) / ppg : grid * 2;
            meta.w = Math.round(w); meta.h = Math.max(8, Math.round((w * nh) / nw));
          } else {
            meta.color = '#ffaa44'; meta.radius = 280;
          }
          const asset = this.makeCustom(meta);
          if (hint?.meta) { applyMeta(asset, hint.meta); Object.assign(meta, Object.fromEntries(META_KEYS.map((k) => [k, (asset as unknown as Record<string, unknown>)[k]]).filter(([, v]) => v !== undefined))); }
          const thumb = makeThumb(part.dec.src as CanvasImageSource & { width: number; height: number }, 112, nw, nh);
          part.dec.close();
          this.thumbs.set(asset.id, thumb);
          this.fresh.set(asset.id, part.blob);
          this.byId.set(asset.id, asset);
          slot.push(asset);
          pending.push({ meta: { ...meta, name: asset.name }, blob: part.blob, thumb });
        }
        if (pending.length >= 25) await flush();
      } catch (err) {
        failed.push(`${file.name}${err instanceof Error ? ` (${err.message})` : ''}`);
      }
    };
    // Decode several files at once; results keep their original order.
    let next = 0, done = 0;
    const worker = async () => {
      for (;;) {
        const i = next++;
        if (i >= entries.length) return;
        await one(entries[i], slots[i]);
        opts.onProgress?.(++done, entries.length);
        if (done % 16 === 0) await new Promise((r) => setTimeout(r, 0)); // let the UI breathe
      }
    };
    await Promise.all(Array.from({ length: Math.min(perf.caps.importWorkers, entries.length) }, worker));
    await flush();
    this.trimThumbs();
    added.push(...slots.flat());
    if (added.length) this.changed();
    return { added, failed };
  }

  /** Packs every imported asset into a ZIP (folders by category) with a manifest that restores all settings. */
  async exportPack(name: string): Promise<{ blob: Blob; count: number }> {
    const files: { path: string; data: Uint8Array }[] = [];
    const used = new Set<string>();
    const assets: Record<string, unknown>[] = [];
    const safe = (t: string) => t.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'asset';
    for (const a of this.custom()) {
      const blob = await this.blobOf(a.id);
      if (!blob) continue;
      const ext = (blob.type.split('/')[1] ?? 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      const data = new Uint8Array(await blob.arrayBuffer());
      const dir = [a.category, ...a.folder.split('/').map(safe)].join('/');
      let path = `${dir}/${safe(a.name)}.${ext}`;
      for (let n = 2; used.has(path.toLowerCase()); n++) path = `${dir}/${safe(a.name)} ${n}.${ext}`;
      used.add(path.toLowerCase());
      files.push({ path, data });
      assets.push({ path, name: a.name, category: a.category, folder: a.folder, w: a.w, h: a.h, defaultHeight: a.defaultHeight, blocksLight: a.blocksLight, shadowShape: a.shadowShape, contour: a.contour, isDoor: a.isDoor, tileSize: a.tileSize, color: a.color, radius: a.radius, lightSize: a.lightSize, fx: a.fx, material: a.material });
    }
    const manifest = JSON.stringify({ format: 'dungeon-studio-pack', version: 1, name, assets }, null, 1);
    files.push({ path: 'pack.json', data: new TextEncoder().encode(manifest) });
    return { blob: await writeZip(files), count: assets.length };
  }

  /**
   * Your imported art laid out as a Dungeondraft pack folder (pack.json + textures/…), objects and doors
   * rescaled to its 256 px/square. Dungeondraft's own pack exporter turns the folder into a .dungeondraft_pack.
   */
  async exportDungeondraftPack(name: string, gridSize: number): Promise<{ blob: Blob; count: number }> {
    const files: { path: string; data: Uint8Array }[] = [];
    const used = new Set<string>();
    const safe = (t: string) => t.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'asset';
    const root = safe(name);
    for (const a of this.custom()) {
      const top = a.category === 'walls' ? 'walls' : a.category === 'tiles' ? 'paths' : a.category === 'portals' ? 'portals' : a.category === 'lights' ? 'lights' : 'objects';
      const img = await this.ensureImage(a);
      const iw = (img as HTMLImageElement).naturalWidth || img.width, ih = (img as HTMLImageElement).naturalHeight || img.height;
      const k = (top === 'objects' || top === 'portals') && a.w ? ((a.w / gridSize) * 256) / iw : 1;
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(iw * k)); c.height = Math.max(1, Math.round(ih * k));
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      if (!blob) continue;
      const dir = [root, 'textures', top, ...a.folder.split('/').map(safe)].join('/');
      let path = `${dir}/${safe(a.name)}.png`;
      for (let n = 2; used.has(path.toLowerCase()); n++) path = `${dir}/${safe(a.name)} ${n}.png`;
      used.add(path.toLowerCase());
      files.push({ path, data: new Uint8Array(await blob.arrayBuffer()) });
    }
    const id = Math.random().toString(16).slice(2, 10);
    files.push({ path: `${root}/pack.json`, data: new TextEncoder().encode(JSON.stringify({ name, id, version: '1.0', author: '' }, null, 1)) });
    return { blob: await writeZip(files), count: files.length - 1 };
  }

  // ---- persistence
  /** Imported art as it appears inside a project file (data URLs). Pass `only` to include just some assets. */
  async serializeCustom(only?: (a: Asset) => boolean): Promise<SerializedAsset[]> {
    const out: SerializedAsset[] = [];
    for (const a of this.custom()) {
      if (only && !only(a)) continue;
      const blob = await this.blobOf(a.id);
      if (!blob) continue;
      out.push({
        id: a.id, name: a.name, category: a.category, folder: a.folder, src: await readAsDataURL(blob),
        w: a.w, h: a.h, defaultHeight: a.defaultHeight, blocksLight: a.blocksLight, shadowShape: a.shadowShape,
        contour: a.contour, isDoor: a.isDoor, tileSize: a.tileSize, color: a.color, radius: a.radius, lightSize: a.lightSize, fx: a.fx, material: a.material,
      });
    }
    return out;
  }

  /** Streams the stored library in at launch: details only, art stays in storage until needed. */
  async loadStored(): Promise<void> {
    await store.migrateLegacy();
    await store.loadAllMeta(async (batch) => {
      for (const m of batch) if (!this.byId.has(m.id)) this.byId.set(m.id, this.makeCustom(m));
      this.changed();
      await new Promise((r) => setTimeout(r, 0));
    });
    const ov = await store.kvGet<Record<string, FxRecipe>>(FX_KEY);
    if (ov) for (const [id, rec] of Object.entries(ov)) { const a = this.byId.get(id); if (a?.builtin && a.category === 'fx' && rec && typeof rec.count === 'number') { a.fx = rec; this.fxOverrides[id] = rec; } }
    const folders = (await store.loadFolders()) as { category: AssetCategory; path: string }[];
    for (const f of folders) if (f && typeof f.path === 'string' && !this.emptyFolders.some((e) => e.category === f.category && e.path === f.path)) this.emptyFolders.push(f);
    this.changed();
  }

  /**
   * Adds assets from a project file. Ones already in the library are kept (the library is shared by every project).
   */
  async merge(list: SerializedAsset[] | undefined, folders?: { category: AssetCategory; path: string }[]): Promise<string[]> {
    for (const f of folders ?? []) if (f && typeof f.path === 'string' && !this.emptyFolders.some((e) => e.category === f.category && e.path === f.path)) this.emptyFolders.push(f);
    const failed: string[] = [];
    const batch: { meta: StoredMeta; blob: Blob }[] = [];
    for (const s of list ?? []) {
      if (this.byId.has(s.id)) continue;
      try {
        if (typeof s.src !== 'string' || !s.src.startsWith('data:image/')) throw new Error('bad source');
        const blob = await (await fetch(s.src)).blob();
        const { src: _src, ...meta } = s; // eslint-disable-line @typescript-eslint/no-unused-vars
        this.fresh.set(s.id, blob);
        this.byId.set(s.id, this.makeCustom(meta));
        batch.push({ meta, blob });
      } catch { failed.push(s.name || s.id); }
    }
    if (batch.length) { void store.putAssets(batch).then(() => batch.forEach((b) => this.fresh.delete(b.meta.id))); }
    if (this.emptyFolders.length) void store.saveFolders(this.emptyFolders);
    this.changed();
    return failed;
  }
}

/** Cheap numbers for the diagnostics screen. */
export interface LibraryStats { assets: number; custom: number; images: number; imagePixels: number; patterns: number; queued: number; loading: number; thumbs: number }
