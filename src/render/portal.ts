import type { PortalEl } from '../core/types';
import { DEG, hexToRgb } from '../core/geometry';
import { scaleOf } from './surface';

const shade = (hex: string, k: number) => {
  const { r, g, b } = hexToRgb(hex);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
};

type Ctx = CanvasRenderingContext2D;

/** Slab with a soft top-lit gradient across its short axis. */
function slab(ctx: Ctx, x: number, y: number, w: number, h: number, color: string, shadow = true) {
  const vertical = h > w; // gradient runs across the short side
  const g = vertical ? ctx.createLinearGradient(x, 0, x + w, 0) : ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, shade(color, 0.22)); g.addColorStop(0.5, color); g.addColorStop(1, shade(color, -0.28));
  ctx.save();
  if (shadow) { ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 4 * scaleOf(ctx); ctx.shadowOffsetY = 1.5 * scaleOf(ctx); }
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.strokeStyle = shade(color, -0.62); ctx.lineWidth = Math.max(0.8, Math.min(w, h) * 0.09);
  ctx.strokeRect(x, y, w, h);
}

function bevelBlock(ctx: Ctx, x: number, y: number, w: number, h: number, base: string) {
  ctx.fillStyle = base; ctx.fillRect(x, y, w, h);
  const e = Math.max(0.8, Math.min(w, h) * 0.14);
  ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x, y, w, e); ctx.fillRect(x, y, e, h);
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x, y + h - e, w, e); ctx.fillRect(x + w - e, y, e, h);
  ctx.strokeStyle = 'rgba(0,0,0,0.65)'; ctx.lineWidth = 0.9; ctx.strokeRect(x, y, w, h);
}

function dot(ctx: Ctx, x: number, y: number, r: number, fill: string) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

/** One door leaf in the style requested. The leaf's long axis is x when w >= h. */
function leaf(ctx: Ctx, el: PortalEl, x: number, y: number, w: number, h: number) {
  const long = w >= h, len = long ? w : h, thick = long ? h : w;
  const style = el.style;
  const base = el.color;
  slab(ctx, x, y, w, h, base);
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  const along = (t: number) => (long ? { px: x + len * t, py: y } : { px: x, py: y + len * t });
  const lineAcross = (t: number, width: number, color: string) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
    const a = along(t);
    if (long) { ctx.moveTo(a.px, y); ctx.lineTo(a.px, y + h); } else { ctx.moveTo(x, a.py); ctx.lineTo(x + w, a.py); }
    ctx.stroke();
  };
  const lineAlong = (t: number, width: number, color: string) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
    if (long) { ctx.moveTo(x, y + h * t); ctx.lineTo(x + w, y + h * t); } else { ctx.moveTo(x + w * t, y); ctx.lineTo(x + w * t, y + h); }
    ctx.stroke();
  };
  if (style === 'wood' || style === 'banded') {
    const grain = shade(base, -0.42);
    for (const t of [0.25, 0.5, 0.75]) lineAlong(t, Math.max(0.6, thick * 0.05), grain);
    if (style === 'banded') {
      const n = Math.max(2, Math.round(len / 28));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const bw = Math.max(2, len * 0.06);
        const a = along(t);
        ctx.fillStyle = '#2a2c32';
        if (long) ctx.fillRect(a.px - bw / 2, y, bw, h); else ctx.fillRect(x, a.py - bw / 2, w, bw);
        dot(ctx, long ? a.px : x + w * 0.5, long ? y + h * 0.5 : a.py, Math.max(0.9, thick * 0.07), '#9aa0ab');
      }
    }
  } else if (style === 'iron') {
    lineAlong(0.5, Math.max(0.8, thick * 0.07), 'rgba(0,0,0,0.5)');
    const n = Math.max(3, Math.round(len / 12));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, a = along(t);
      for (const o of [0.22, 0.78]) dot(ctx, long ? a.px : x + w * o, long ? y + h * o : a.py, Math.max(0.8, thick * 0.07), 'rgba(210,214,222,0.8)');
    }
  } else if (style === 'stone') {
    lineAcross(0.34, Math.max(0.6, thick * 0.05), 'rgba(0,0,0,0.38)');
    lineAcross(0.7, Math.max(0.6, thick * 0.05), 'rgba(0,0,0,0.38)');
    lineAlong(0.5, Math.max(0.6, thick * 0.04), 'rgba(0,0,0,0.25)');
  }
  ctx.restore();
}

