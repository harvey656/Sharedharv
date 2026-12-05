import type { LightEl, LightingQuality, MapDoc } from '../core/types';
import type { AssetLibrary } from '../assets/library';
import type { Occluder } from '../core/elements';
import { clipRay, hexToRgb, pointInPolygon, pointToSegmentDist } from '../core/geometry';
import { diskSample, polygonArea, visibilityPolygon, type Seg } from '../core/visibility';
import { drawWallMask } from './elements';
import { blitSurface, getSurface, scaleOf } from './surface';

/*
 * Lighting model
 * --------------
 * Everything is composited as a *light map*: ambient (+ sun) as the base, each light added on top, and the
 * finished map multiplied over the painted scene. Lit areas therefore show the artwork at (up to) its true
 * brightness instead of being washed out by additive white, and unlit areas fall to a tinted ambient.
 *
 * Shadows come from ray casting: a visibility polygon from the light for everything taller than the light,
 * plus finite shadow quads for shorter objects. In ray-traced mode the source has a physical size and the
 * shadow mask is averaged over many samples across it (soft penumbrae). Quality sets the sample count.
 */

const PRESETS: Record<LightingQuality, { samples: number; mask: number; sun: number; cap: number }> = {
  low: { samples: 6, mask: 192, sun: 1, cap: 640 },
  medium: { samples: 16, mask: 320, sun: 3, cap: 1024 },
  high: { samples: 32, mask: 512, sun: 5, cap: 1536 },
  ultra: { samples: 64, mask: 768, sun: 9, cap: 2048 },
};

let interactive = false;
/** While the user drags things around, lighting drops to a cheap preview so editing stays responsive. */
export function setLightingInteractive(v: boolean): void { interactive = v; }

interface Cfg { raytraced: boolean; quality: LightingQuality; samples: number; mask: number; sun: number; cap: number; glow: number; bounce: number }

function resolve(doc: MapDoc, override?: LightingQuality, live = true): Cfg {
  const s = doc.lighting ?? { mode: 'fast', quality: 'medium', glow: 0.5, bounce: 0 };
  const raytraced = s.mode === 'raytraced';
  const quality = override ?? s.quality;
  const p = PRESETS[quality];
  const lowRes = live && interactive;
  return {
    raytraced, quality,
    samples: lowRes ? Math.min(4, p.samples) : p.samples,
    mask: lowRes ? 160 : p.mask,
    sun: lowRes ? 1 : p.sun,
    cap: lowRes ? 640 : p.cap,
    glow: s.glow, bounce: lowRes ? 0 : s.bounce,
  };
}

// ---------------------------------------------------------------- helpers

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rgbStr = (r: number, g: number, b: number, a = 1) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;

/** Smooth, physically-flavoured falloff: bright near the source, rolling off to exactly zero at the radius. */
const falloff = (t: number) => ((1 - t * t) ** 2) / (1 + 1.6 * t * t);

function paintFalloff(c: CanvasRenderingContext2D, light: LightEl, r: number, scale = 1) {
  const { r: cr, g: cg, b: cb } = hexToRgb(light.color || '#ff9838');
  const g = c.createRadialGradient(light.x, light.y, 0, light.x, light.y, r);
  const STOPS = 14;
  for (let i = 0; i <= STOPS; i++) {
    const t = i / STOPS, k = Math.min(1, t / 0.45); // the very core runs whiter, then settles to the light's colour
    g.addColorStop(t, rgbStr(mix(mix(cr, 255, 0.28), cr, k), mix(mix(cg, 255, 0.28), cg, k), mix(mix(cb, 255, 0.28), cb, k), falloff(t) * scale));
  }
  c.fillStyle = g;
  c.fillRect(light.x - r, light.y - r, r * 2, r * 2);
}

/** Ambient light level per channel: darkness blends white toward the ambient tint, then a curve deepens it. */
function ambientRGB(doc: MapDoc) {
  const c = hexToRgb(doc.ambientColor), d = doc.ambientDarkness;
  const f = (v: number) => 255 * Math.pow(1 - d + (v / 255) * d, 1.5);
  return { r: f(c.r), g: f(c.g), b: f(c.b) };
}

function hashOccluders(occ: Occluder[]): number {
  let h = 2166136261;
  for (const o of occ) {
    h = Math.imul(h ^ Math.round(o.x1 * 8), 16777619); h = Math.imul(h ^ Math.round(o.y1 * 8), 16777619);
    h = Math.imul(h ^ Math.round(o.x2 * 8), 16777619); h = Math.imul(h ^ Math.round(o.y2 * 8), 16777619);
    h = Math.imul(h ^ Math.round(o.height * 8), 16777619);
  }
  return h >>> 0;
}

