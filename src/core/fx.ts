import type { EmitterEl, FxArea, FxCurve, FxLayer, FxParams, FxRecipe, Pt } from './types';
import { mulberry32 } from '../assets/rng';
import { DEG, pointInPolygon } from './geometry';

/** Parameters for importing a plain image as a particle sprite. */
export const CUSTOM_FX: FxParams = {
  count: 30, radius: 30, length: 60, size0: 24, size1: 24, alpha: 0.8, angle: -90, fade: 0.5, colorA: '#ffffff', colorB: '#ffffff',
  tint: false, blend: 'normal', emissive: false, orient: false, turbulence: 0.6, lightRadius: 0, lightColor: '#ff9838',
};

export interface Particle { x: number; y: number; size: number; rot: number; alpha: number; t: number; hue: number; w: number }

/** Everything the particle math reads: an emitter, or one layer of an emitter merged onto it. */
export type EmitterLike = FxParams & { x: number; y: number; seed: number; assetId: string; pts?: Pt[] };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const frac = (v: number) => v - Math.floor(v);
export const MAX_PARTICLES = 6000;

let globalScale = 1;
/** The map-wide effects density (Map Settings); set before painting. */
export function setFxScale(k: number): void { globalScale = Math.max(0.02, Math.min(1, k || 1)); }
export const getFxScale = () => globalScale;

// ---------------------------------------------------------------- curves
export function sizeShape(t: number, c: FxCurve | undefined): number {
  switch (c) {
    case 'in': return t * t;
    case 'out': return Math.sqrt(t);
    case 'bell': return Math.sin(Math.PI * t);
    default: return t;
  }
}
export function alphaShape(t: number, fade: number, c: FxCurve | undefined): number {
  switch (c) {
    case 'in': return Math.min(1, t * 4) * Math.pow(1 - t, fade);
    case 'out': return Math.pow(1 - t, fade * 2);
    case 'bell': return Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.6);
    default: return Math.pow(1 - t, fade);
  }
}

// ---------------------------------------------------------------- spawn areas
export const areaOf = (el: { area?: FxArea; pts?: Pt[] }): FxArea => {
  const a = el.area ?? 'circle';
  if ((a === 'line' && (el.pts?.length ?? 0) < 2) || (a === 'poly' && (el.pts?.length ?? 0) < 3)) return 'circle';
  return a;
};

const pathLength = (pts: Pt[]) => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); return L; };
export const lineLength = (el: { pts?: Pt[] }) => pathLength(el.pts ?? []);

/** Point `s` px along a path, plus the direction there. */
function along(pts: Pt[], s: number): { x: number; y: number; a: number } {
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y, L = Math.hypot(dx, dy);
    if (s <= L || i === pts.length - 1) { const f = L ? Math.min(1, s / L) : 0; return { x: pts[i - 1].x + dx * f, y: pts[i - 1].y + dy * f, a: Math.atan2(dy, dx) }; }
    s -= L;
  }
  return { x: pts[0].x, y: pts[0].y, a: 0 };
}

/** Area covered by the spawn shape, px². Used to keep density when an effect is stretched. */
export function areaSize(el: { area?: FxArea; radius: number; aw?: number; ah?: number; pts?: Pt[] }): number {
  switch (areaOf(el)) {
    case 'rect': return Math.max(1, (el.aw ?? 140) * (el.ah ?? 140));
    case 'line': return Math.max(1, pathLength(el.pts!) * Math.max(8, el.radius * 2));
    case 'poly': { const p = el.pts!; let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i].x * q.y - q.x * p[i].y; } return Math.max(1, Math.abs(a) / 2); }
    default: return Math.max(1, Math.PI * Math.max(6, el.radius) ** 2);
  }
}

/** The particle count to use when a recipe made for `from` is placed over `to`, keeping the same density. */
export function scaledCount(count: number, from: number, to: number): number {
  return Math.max(1, Math.min(MAX_PARTICLES, Math.round(count * Math.min(400, Math.max(0.05, to / Math.max(1, from))))));
}

