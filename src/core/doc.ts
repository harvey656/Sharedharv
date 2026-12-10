import { PORTAL_DEFAULTS } from './portals';
import type { EmitterEl, LightingSettings, LabelFont, BlendMode, Layer, MapDoc, MapElement, PortalKind, StairsStyle, PortalStyle, Pt, ShadowShape, Sunlight } from './types';
import { clamp } from './geometry';
import { uid } from './ids';
import { makeBox, makeLight, makeStamp, makeWallBox } from './elements';
import { normalizeWorld } from './world';
import { ensureGlobals } from './layers';
import { cleanName, regroup, within } from './groups';
import { normalizeFxLayers, normalizeFxParams, normalizeFxPoints } from './fx';

export const DEFAULT_GRID = 70;
export const MIN_SQUARES = 4;
export const MAX_SQUARES = 100;
export const FORMAT_VERSION = 2;

export const defaultSunlight = (): Sunlight => ({
  enabled: false, color: '#fff1c2', intensity: 0.55, angle: 135, shadowLength: 85,
});

export function defaultLighting(): LightingSettings {
  return { mode: 'raytraced', quality: 'medium', glow: 0.5, bounce: 0 };
}

export function newLayer(name: string, group: string, elements: MapElement[] = []): Layer {
  return { id: uid('lyr'), name, group, visible: true, locked: false, opacity: 100, blendMode: 'source-over', elements };
}

export function createDoc(opts: { title?: string; cols?: number; rows?: number; gridSize?: number; baseFill?: string | null } = {}): MapDoc {
  const cols = clamp(Math.round(opts.cols ?? 24), MIN_SQUARES, MAX_SQUARES);
  const rows = clamp(Math.round(opts.rows ?? 16), MIN_SQUARES, MAX_SQUARES);
  const gridSize = clamp(Math.round(opts.gridSize ?? DEFAULT_GRID), 20, 300);
  const base = opts.baseFill === null || opts.baseFill === 'none'
    ? []
    : [makeBox({ x: 0, y: 0, w: cols * gridSize, h: rows * gridSize, assetId: opts.baseFill ?? 'tile_cobble', wallThickness: 0 })];
  return {
    title: opts.title?.trim() || 'Untitled Battlemap',
    cols, rows, gridSize,
    gridColor: '#ffffff', gridOpacity: 0.16,
    ambientColor: '#0a0e1c', ambientDarkness: 0.6,
    sunlight: defaultSunlight(),
    lighting: defaultLighting(),
    layers: ensureGlobals([
      newLayer('Rooms & Walls', 'Architecture'),
      newLayer('Base Terrain Floor', 'Environment', base),
    ]),
  };
}

