import { diag } from './diag';
import type {
  AssetCategory, BlendMode, EmitterEl, FxRecipe, Layer, MapDoc, MapElement, Pt, ToolId, ToolOptions, ViewState,
} from './types';
import { createDemoDoc, createDoc, newLayer, MAX_SQUARES, MIN_SQUARES } from './doc';
import { History } from './history';
import { allElements, cloneElement, elementBounds, findElement, translateElement } from './elements';
import { clamp, snapValue, unionRect, type Rect } from './geometry';
import { addLevel, levelIndex, removeLevel, renameLevel, switchLevel } from './levels';
import { collectLines, nearest, rectProbes, type Guides } from './snap';
import { uid } from './ids';
import { AssetLibrary } from '../assets/library';
import type { Asset } from '../assets/asset';
import { hasMaterial } from './material';
import { CUSTOM_FX, applyRecipe, areaSize, fxParamsOf, scaledCount } from './fx';
import { makeEmitter, makeWallBox, makeWallPath } from './elements';
import { groupKey, invertMask, layerKey, maskCanvas, newMask } from '../render/masks';
import { ensureGlobals, firstTreeIndex, routeLayer, treeLayers } from './layers';
import { type Drag, type Drop, type GroupProps, buildTree, cleanName, inGroup, join, moveItem, parentOf, regroup, renameGroup, ungroup } from './groups';
import { forgetTerrain } from '../render/terrain';
import { createTools, type Tool } from '../tools';

export type Topic = 'doc' | 'selection' | 'tool' | 'view' | 'assets' | 'meta' | 'cursor' | 'toast' | 'history';

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 4;

/** Everything the UI and tools talk to. Framework-free; the UI subscribes by topic. */
export class Editor {
  doc: MapDoc = createDemoDoc();
  readonly assets = new AssetLibrary();
  readonly history = new History();
  readonly tools: Record<ToolId, Tool> = createTools();

  selection: string[] = [];
  /** Touch: taps add to the selection instead of replacing it. */
  multiSelect = false;
  /** Snap reach in screen px (larger on touch). */
  snapReach = 8;
  activeLayerId = '';
  tool: ToolId = 'box';
  options: ToolOptions = {
    brushTip: 'soft', brushSize: 120, brushSoftness: 0.65, autoWall: false, wallThickness: 14,
    defaultHeight: 5, castShadow: true, stampRotation: 0, wallMode: 'line', labelSize: 28, labelColor: '#f5f1e6', labelFont: 'serif', portalKind: 'door', portalStyle: 'wood', portalWidth: 1, portalOpen: false, portalFlip: false, stairsDir: 'up', stairsStyle: 'stone', stairsWidth: 2, stairsAsset: '', portalAsset: '', fxScale: 1, fxDensity: 1, fxMode: 'point', fxShape: 'circle', maskMode: 'hide',
  };
  view: ViewState = { camX: 0, camY: 0, zoom: 0.85, showGrid: true, showLighting: true, snap: true, showBelow: true };
  selectedAsset: Record<AssetCategory, string> = { tiles: 'tile_wood', walls: 'wall_stone', objects: 'obj_table', lights: 'light_torch', fx: 'fx_fire', portals: '', stairs: '' };

  /** Document file state: display name plus an opaque platform token (file handle / path). */
  fileName: string | null = null;
  fileToken: unknown = null;
  dirty = false;
  /** Uncommitted element drawn by a tool. */
  preview: { layerId: string; el: MapElement } | null = null;
  cursor: Pt = { x: 0, y: 0 };
  /** Cursor after snapping (what a click would place). */
  cursorSnap: Pt = { x: 0, y: 0 };
  viewport = { w: 800, h: 600 };
  toastMessage = '';
  clipboard: MapElement[] = [];

  private listeners = new Map<Topic, Set<() => void>>();
  /** Set by the viewport; asks for a repaint on the next animation frame. */
  invalidate: () => void = () => {};

  constructor() {
    this.activeLayerId = this.defaultLayerId(this.doc);
    this.history.reset(this.doc);
    this.assets.subscribe(() => { this.emit('assets'); this.invalidate(); });
  }

  // ------------------------------------------------------------ events
  on(topics: Topic | Topic[], fn: () => void): () => void {
    const list = Array.isArray(topics) ? topics : [topics];
    for (const t of list) {
      if (!this.listeners.has(t)) this.listeners.set(t, new Set());
      this.listeners.get(t)!.add(fn);
    }
    return () => list.forEach((t) => this.listeners.get(t)?.delete(fn));
  }
  emit(...topics: Topic[]): void {
    const fns = new Set<() => void>();
    for (const t of topics) this.listeners.get(t)?.forEach((f) => fns.add(f));
    fns.forEach((f) => f());
    if (topics.some((t) => t !== 'cursor' && t !== 'toast')) this.invalidate();
  }
  toast(message: string): void { this.toastMessage = message; this.emit('toast'); }