/** Deterministic snapshot of the effect: same seed, same picture, on screen and in exports. `cycle` (0..1) animates it. */
export function emitterParticles(el: EmitterLike, cycle?: number): Particle[] {
  const rnd = mulberry32(el.seed | 0), rb = mulberry32((el.seed ^ 0x5bd1e995) | 0), ra = mulberry32((el.seed ^ 0x2545f491) | 0);
  const n = Math.max(0, Math.min(MAX_PARTICLES, Math.round(el.count * globalScale)));
  const loops = Math.max(1, Math.min(6, Math.round(el.speed ?? 1)));
  const area = areaOf(el), pts = el.pts ?? [];
  const baseA = el.angle * DEG;
  const sizeVar = el.sizeVar ?? 0.3, alphaVar = el.alphaVar ?? 0.4;
  const swayPh = frac(((el.seed >>> 0) % 997) / 997);
  const pathL = area === 'line' ? pathLength(pts) : 0;
  let bx0 = 0, by0 = 0, bx1 = 0, by1 = 0;
  if (area === 'poly') { bx0 = Math.min(...pts.map((p) => p.x)); bx1 = Math.max(...pts.map((p) => p.x)); by0 = Math.min(...pts.map((p) => p.y)); by1 = Math.max(...pts.map((p) => p.y)); }
  const aw = el.aw ?? 140, ah = el.ah ?? 140, ar = (el.arot ?? 0) * DEG, car = Math.cos(ar), sar = Math.sin(ar);
  const stationary = el.length <= 0;
  const out: Particle[] = [];

  for (let i = 0; i < n; i++) {
    // The first seven draws keep the original sequence, so maps made before v2 look the same.
    const u0 = rnd();
    const ang = rnd() * Math.PI * 2, rr0 = Math.sqrt(rnd()), lat0 = rnd() - 0.5, sz = rnd(), al = rnd(), rt = rnd();
    const spreadR = rb() - 0.5, travelR = rb() * 2 - 1, flk = rb(), flPh = rb(), hue = rb() * 2 - 1;

    let u: number;
    if (cycle !== undefined) u = el.burst ? frac(cycle * loops + u0 * 0.12) : (u0 + cycle * loops) % 1;
    else u = el.burst ? Math.min(0.999, (el.phase ?? 0.5) + u0 * 0.12) : u0;
    const t = el.burst ? u : !stationary ? Math.pow(u, 1.35) : u;

    // where it is born
    let ox = 0, oy = 0, lineA = baseA, jx = 0, jy = 0;
    switch (area) {
      case 'rect': { const px = (ra() - 0.5) * aw, py = (ra() - 0.5) * ah; ox = px * car - py * sar; oy = px * sar + py * car; break; }
      case 'line': {
        const q = along(pts, ra() * pathL), off = (ra() - 0.5) * 2 * Math.max(0, el.radius);
        ox = q.x - Math.sin(q.a) * off; oy = q.y + Math.cos(q.a) * off; lineA = q.a;
        if (el.beam) { ox = q.x; oy = q.y; jx = -Math.sin(q.a) * off; jy = Math.cos(q.a) * off; }
        break;
      }
      case 'poly': {
        let px = (bx0 + bx1) / 2, py = (by0 + by1) / 2;
        for (let k = 0; k < 24; k++) { const cx = bx0 + ra() * (bx1 - bx0), cy = by0 + ra() * (by1 - by0); if (pointInPolygon(cx, cy, pts)) { px = cx; py = cy; break; } }
        ox = px; oy = py; break;
      }
      default: {
        const rr = el.radius * rr0 * (1 - 0.55 * (!stationary && !el.burst ? t : 0));
        ox = Math.cos(ang) * rr; oy = Math.sin(ang) * rr;
      }
    }

    // where it goes
    const swayA = el.sway ? el.sway * DEG * Math.sin(Math.PI * 2 * ((cycle ?? 0) * loops + swayPh)) : 0;
    const a = baseA + (el.spread ? spreadR * el.spread * DEG : 0) + swayA;
    const dx = Math.cos(a), dy = Math.sin(a);
    const travel = el.length * (1 + (el.speedVar ?? 0) * travelR);
    const reach = el.burst ? travel * (1 - (1 - t) * (1 - t)) : travel * Math.pow(t, 0.85);
    const lat = lat0 * 2 * el.turbulence * (el.radius + el.length * t * 0.32 + (area === 'rect' ? Math.min(aw, ah) * 0.1 : 0));
    let x = ox + dx * reach - dy * lat, y = oy + dy * reach + dx * lat;
    if (el.gravity) y += el.gravity * t * t;
    if (el.wind) x += el.wind * t;
    if (el.swirl) { const w = el.swirl * t * Math.PI * 2, c = Math.cos(w), s = Math.sin(w); const rx = x, ry = y; x = rx * c - ry * s; y = rx * s + ry * c; }
    if (cycle !== undefined && stationary && !el.burst) { // stationary clouds and motes drift in small closed loops
      const w = Math.min(el.radius * 0.18, el.size0 * 0.6) + 2, th = (u0 + cycle * loops) * Math.PI * 2;
      x += Math.cos(th) * w; y += Math.sin(th) * w;
    }
    x += el.x + jx; y += el.y + jy;

    // how it looks
    const size = lerp(el.size0, el.size1, sizeShape(t, el.sizeCurve)) * (1 - sizeVar + 2 * sizeVar * sz);
    const env = cycle === undefined ? 1 : Math.min(1, u / 0.1, (1 - u) / 0.1); // fade in and out so wrap-around is invisible
    let alpha = el.alpha * alphaShape(t, el.fade, el.alphaCurve) * (1 - alphaVar + alphaVar * al) * env;
    if (el.pulse) alpha *= cycle === undefined ? 1 - el.pulse * 0.25 : 1 - el.pulse * 0.5 * (1 - Math.cos(Math.PI * 2 * cycle * loops));
    if (el.flicker) {
      const k = 1 + Math.floor(flk * 3);
      alpha *= cycle === undefined ? 1 - el.flicker * flk : 1 - el.flicker * 0.5 * (1 + Math.sin(Math.PI * 2 * (cycle * loops * k + flPh)));
    }
    let rot = el.orient ? a + Math.PI / 2 + (rt - 0.5) * 0.9 : rt * Math.PI * 2;
    if (area === 'line' && el.beam) rot = lineA;
    if (el.spin) rot += el.spin * t * Math.PI * 2;
    out.push({ x, y, size, rot, alpha, t, hue, w: area === 'line' && el.beam ? pathL : 0 });
  }
  return out.sort((p, q) => q.t - p.t); // older first so fresh particles sit on top
}

