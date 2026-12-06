import type { AssetCategory, EmitterEl } from '../core/types';
import { fxParamsOf } from '../core/fx';
import type { AssetLookup, AssetMeta } from '../core/elements';
import { uid } from '../core/ids';
import type { Asset, SerializedAsset } from './asset';
import { CUSTOM_FX } from '../core/fx';
import { writeZip } from '../core/zip';
import { buildDefaultAssets } from './builtin';
import { loadImage, mimeFor, readAsDataURL, traceAlphaContour, type ImportEntry, detectCategory, makeThumb, prettify, traceContourFromBlob } from './importing';

const META_KEYS = ['name', 'w', 'h', 'defaultHeight', 'blocksLight', 'shadowShape', 'contour', 'isDoor', 'tileSize', 'color', 'radius', 'lightSize', 'fx'] as const;
function applyMeta(asset: Asset, meta: Record<string, unknown>): void {
  for (const k of META_KEYS) if (meta[k] !== undefined && meta[k] !== null) (asset as unknown as Record<string, unknown>)[k] = meta[k];
}

interface Part { name: string; src: string; img: HTMLImageElement }

/** One image per file, or several when the file is a sprite sheet (atlas rectangles or a cols×rows grid). */
async function sliceSources(file: File, hint: ImportEntry['hint'], opts: ImportOptions): Promise<Part[]> {
  let src = await readAsDataURL(file);
  if (!src.startsWith('data:image/')) src = src.replace(/^data:[^;,]*/, `data:${mimeFor(file.name)}`); // files from archives carry no MIME type
  const img = await loadImage(src);
  const nw = img.naturalWidth, nh = img.naturalHeight;
  let rects: { name: string; x: number; y: number; w: number; h: number }[] | null = hint?.atlas ?? null;
  const grid = opts.slice && opts.slice.cols * opts.slice.rows > 1 ? opts.slice : null;
  if (!rects && grid) {
    const cw = Math.floor(nw / grid.cols), ch = Math.floor(nh / grid.rows);
    rects = [];
    for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) rects.push({ name: `${r * grid.cols + c + 1}`, x: c * cw, y: r * ch, w: cw, h: ch });
  }
  if (!rects) return [{ name: '', src, img }];
  const base = file.name.replace(/\.[^/.]+$/, '');
  const out: Part[] = [];
  for (const r of rects) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(r.w)); c.height = Math.max(1, Math.round(r.h));
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    if (!grid || hint?.atlas) { /* atlas frames are always kept */ } else if (!g.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 8)) continue; // empty grid cell
    const url = c.toDataURL('image/png');
    out.push({ name: hint?.atlas ? prettify(r.name) : `${prettify(base)} ${r.name}`, src: url, img: await loadImage(url) });
  }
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

/** Registry of built-in and imported assets. Also the AssetLookup the core engine reads. */
export class AssetLibrary implements AssetLookup {
  private byId = new Map<string, Asset>();
  private patterns = new Map<string, CanvasPattern>();
  private scratch: CanvasRenderingContext2D | null = null;
  /** Folders created by the user before anything was imported into them. */
  emptyFolders: { category: AssetCategory; path: string }[] = [];
  /** Bumped whenever contents change so caches (terrain strokes, UI) can invalidate. */
  version = 0;
  private listeners = new Set<() => void>();

  constructor() {
    for (const a of buildDefaultAssets()) this.byId.set(a.id, a);
  }

  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private changed() { this.version++; this.listeners.forEach((l) => l()); }

  get(id: string): Asset | undefined { return this.byId.get(id); }
  /** Library preview, generated the first time an asset is shown (thousands of imports are never all displayed). */
  thumb(a: Asset): string { return a.thumbUrl || (a.thumbUrl = makeThumb(a.image)); }
  meta(id: string): AssetMeta | undefined { return this.byId.get(id); }
  all(): Asset[] { return [...this.byId.values()]; }
  list(category: AssetCategory): Asset[] { return this.all().filter((a) => a.category === category); }
  custom(): Asset[] { return this.all().filter((a) => !a.builtin); }

