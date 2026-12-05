import type { StairsEl } from '../core/types';
import { DEG, hexToRgb } from '../core/geometry';
import { scaleOf } from './surface';

type Ctx = CanvasRenderingContext2D;
type Img = CanvasImageSource & { width: number; height: number };

const BASE: Record<StairsEl['style'], string> = { stone: '#8d8f97', wood: '#94683b', spiral: '#8d8f97' };

/** k < 0 darkens toward black, k > 0 lightens toward white. */
const shade = (hex: string, k: number) => {
  const { r, g, b } = hexToRgb(hex);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
};

/** Straight flight: treads shaded to read as rising (lighter toward the top) or sunk below the floor (darker with depth). */
function flight(ctx: Ctx, el: StairsEl, px: number, art?: Img | null) {
  const { w, h, dir } = el;
  const n = Math.max(2, el.steps), sh = h / n, base = BASE[el.style], down = dir === 'down';
  ctx.save();
  ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.clip();
  ctx.fillStyle = '#08090c'; ctx.fillRect(-w / 2, -h / 2, w, h);

  if (art) ctx.drawImage(art, -w / 2, -h / 2, w, h);
  for (let i = 0; i < n && !art; i++) {
    const y1 = h / 2 - i * sh, y0 = y1 - sh;
    const t = (i + 0.5) / n;
    ctx.fillStyle = shade(base, down ? -(0.12 + 0.62 * t) : -0.22 + 0.4 * t);
    ctx.fillRect(-w / 2, y0, w, sh + 0.5);
    if (el.style === 'wood') { // plank grain
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = px;
      ctx.beginPath(); ctx.moveTo(-w / 2, y0 + sh * 0.5); ctx.lineTo(w / 2, y0 + sh * 0.5); ctx.stroke();
    }
    // The nosing of each step casts a short shadow on the tread in front of it.
    const g = ctx.createLinearGradient(0, y1, 0, y1 - sh * 0.55);
    g.addColorStop(0, `rgba(0,0,0,${down ? 0.5 : 0.38})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(-w / 2, y1 - sh * 0.55, w, sh * 0.55);
    ctx.fillStyle = `rgba(255,255,255,${down ? 0.1 : 0.2})`; // lit edge of the nosing
    ctx.fillRect(-w / 2, y0 - px * 0.5, w, px * 1.1);
  }

  if (down) { // the stairwell: walls fall away at the sides, the floor lip shades the first steps, the far end is deep
    const side = Math.min(w * 0.18, 26);
    for (const s of [-1, 1]) {
      const g = ctx.createLinearGradient(s * w / 2, 0, s * (w / 2 - side), 0);
      g.addColorStop(0, 'rgba(0,0,0,0.78)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(s < 0 ? -w / 2 : w / 2 - side, -h / 2, side, h);
    }
    const lip = ctx.createLinearGradient(0, h / 2, 0, h / 2 - Math.min(h * 0.3, 30));
    lip.addColorStop(0, 'rgba(0,0,0,0.6)'); lip.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = lip; ctx.fillRect(-w / 2, h / 2 - Math.min(h * 0.3, 30), w, Math.min(h * 0.3, 30));
    const deep = ctx.createLinearGradient(0, h / 2, 0, -h / 2);
    deep.addColorStop(0, 'rgba(0,0,0,0)'); deep.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = deep; ctx.fillRect(-w / 2, -h / 2, w, h);
  } else if (!art) { // side stringers
    const sw = Math.max(3, w * 0.05);
    ctx.fillStyle = shade(base, -0.35);
    ctx.fillRect(-w / 2, -h / 2, sw, h); ctx.fillRect(w / 2 - sw, -h / 2, sw, h);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(-w / 2 + sw, -h / 2, px, h); ctx.fillRect(w / 2 - sw - px, -h / 2, px, h);
  }
  ctx.restore();

  ctx.strokeStyle = down ? 'rgba(0,0,0,0.9)' : 'rgba(0,0,0,0.7)';
  ctx.lineWidth = px * 2; ctx.strokeRect(-w / 2, -h / 2, w, h);
  if (down) { // bright lip where the floor edge turns down into the opening
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = px;
    ctx.strokeRect(-w / 2 - px * 1.5, -h / 2 - px * 1.5, w + px * 3, h + px * 3);
  }
}

function spiral(ctx: Ctx, el: StairsEl, px: number) {
  const r = Math.min(el.w, el.h) / 2, down = el.dir === 'down', base = BASE.spiral;
  const n = Math.max(8, el.steps), a = (Math.PI * 2) / n;
  ctx.save();
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = '#08090c'; ctx.fillRect(-r, -r, r * 2, r * 2);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    ctx.fillStyle = shade(base, down ? -(0.1 + 0.6 * t) : -0.25 + 0.45 * t);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r, -Math.PI / 2 + i * a, -Math.PI / 2 + (i + 1) * a + 0.02); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = px;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(-Math.PI / 2 + i * a) * r, Math.sin(-Math.PI / 2 + i * a) * r); ctx.stroke();
  }
  const g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
  if (down) { g.addColorStop(0, 'rgba(0,0,0,0.85)'); g.addColorStop(0.5, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0.65)'); }
  else { g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.35)'); }
  ctx.fillStyle = g; ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();
  ctx.fillStyle = down ? '#050608' : shade(base, 0.1);
  ctx.beginPath(); ctx.arc(0, 0, Math.max(3, r * 0.14), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = px * 2;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
}

export function drawStairs(ctx: Ctx, el: StairsEl, art?: Img | null): void {
  const px = 1 / scaleOf(ctx);
  ctx.save();
  ctx.translate(el.x, el.y); ctx.rotate((el.rotation || 0) * DEG);
  if (el.style === 'spiral' && !art) spiral(ctx, el, px); else flight(ctx, el, px, art);
  // Faint chevron showing the way up/down is the run's far end.
  if (el.style !== 'spiral' && !art) {
    const c = Math.min(el.w * 0.18, el.h * 0.3, 22);
    ctx.strokeStyle = 'rgba(255,255,255,0.34)'; ctx.lineWidth = Math.max(px * 1.5, c * 0.14); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-c, c * 0.5); ctx.lineTo(0, -c * 0.5); ctx.lineTo(c, c * 0.5); ctx.stroke();
  }
  ctx.restore();
}