function ringHandle(ctx: Ctx, x: number, y: number, t: number) {
  ctx.strokeStyle = '#e0bd54'; ctx.lineWidth = Math.max(1, t * 0.08);
  ctx.beginPath(); ctx.arc(x, y, Math.max(1.8, t * 0.17), 0, Math.PI * 2); ctx.stroke();
  dot(ctx, x, y, Math.max(0.9, t * 0.07), '#e0bd54');
}

/** Draws a door/window/etc. in its own local frame (u along the wall, v across it). */
/** Custom door art: scaled to the opening's width, doors swing open about their left hinge. */
function drawArt(ctx: Ctx, el: PortalEl, img: CanvasImageSource & { width: number; height: number }) {
  const iw = (img as HTMLImageElement).naturalWidth || img.width, ih = (img as HTMLImageElement).naturalHeight || img.height;
  const h = el.w * (ih / (iw || 1));
  ctx.save();
  ctx.translate(el.x, el.y); ctx.rotate((el.rotation || 0) * DEG);
  if (el.open && (el.kind === 'door' || el.kind === 'secret')) {
    ctx.translate(-el.w / 2, 0); ctx.rotate((el.flip ? 1 : -1) * Math.PI / 2); ctx.translate(el.w / 2, 0);
  }
  ctx.drawImage(img, -el.w / 2, -h / 2, el.w, h);
  ctx.restore();
}