  // ------------------------------------------------------------ document lifecycle
  /** Installs a document (new/open/undo). `resetHistory` is false for undo/redo. */
  setDoc(doc: MapDoc, opts: { resetHistory?: boolean; dirty?: boolean; fit?: boolean } = {}): void {
    this.doc = doc;
    if (!doc.layers.some((l) => l.id === this.activeLayerId)) this.activeLayerId = doc.layers[0]?.id ?? '';
    const ids = new Set(allElements(doc).map((e) => e.id));
    this.selection = this.selection.filter((id) => ids.has(id));
    if (opts.resetHistory !== false) this.history.reset(doc);
    if (opts.dirty !== undefined) this.dirty = opts.dirty;
    if (opts.fit) this.fitToScreen();
    this.emit('doc', 'selection', 'meta', 'history');
  }

  newDocument(opts: Parameters<typeof createDoc>[0]): void {
    const doc = createDoc(opts);
    this.selection = [];
    this.activeLayerId = this.defaultLayerId(doc);
    this.fileName = null; this.fileToken = null;
    this.setDoc(doc, { dirty: false, fit: true });
  }

  loadDemo(): void {
    const doc = createDemoDoc();
    this.selection = [];
    this.activeLayerId = this.defaultLayerId(doc);
    this.fileName = null; this.fileToken = null;
    this.setDoc(doc, { dirty: false, fit: true });
  }

  /** Records the current document as an undo step. Call after every completed user action. */
  commit(): boolean {
    const changed = diag.time('commit (undo snapshot)', () => this.history.push(this.doc), 12);
    if (changed) this.dirty = true;
    this.emit('doc', 'meta', 'history');
    return changed;
  }

  undo(): void {
    const d = this.history.undo();
    if (d) { this.setDoc(d, { resetHistory: false }); this.dirty = true; }
  }
  redo(): void {
    const d = this.history.redo();
    if (d) { this.setDoc(d, { resetHistory: false }); this.dirty = true; }
  }

  // ------------------------------------------------------------ label editing
  editingLabel: string | null = null;
  startEditLabel(id: string): void { this.editingLabel = id; this.select([id]); this.emit('selection'); }
  stopEditLabel(): void { if (this.editingLabel) { this.editingLabel = null; this.emit('selection'); } }

  // ------------------------------------------------------------ levels
  get levelIndex(): number { return levelIndex(this.doc); }
  /** Switching is a view change, not an undo step. */
  switchLevel(i: number): void {
    if (!switchLevel(this.doc, i)) return;
    this.afterLevelChange();
  }
  addLevel(copy = false): void { addLevel(this.doc, copy); this.afterLevelChange(); this.commit(); }
  deleteLevel(i = this.levelIndex): void { if (removeLevel(this.doc, i)) { this.afterLevelChange(); this.commit(); } }
  renameLevel(i: number, name: string): void { renameLevel(this.doc, i, name); this.commit(); }
  private afterLevelChange(): void {
    this.selection = [];
    const usable = this.doc.layers.filter((l) => !l.locked && l.visible);
    this.activeLayerId = this.defaultLayerId(this.doc, usable);
    this.preview = null;
    this.emit('doc', 'selection', 'meta');
  }

  /** Re-render and notify without creating an undo step (live slider drags). */
  touch(): void { this.emit('doc'); }

  // ------------------------------------------------------------ selection
  // ------------------------------------------------------------ masks, clipping, solo
  /** What mask tools act on: the selected group, else the active layer. `src` is its saved mask (undefined = none). */
  maskTarget(): { key: string; src: string | undefined; set: (s: string | undefined) => void; name: string } | null {
    if (this.activeGroup) {
      const path = this.activeGroup;
      return { key: groupKey(path), src: this.doc.groups?.[path]?.mask, name: path.split('/').pop() ?? path, set: (s) => this.patchGroup(path, { mask: s }, false) };
    }
    const l = this.activeLayer;
    if (!l || l.global) return null;
    return { key: layerKey(l.id), src: l.mask, name: l.name, set: (s) => { if (s) l.mask = s; else delete l.mask; } };
  }
  addMask(hidden = false): void {
    const t = this.maskTarget();
    if (!t || t.src) return;
    t.set(newMask(this.doc, t.key, hidden));
    this.setTool('mask');
    this.commit();
  }
  deleteMask(): void { const t = this.maskTarget(); if (t?.src) { t.set(undefined); this.commit(); } }
  invertMask(): void {
    const t = this.maskTarget();
    if (!t?.src) return;
    maskCanvas(this.doc, t.key, t.src);
    const s = invertMask(t.key);
    if (s) { t.set(s); this.commit(); }
  }
  setLayerClip(id: string, clip: boolean): void { const l = this.doc.layers.find((x) => x.id === id); if (l && !l.global) { if (clip) l.clip = true; else delete l.clip; this.commit(); } }
  /** The solo target if it still exists. */
  soloPass(): { layer: string } | { group: string } | undefined {
    const s = this.view.solo;
    if (!s) return undefined;
    return ('layer' in s ? this.doc.layers.some((l) => l.id === s.layer) : this.doc.layers.some((l) => inGroup(l, s.group))) ? s : undefined;
  }
  /** View-only isolation of one layer or group (click again to leave). */
  toggleSolo(target: { layer: string } | { group: string }): void {
    const cur = this.view.solo;
    const same = cur && (('layer' in target && 'layer' in cur && cur.layer === target.layer) || ('group' in target && 'group' in cur && cur.group === target.group));
    this.view.solo = same ? undefined : target;
    this.emit('view');
  }

