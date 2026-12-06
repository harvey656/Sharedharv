import { diag } from '../core/diag';
import type { TerrainEl } from '../core/types';
import type { AssetLibrary } from '../assets/library';
import { scaleOf } from './surface';

interface Bitmap { canvas: HTMLCanvasElement; x: number; y: number; w: number; h: number }

const cache = new Map<string, { key: string; bmp: Bitmap }>();
const MAX_PIXELS = 96_000_000;
let cachedPixels = 0;

function hashStroke(el: TerrainEl, level: number, libVersion: number): string {
  let h = 2166136261;
  const mix = (n: number) => { h ^= Math.round(n * 4) | 0; h = Math.imul(h, 16777619); };
  for (const p of el.points) { mix(p.x); mix(p.y); mix(p.seed * 1000); }
  return `${el.assetId}|${el.brushTip}|${el.brushSize}|${el.softness}|${el.points.length}|${level}|${libVersion}|${h >>> 0}`;
}

/** Renders a feathered alpha mask for the stroke and fills it with the tile texture. */
function buildBitmap(el: TerrainEl, assets: AssetLibrary, level: number): Bitmap {
  const radius = el.brushSize / 2;
  const tip = el.brushTip;
  const softness = tip === 'hard' ? 0 : el.softness;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of el.points) {
    if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
  }
  const pad = radius * 1.6 + 8;
  minX = Math.floor(minX - pad); minY = Math.floor(minY - pad);
  maxX = Math.ceil(maxX + pad); maxY = Math.ceil(maxY + pad);
  const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY);
  while (level > 1 && w * h * level * level > 24_000_000) level--;

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * level); canvas.height = Math.ceil(h * level);
  const c = canvas.getContext('2d')!;
  c.setTransform(level, 0, 0, level, -minX * level, -minY * level);

  const dab = (x: number, y: number, r: number, feather: number, alpha = 1) => {
    if (feather <= 0.02) c.fillStyle = `rgba(255,255,255,${alpha})`;
    else {
      const inner = Math.max(0, r * (1 - feather * 0.96));
      const g = c.createRadialGradient(x, y, inner, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${alpha})`);
      g.addColorStop(0.5, `rgba(255,255,255,${alpha * (1 - feather * 0.35)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
    }
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  };
  const step = Math.max(4, radius * 0.22);
  const along = (fn: (x: number, y: number) => void) => {
    const pts = el.points;
    fn(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
      for (let s = 1; s <= n; s++) fn(a.x + ((b.x - a.x) * s) / n, a.y + ((b.y - a.y) * s) / n);
    }
  };

  if (tip === 'soft' || tip === 'hard') {
    along((x, y) => dab(x, y, radius, softness));
  } else if (tip === 'chalk') {
    c.fillStyle = '#fff';
    const side = radius * 1.65;
    if (softness > 0.03) { c.shadowColor = '#fff'; c.shadowBlur = radius * softness * 0.7 * level; }
    const inner = Math.max(4, side * (1 - softness * 0.45));
    along((x, y) => c.fillRect(x - inner / 2, y - inner / 2, inner, inner));
    c.shadowBlur = 0; c.shadowColor = 'transparent';
  } else if (tip === 'splatter') {
    el.points.forEach((pt, idx) => {
      const seed = (pt.seed || (idx + 1) * 0.37) * 1000;
      dab(pt.x, pt.y, radius * 0.65, softness * 0.85, 0.95);
      for (let s = 0; s < 7; s++) {
        const a = (((seed + s * 57) % 360) * Math.PI) / 180;
        const d = radius * (0.45 + ((seed + s * 23) % 55) / 100);
        const r = radius * (0.12 + ((seed + s * 13) % 22) / 100);
        dab(pt.x + Math.cos(a) * d, pt.y + Math.sin(a) * d, r, softness * 0.75, 0.9);
      }
    });
  } else if (tip === 'stipple') {
    el.points.forEach((pt, idx) => {
      const seed = (pt.seed || (idx + 1) * 0.61) * 1000;
      for (let s = 0; s < 12; s++) {
        const a = (((seed + s * 83) % 360) * Math.PI) / 180;
        const d = radius * (((seed + s * 41) % 92) / 100);
        const r = radius * (0.12 + ((seed + s * 19) % 18) / 100);
        dab(pt.x + Math.cos(a) * d, pt.y + Math.sin(a) * d, r, softness * 0.8, 0.9);
      }
    });
  }

  // Keep the tile texture only where the mask exists. Texture stays world-aligned.
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = assets.pattern(el.assetId) ?? '#3a5a40';
  c.fillRect(minX, minY, w, h);
  return { canvas, x: minX, y: minY, w, h };
}

export function drawTerrain(ctx: CanvasRenderingContext2D, el: TerrainEl, assets: AssetLibrary): void {
  if (!el.points.length) return;
  const s = scaleOf(ctx);
  const level = s <= 1.05 ? 1 : s <= 2.05 ? 2 : 3;
  const key = hashStroke(el, level, assets.artRev(el.assetId));
  let entry = cache.get(el.id);
  if (!entry || entry.key !== key) {
    if (entry) cachedPixels -= entry.bmp.canvas.width * entry.bmp.canvas.height;
    entry = { key, bmp: diag.time('terrain rebuild', () => buildBitmap(el, assets, level), 8, () => `${el.points.length} dabs, ${el.brushSize}px, level ${level}`) };
    cachedPixels += entry.bmp.canvas.width * entry.bmp.canvas.height;
  } else cache.delete(el.id); // re-insert => most recently used
  cache.set(el.id, entry);
  while (cachedPixels > MAX_PIXELS && cache.size > 1) {
    const [oldKey, old] = cache.entries().next().value!;
    if (oldKey === el.id) break;
    cachedPixels -= old.bmp.canvas.width * old.bmp.canvas.height;
    cache.delete(oldKey);
  }
  const { canvas, x, y, w, h } = entry.bmp;
  ctx.save();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
  ctx.drawImage(canvas, x, y, w, h);
  ctx.restore();
}

/** Drops a stroke's cached bitmap (called when elements are deleted). */
export function forgetTerrain(id: string): void {
  const e = cache.get(id);
  if (e) { cachedPixels -= e.bmp.canvas.width * e.bmp.canvas.height; cache.delete(id); }
}