/** The sample "Sunken Tavern" map. Returns the doc; the active layer is the room-floor layer. */
export function createDemoDoc(): MapDoc {
  const g = DEFAULT_GRID;
  const stamp = (assetId: string, gx: number, gy: number, w: number, h: number, height: number, rotation: number, extra: Record<string, unknown> = {}) =>
    makeStamp({ assetId, x: g * gx, y: g * gy, w, h, height, rotation, shadowBlur: 12, ...extra });

  const lights = Object.assign(newLayer('Lighting', '', [
    makeLight({ x: g * 5.5, y: g * 4.5, color: '#ff9838', radius: 310, height: 7 }),
    makeLight({ x: g * 10.5, y: g * 7.5, color: '#ff9838', radius: 320, height: 8 }),
    makeLight({ x: g * 16.5, y: g * 6.5, color: '#38bdf8', radius: 290, height: 9 }),
  ]), { global: 'lighting' as const });
  const objects = Object.assign(newLayer('Placeables', '', [
    stamp('obj_table', 5.5, 4.5, 130, 66, 3, 0, { shadowShape: 'rect' }),
    stamp('obj_table', 5.5, 7.5, 130, 66, 3, 0, { shadowShape: 'rect' }),
    stamp('obj_barrel', 3.6, 3.6, 42, 42, 3.5, 0, { shadowShape: 'circle' }),
    stamp('obj_barrel', 3.6, 4.3, 42, 42, 3.5, 25, { shadowShape: 'circle' }),
    stamp('obj_pillar', 9, 5, 56, 56, 12, 0, { shadowShape: 'circle', shadowBlur: 14 }),
    stamp('obj_pillar', 9, 8, 56, 56, 12, 0, { shadowShape: 'circle', shadowBlur: 14 }),
    stamp('obj_statue', 16.5, 6.5, 76, 76, 10, -90, { shadowShape: 'custom', shadowBlur: 14 }),
    stamp('obj_chest', 18.2, 6.5, 52, 36, 2.5, 90, { shadowShape: 'rect' }),
    stamp('obj_door', 13, 6.5, 70, 20, 8, 90, { shadowShape: 'rect', blocksLight: false, shadowBlur: 8 }),
    stamp('obj_stairs', 12, 6.5, 70, 140, 0, 90, { shadowShape: 'rect', blocksLight: false, shadowBlur: 8 }),
    stamp('obj_brazier', 10.5, 7.5, 50, 50, 4, 0, { shadowShape: 'circle' }),
    stamp('obj_chair', 4.2, 5.5, 36, 36, 2.5, 200, { shadowShape: 'circle', blocksLight: false }),
    stamp('obj_chair', 6.9, 5.5, 36, 36, 2.5, 20, { shadowShape: 'circle', blocksLight: false }),
  ]), { global: 'placeables' as const });
  const walls = newLayer('Independent Walls & Enclosures', 'Architecture', [
    makeWallBox({ assetId: 'wall_stone', x: g * 3, y: g * 3, w: g * 10, h: g * 7 }),
    makeWallBox({ assetId: 'wall_stone', x: g * 13, y: g * 4, w: g * 6, h: g * 5 }),
  ]);
  const rooms = newLayer('Independent Room Floors', 'Architecture', [
    makeBox({ assetId: 'tile_wood', x: g * 3, y: g * 3, w: g * 10, h: g * 7 }),
    makeBox({ assetId: 'tile_marble', x: g * 13, y: g * 4, w: g * 6, h: g * 5 }),
  ]);
  const base = newLayer('Base Cavern & Terrain', 'Environment', [
    makeBox({ assetId: 'tile_cobble', x: 0, y: 0, w: 22 * g, h: 15 * g, wallThickness: 0 }),
  ]);
  return {
    ...createDoc({ title: 'The Sunken Tavern', cols: 22, rows: 15, baseFill: null }),
    layers: ensureGlobals([lights, objects, walls, rooms, base]),
  };
}

// ---------------------------------------------------------------- loading / migration

const BLEND: BlendMode[] = ['source-over', 'multiply', 'screen', 'overlay', 'lighten', 'darken', 'soft-light'];
const SHADOW: ShadowShape[] = ['auto', 'circle', 'rect', 'custom'];
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const color = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v) ? v : d);
const points = (v: unknown): Pt[] => (Array.isArray(v)
  ? v.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)).map((p) => ({ x: p.x as number, y: p.y as number, ...(typeof p.seed === 'number' ? { seed: p.seed } : {}) }))
  : []);

