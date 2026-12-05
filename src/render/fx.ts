import type { EmitterEl } from '../core/types';
import type { AssetLibrary } from '../assets/library';
import { emitterParticles } from '../core/fx';
import { hexToRgb } from '../core/geometry';

const STAGES = 6;
const tintCache = new WeakMap<object, Map<string, HTMLCanvasElement>>();

const mixHex = (a: string, b: string, t: number) => {
  const x = hexToRgb(a), y = hexToRgb(b);
  const f = (p: number, q: number) => Math.round(p + (q - p) * t).toString(16).padStart(2, '0');
  return `#${f(x.r, y.r)}${f(x.g, y.g)}${f(x.b, y.b)}`;
};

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

/** Paints a frozen particle plume. Falls back to a soft dot if the sprite asset is missing. */
export function drawEmitter(ctx: CanvasRenderingContext2D, el: EmitterEl, assets: AssetLibrary): void {
  const sprite = assets.get(el.assetId)?.image ?? assets.get('fx_smoke')?.image;
  if (!sprite) return;
  const sw = (sprite as HTMLImageElement).naturalWidth || sprite.width, sh = (sprite as HTMLImageElement).naturalHeight || sprite.height;
  const aspect = sh / sw || 1;
  const stage: CanvasImageSource[] = [];
  if (el.tint) for (let i = 0; i < STAGES; i++) stage.push(tinted(sprite, mixHex(el.colorA, el.colorB, i / (STAGES - 1))));
  ctx.save();
  ctx.globalCompositeOperation = el.blend === 'screen' ? 'screen' : 'source-over';
  const base = ctx.globalAlpha;
  for (const p of emitterParticles(el, cycle)) {
    if (p.alpha <= 0.003) continue;
    ctx.globalAlpha = base * Math.min(1, p.alpha);
    const img = el.tint ? stage[Math.min(STAGES - 1, Math.round(p.t * (STAGES - 1)))] : sprite;
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.drawImage(img, -p.size / 2, -(p.size * aspect) / 2, p.size, p.size * aspect);
    ctx.restore();
  }
  ctx.restore();
}