// ---------------------------------------------------------------- layers and recipes
export const GEOM_KEYS = ['area', 'aw', 'ah', 'arot'] as const;
const PARAM_KEYS: (keyof FxParams)[] = [
  'count', 'radius', 'length', 'angle', 'size0', 'size1', 'alpha', 'fade', 'colorA', 'colorB', 'tint', 'blend', 'emissive', 'orient', 'turbulence', 'lightRadius', 'lightColor',
  'colorM', 'gravity', 'wind', 'swirl', 'spin', 'speedVar', 'spread', 'sizeVar', 'alphaVar', 'hueVar', 'sizeCurve', 'alphaCurve', 'burst', 'flicker', 'pulse', 'sway', 'speed', 'phase', 'lightIntensity',
  'area', 'aw', 'ah', 'arot', 'beam',
];
export const FX_PARAM_KEYS = PARAM_KEYS;

/** The main layer followed by the extra ones, each ready for emitterParticles. */
export function fxLayers(el: EmitterEl): EmitterLike[] {
  const out: EmitterLike[] = [el];
  (el.layers ?? []).forEach((l, i) => out.push({ ...el, ...l, seed: (el.seed + 7919 * (i + 1)) | 0, layers: undefined } as EmitterLike));
  return out;
}

/** The recipe part of an emitter (everything except position, seed and element bookkeeping). */
export function fxParamsOf(el: FxParams): FxParams {
  const out: Record<string, unknown> = {};
  for (const k of PARAM_KEYS) if ((el as unknown as Record<string, unknown>)[k] !== undefined) out[k] = (el as unknown as Record<string, unknown>)[k];
  return out as unknown as FxParams;
}
export function recipeOf(el: EmitterEl): FxRecipe {
  const r = fxParamsOf(el) as FxRecipe;
  if (el.layers?.length) r.layers = structuredClone(el.layers);
  return r;
}

/**
 * Copies an asset's recipe onto an effect. With `keepOverrides`, settings the user changed on this effect (listed in `ov`) are left alone;
 * layers follow the asset unless the effect has overridden `layers`.
 */
export function applyRecipe(el: EmitterEl, recipe: FxRecipe, keepOverrides: boolean): void {
  const keep = new Set(keepOverrides ? el.ov ?? [] : []);
  const rec = recipe as unknown as Record<string, unknown>, tgt = el as unknown as Record<string, unknown>;
  for (const k of PARAM_KEYS) {
    if (keep.has(k)) continue;
    if (GEOM_KEYS.includes(k as never) && el.ov?.includes('geom')) continue; // the user reshaped it on the map
    if (rec[k] === undefined) delete tgt[k]; else tgt[k] = rec[k];
  }
  if (!keep.has('layers')) { if (recipe.layers?.length) el.layers = structuredClone(recipe.layers); else delete el.layers; }
  if (!keepOverrides) el.ov = [];
}