  /** The tree layer new work lands on by default. */
  private defaultLayerId(doc: MapDoc, from: Layer[] = doc.layers): string {
    const tree = treeLayers(from);
    return (tree.find((l) => /room|floor/i.test(l.name)) ?? tree[0] ?? doc.layers[0]).id;
  }
  /** Where `el` would be filed: its global layer, or the active tree layer. */
  routeLayerId(el: MapElement): string { return routeLayer(this.doc, el, this.activeLayerId)?.id ?? this.activeLayerId; }
  get activeLayer(): Layer | undefined { return this.doc.layers.find((l) => l.id === this.activeLayerId); }

  selectedElements(): MapElement[] {
    const set = new Set(this.selection);
    return allElements(this.doc).filter((e) => set.has(e.id));
  }
  get primary(): MapElement | null {
    if (this.selection.length === 0) return null;
    return findElement(this.doc, this.selection[this.selection.length - 1])?.el ?? null;
  }
  select(ids: string[]): void {
    this.selection = [...new Set(ids)];
    const first = this.selection[this.selection.length - 1];
    if (first) { const f = findElement(this.doc, first); if (f) this.activeLayerId = f.layer.id; }
    this.emit('selection', 'meta');
  }
  toggleSelect(id: string): void {
    this.select(this.selection.includes(id) ? this.selection.filter((s) => s !== id) : [...this.selection, id]);
  }
  clearSelection(): void { if (this.selection.length) this.select([]); }
  selectAll(): void {
    this.select(this.doc.layers.filter((l) => l.visible && !l.locked).flatMap((l) => l.elements.filter((e) => !e.hidden).map((e) => e.id)));
  }
  /** The group row last clicked in the Layers panel ('' = none): new layers and groups are made inside it. */
  activeGroup = '';
  setActiveLayer(id: string): void {
    if (this.activeLayerId === id && !this.activeGroup) return;
    this.activeLayerId = id;
    this.activeGroup = '';
    this.emit('selection', 'meta');
  }

  selectionBounds(): Rect | null {
    let r: Rect | null = null;
    for (const el of this.selectedElements()) r = unionRect(r, elementBounds(el, this.assets));
    return r;
  }

  // ------------------------------------------------------------ element operations
  addElement(el: MapElement, layerId = this.routeLayerId(el), select = true): MapElement | null {
    const layer = this.doc.layers.find((l) => l.id === layerId);
    if (!layer) return null;
    if (layer.locked) { this.toast('That layer is locked. Unlock it in the Layers panel.'); return null; }
    const defaults = 'assetId' in el && el.assetId ? this.assets.get(el.assetId)?.material : undefined;
    if (defaults?.opacity !== undefined && hasMaterial(el) && el.opacity === 100) el.opacity = defaults.opacity; // art that is see-through by default
    layer.elements.push(el);
    if (select) this.select([el.id]);
    this.commit();
    return el;
  }

  deleteElements(ids: string[], commit = true): number {
    const set = new Set(ids);
    let n = 0;
    for (const layer of this.doc.layers) {
      if (layer.locked) continue;
      const before = layer.elements.length;
      layer.elements = layer.elements.filter((e) => { if (set.has(e.id)) { forgetTerrain(e.id); return false; } return true; });
      n += before - layer.elements.length;
    }
    if (!n) { if (ids.length && commit) this.toast('Elements on locked layers cannot be deleted.'); return 0; }
    this.selection = this.selection.filter((id) => !set.has(id));
    if (commit) this.commit(); else this.touch();
    this.emit('selection');
    return n;
  }
  deleteSelection(): void { this.deleteElements(this.selection); }

  duplicateSelection(): void {
    const copies: MapElement[] = [];
    const off = this.doc.gridSize / 2;
    for (const layer of this.doc.layers) {
      if (layer.locked) continue;
      for (const el of [...layer.elements]) {
        if (!this.selection.includes(el.id)) continue;
        const c = cloneElement(el);
        translateElement(c, off, off);
        layer.elements.push(c);
        copies.push(c);
      }
    }
    if (!copies.length) return;
    this.select(copies.map((c) => c.id));
    this.commit();
  }

  copy(): void {
    this.clipboard = this.selectedElements().map((e) => structuredClone(e));
    if (this.clipboard.length) this.toast(`Copied ${this.clipboard.length} element${this.clipboard.length > 1 ? 's' : ''}`);
  }
  cut(): void { this.copy(); this.deleteSelection(); }
  paste(): void {
    if (!this.clipboard.length) return;
    const copies = this.clipboard.map((e) => { const c = cloneElement(e); translateElement(c, this.doc.gridSize / 2, this.doc.gridSize / 2); return c; });
    if (!this.fileCopies(copies)) return;
    this.clipboard = copies.map((c) => structuredClone(c)); // successive pastes cascade
    this.select(copies.map((c) => c.id));
    this.commit();
  }