export function drawPortal(ctx: Ctx, el: PortalEl, art?: (CanvasImageSource & { width: number; height: number }) | null): void {
  if (art) { drawArt(ctx, el, art); return; }
  const hw = el.w / 2, t = el.thickness, ht = t / 2;
  const jamb = Math.max(5, t * 0.5);
  const dir = el.flip ? -1 : 1;
  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate((el.rotation || 0) * DEG);
  ctx.lineJoin = 'round';

  const jambs = (extra = 1) => { const j = jamb * extra; bevelBlock(ctx, -hw, -ht, j, t, '#6f7380'); bevelBlock(ctx, hw - j, -ht, j, t, '#6f7380'); };
  const lt = t * 0.72;

  switch (el.kind) {
    case 'door': {
      jambs();
      if (!el.open) {
        leaf(ctx, el, -hw + jamb, -lt / 2, el.w - jamb * 2, lt);
        ringHandle(ctx, hw - jamb * 2.1, 0, t);
      } else {
        const len = el.w - jamb * 1.2;
        leaf(ctx, el, -hw + 1, dir > 0 ? 0 : -len, lt * 0.8, len);
        dot(ctx, -hw + 1 + lt * 0.4, dir > 0 ? len - 3 : -len + 3, Math.max(1, t * 0.08), '#e0bd54');
      }
      break;
    }
    case 'double': {
      jambs();
      const half = (el.w - jamb * 2) / 2;
      if (!el.open) {
        leaf(ctx, el, -hw + jamb, -lt / 2, half, lt);
        leaf(ctx, el, -hw + jamb + half, -lt / 2, half, lt);
        ringHandle(ctx, -t * 0.2, 0, t * 0.8); ringHandle(ctx, t * 0.2, 0, t * 0.8);
      } else {
        leaf(ctx, el, -hw + 1, dir > 0 ? 0 : -half, lt * 0.8, half);
        leaf(ctx, el, hw - lt * 0.8 - 1, dir > 0 ? 0 : -half, lt * 0.8, half);
      }
      break;
    }
    case 'window': {
      jambs();
      const gx = -hw + jamb, gw = el.w - jamb * 2;
      // stone sill
      ctx.fillStyle = '#8b8f9b'; ctx.fillRect(gx, -t * 0.38, gw, t * 0.76);
      const g = ctx.createLinearGradient(gx, -t * 0.28, gx, t * 0.28);
      g.addColorStop(0, shade(el.color, 0.35)); g.addColorStop(1, shade(el.color, -0.15));
      ctx.fillStyle = g; ctx.fillRect(gx + 1, -t * 0.27, gw - 2, t * 0.54);
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.moveTo(gx + gw * 0.15, -t * 0.27); ctx.lineTo(gx + gw * 0.32, -t * 0.27); ctx.lineTo(gx + gw * 0.2, t * 0.27); ctx.lineTo(gx + gw * 0.03, t * 0.27); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#2f343d'; ctx.lineWidth = Math.max(0.9, t * 0.08);
      ctx.strokeRect(gx + 1, -t * 0.27, gw - 2, t * 0.54);
      ctx.beginPath(); ctx.moveTo(0, -t * 0.27); ctx.lineTo(0, t * 0.27); ctx.stroke();
      if (el.style === 'barred') {
        ctx.strokeStyle = '#23262c'; ctx.lineWidth = Math.max(1, t * 0.1); ctx.beginPath();
        const n = Math.max(2, Math.round(gw / 14));
        for (let i = 1; i <= n; i++) { const x = gx + (gw * i) / (n + 1); ctx.moveTo(x, -t * 0.4); ctx.lineTo(x, t * 0.4); }
        ctx.stroke();
      } else if (el.style === 'shuttered') {
        const sw = gw * (el.open ? 0.16 : 0.5);
        slab(ctx, gx + 1, -t * 0.34, sw, t * 0.68, '#7a4f26', false);
        slab(ctx, gx + gw - sw - 1, -t * 0.34, sw, t * 0.68, '#7a4f26', false);
      }
      break;
    }
    case 'arch': {
      const pw = jamb * 1.5;
      for (const x of [-hw, hw - pw]) {
        bevelBlock(ctx, x, -ht, pw, t, el.color);
        ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + pw, 0); ctx.stroke();
      }
      // keystone line across the opening
      ctx.setLineDash([2, 3]); ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-hw + pw, 0); ctx.lineTo(hw - pw, 0); ctx.stroke(); ctx.setLineDash([]);
      break;
    }
    case 'gate': {
      jambs();
      const gx = -hw + jamb, gw = el.w - jamb * 2;
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(gx, -ht * 0.9, gw, t * 0.9);
      ctx.strokeStyle = shade(el.color, 0.1); ctx.lineWidth = Math.max(1.6, t * 0.15); ctx.lineCap = 'round';
      ctx.beginPath();
      if (!el.open) {
        const n = Math.max(3, Math.round(gw / 10));
        for (let i = 0; i <= n; i++) { const x = gx + (gw * i) / n; ctx.moveTo(x, -ht * 0.8); ctx.lineTo(x, ht * 0.8); }
        ctx.moveTo(gx, -ht * 0.4); ctx.lineTo(gx + gw, -ht * 0.4); ctx.moveTo(gx, ht * 0.4); ctx.lineTo(gx + gw, ht * 0.4);
      } else {
        for (const x of [gx + 2, gx + gw - 2]) { ctx.moveTo(x, -ht * 0.8); ctx.lineTo(x, ht * 0.8); }
      }
      ctx.stroke(); ctx.lineCap = 'butt';
      break;
    }
    case 'opening': {
      // worn threshold stones
      ctx.fillStyle = 'rgba(190,190,200,0.16)'; ctx.fillRect(-hw, -ht, el.w, t);
      ctx.strokeStyle = shade(el.color, -0.2); ctx.lineWidth = Math.max(1.5, t * 0.16);
      ctx.beginPath(); for (const x of [-hw, hw]) { ctx.moveTo(x, -ht); ctx.lineTo(x, ht); } ctx.stroke();
      break;
    }
    case 'secret': break; // invisible in the final map; the editor overlay marks it
  }
  ctx.restore();
}
