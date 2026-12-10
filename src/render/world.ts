import type { MapDoc, World } from '../core/types';
import { isNeutral } from '../core/world';

let scratch: HTMLCanvasElement | null = null;
let grainTile: HTMLCanvasElement | null = null;

const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function grain(): HTMLCanvasElement {
  if (grainTile) return grainTile;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!, img = g.createImageData(128, 128), r = rng(7);
  for (let i = 0; i < img.data.length; i += 4) { const v = r() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0);
  return (grainTile = c);
}

function overlay(ctx: CanvasRenderingContext2D, mw: number, mh: number, color: string, alpha: number, op: GlobalCompositeOperation) {
  ctx.save(); ctx.globalCompositeOperation = op; ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.fillRect(0, 0, mw, mh); ctx.restore();
}

/** Colour grade (CSS-style filter on the map area), then tint, haze, weather, vignette and grain. `cycle` loops exactly over 0..1. */
export function drawWorld(ctx: CanvasRenderingContext2D, doc: MapDoc, cycle = 0): void {
  const w: World | undefined = doc.world;
  if (!w || doc.worldOff || isNeutral(w)) return;
  const gs = doc.gridSize, mw = doc.cols * gs, mh = doc.rows * gs;

  const f: string[] = [];
  if (w.brightness !== 100) f.push(`brightness(${w.brightness}%)`);
  if (w.contrast !== 100) f.push(`contrast(${w.contrast}%)`);
  if (w.saturation !== 100) f.push(`saturate(${w.saturation}%)`);
  if (w.hue !== 0) f.push(`hue-rotate(${w.hue}deg)`);
  if (w.sepia > 0) f.push(`sepia(${w.sepia}%)`);
  if (w.gray > 0) f.push(`grayscale(${w.gray}%)`);
  if (f.length && 'filter' in ctx) {
    const m = ctx.getTransform();
    const sx = Math.max(0, Math.floor(m.e)), sy = Math.max(0, Math.floor(m.f));
    const ex = Math.min(ctx.canvas.width, Math.ceil(m.e + mw * m.a)), ey = Math.min(ctx.canvas.height, Math.ceil(m.f + mh * m.d));
    if (ex > sx && ey > sy) {
      scratch ??= document.createElement('canvas');
      scratch.width = ex - sx; scratch.height = ey - sy;
      const sg = scratch.getContext('2d')!;
      sg.clearRect(0, 0, scratch.width, scratch.height);
      sg.drawImage(ctx.canvas, sx, sy, ex - sx, ey - sy, 0, 0, ex - sx, ey - sy);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(sx, sy, ex - sx, ey - sy);
      ctx.filter = f.join(' ');
      ctx.drawImage(scratch, sx, sy);
      ctx.restore();
    }
  }

  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, mw, mh); ctx.clip();
  if (w.temperature) overlay(ctx, mw, mh, w.temperature > 0 ? '#ff8c28' : '#3c82ff', (Math.abs(w.temperature) / 100) * 0.45, 'overlay');
  if (w.tint) overlay(ctx, mw, mh, w.tint > 0 ? '#ff3cc8' : '#3cdc5a', (Math.abs(w.tint) / 100) * 0.4, 'overlay');

  if (w.haze > 0) {
    overlay(ctx, mw, mh, w.hazeColor, (w.haze / 100) * 0.5, 'source-over');
    const r = rng(11), R = Math.max(mw, mh) * 0.35;
    for (let i = 0; i < 7; i++) {
      const x0 = r() * mw, y0 = r() * mh, k = 1 + Math.floor(r() * 2), ph = r();
      const x = x0 + Math.sin(Math.PI * 2 * (cycle * k + ph)) * R * 0.25;
      const gr = ctx.createRadialGradient(x, y0, 0, x, y0, R);
      gr.addColorStop(0, w.hazeColor); gr.addColorStop(1, w.hazeColor + '00');
      ctx.globalAlpha = (w.haze / 100) * 0.4; ctx.fillStyle = gr; ctx.fillRect(x - R, y0 - R, R * 2, R * 2);
    }
    ctx.globalAlpha = 1;
  }

  const u = gs / 70;
  if (w.rain > 0) {
    const n = Math.round((w.rain / 100) * (mw * mh) / 6000), r = rng(23);
    ctx.strokeStyle = 'rgba(205,220,255,0.55)'; ctx.lineWidth = Math.max(1, 1.3 * u); ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x0 = r() * (mw + 200) - 100, y0 = r() * mh, len = (14 + r() * 22) * u, k = 2 + Math.floor(r() * 2);
      const y = (y0 + cycle * mh * k) % mh;
      ctx.moveTo(x0, y); ctx.lineTo(x0 - len * 0.22, y + len);
    }
    ctx.stroke();
  }
  if (w.snow > 0) {
    const n = Math.round((w.snow / 100) * (mw * mh) / 9000), r = rng(31);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    for (let i = 0; i < n; i++) {
      const x0 = r() * mw, y0 = r() * mh, rad = (1.3 + r() * 2.4) * u, k = 1 + Math.floor(r() * 2), ph = r();
      const y = (y0 + cycle * mh * k) % mh, x = x0 + Math.sin(Math.PI * 2 * (cycle * k + ph)) * gs * 0.35;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    }
  }

  if (w.vignette > 0) {
    const R = Math.hypot(mw, mh) / 2;
    const g = ctx.createRadialGradient(mw / 2, mh / 2, R * 0.35, mw / 2, mh / 2, R);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${(w.vignette / 100) * 0.85})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, mw, mh);
  }
  if (w.grain > 0) {
    const pat = ctx.createPattern(grain(), 'repeat');
    if (pat) {
      const j = Math.floor(cycle * 24);
      ctx.save(); ctx.translate((j * 37) % 128, (j * 53) % 128);
      ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = (w.grain / 100) * 0.5; ctx.fillStyle = pat;
      ctx.fillRect(-128, -128, mw + 256, mh + 256); ctx.restore();
    }
  }
  ctx.restore();
}