  /** Files pasted copies in their layers (global kinds in their global layer, the rest in the active tree layer). */
  private fileCopies(copies: MapElement[]): boolean {
    const targets = copies.map((c) => routeLayer(this.doc, c, this.activeLayerId));
    if (targets.some((t) => !t || t.locked)) { this.toast('Select an unlocked layer to paste into.'); return false; }
    copies.forEach((c, i) => targets[i]!.elements.push(c));
    return true;
  }

  /** Paste with the copied group centred on a world point. */
  pasteAt(at: Pt): void {
    if (!this.clipboard.length) return;
    let r: Rect | null = null;
    for (const e of this.clipboard) r = unionRect(r, elementBounds(e, this.assets));
    const s = this.snapPoint(at);
    const dx = s.x - (r ? r.x + r.w / 2 : 0), dy = s.y - (r ? r.y + r.h / 2 : 0);
    const copies = this.clipboard.map((e) => { const c = cloneElement(e); translateElement(c, dx, dy); return c; });
    if (!this.fileCopies(copies)) return;
    this.select(copies.map((c) => c.id));
    this.commit();
  }

  nudge(dx: number, dy: number): void {
    let moved = false;
    for (const el of this.selectedElements()) {
      const f = findElement(this.doc, el.id);
      if (!f || f.layer.locked) continue;
      translateElement(el, dx, dy);
      moved = true;
    }
    if (moved) this.commit();
  }

  /** Applies `fn` to every selected, editable element. Does not commit (so sliders can stream). */
  mutateSelected(fn: (el: MapElement) => void): void {
    for (const el of this.selectedElements()) {
      const f = findElement(this.doc, el.id);
      if (f && !f.layer.locked) fn(el);
    }
    this.touch();
  }