function visibleRect(ctx: CanvasRenderingContext2D) {
  const inv = ctx.getTransform().invertSelf();
  const a = inv.transformPoint({ x: 0, y: 0 }), b = inv.transformPoint({ x: ctx.canvas.width, y: ctx.canvas.height });
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

const orient = (pts: { x: number; y: number }[]) => (polygonArea(pts) < 0 ? pts.reverse() : pts);

// ---------------------------------------------------------------- sun

function renderSun(L: CanvasRenderingContext2D, ctx: CanvasRenderingContext2D, doc: MapDoc, occluders: Occluder[], cfg: Cfg, lit: string, dark: string) {
  const sun = doc.sunlight;
  const mapW = doc.cols * doc.gridSize, mapH = doc.rows * doc.gridSize;
  const walls = occluders.filter((o) => !o.isStamp);
  const n = cfg.raytraced ? cfg.sun : 1;
  const spread = cfg.raytraced ? 0.09 : 0;

  const shadowPath = (angleDeg: number) => {
    const rad = (angleDeg * Math.PI) / 180;
    const baseX = Math.cos(rad) * sun.shadowLength, baseY = Math.sin(rad) * sun.shadowLength;
    const path = new Path2D();
    for (const seg of occluders) {
      const f = Math.max(0.15, seg.height / 10);
      const dx = baseX * f, dy = baseY * f;
      const e1 = seg.isStamp ? clipRay(seg.x1, seg.y1, seg.x1 + dx, seg.y1 + dy, walls, seg.owner) : { x: seg.x1 + dx, y: seg.y1 + dy };
      const e2 = seg.isStamp ? clipRay(seg.x2, seg.y2, seg.x2 + dx, seg.y2 + dy, walls, seg.owner) : { x: seg.x2 + dx, y: seg.y2 + dy };
      const quad = orient([{ x: seg.x1, y: seg.y1 }, { x: seg.x2, y: seg.y2 }, e2, e1]);
      quad.forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
      path.closePath();
    }
    return path;
  };

  if (n === 1) {
    L.fillStyle = dark; L.fill(shadowPath(sun.angle));
  } else {
    const m = getSurface('sunmask', ctx);
    m.ctx.globalCompositeOperation = 'lighter';
    m.ctx.fillStyle = `rgba(255,255,255,${1 / n})`;
    for (let i = 0; i < n; i++) m.ctx.fill(shadowPath(sun.angle + ((((i + 0.5) / n) - 0.5) * spread * 180) / Math.PI));
    m.ctx.globalCompositeOperation = 'source-in';
    m.ctx.setTransform(1, 0, 0, 1, 0, 0);
    m.ctx.fillStyle = dark; m.ctx.fillRect(0, 0, m.canvas.width, m.canvas.height);
    blitSurface(L, m);
  }

  // Tops of objects are in the sun even when their own shadow falls across them.
  L.fillStyle = lit;
  const done = new Set<string>();
  for (const o of occluders) {
    if (!o.poly || done.has(o.owner)) continue;
    done.add(o.owner);
    const p = new Path2D(); o.poly.forEach((q, i) => (i ? p.lineTo(q.x, q.y) : p.moveTo(q.x, q.y))); p.closePath();
    L.fill(p);
  }
  void mapW; void mapH;
}

// ---------------------------------------------------------------- per-light shadow bitmaps

interface Group { height: number; segs: Seg[]; poly?: { x: number; y: number }[] }
interface Prepared { tall: Seg[]; short: Group[] }

/** Splits nearby occluders into what blocks the light entirely and what only casts a finite shadow. */
function prepare(light: LightEl, occluders: Occluder[], reach: number): Prepared {
  const z = light.height ?? 7;
  const tall: Seg[] = [];
  const groups = new Map<string, Group>();
  for (const o of occluders) {
    if (o.poly && pointInPolygon(light.x, light.y, o.poly)) continue; // a torch on a brazier isn't shadowed by it
    if (pointToSegmentDist(light.x, light.y, o.x1, o.y1, o.x2, o.y2) > reach) continue;
    if (o.height >= z) tall.push(o);
    else {
      let g = groups.get(o.owner);
      if (!g) { g = { height: o.height, segs: [], poly: o.poly }; groups.set(o.owner, g); }
      g.segs.push(o);
    }
  }
  return { tall, short: [...groups.values()].sort((a, b) => a.height - b.height) };
}

let maskAcc: HTMLCanvasElement | null = null;
let maskSample: HTMLCanvasElement | null = null;
const sized = (c: HTMLCanvasElement | null, px: number) => {
  const cv = c ?? document.createElement('canvas');
  if (cv.width !== px || cv.height !== px) { cv.width = px; cv.height = px; }
  return cv;
};

function drawSample(c: CanvasRenderingContext2D, km: number, light: LightEl, ox: number, oy: number, r: number, prep: Prepared) {
  const z = light.height ?? 7;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  c.setTransform(km, 0, 0, km, -(light.x - r) * km, -(light.y - r) * km);
  c.fillStyle = '#fff';
  const vis = new Path2D();
  visibilityPolygon(ox, oy, prep.tall, r).forEach((p, i) => (i ? vis.lineTo(p.x, p.y) : vis.moveTo(p.x, p.y)));
  vis.closePath();
  c.fill(vis);

  const far = r * 25;
  for (const g of prep.short) {
    c.globalCompositeOperation = 'destination-out';
    for (const seg of g.segs) {
      const d = pointToSegmentDist(ox, oy, seg.x1, seg.y1, seg.x2, seg.y2);
      const proj = Math.max(18, Math.min(far, d * (g.height / Math.max(0.5, z - g.height)) * 1.35));
      const a1 = Math.hypot(seg.x1 - ox, seg.y1 - oy) || 1, a2 = Math.hypot(seg.x2 - ox, seg.y2 - oy) || 1;
      const d1x = (seg.x1 - ox) / a1, d1y = (seg.y1 - oy) / a1, d2x = (seg.x2 - ox) / a2, d2y = (seg.y2 - oy) / a2;
      let mx = d1x + d2x, my = d1y + d2y;
      const ml = Math.hypot(mx, my);
      if (ml < 1e-6) { mx = -d1y; my = d1x; } else { mx /= ml; my /= ml; }
      c.beginPath();
      c.moveTo(seg.x1, seg.y1); c.lineTo(seg.x2, seg.y2);
      c.lineTo(seg.x2 + d2x * proj, seg.y2 + d2y * proj);
      c.lineTo((seg.x1 + seg.x2) / 2 + mx * proj * 1.15, (seg.y1 + seg.y2) / 2 + my * proj * 1.15);
      c.lineTo(seg.x1 + d1x * proj, seg.y1 + d1y * proj);
      c.closePath();
      c.fill();
    }
    if (g.poly) { // the top of a low object is above nothing: it stays lit unless a taller wall shades it
      c.save();
      c.globalCompositeOperation = 'source-over';
      c.clip(vis);
      const p = new Path2D(); g.poly.forEach((q, i) => (i ? p.lineTo(q.x, q.y) : p.moveTo(q.x, q.y))); p.closePath();
      c.clip(p);
      c.fillRect(light.x - r, light.y - r, r * 2, r * 2);
      c.restore();
    }
  }
}

function buildLightBitmap(light: LightEl, occluders: Occluder[], px: number, canvas: HTMLCanvasElement, cfg: Cfg) {
  const r = light.radius || 280;
  const size = cfg.raytraced ? Math.max(0, light.size ?? 10) : 0;
  const n = size > 0.5 ? cfg.samples : 1;
  const maskPx = cfg.raytraced ? Math.max(32, Math.min(px, cfg.mask)) : px;
  const km = maskPx / (2 * r);
  const prep = prepare(light, occluders, r * 1.15 + size);

  maskAcc = sized(maskAcc, maskPx);
  const acc = maskAcc.getContext('2d')!;
  if (n === 1) drawSample(acc, km, light, light.x, light.y, r, prep);
  else {
    maskSample = sized(maskSample, maskPx);
    const s = maskSample.getContext('2d')!;
    acc.setTransform(1, 0, 0, 1, 0, 0); acc.globalCompositeOperation = 'source-over'; acc.clearRect(0, 0, maskPx, maskPx);
    for (let i = 0; i < n; i++) {
      const o = diskSample(i, n, size);
      drawSample(s, km, light, light.x + o.x, light.y + o.y, r, prep);
      acc.setTransform(1, 0, 0, 1, 0, 0); acc.globalCompositeOperation = 'lighter'; acc.globalAlpha = 1 / n;
      acc.drawImage(maskSample, 0, 0);
      acc.globalAlpha = 1;
    }
  }

  if (canvas.width !== px || canvas.height !== px) { canvas.width = px; canvas.height = px; }
  const l = canvas.getContext('2d')!;
  const k = px / (2 * r);
  l.setTransform(1, 0, 0, 1, 0, 0); l.globalCompositeOperation = 'source-over'; l.clearRect(0, 0, px, px);
  l.setTransform(k, 0, 0, k, -(light.x - r) * k, -(light.y - r) * k);
  paintFalloff(l, light, r);
  l.setTransform(1, 0, 0, 1, 0, 0);
  l.globalCompositeOperation = 'destination-in';
  l.imageSmoothingEnabled = true; l.imageSmoothingQuality = 'high';
  l.drawImage(maskAcc, 0, 0, px, px);
  l.globalCompositeOperation = 'source-over';
}

const lightCache = new Map<string, { key: string; canvas: HTMLCanvasElement }>();
const MAX_CACHE_PIXELS = 64_000_000;
let cachePixels = 0;
let scratch: HTMLCanvasElement | null = null;

function lightBitmap(ctx: CanvasRenderingContext2D, light: LightEl, occluders: Occluder[], occHash: number, live: boolean, cfg: Cfg): HTMLCanvasElement {
  const r = light.radius || 280;
  const cap = cfg.cap;
  if (!live) {
    scratch = sized(scratch, Math.max(2, Math.ceil(2 * r * Math.min(scaleOf(ctx), cap / (2 * r)))));
    buildLightBitmap(light, occluders, scratch.width, scratch, cfg);
    return scratch;
  }
  // Bucket the scale in steps of sqrt(2) so wheel-zooming doesn't invalidate the cache on every tick.
  const dev = Math.min(2 ** (Math.ceil(Math.log2(scaleOf(ctx)) * 2) / 2), cap / (2 * r));
  const px = Math.max(2, Math.ceil(2 * r * dev));
  const key = `${light.x}|${light.y}|${r}|${light.color}|${light.height}|${light.size}|${px}|${occHash}|${cfg.raytraced}|${cfg.samples}|${cfg.mask}`;
  let entry = lightCache.get(light.id);
  if (!entry || entry.key !== key) {
    if (entry) cachePixels -= entry.canvas.width * entry.canvas.height;
    const c = entry?.canvas ?? document.createElement('canvas');
    buildLightBitmap(light, occluders, px, c, cfg);
    entry = { key, canvas: c };
    cachePixels += c.width * c.height;
  } else lightCache.delete(light.id);
  lightCache.set(light.id, entry);
  while (cachePixels > MAX_CACHE_PIXELS && lightCache.size > 1) {
    const [oldId, old] = lightCache.entries().next().value!;
    if (oldId === light.id) break;
    cachePixels -= old.canvas.width * old.canvas.height;
    lightCache.delete(oldId);
  }
  return entry.canvas;
}

const strength = (l: LightEl) => ((l.opacity ?? 100) / 100) * (l.intensity ?? 1);

// ---------------------------------------------------------------- frame

export function renderLighting(
  ctx: CanvasRenderingContext2D, doc: MapDoc, assets: AssetLibrary, lights: LightEl[], occluders: Occluder[],
  live = true, qualityOverride?: LightingQuality,
) {
  const mapW = doc.cols * doc.gridSize, mapH = doc.rows * doc.gridSize;
  const sunOn = doc.sunlight.enabled;
  if (!sunOn && !lights.length && doc.ambientDarkness <= 0) return;
  const cfg = resolve(doc, qualityOverride, live);
  const amb = ambientRGB(doc);
  const sun = doc.sunlight, sc = hexToRgb(sun.color);
  const sunAmt = sunOn ? 0.9 * sun.intensity : 0;
  const litRGB = { r: Math.min(255, amb.r + sc.r * sunAmt), g: Math.min(255, amb.g + sc.g * sunAmt), b: Math.min(255, amb.b + sc.b * sunAmt) };
  const base = rgbStr(litRGB.r, litRGB.g, litRGB.b);

  const lm = getSurface('lightmap', ctx);
  const L = lm.ctx;
  L.fillStyle = base; L.fillRect(0, 0, mapW, mapH);
  if (sunOn) renderSun(L, ctx, doc, occluders, cfg, base, rgbStr(amb.r, amb.g, amb.b));

  const view = live ? visibleRect(ctx) : null;
  const occHash = live ? hashOccluders(occluders) : 0;
  const shown = lights.filter((light) => {
    const r = light.radius || 280;
    return !(view && (light.x + r < view.x0 || light.x - r > view.x1 || light.y + r < view.y0 || light.y - r > view.y1)) && strength(light) > 0.001;
  });

  const bitmaps = new Map<string, HTMLCanvasElement>();
  if (shown.length) {
    const ls = getSurface('lights', ctx);
    const c = ls.ctx;
    c.globalCompositeOperation = 'lighter';
    for (const light of shown) {
      const r = light.radius || 280;
      const bmp = lightBitmap(ctx, light, occluders, occHash, live, cfg);
      // When not live the bitmap is a shared scratch canvas, so each light must be drawn before the next is built.
      let remaining = strength(light);
      while (remaining > 0.001) { c.globalAlpha = Math.min(1, remaining); c.drawImage(bmp, light.x - r, light.y - r, 2 * r, 2 * r); remaining -= 1; }
      c.globalAlpha = 1;
      if (live) bitmaps.set(light.id, bmp);
    }
    L.save(); L.setTransform(1, 0, 0, 1, 0, 0); L.globalCompositeOperation = 'lighter'; L.drawImage(ls.canvas, 0, 0); L.restore();

    if (cfg.raytraced && cfg.bounce > 0) { // soft indirect light: a heavily blurred copy of the light contribution
      const w = Math.max(8, Math.round(ls.canvas.width / 10)), h = Math.max(8, Math.round(ls.canvas.height / 10));
      const a = document.createElement('canvas'); a.width = w; a.height = h;
      const b = document.createElement('canvas'); b.width = Math.max(4, w >> 1); b.height = Math.max(4, h >> 1);
      const ac = a.getContext('2d')!, bc = b.getContext('2d')!;
      ac.imageSmoothingQuality = bc.imageSmoothingQuality = 'high';
      ac.drawImage(ls.canvas, 0, 0, w, h); bc.drawImage(a, 0, 0, b.width, b.height);
      L.save(); L.setTransform(1, 0, 0, 1, 0, 0); L.imageSmoothingEnabled = true; L.imageSmoothingQuality = 'high';
      L.globalCompositeOperation = 'lighter'; L.globalAlpha = cfg.bounce * 0.6;
      L.drawImage(b, 0, 0, ls.canvas.width, ls.canvas.height);
      L.restore();
    }
  }

  // Wall tops sit above most lights, so they only catch a share of the glow (and the sun) with no shadowing.
  if ((shown.length || sunOn) && occluders.some((o) => !o.isStamp)) {
    const caps = getSurface('caps', ctx).ctx;
    caps.fillStyle = base; caps.fillRect(0, 0, mapW, mapH);
    caps.globalCompositeOperation = 'lighter';
    for (const light of shown) {
      const r = light.radius || 280;
      caps.save(); caps.beginPath(); caps.rect(light.x - r, light.y - r, r * 2, r * 2); caps.clip();
      paintFalloff(caps, light, r, 0.4 * Math.min(1, strength(light)));
      caps.restore();
    }
    const mask = getSurface('capmask', ctx);
    drawWallMask(mask.ctx, doc, assets);
    caps.save(); caps.setTransform(1, 0, 0, 1, 0, 0); caps.globalCompositeOperation = 'destination-in';
    caps.drawImage(mask.canvas, 0, 0); caps.restore();
    L.save(); L.setTransform(1, 0, 0, 1, 0, 0); L.globalCompositeOperation = 'source-over';
    L.drawImage(caps.canvas, 0, 0);
    L.restore();
  }

  blitSurface(ctx, lm, 1, 'multiply');

  // A little bloom around each source keeps flames and gems feeling luminous without lifting the whole room.
  if (cfg.glow > 0 && shown.length) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const light of shown) {
      const r = (light.radius || 280) * 0.3, { r: cr, g: cg, b: cb } = hexToRgb(light.color || '#ff9838');
      const a = Math.min(1, strength(light)) * cfg.glow * 0.5;
      const g = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, r);
      g.addColorStop(0, rgbStr(mix(cr, 255, 0.5), mix(cg, 255, 0.5), mix(cb, 255, 0.5), a));
      g.addColorStop(0.35, rgbStr(cr, cg, cb, a * 0.45));
      g.addColorStop(1, rgbStr(cr, cg, cb, 0));
      ctx.fillStyle = g; ctx.fillRect(light.x - r, light.y - r, r * 2, r * 2);
    }
    ctx.restore();
  }
}