  /** Repeating pattern for tiles/walls, scaled so one repeat covers `tileSize` world px. */
  pattern(id: string | undefined): CanvasPattern | null {
    if (!id) return null;
    const hit = this.patterns.get(id);
    if (hit) return hit;
    const a = this.byId.get(id);
    if (!a) return null;
    this.scratch ??= document.createElement('canvas').getContext('2d')!;
    const p = this.scratch.createPattern(a.image, 'repeat');
    if (!p) return null;
    const iw = (a.image as HTMLImageElement).naturalWidth || a.image.width;
    if (a.tileSize && iw && a.tileSize !== iw) p.setTransform(new DOMMatrix().scale(a.tileSize / iw));
    this.patterns.set(id, p);
    return p;
  }

  add(asset: Asset): void {
    this.byId.set(asset.id, asset);
    this.patterns.delete(asset.id);
    this.changed();
  }

  /** Stores a placed emitter's recipe as a reusable FX asset (same sprite, current settings). */
  savePreset(el: EmitterEl, name: string): Asset | null {
    const sprite = this.byId.get(el.assetId);
    if (!sprite) return null;
    let src = sprite.src;
    if (!src) {
      const img = sprite.image as HTMLCanvasElement & HTMLImageElement;
      const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d')!.drawImage(sprite.image, 0, 0);
      src = c.toDataURL('image/png');
    }
    const t = document.createElement('canvas'); t.width = t.height = 64;
    const g = t.getContext('2d')!;
    g.fillStyle = '#16181d'; g.fillRect(0, 0, 64, 64);
    g.drawImage(sprite.image, 4, 4, 56, 56);
    if (el.tint) { g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.6; g.fillStyle = el.colorA; g.fillRect(0, 0, 64, 64); }
    const asset: Asset = {
      id: uid('custom'), name: name.trim() || 'My Effect', category: 'fx', folder: 'My Effects', builtin: false,
      image: sprite.image, src, thumbUrl: t.toDataURL(), fx: fxParamsOf(el),
    };
    this.add(asset);
    return asset;
  }

  remove(id: string): void {
    const a = this.byId.get(id);
    if (!a || a.builtin) return;
    this.byId.delete(id);
    this.patterns.delete(id);
    this.changed();
  }

  addFolder(category: AssetCategory, path: string): void {
    if (!this.emptyFolders.some((f) => f.category === category && f.path === path)) this.emptyFolders.push({ category, path });
    this.changed();
  }

  removeFolder(category: AssetCategory, path: string): number {
    let n = 0;
    for (const a of this.custom()) {
      if (a.category === category && (a.folder === path || a.folder.startsWith(path + '/'))) { this.byId.delete(a.id); this.patterns.delete(a.id); n++; }
    }
    this.emptyFolders = this.emptyFolders.filter((f) => !(f.category === category && (f.path === path || f.path.startsWith(path + '/'))));
    this.changed();
    return n;
  }