  /** Z-order inside a layer: dir 'front' | 'back' | 'forward' | 'backward'. */
  reorderSelected(dir: 'front' | 'back' | 'forward' | 'backward'): void {
    for (const layer of this.doc.layers) {
      if (layer.locked) continue;
      const sel = layer.elements.filter((e) => this.selection.includes(e.id));
      if (!sel.length) continue;
      const rest = layer.elements.filter((e) => !this.selection.includes(e.id));
      if (dir === 'front') layer.elements = [...rest, ...sel];
      else if (dir === 'back') layer.elements = [...sel, ...rest];
      else {
        const arr = [...layer.elements];
        const idxs = arr.map((e, i) => (this.selection.includes(e.id) ? i : -1)).filter((i) => i >= 0);
        if (dir === 'forward') for (const i of idxs.reverse()) { if (i < arr.length - 1 && !this.selection.includes(arr[i + 1].id)) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]]; }
        else for (const i of idxs) { if (i > 0 && !this.selection.includes(arr[i - 1].id)) [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]]; }
        layer.elements = arr;
      }
    }
    this.commit();
  }

  moveSelectionToLayer(layerId: string): void {
    const target = this.doc.layers.find((l) => l.id === layerId);
    if (!target || target.locked) return;
    const moving: MapElement[] = [];
    for (const l of this.doc.layers) {
      if (l.locked || l.id === layerId) continue;
      const keep: MapElement[] = [];
      for (const e of l.elements) (this.selection.includes(e.id) ? moving : keep).push(e);
      l.elements = keep;
    }
    if (!moving.length) return;
    target.elements.push(...moving);
    ensureGlobals(this.doc.layers); // lights, effects and labels go back to their global layer
    this.activeLayerId = target.global ? this.activeLayerId : layerId;
    this.commit();
  }

  setElementHidden(id: string, hidden: boolean): void {
    const f = findElement(this.doc, id);
    if (!f) return;
    f.el.hidden = hidden || undefined;
    this.commit();
  }
  moveElementInLayer(id: string, dir: -1 | 1): void {
    const f = findElement(this.doc, id);
    if (!f) return;
    const i = f.layer.elements.indexOf(f.el), j = i + dir;
    if (j < 0 || j >= f.layer.elements.length) return;
    [f.layer.elements[i], f.layer.elements[j]] = [f.layer.elements[j], f.layer.elements[i]];
    this.commit();
  }

  // ------------------------------------------------------------ effects
  /** A new effect from an FX asset's defaults. `place` can reshape the area; the count keeps the asset's density over the new area. */
  makeFx(asset: Asset, x: number, y: number, place: { area?: 'circle' | 'rect' | 'line' | 'poly'; aw?: number; ah?: number; arot?: number; radius?: number; pts?: Pt[]; angle?: number; length?: number } = {}): EmitterEl {
    const rec: FxRecipe = asset.fx ?? CUSTOM_FX;
    const el = makeEmitter({ x, y, assetId: asset.id, ...fxParamsOf(rec) });
    if (rec.layers?.length) el.layers = structuredClone(rec.layers);
    const k = this.options.fxScale, ov: string[] = [];
    if (k !== 1) { el.radius *= k; el.length *= k; el.size0 *= k; el.size1 *= k; if (el.aw) el.aw *= k; if (el.ah) el.ah *= k; ov.push('radius', 'length', 'size0', 'size1', 'aw', 'ah'); }
    const from = areaSize(el);
    if (place.pts) el.pts = place.pts;
    Object.assign(el, Object.fromEntries(Object.entries(place).filter(([key, v]) => key !== 'pts' && v !== undefined)));
    if (place.area || place.pts || place.aw || place.ah) ov.push('geom', 'radius');
    if (place.angle !== undefined) ov.push('angle');
    if (place.length !== undefined) ov.push('length');
    const to = areaSize(el);
    let count = el.count * this.options.fxDensity;
    if (place.area || place.aw || place.radius || place.pts) count = scaledCount(count, from, to);
    if (this.options.fxDensity !== 1 || place.area || place.pts || place.aw || place.radius) ov.push('count');
    el.count = Math.max(1, Math.round(count));
    if (ov.length) el.ov = [...new Set(ov)];
    return el;
  }

  /** Turns each selected auto-walled floor into a plain floor plus its own wall element (so the walls can be selected, restyled and deleted separately). */
  separateWalls(): number {
    let n = 0;
    const made: string[] = [];
    for (const el of this.selectedElements()) {
      if ((el.type !== 'box' && el.type !== 'polygon') || !el.autoWall) continue;
      const found = findElement(this.doc, el.id);
      if (!found) continue;
      const keep = { height: Math.max(2, el.height), dropShadow: el.dropShadow, blocksLight: el.blocksLight, shadowBlur: el.shadowBlur };
      const wall = el.type === 'box'
        ? makeWallBox({ x: el.x, y: el.y, w: el.w, h: el.h, assetId: el.wallAssetId, thickness: el.wallThickness, ...keep })
        : makeWallPath({ points: el.points.map((p) => ({ ...p })), closed: true, assetId: el.wallAssetId, thickness: el.wallThickness, ...keep });
      el.autoWall = false; el.height = 0; el.dropShadow = false; el.blocksLight = false;
      found.layer.elements.splice(found.layer.elements.indexOf(el) + 1, 0, wall);
      made.push(wall.id); n++;
    }
    if (n) { this.select(made); this.commit(); }
    return n;
  }

  /** Puts the selected effect over each selected floor (rectangles and polygons). */
  fillRoomsWithFx(): number {
    const asset = this.assets.get(this.selectedAsset.fx);
    if (!asset) return 0;
    let n = 0;
    const made: EmitterEl[] = [];
    for (const f of this.selectedElements()) {
      if (f.type === 'box') made.push(this.makeFx(asset, f.x + f.w / 2, f.y + f.h / 2, { area: 'rect', aw: f.w, ah: f.h, arot: 0, radius: 0 }));
      else if (f.type === 'polygon') {
        const c = f.points.reduce((a, p) => ({ x: a.x + p.x / f.points.length, y: a.y + p.y / f.points.length }), { x: 0, y: 0 });
        made.push(this.makeFx(asset, c.x, c.y, { area: 'poly', pts: f.points.map((p) => ({ x: p.x - c.x, y: p.y - c.y })), radius: 0 }));
      }
    }
    const layer = made[0] ? routeLayer(this.doc, made[0], this.activeLayerId) : undefined;
    if (!made.length || !layer) return 0;
    if (layer.locked) { this.toast('That layer is locked. Unlock it in the Layers panel.'); return 0; }
    for (const e of made) { layer.elements.push(e); n++; }
    this.select(made.map((e) => e.id));
    this.commit();
    return n;
  }

  /** Saves new defaults on an FX asset and brings placed copies along, except for the settings each one overrides. */
  setFxDefaults(assetId: string, recipe: FxRecipe): number {
    this.assets.setFxDefaults(assetId, recipe);
    let n = 0;
    const lists = this.doc.levels ? this.doc.levels.map((lv, i) => (i === this.doc.activeLevel ? this.doc.layers : lv.layers)) : [this.doc.layers];
    for (const layers of lists) for (const l of layers) for (const el of l.elements) {
      if (el.type === 'emitter' && el.assetId === assetId) { applyRecipe(el, recipe, true); n++; }
    }
    if (n) this.commit(); else this.emit('assets');
    return n;
  }

  /** Would applyAssetToSelection change anything? (Same type only.) */
  canApplyAsset(asset: Asset): boolean {
    return this.selectedElements().some((el) => {
      switch (asset.category) {
        case 'tiles': return el.type === 'box' || el.type === 'polygon' || el.type === 'terrain';
        case 'walls': return el.type === 'wall' || el.type === 'wallbox' || el.type === 'box' || el.type === 'polygon';
        case 'objects': return el.type === 'stamp';
        case 'fx': return el.type === 'emitter';
        case 'portals': return el.type === 'portal';
        case 'stairs': return el.type === 'stairs';
        case 'lights': return el.type === 'light';
      }
    });
  }

  applyAssetToSelection(asset: Asset): void {
    let n = 0;
    this.mutateSelected((el) => {
      if (asset.category === 'tiles' && (el.type === 'box' || el.type === 'polygon' || el.type === 'terrain')) { el.assetId = asset.id; n++; }
      else if (asset.category === 'walls' && (el.type === 'wall' || el.type === 'wallbox')) { el.assetId = asset.id; n++; }
      else if (asset.category === 'walls' && (el.type === 'box' || el.type === 'polygon')) { el.wallAssetId = asset.id; n++; }
      else if (asset.category === 'objects' && el.type === 'stamp') {
        el.assetId = asset.id; n++;
        if (asset.w && asset.h) { el.w = asset.w; el.h = asset.h; }
        el.shadowShape = 'auto';
      } else if (asset.category === 'fx' && el.type === 'emitter') {
        el.assetId = asset.id; if (asset.fx) applyRecipe(el, asset.fx, false); n++;
      } else if (asset.category === 'portals' && el.type === 'portal') { el.assetId = asset.id; n++;
      } else if (asset.category === 'stairs' && el.type === 'stairs') { el.assetId = asset.id; n++;
      } else if (asset.category === 'lights' && el.type === 'light') {
        el.color = asset.color ?? el.color; el.radius = asset.radius ?? el.radius; n++;
      }
    });
    if (n) this.commit(); else this.toast('That asset type does not apply to the selection.');
  }

  // ------------------------------------------------------------ layers
  private layerIndex(id: string) { return this.doc.layers.findIndex((l) => l.id === id); }

  addLayer(group?: string): Layer {
    const active = this.activeLayer;
    const into = group ?? (this.activeGroup || (active?.global ? '' : active?.group) || '');
    const layer = newLayer(`Layer ${treeLayers(this.doc.layers).length + 1}`, into);
    const anchor = this.activeGroup ? this.doc.layers.find((l) => inGroup(l, this.activeGroup)) : active;
    const i = anchor ? this.layerIndex(anchor.id) : -1;
    this.doc.layers.splice(Math.max(i, firstTreeIndex(this.doc.layers)), 0, layer);
    this.activeLayerId = layer.id;
    this.activeGroup = '';
    this.commit();
    return layer;
  }
  /** A new group (with one empty layer) inside the selected group, or at the top level. */
  addGroup(): Layer {
    const parent = this.activeGroup || '';
    let n = 1, path = join(parent, `Group ${n}`);
    while (this.doc.layers.some((l) => inGroup(l, path))) path = join(parent, `Group ${++n}`);
    const layer = newLayer('Layer 1', path);
    const anchor = parent ? this.doc.layers.find((l) => inGroup(l, parent)) : undefined;
    this.doc.layers.splice(anchor ? this.layerIndex(anchor.id) : firstTreeIndex(this.doc.layers), 0, layer);
    regroup(this.doc.layers);
    this.activeLayerId = layer.id;
    this.activeGroup = '';
    this.commit();
    return layer;
  }
  /** Puts the active layer in a new group of its own. */
  groupActiveLayer(): void {
    const l = this.activeLayer;
    if (!l || l.global) return;
    let n = 1, path = join(l.group, `Group ${n}`);
    while (this.doc.layers.some((x) => inGroup(x, path))) path = join(l.group, `Group ${++n}`);
    l.group = path;
    this.commit();
  }
  /** Rows of a group: its layers (nested ones included). */
  groupLayers(path: string): Layer[] { return this.doc.layers.filter((l) => inGroup(l, path)); }
  setGroupVisible(path: string, visible: boolean): void { for (const l of this.groupLayers(path)) l.visible = visible; this.commit(); }
  setGroupLocked(path: string, locked: boolean): void { for (const l of this.groupLayers(path)) l.locked = locked; this.commit(); }
  patchGroup(path: string, patch: GroupProps, commit = true): void {
    const g = (this.doc.groups ??= {});
    const cur = { ...g[path], ...patch };
    if (cur.opacity === 100 || cur.opacity === undefined) delete cur.opacity;
    if (cur.blend === 'source-over' || !cur.blend) delete cur.blend;
    if (!cur.mask) delete cur.mask;
    if (Object.keys(cur).length) g[path] = cur; else delete g[path];
    if (!Object.keys(g).length) delete this.doc.groups;
    if (commit) this.commit(); else this.touch();
  }
  renameGroup(path: string, name: string): void {
    if (!renameGroup(this.doc.layers, this.doc.groups, path, name)) { this.toast('A group with that name already exists here.'); return; }
    if (this.activeGroup === path) this.activeGroup = join(parentOf(path), cleanName(name));
    this.commit();
  }
  ungroup(path: string): void { ungroup(this.doc.layers, this.doc.groups, path); if (this.activeGroup === path) this.activeGroup = ''; this.commit(); }
  /** Deletes a group with everything in it. */
  deleteGroup(path: string): void {
    const gone = this.groupLayers(path);
    if (treeLayers(this.doc.layers).length <= gone.length) { this.toast('A map needs at least one layer.'); return; }
    for (const l of gone) for (const e of l.elements) forgetTerrain(e.id);
    this.doc.layers = this.doc.layers.filter((l) => !gone.includes(l));
    if (gone.some((l) => l.id === this.activeLayerId)) this.activeLayerId = this.defaultLayerId(this.doc);
    for (const k of Object.keys(this.doc.groups ?? {})) if (k === path || k.startsWith(path + '/')) delete this.doc.groups![k];
    this.activeGroup = '';
    const ids = new Set(allElements(this.doc).map((e) => e.id));
    this.selection = this.selection.filter((s) => ids.has(s));
    this.commit();
    this.emit('selection');
  }
  moveItem(drag: Drag, drop: Drop): void { if (moveItem(this.doc.layers, this.doc.groups, drag, drop)) this.commit(); }
  duplicateLayer(id: string): void {
    const i = this.layerIndex(id);
    if (i < 0) return;
    const src = this.doc.layers[i];
    if (src.global) { this.toast('Global layers cannot be duplicated.'); return; }
    const copy: Layer = { ...structuredClone(src), id: uid('lyr'), name: `${src.name} copy` };
    copy.elements = copy.elements.map((e) => ({ ...e, id: uid() }));
    this.doc.layers.splice(i, 0, copy);
    this.activeLayerId = copy.id;
    this.commit();
  }
  deleteLayer(id: string): void {
    const i = this.layerIndex(id);
    if (i < 0) return;
    if (this.doc.layers[i].global) { this.toast('Global layers cannot be deleted.'); return; }
    if (treeLayers(this.doc.layers).length <= 1) { this.toast('A map needs at least one layer.'); return; }
    for (const e of this.doc.layers[i].elements) forgetTerrain(e.id);
    this.doc.layers.splice(i, 1);
    if (this.activeLayerId === id) this.activeLayerId = this.doc.layers[Math.min(i, this.doc.layers.length - 1)].id;
    const ids = new Set(allElements(this.doc).map((e) => e.id));
    this.selection = this.selection.filter((s) => ids.has(s));
    this.commit();
    this.emit('selection');
  }
  /** dir -1 moves toward the top of the stack, past its sibling layer or group. */
  moveLayer(id: string, dir: -1 | 1): void {
    const l = this.doc.layers.find((x) => x.id === id);
    if (l && !l.global) this.step((n) => n.kind === 'layer' && n.layer.id === id, { layer: id }, dir);
  }
  moveGroup(path: string, dir: -1 | 1): void { this.step((n) => n.kind === 'group' && n.path === path, { group: path }, dir); }
  private step(match: (n: ReturnType<typeof buildTree>[number]) => boolean, drag: Drag, dir: -1 | 1): void {
    const find = (ns: ReturnType<typeof buildTree>): ReturnType<typeof buildTree> | null => {
      if (ns.some(match)) return ns;
      for (const n of ns) if (n.kind === 'group') { const r = find(n.children); if (r) return r; }
      return null;
    };
    const siblings = find(buildTree(this.doc.layers));
    if (!siblings) return;
    const t = siblings[siblings.findIndex(match) + dir];
    if (!t) return;
    const drop: Drop = t.kind === 'layer' ? { layer: t.layer.id, pos: dir < 0 ? 'before' : 'after' } : { group: t.path, pos: dir < 0 ? 'before' : 'after' };
    if (moveItem(this.doc.layers, this.doc.groups, drag, drop)) this.commit();
  }
  patchLayer(id: string, patch: Partial<Pick<Layer, 'name' | 'group' | 'visible' | 'locked' | 'opacity' | 'blendMode'>>, commit = true): void {
    const l = this.doc.layers.find((x) => x.id === id);
    if (!l) return;
    if (l.global) { delete patch.name; delete patch.group; delete patch.blendMode; } // global layers keep their name and place
    Object.assign(l, patch);
    if (commit) this.commit(); else this.touch();
  }
  setLayerBlend(id: string, mode: BlendMode): void { this.patchLayer(id, { blendMode: mode }); }

  // ------------------------------------------------------------ map settings
  resizeMap(cols: number, rows: number): void {
    this.doc.cols = clamp(Math.round(cols), MIN_SQUARES, MAX_SQUARES);
    this.doc.rows = clamp(Math.round(rows), MIN_SQUARES, MAX_SQUARES);
    this.commit();
  }

  // ------------------------------------------------------------ view / camera
  screenToWorld(sx: number, sy: number): Pt {
    return { x: (sx - this.view.camX) / this.view.zoom, y: (sy - this.view.camY) / this.view.zoom };
  }
  worldToScreen(x: number, y: number): Pt {
    return { x: x * this.view.zoom + this.view.camX, y: y * this.view.zoom + this.view.camY };
  }
  /** Half-square tactical snapping (hold Alt in tools to bypass). */
  snapPoint(p: Pt, force = false): Pt {
    if (!this.view.snap && !force) return { x: p.x, y: p.y };
    const step = this.doc.gridSize / 2;
    return { x: snapValue(p.x, step), y: snapValue(p.y, step) };
  }
  /** Alignment guides currently shown (set by smart snapping, cleared when the gesture ends). */
  guides: Guides | null = null;
  setGuides(g: Guides | null): void {
    const a = this.guides;
    if (a === g || (a && g && a.x === g.x && a.y === g.y)) return;
    this.guides = g; this.touch();
  }
  /** Grid snap that prefers lines of nearby elements (edges, centres, corners) within ~8 screen px. */
  snapSmart(p: Pt, exclude: readonly string[] = []): Pt {
    if (!this.view.snap) { this.setGuides(null); return { x: p.x, y: p.y }; }
    const lines = collectLines(this.doc.layers, this.assets, new Set(exclude));
    const thr = this.snapReach / this.view.zoom;
    const hx = nearest([p.x], lines.xs, thr), hy = nearest([p.y], lines.ys, thr);
    const g = this.snapPoint(p);
    this.setGuides(hx || hy ? { x: hx?.line ?? null, y: hy?.line ?? null } : null);
    return { x: hx ? hx.line : g.x, y: hy ? hy.line : g.y };
  }
  /** Shift a moving rectangle so its edges/centre align with other elements; returns the adjusted delta or null. */
  snapRectMove(r: Rect, dx: number, dy: number, exclude: readonly string[]): { dx: number; dy: number } | null {
    const lines = collectLines(this.doc.layers, this.assets, new Set(exclude));
    const thr = this.snapReach / this.view.zoom;
    const pr = rectProbes({ ...r, x: r.x + dx, y: r.y + dy });
    const hx = nearest(pr.xs, lines.xs, thr), hy = nearest(pr.ys, lines.ys, thr);
    this.setGuides(hx || hy ? { x: hx?.line ?? null, y: hy?.line ?? null } : null);
    if (!hx && !hy) return null;
    return { dx: dx + (hx?.shift ?? 0), dy: dy + (hy?.shift ?? 0) };
  }
  zoomAt(sx: number, sy: number, factor: number): void {
    const before = this.screenToWorld(sx, sy);
    this.view.zoom = clamp(this.view.zoom * factor, ZOOM_MIN, ZOOM_MAX);
    this.view.camX = sx - before.x * this.view.zoom;
    this.view.camY = sy - before.y * this.view.zoom;
    this.emit('view');
  }
  setZoom(z: number): void { this.zoomAt(this.viewport.w / 2, this.viewport.h / 2, clamp(z, ZOOM_MIN, ZOOM_MAX) / this.view.zoom); }
  panBy(dx: number, dy: number): void { this.view.camX += dx; this.view.camY += dy; this.emit('view'); }
  fitToScreen(): void {
    const { w, h } = this.viewport;
    const mw = this.doc.cols * this.doc.gridSize, mh = this.doc.rows * this.doc.gridSize;
    const z = clamp(Math.min((w - 80) / mw, (h - 80) / mh), 0.15, 1.5);
    this.view.zoom = z;
    this.view.camX = (w - mw * z) / 2;
    this.view.camY = (h - mh * z) / 2;
    this.emit('view');
  }
  setViewport(w: number, h: number): void {
    const first = this.viewport.w === 800 && this.viewport.h === 600;
    this.viewport = { w, h };
    if (first) this.fitToScreen();
    this.invalidate();
  }

  setTool(tool: ToolId): void {
    if (this.tool === tool) return;
    this.tools[this.tool]?.cancel?.(this); // abandon half-drawn polygons/walls
    this.preview = null;
    this.guides = null;
    this.tool = tool;
    this.emit('tool');
  }
  setOption<K extends keyof ToolOptions>(key: K, value: ToolOptions[K]): void {
    this.options[key] = value;
    this.emit('tool');
  }
  selectAsset(asset: Asset): void {
    this.selectedAsset[asset.category] = asset.id;
    this.emit('assets');
  }

  /** Picks an asset from the library: switches to the matching tool and a sensible layer. */
  chooseAsset(asset: Asset): void {
    this.selectedAsset[asset.category] = asset.id;
    const keep = (tools: ToolId[]) => tools.includes(this.tool);
    if (asset.category === 'tiles' && !keep(['box', 'polygon', 'ellipse', 'terrain'])) this.setTool('box');
    if (asset.category === 'walls' && !keep(['wall', 'wallbox'])) this.setTool('wall');
    if (asset.category === 'objects') {
      this.setTool('stamp');
      if (asset.defaultHeight !== undefined) this.options.defaultHeight = asset.defaultHeight;
    }
    if (asset.category === 'lights') this.setTool('light');
    if (asset.category === 'fx') this.setTool('fx');
    if (asset.category === 'portals') { this.setTool('portal'); this.options.portalAsset = asset.id; if (asset.w) this.options.portalWidth = Math.max(0.5, Math.min(4, Math.round((asset.w / this.doc.gridSize) * 2) / 2)); }
    if (asset.category === 'stairs') { this.setTool('stairs'); this.options.stairsAsset = asset.id; }
    const hint = { tiles: /room|floor|terrain|base/i, walls: /wall|architect/i, objects: /object|prop|furniture|token/i, lights: /light/i, fx: /light|fx|effect|prop/i, portals: /prop|door|architect/i, stairs: /room|floor|prop/i }[asset.category];
    const target = this.doc.layers.find((l) => !l.global && hint.test(l.name) && !l.locked && l.visible);
    const cur = this.activeLayer;
    if (target && !(cur && !cur.global && hint.test(cur.name) && !cur.locked)) this.activeLayerId = target.id;
    this.emit('assets', 'tool', 'selection');
  }
}
