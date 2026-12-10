import { maskCanvas } from './masks';
let tint: HTMLCanvasElement | null = null;
import type { Editor } from '../core/editor';
import type { MapElement } from '../core/types';
import { stampCorners } from '../core/elements';
import { flattenPath } from '../core/path';
import { portalCorners } from '../core/portals';
import { labelCorners } from '../core/labels';
import { getHandles } from '../tools/handles';
import { areaOf } from '../core/fx';
import { DEG } from '../core/geometry';

const ACCENT = '#3b99fc';

function outline(ctx: CanvasRenderingContext2D, el: MapElement, s: number) {
  ctx.beginPath();
  switch (el.type) {
    case 'box': ctx.rect(el.x, el.y, el.w, el.h); break;
    case 'wallbox': {
      const t = el.thickness / 2;
      ctx.rect(el.x - t, el.y - t, el.w + el.thickness, el.h + el.thickness);
      ctx.rect(el.x + t, el.y + t, el.w - el.thickness, el.h - el.thickness);
      break;
    }
    case 'emitter': {
      const area = areaOf(el);
      if (area === 'rect') {
        const hw = (el.aw ?? 140) / 2, hh = (el.ah ?? 140) / 2, r = (el.arot ?? 0) * DEG, c = Math.cos(r), sn = Math.sin(r);
        [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].forEach(([px, py], i) => { const x = el.x + px * c - py * sn, y = el.y + px * sn + py * c; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.closePath();
      }
      else if (area === 'line') el.pts!.forEach((p, i) => (i ? ctx.lineTo(el.x + p.x, el.y + p.y) : ctx.moveTo(el.x + p.x, el.y + p.y)));
      else if (area === 'poly') { el.pts!.forEach((p, i) => (i ? ctx.lineTo(el.x + p.x, el.y + p.y) : ctx.moveTo(el.x + p.x, el.y + p.y))); ctx.closePath(); }
      else ctx.arc(el.x, el.y, Math.max(8, el.radius), 0, Math.PI * 2);
      break;
    }
    case 'wall': ctx.moveTo(el.x1, el.y1); ctx.lineTo(el.x2, el.y2); break;
    case 'polygon': el.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); break;
    case 'wallpath': flattenPath(el.points, el.closed, el.smooth).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); if (el.closed) ctx.closePath(); break;
    case 'label': labelCorners(el).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); break;
    case 'portal': portalCorners(el).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); break;
    case 'stamp': case 'stairs': stampCorners(el).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); break;
    case 'terrain': {
      const r = el.brushSize / 2;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of el.points) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
      ctx.rect(x0 - r, y0 - r, x1 - x0 + 2 * r, y1 - y0 + 2 * r);
      break;
    }
    case 'light': ctx.arc(el.x, el.y, el.radius, 0, Math.PI * 2); break;
  }
  ctx.lineWidth = 1.5 / s;
  ctx.setLineDash([5 / s, 3 / s]);
  ctx.stroke();
}