/** Rebuilds an element from untrusted JSON. Returns null for unknown or unusable elements. */
export function normalizeElement(raw: unknown): MapElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const base = {
    id: str(r.id, '') || uid(),
    name: typeof r.name === 'string' ? r.name : undefined,
    hidden: r.hidden === true ? true : undefined,
    opacity: clamp(num(r.opacity, 100), 0, 100),
    height: num(r.height, r.type === 'wall' || r.type === 'wallbox' || r.type === 'wallpath' || r.type === 'portal' ? 10 : 0),
    dropShadow: bool(r.dropShadow, false),
    shadowBlur: clamp(num(r.shadowBlur, 12), 0, 100),
    blocksLight: bool(r.blocksLight, false),
  };
  switch (r.type) {
    case 'box': return { ...base, type: 'box', x: num(r.x, 0), y: num(r.y, 0), w: num(r.w, 70), h: num(r.h, 70), assetId: str(r.assetId, 'tile_cobble'), wallAssetId: str(r.wallAssetId, 'wall_stone'), autoWall: bool(r.autoWall, false), wallThickness: num(r.wallThickness, 14) };
    case 'wallbox': return { ...base, type: 'wallbox', x: num(r.x, 0), y: num(r.y, 0), w: num(r.w, 70), h: num(r.h, 70), assetId: str(r.assetId, 'wall_stone'), thickness: num(r.thickness, 14) };
    case 'wall': return { ...base, type: 'wall', x1: num(r.x1, 0), y1: num(r.y1, 0), x2: num(r.x2, 70), y2: num(r.y2, 0), assetId: str(r.assetId, 'wall_stone'), thickness: num(r.thickness, 14) };
    case 'label': {
      const fonts = ['sans', 'serif', 'mono', 'hand'];
      return { ...base, type: 'label', x: num(r.x, 0), y: num(r.y, 0), text: str(r.text, '').slice(0, 2000), size: clamp(num(r.size, 28), 6, 400), color: color(r.color, '#f5f1e6'), outline: r.outline === '' ? '' : color(r.outline, '#000000'), font: (fonts.includes(str(r.font, 'serif')) ? str(r.font, 'serif') : 'serif') as LabelFont, bold: bool(r.bold, true), rotation: num(r.rotation, 0), aboveLight: bool(r.aboveLight, true), gmOnly: bool(r.gmOnly, false) };
    }
    case 'wallpath': {
      const pts = points(r.points);
      if (pts.length < 2) return null;
      return { ...base, type: 'wallpath', points: pts, closed: bool(r.closed, false) && pts.length >= 3, smooth: bool(r.smooth, false), assetId: str(r.assetId, 'wall_stone'), thickness: clamp(num(r.thickness, 14), 2, 80) };
    }
    case 'stairs': {
      const dir = r.dir === 'down' ? 'down' : 'up';
      const style = (['stone', 'wood', 'spiral'].includes(str(r.style, '')) ? str(r.style, '') : 'stone') as StairsStyle;
      const h = clamp(num(r.h, 140), 20, 2000);
      return { ...base, type: 'stairs', x: num(r.x, 0), y: num(r.y, 0), rotation: num(r.rotation, 0), w: clamp(num(r.w, 140), 20, 2000), h, dir, style, steps: Math.round(clamp(num(r.steps, Math.round(h / 20)), 2, 60)), linkId: typeof r.linkId === 'string' ? r.linkId : undefined, assetId: typeof r.assetId === 'string' && r.assetId ? r.assetId : undefined };
    }
    case 'emitter': {
      const layers = normalizeFxLayers(r.layers), pts = normalizeFxPoints(r.pts);
      const ov = Array.isArray(r.ov) ? r.ov.filter((k): k is string => typeof k === 'string').slice(0, 80) : undefined;
      const e: EmitterEl = { ...base, type: 'emitter', x: num(r.x, 0), y: num(r.y, 0), assetId: str(r.assetId, 'fx_smoke'), seed: Math.floor(num(r.seed, 1)), ...normalizeFxParams(r) };
      if (layers) e.layers = layers;
      if (pts) e.pts = pts;
      if (ov?.length) e.ov = ov;
      return e;
    }
    case 'portal': {
      const kinds = ['door', 'double', 'window', 'arch', 'gate', 'secret', 'opening'];
      const kind = (kinds.includes(str(r.kind, 'door')) ? str(r.kind, 'door') : 'door') as PortalKind;
      return { ...base, type: 'portal', x: num(r.x, 0), y: num(r.y, 0), rotation: num(r.rotation, 0), w: clamp(num(r.w, 70), 10, 1000), thickness: clamp(num(r.thickness, 14), 2, 80), kind, style: ((['wood', 'banded', 'iron', 'stone', 'glass', 'barred', 'shuttered'].includes(str(r.style, '')) ? str(r.style, '') : PORTAL_DEFAULTS[kind].style) as PortalStyle), open: bool(r.open, false), flip: bool(r.flip, false), cutsWall: bool(r.cutsWall, true), color: color(r.color, '#8a5a2b'), assetId: typeof r.assetId === 'string' && r.assetId ? r.assetId : undefined };
    }
    case 'polygon': {
      const pts = points(r.points);
      if (pts.length < 3) return null;
      return { ...base, type: 'polygon', points: pts, assetId: str(r.assetId, 'tile_cobble'), wallAssetId: str(r.wallAssetId, 'wall_stone'), autoWall: bool(r.autoWall, false), wallThickness: num(r.wallThickness, 14) };
    }
    case 'terrain': {
      const pts = points(r.points).map((p, i) => ({ x: p.x, y: p.y, seed: (p as { seed?: number }).seed ?? ((i * 0.6180339) % 1) }));
      if (!pts.length) return null;
      const tip = str(r.brushTip, 'soft');
      return { ...base, type: 'terrain', points: pts, assetId: str(r.assetId, 'tile_grass'), brushTip: (['soft', 'hard', 'splatter', 'stipple', 'chalk'].includes(tip) ? tip : 'soft') as 'soft', brushSize: clamp(num(r.brushSize, 120), 4, 1000), softness: clamp(num(r.softness, 0.65), 0, 1) };
    }
    case 'stamp': {
      const ss = str(r.shadowShape, 'auto') as ShadowShape;
      return { ...base, type: 'stamp', x: num(r.x, 0), y: num(r.y, 0), w: clamp(num(r.w, 70), 1, 5000), h: clamp(num(r.h, 70), 1, 5000), rotation: num(r.rotation, 0), assetId: str(r.assetId, ''), shadowShape: SHADOW.includes(ss) ? ss : 'auto', ...(r.clipRoom === false ? { clipRoom: false } : {}) };
    }
    case 'light': return { ...base, type: 'light', x: num(r.x, 0), y: num(r.y, 0), color: color(r.color, '#ff9838'), radius: clamp(num(r.radius, 280), 10, 4000), intensity: clamp(num(r.intensity, 1), 0, 2), size: clamp(num(r.size, 10), 0, 200) };
    default: return null;
  }
}