  /** Imports image files; failures are collected instead of aborting the batch. */
  async importEntries(entries: ImportEntry[], opts: ImportOptions): Promise<{ added: Asset[]; failed: string[] }> {
    const added: Asset[] = [];
    const failed: string[] = [];
    const grid = opts.gridSize;
    const slots: Asset[][] = entries.map(() => []);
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
          const { img, src } = part;
          const nw = img.naturalWidth || 140, nh = img.naturalHeight || 140;
          const asset: Asset = {
            id: uid('custom'), name: (parts.length === 1 && opts.name?.trim()) || part.name || prettify(base) || 'Asset', category, folder, builtin: false,
            image: img, src, thumbUrl: '', // made on first display
          };
          const ppg = hint?.ppg;
          if (category === 'tiles' || category === 'walls') {
            asset.tileSize = Math.max(16, Math.round(hint?.tileSquares ? hint.tileSquares * grid : ppg ? (nw * grid) / ppg : opts.tileSquares * grid));
            asset.defaultHeight = category === 'walls' ? 10 : 0;
          } else if (category === 'objects') {
            const k = hint?.fit ? (hint.fit * grid) / Math.max(nw, nh) : ppg ? grid / ppg : Math.min(1, (grid * 4) / Math.max(nw, nh));
            asset.w = Math.max(8, Math.round(nw * k)); asset.h = Math.max(8, Math.round(nh * k));
            asset.defaultHeight = 5;
            asset.blocksLight = opts.blocksLight;
            asset.contour = (parts.length === 1 && !hint?.atlas ? await traceContourFromBlob(file, nw, nh) : null) ?? traceAlphaContour(img);
            asset.shadowShape = asset.contour ? 'custom' : 'rect';
          } else if (category === 'fx') {
            asset.fx = { ...CUSTOM_FX };
          } else if (category === 'portals') { // door art: one grid square wide unless the pack says otherwise
            const w = ppg ? (nw * grid) / ppg : grid;
            asset.w = Math.round(w); asset.h = Math.max(6, Math.round((w * nh) / nw));
          } else if (category === 'stairs') {
            const w = ppg ? (nw * grid) / ppg : grid * 2;
            asset.w = Math.round(w); asset.h = Math.max(8, Math.round((w * nh) / nw));
          } else {
            asset.color = '#ffaa44'; asset.radius = 280;
          }
          if (hint?.meta) applyMeta(asset, hint.meta);
          this.byId.set(asset.id, asset);
          slot.push(asset);
        }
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
    await Promise.all(Array.from({ length: Math.min(6, entries.length) }, worker));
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
      if (!a.src) continue;
      const m = /^data:image\/([a-z0-9.+-]+);base64,(.*)$/i.exec(a.src);
      if (!m) continue;
      const ext = m[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      const bin = atob(m[2]);
      const data = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
      const dir = [a.category, ...a.folder.split('/').map(safe)].join('/');
      let path = `${dir}/${safe(a.name)}.${ext}`;
      for (let n = 2; used.has(path.toLowerCase()); n++) path = `${dir}/${safe(a.name)} ${n}.${ext}`;
      used.add(path.toLowerCase());
      files.push({ path, data });
      assets.push({ path, name: a.name, category: a.category, folder: a.folder, w: a.w, h: a.h, defaultHeight: a.defaultHeight, blocksLight: a.blocksLight, shadowShape: a.shadowShape, contour: a.contour, isDoor: a.isDoor, tileSize: a.tileSize, color: a.color, radius: a.radius, lightSize: a.lightSize, fx: a.fx });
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
      const iw = (a.image as HTMLImageElement).naturalWidth || a.image.width, ih = (a.image as HTMLImageElement).naturalHeight || a.image.height;
      const k = (top === 'objects' || top === 'portals') && a.w ? ((a.w / gridSize) * 256) / iw : 1;
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(iw * k)); c.height = Math.max(1, Math.round(ih * k));
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(a.image, 0, 0, c.width, c.height);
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

  // ---- persistence (assets travel inside the project file)
  serializeCustom(only?: (a: Asset) => boolean): SerializedAsset[] {
    return this.custom().filter((a) => a.src && (!only || only(a))).map((a) => ({
      id: a.id, name: a.name, category: a.category, folder: a.folder, src: a.src!,
      w: a.w, h: a.h, defaultHeight: a.defaultHeight, blocksLight: a.blocksLight, shadowShape: a.shadowShape,
      contour: a.contour, isDoor: a.isDoor, tileSize: a.tileSize, color: a.color, radius: a.radius, lightSize: a.lightSize, fx: a.fx,
    }));
  }

  /**
   * Adds assets from a project file or the stored library. Ones already present are kept (the library is shared by
   * every project). `lazy` starts decoding in the background instead of waiting, for loading thousands at launch.
   */
  async merge(list: SerializedAsset[] | undefined, folders?: { category: AssetCategory; path: string }[], lazy = false): Promise<string[]> {
    for (const f of folders ?? []) if (f && typeof f.path === 'string' && !this.emptyFolders.some((e) => e.category === f.category && e.path === f.path)) this.emptyFolders.push(f);
    const failed: string[] = [];
    for (const s of list ?? []) {
      if (this.byId.has(s.id)) continue;
      try {
        if (typeof s.src !== 'string' || !s.src.startsWith('data:image/')) throw new Error('bad source');
        let img: HTMLImageElement;
        if (lazy) { img = new Image(); img.onload = () => this.imageReady(); img.src = s.src; } else img = await loadImage(s.src);
        this.byId.set(s.id, { ...s, builtin: false, image: img, thumbUrl: '' });
      } catch { failed.push(s.name || s.id); }
    }
    this.changed();
    return failed;
  }

  private readyTimer = 0;
  /** A background-loaded image finished: repaint anything that was waiting for it. */
  private imageReady() {
    clearTimeout(this.readyTimer);
    this.readyTimer = window.setTimeout(() => { this.patterns.clear(); this.changed(); }, 120);
  }
}
