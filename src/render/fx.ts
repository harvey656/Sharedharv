import type { EmitterEl } from '../core/types';
import type { AssetLibrary } from '../assets/library';
import { emitterParticles, fxLayers, type EmitterLike } from '../core/fx';
import { hexToRgb } from '../core/geometry';

const STAGES = 6;
const HUE_BINS = 5;
const tintCache = new WeakMap<object, Map<string, HTMLCanvasElement>>();

const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const mixRgb = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }, t: number) => ({ r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t });

/** Rotates a colour's hue by `deg` degrees. */
export function shiftHue(c: { r: number; g: number; b: number }, deg: number): { r: number; g: number; b: number } {
  if (!deg) return c;
  const a = (deg * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
  const m = [
    0.213 + cs * 0.787 - sn * 0.213, 0.715 - cs * 0.715 - sn * 0.715, 0.072 - cs * 0.072 + sn * 0.928,
    0.213 - cs * 0.213 + sn * 0.143, 0.715 + cs * 0.285 + sn * 0.140, 0.072 - cs * 0.072 - sn * 0.283,
    0.213 - cs * 0.213 - sn * 0.787, 0.715 - cs * 0.715 + sn * 0.715, 0.072 + cs * 0.928 + sn * 0.072,
  ];
  return { r: c.r * m[0] + c.g * m[1] + c.b * m[2], g: c.r * m[3] + c.g * m[4] + c.b * m[5], b: c.r * m[6] + c.g * m[7] + c.b * m[8] };
}

/** The colour at life position `t` (0..1) across two or three stops. */
export function fxColor(el: { colorA: string; colorB: string; colorM?: string }, t: number, hueDeg = 0): string {
  const A = hexToRgb(el.colorA), B = hexToRgb(el.colorB);
  const c = el.colorM ? (t < 0.5 ? mixRgb(A, hexToRgb(el.colorM), t * 2) : mixRgb(hexToRgb(el.colorM), B, (t - 0.5) * 2)) : mixRgb(A, B, t);
  const s = shiftHue(c, hueDeg);
  return toHex(s.r, s.g, s.b);
}

/** A copy of the sprite recoloured to `color` (alpha preserved), cached per sprite and colour. */
function tinted(img: CanvasImageSource & { width: number; height: number }, color: string): CanvasImageSource {
  let m = tintCache.get(img);
  if (!m) { m = new Map(); tintCache.set(img, m); }
  let c = m.get(color);
  if (!c) {
    const iw = (img as HTMLImageElement).naturalWidth || img.width, ih = (img as HTMLImageElement).naturalHeight || img.height;
    const k = Math.min(1, 128 / Math.max(iw, ih));
    c = document.createElement('canvas'); c.width = Math.max(2, Math.round(iw * k)); c.height = Math.max(2, Math.round(ih * k));
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
    m.set(color, c);
  }
  return c;
}

let cycle: number | undefined;
/** Animated exports set the loop position before each frame; undefined = the still image. */
export function setFxCycle(c: number | undefined): void { cycle = c; }
export const getFxCycle = () => cycle;

const BLEND: Record<string, GlobalCompositeOperation> = { normal: 'source-over', screen: 'screen', lighter: 'lighter', multiply: 'multiply', overlay: 'overlay' };

function drawLayer(ctx: CanvasRenderingContext2D, el: EmitterLike, assets: AssetLibrary, cyc: number | undefined): void {
  const sprite = assets.get(el.assetId)?.image ?? assets.get('fx_smoke')?.image;
  if (!sprite) return;
  const sw = (sprite as HTMLImageElement).naturalWidth || sprite.width, sh = (sprite as HTMLImageElement).naturalHeight || sprite.height;
  const aspect = sh / sw || 1;
  const hv = el.hueVar ?? 0;
  const bins = hv > 0 ? HUE_BINS : 1;
  const stage: CanvasImageSource[][] = [];
  if (el.tint) {
    for (let b = 0; b < bins; b++) {
      const hue = bins > 1 ? ((b / (bins - 1)) * 2 - 1) * hv : 0, row: CanvasImageSource[] = [];
      for (let i = 0; i < STAGES; i++) row.push(tinted(sprite, fxColor(el, i / (STAGES - 1), hue)));
      stage.push(row);
    }
  }
  ctx.save();
  ctx.globalCompositeOperation = BLEND[el.blend] ?? 'source-over';
  const base = ctx.globalAlpha;
  for (const p of emitterParticles(el, cyc)) {
    if (p.alpha <= 0.003) continue;
    ctx.globalAlpha = base * Math.min(1, p.alpha);
    const bin = bins > 1 ? Math.round(((p.hue + 1) / 2) * (bins - 1)) : 0;
    const img = el.tint ? stage[bin][Math.min(STAGES - 1, Math.round(p.t * (STAGES - 1)))] : sprite;
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    if (p.w > 0) ctx.drawImage(img, -p.w / 2, -p.size / 2, p.w, p.size); // beams: one streak the length of the line
    else ctx.drawImage(img, -p.size / 2, -(p.size * aspect) / 2, p.size, p.size * aspect);
    ctx.restore();
  }
  ctx.restore();
}

/** Paints an effect (every layer). Falls back to a soft dot if a sprite asset is missing. `cyc` overrides the export loop position. */
export function drawEmitter(ctx: CanvasRenderingContext2D, el: EmitterEl, assets: AssetLibrary, cyc: number | undefined = cycle, pass: 'all' | 'base' | 'glow' = 'all'): void {
  for (const l of fxLayers(el)) if (pass === 'all' || (pass === 'glow') === l.emissive) drawLayer(ctx, l, assets, cyc);
}