/** Editor chrome drawn on top of the map: light markers, selection outlines, transform handles. */
export function drawOverlay(ctx: CanvasRenderingContext2D, ed: Editor, s: number): void {
  // Light bulbs and secret doors are always marked so they can be found and grabbed.
  for (const layer of ed.doc.layers) {
    if (!layer.visible) continue;
    for (const el of layer.elements) {
      if (el.type === 'portal' && el.kind === 'secret' && !el.hidden) {
        ctx.save();
        ctx.fillStyle = 'rgba(250,204,21,0.9)'; ctx.strokeStyle = '#0b3b52'; ctx.lineWidth = 1 / s;
        ctx.beginPath(); ctx.arc(el.x, el.y, 5 / s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
        continue;
      }
      if (el.type !== 'light' || el.hidden) continue;
      ctx.save();
      ctx.fillStyle = el.color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / s;
      ctx.beginPath(); ctx.arc(el.x, el.y, 8 / s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  if (ed.tool === 'mask') {
    const t = ed.maskTarget();
    if (t?.src) {
      const m = maskCanvas(ed.doc, t.key, t.src), mw = ed.doc.cols * ed.doc.gridSize, mh = ed.doc.rows * ed.doc.gridSize;
      if (!tint || tint.width !== m.width || tint.height !== m.height) tint = Object.assign(document.createElement('canvas'), { width: m.width, height: m.height });
      const x = tint.getContext('2d')!;
      x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, tint.width, tint.height);
      x.fillStyle = 'rgba(255,50,50,0.4)'; x.fillRect(0, 0, tint.width, tint.height);
      x.globalCompositeOperation = 'destination-out'; x.drawImage(m, 0, 0);
      ctx.drawImage(tint, 0, 0, mw, mh);
    }
  }

  const selected = ed.selectedElements();
  ctx.save();
  ctx.strokeStyle = ACCENT;
  for (const el of selected) outline(ctx, el, s);
  ctx.restore();

  if (ed.tool === 'select' && selected.length === 1) {
    const el = selected[0];
    const layer = ed.doc.layers.find((l) => l.elements.includes(el));
    if (layer && !layer.locked) {
      const handles = getHandles(el, ed.view.zoom);
      ctx.save();
      if (el.type === 'stamp' || el.type === 'label' || el.type === 'stairs') { // stem to the rotate handle
        const rot = handles.find((h) => h.kind === 'rotate');
        if (rot) { ctx.strokeStyle = ACCENT; ctx.lineWidth = 1 / s; ctx.beginPath(); ctx.moveTo(el.x, el.y); ctx.lineTo(rot.x, rot.y); ctx.stroke(); }
      }
      if (el.type === 'emitter') { const pl = handles.find((h) => h.kind === 'plume'); if (pl) { ctx.strokeStyle = ACCENT; ctx.lineWidth = 1 / s; ctx.beginPath(); ctx.moveTo(el.x, el.y); ctx.lineTo(pl.x, pl.y); ctx.stroke(); } }
      if (el.type === 'light') { ctx.strokeStyle = ACCENT; ctx.lineWidth = 1 / s; ctx.beginPath(); ctx.moveTo(el.x, el.y); ctx.lineTo(el.x + el.radius, el.y); ctx.stroke(); }
      for (const h of handles) {
        const r = (h.kind === 'rotate' || h.kind === 'radius' || h.kind === 'plume' ? 5.5 : 4.5) / s;
        ctx.fillStyle = h.kind === 'rotate' || h.kind === 'radius' || h.kind === 'plume' ? '#facc15' : '#ffffff';
        ctx.strokeStyle = '#0b3b52'; ctx.lineWidth = 1.25 / s;
        ctx.beginPath();
        if (h.kind === 'rotate' || h.kind === 'radius' || h.kind === 'plume' || h.kind === 'vertex' || h.kind === 'p1' || h.kind === 'p2') ctx.arc(h.x, h.y, r, 0, Math.PI * 2);
        else ctx.rect(h.x - r, h.y - r, r * 2, r * 2);
        ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
  }
  if (ed.guides) {
    const inv = ctx.getTransform().invertSelf();
    const a = inv.transformPoint({ x: 0, y: 0 }), b = inv.transformPoint({ x: ctx.canvas.width, y: ctx.canvas.height });
    ctx.save();
    ctx.strokeStyle = '#ff4fa3'; ctx.lineWidth = 1 / s; ctx.setLineDash([4 / s, 3 / s]);
    ctx.beginPath();
    if (ed.guides.x !== null) { ctx.moveTo(ed.guides.x, a.y); ctx.lineTo(ed.guides.x, b.y); }
    if (ed.guides.y !== null) { ctx.moveTo(a.x, ed.guides.y); ctx.lineTo(b.x, ed.guides.y); }
    ctx.stroke(); ctx.restore();
  }
  ed.tools[ed.tool]?.overlay?.(ed, ctx, s);
}