export function fxExtent(el: EmitterLike & { layers?: FxLayer[] }): number {
  const area = areaOf(el);
  const reach = area === 'rect' ? Math.hypot(el.aw ?? 140, el.ah ?? 140) / 2 : area === 'circle' ? el.radius : Math.max(...(el.pts ?? [{ x: 0, y: 0 }]).map((p) => Math.hypot(p.x, p.y))) + el.radius;
  const own = reach + el.length * (1 + (el.speedVar ?? 0)) + el.size1 + el.size0 + Math.abs(el.gravity ?? 0) + Math.abs(el.wind ?? 0);
  return Math.max(own, ...(el.layers ?? []).map((l) => reach + l.length + l.size0 + l.size1 + Math.abs(l.gravity ?? 0) + Math.abs(l.wind ?? 0)));
}

/** Lights an effect adds to the scene (one per layer that has a light radius). */
export function fxLights(el: EmitterEl): { radius: number; color: string; intensity: number; size: number }[] {
  return fxLayers(el).filter((l) => l.lightRadius > 0).map((l) => ({ radius: l.lightRadius, color: l.lightColor, intensity: l.lightIntensity ?? 0.9, size: Math.max(6, l.radius * 0.6) }));
}

/** Particles an effect draws in total (all layers, after the map-wide scale). */
export const fxParticleCount = (el: EmitterEl): number => fxLayers(el).reduce((n, l) => n + Math.min(MAX_PARTICLES, Math.round(l.count * globalScale)), 0);

/** The spawn area's bounding box in world space (never smaller than a small grab target). */
export function fxFootprint(el: EmitterLike): { x: number; y: number; w: number; h: number } {
  let x0 = -20, y0 = -20, x1 = 20, y1 = 20;
  const grow = (x: number, y: number) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
  switch (areaOf(el)) {
    case 'rect': {
      const hw = (el.aw ?? 140) / 2, hh = (el.ah ?? 140) / 2, r = (el.arot ?? 0) * DEG, c = Math.cos(r), s = Math.sin(r);
      for (const [px, py] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) grow(px * c - py * s, px * s + py * c);
      break;
    }
    case 'line': case 'poly': for (const p of el.pts!) grow(p.x - el.radius, p.y - el.radius), grow(p.x + el.radius, p.y + el.radius); break;
    default: grow(-el.radius, -el.radius); grow(el.radius, el.radius);
  }
  return { x: el.x + x0, y: el.y + y0, w: x1 - x0, h: y1 - y0 };
}

export function fxHit(el: EmitterLike, wx: number, wy: number, tol: number): boolean {
  const lx = wx - el.x, ly = wy - el.y;
  if (Math.hypot(lx, ly) <= 22 + tol) return true;
  switch (areaOf(el)) {
    case 'rect': {
      const r = -(el.arot ?? 0) * DEG, c = Math.cos(r), s = Math.sin(r), px = lx * c - ly * s, py = lx * s + ly * c;
      return Math.abs(px) <= (el.aw ?? 140) / 2 + tol && Math.abs(py) <= (el.ah ?? 140) / 2 + tol;
    }
    case 'line': {
      const pts = el.pts!;
      for (let i = 1; i < pts.length; i++) {
        const ax = pts[i - 1].x, ay = pts[i - 1].y, bx = pts[i].x, by = pts[i].y, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
        const f = L2 ? Math.max(0, Math.min(1, ((lx - ax) * dx + (ly - ay) * dy) / L2)) : 0;
        if (Math.hypot(lx - (ax + dx * f), ly - (ay + dy * f)) <= Math.max(14, el.radius) + tol) return true;
      }
      return false;
    }
    case 'poly': return pointInPolygon(lx, ly, el.pts!);
    default: return Math.hypot(lx, ly) <= Math.max(22, el.radius) + tol;
  }
}

// ---------------------------------------------------------------- loading
const BLENDS = ['normal', 'screen', 'lighter', 'multiply', 'overlay'];
const CURVES = ['linear', 'in', 'out', 'bell'];
const AREAS = ['circle', 'rect', 'line', 'poly'];
const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v) ? v : d);
const cl = (v: unknown, d: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, typeof v === 'number' && Number.isFinite(v) ? v : d));
const has = (r: Record<string, unknown>, k: string) => typeof r[k] === 'number' && Number.isFinite(r[k] as number);