const okMask = (v: unknown): boolean => typeof v === 'string' && v.startsWith('data:image/png;base64,') && v.length < 12_000_000;

function normalizeLayer(raw: unknown): Layer | null {
  if (!raw || typeof raw !== 'object') return null;
  const l = raw as Record<string, unknown>;
  const bm = str(l.blendMode, 'source-over') as BlendMode;
  return {
    id: str(l.id, '') || uid('lyr'),
    ...(l.global === 'lighting' || l.global === 'fx' || l.global === 'placeables' ? { global: l.global } : {}),
    name: str(l.name, 'Layer'),
    group: str(l.group, '').split('/').map((s) => s.trim()).filter(Boolean).map(cleanName).join('/'),
    visible: bool(l.visible, true),
    locked: bool(l.locked, false),
    opacity: clamp(num(l.opacity, 100), 0, 100),
    ...(l.clip === true ? { clip: true } : {}),
    ...(okMask(l.mask) ? { mask: l.mask as string } : {}),
    blendMode: BLEND.includes(bm) ? bm : 'source-over',
    elements: (Array.isArray(l.elements) ? l.elements : []).map(normalizeElement).filter((e): e is MapElement => !!e),
  };
}

/** Accepts v1 (original single-file app) and v2 documents; anything missing gets safe defaults. */
export function normalizeDoc(raw: unknown): MapDoc {
  if (!raw || typeof raw !== 'object') throw new Error('Not a battlemap document.');
  const r = raw as Record<string, unknown>;
  const layersRaw = r.layers;
  if (!Array.isArray(layersRaw)) throw new Error('Document has no layers.');
  const base = createDoc();
  const sun = (r.sunlight && typeof r.sunlight === 'object' ? r.sunlight : {}) as Record<string, unknown>;
  const lit = (r.lighting && typeof r.lighting === 'object' ? r.lighting : {}) as Record<string, unknown>;
  const gridSize = clamp(num(r.gridSize, DEFAULT_GRID), 20, 300);
  const doc: MapDoc = {
    title: str(r.title ?? r.mapTitle, 'Untitled Battlemap').replace(/\.dps(\.json)?$/i, ''),
    cols: clamp(Math.round(num(r.cols, 24)), MIN_SQUARES, MAX_SQUARES),
    rows: clamp(Math.round(num(r.rows, 16)), MIN_SQUARES, MAX_SQUARES),
    gridSize,
    gridColor: color(r.gridColor, base.gridColor),
    gridOpacity: clamp(num(r.gridOpacity, base.gridOpacity), 0, 1),
    ambientColor: color(r.ambientColor, base.ambientColor),
    ambientDarkness: clamp(num(r.ambientDarkness, base.ambientDarkness), 0, 1),
    lighting: {
      mode: (['fast', 'raytraced'].includes(str(lit.mode, '')) ? str(lit.mode, '') : 'fast') as LightingSettings['mode'],
      quality: (['low', 'medium', 'high', 'ultra'].includes(str(lit.quality, '')) ? str(lit.quality, '') : 'medium') as LightingSettings['quality'],
      glow: clamp(num(lit.glow, 0.5), 0, 1), bounce: clamp(num(lit.bounce, 0), 0, 1),
    },
    sunlight: {
      enabled: bool(sun.enabled, false), color: color(sun.color, '#fff1c2'),
      intensity: clamp(num(sun.intensity, 0.55), 0, 1), angle: num(sun.angle, 135), shadowLength: clamp(num(sun.shadowLength, 85), 0, 500),
    },
    layers: layersRaw.map(normalizeLayer).filter((l): l is Layer => !!l),
  };
  const world = normalizeWorld(r.world);
  if (world) doc.world = world;
  if (typeof r.fxScale === 'number' && r.fxScale > 0 && r.fxScale < 1) doc.fxScale = Math.round(r.fxScale * 100) / 100;
  if (!doc.layers.length) doc.layers.push(newLayer('Layer 1', ''));
  if (r.worldOff === true) doc.worldOff = true;
  if (Array.isArray(r.levels) && r.levels.length > 1) {
    const active = clamp(Math.round(num(r.activeLevel, 0)), 0, r.levels.length - 1);
    doc.levels = r.levels.map((lv: Record<string, unknown>, i: number) => ({
      id: str(lv?.id, '') || uid('lvl'),
      name: str(lv?.name, `Level ${i + 1}`).slice(0, 60),
      // the active level's saved copy is ignored: `layers` above is authoritative
      layers: i === active ? doc.layers : (Array.isArray(lv?.layers) ? lv.layers : []).map(normalizeLayer).filter((l: Layer | null): l is Layer => !!l),
    }));
    doc.levels.forEach((lv) => { if (!lv.layers.length) lv.layers.push(newLayer('Layer 1', '')); });
    doc.activeLevel = active;
  }
  ensureGlobals(doc.layers);
  doc.levels?.forEach((lv) => { if (lv.layers !== doc.layers) ensureGlobals(lv.layers); });
  regroup(doc.layers);
  doc.levels?.forEach((lv) => { if (lv.layers !== doc.layers) regroup(lv.layers); });
  if (r.groups && typeof r.groups === 'object') {
    const g: NonNullable<MapDoc['groups']> = {};
    for (const [k, v] of Object.entries(r.groups as Record<string, Record<string, unknown>>)) {
      if (!v || typeof v !== 'object' || !doc.layers.some((l) => within(l.group, k)) && !doc.levels?.some((lv) => lv.layers.some((l) => within(l.group, k)))) continue;
      const bm = str(v.blend, 'source-over') as BlendMode;
      const o: { opacity?: number; blend?: BlendMode; mask?: string } = {};
      if (okMask(v.mask)) o.mask = v.mask as string;
      if (typeof v.opacity === 'number') o.opacity = clamp(v.opacity, 0, 100);
      if (BLEND.includes(bm) && bm !== 'source-over') o.blend = bm;
      if (o.opacity !== undefined || o.blend || o.mask) g[k] = o;
    }
    if (Object.keys(g).length) doc.groups = g;
  }
  // Guarantee unique ids (hand-edited or merged files).
  const seen = new Set<string>();
  for (const lv of doc.levels?.map((x) => x.layers) ?? [doc.layers]) {
    for (const l of lv) {
      if (seen.has(l.id)) l.id = uid('lyr');
      seen.add(l.id);
      for (const e of l.elements) { if (seen.has(e.id)) e.id = uid(); seen.add(e.id); }
    }
  }
  return doc;
}