/** Validates a saved recipe (emitter, layer or asset default). Optional v2 settings stay absent unless the file had them. */
export function normalizeFxParams(r: Record<string, unknown>): FxParams {
  const o: FxParams = {
    count: Math.round(cl(r.count, 30, 0, MAX_PARTICLES)), radius: cl(r.radius, 20, 0, 4000), length: cl(r.length, 60, 0, 4000), angle: typeof r.angle === 'number' ? r.angle : -90,
    size0: cl(r.size0, 20, 1, 1600), size1: cl(r.size1, 20, 1, 1600), alpha: cl(r.alpha, 0.8, 0, 1), fade: cl(r.fade, 0.8, 0, 6),
    colorA: hex(r.colorA, '#ffffff'), colorB: hex(r.colorB, '#ffffff'), tint: typeof r.tint === 'boolean' ? r.tint : true,
    blend: BLENDS.includes(r.blend as string) ? (r.blend as FxParams['blend']) : 'normal',
    emissive: r.emissive === true, orient: r.orient === true, turbulence: cl(r.turbulence, 0.5, 0, 1),
    lightRadius: cl(r.lightRadius, 0, 0, 4000), lightColor: hex(r.lightColor, '#ff9838'),
  };
  if (typeof r.colorM === 'string') o.colorM = hex(r.colorM, '#ffffff');
  const nums: [keyof FxParams, number, number][] = [['gravity', -2000, 2000], ['wind', -2000, 2000], ['swirl', -8, 8], ['spin', -8, 8], ['speedVar', 0, 1], ['spread', 0, 360], ['sizeVar', 0, 1], ['alphaVar', 0, 1], ['hueVar', 0, 180], ['flicker', 0, 1], ['pulse', 0, 1], ['sway', 0, 90], ['speed', 1, 6], ['phase', 0, 1], ['lightIntensity', 0, 2], ['aw', 4, 8000], ['ah', 4, 8000], ['arot', -360, 360]];
  for (const [k, lo, hi] of nums) if (has(r, k)) (o as unknown as Record<string, number>)[k] = cl(r[k], 0, lo, hi);
  if (CURVES.includes(r.sizeCurve as string)) o.sizeCurve = r.sizeCurve as FxCurve;
  if (CURVES.includes(r.alphaCurve as string)) o.alphaCurve = r.alphaCurve as FxCurve;
  if (AREAS.includes(r.area as string)) o.area = r.area as FxArea;
  if (typeof r.burst === 'boolean') o.burst = r.burst;
  if (typeof r.beam === 'boolean') o.beam = r.beam;
  return o;
}

export function normalizeFxLayers(v: unknown): FxLayer[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: FxLayer[] = [];
  for (const raw of v.slice(0, 6)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const p = normalizeFxParams(r) as unknown as Record<string, unknown>;
    for (const k of GEOM_KEYS) delete p[k];
    out.push({ ...(p as unknown as FxLayer), assetId: typeof r.assetId === 'string' ? r.assetId : 'fx_smoke' });
  }
  return out.length ? out : undefined;
}

export function normalizeFxPoints(v: unknown): Pt[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const pts = v.filter((p): p is Pt => !!p && typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(0, 400).map((p) => ({ x: p.x, y: p.y }));
  return pts.length ? pts : undefined;
}

/** Records that settings were changed on this effect itself, so asset-default updates leave them alone. */
export function markOv(el: EmitterEl, ...keys: string[]): void {
  const s = new Set(el.ov ?? []);
  for (const k of keys) s.add(k);
  el.ov = [...s];
}

/** Puts one overridden setting (or `geom` / `layers`) back to the asset's default and stops overriding it. */
export function resetFxKey(el: EmitterEl, recipe: FxRecipe, key: string): void {
  const rec = recipe as unknown as Record<string, unknown>, tgt = el as unknown as Record<string, unknown>;
  const keys: string[] = key === 'geom' ? [...GEOM_KEYS, 'radius'] : key === 'layers' ? [] : [key];
  for (const k of keys) { if (rec[k] === undefined) delete tgt[k]; else tgt[k] = rec[k]; }
  if (key === 'layers') { if (recipe.layers?.length) el.layers = structuredClone(recipe.layers); else delete el.layers; }
  el.ov = (el.ov ?? []).filter((k) => k !== key);
}

/** Particles an effect draws at full density (before the map's density setting). */
export const fxRawCount = (el: EmitterEl): number => fxLayers(el).reduce((n, l) => n + Math.min(MAX_PARTICLES, Math.round(l.count)), 0);
