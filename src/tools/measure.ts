import type { Pt } from '../core/types';
import type { Tool } from './types';

/** Ruler: drag to measure; the line stays until the next drag or Esc. Nothing is saved in the map. */
export function rulerTool(): Tool {
  let a: Pt | null = null, b: Pt | null = null, dragging = false;
  return {
    id: 'ruler',
    cursor: () => 'crosshair',
    down(ed, p) { a = p.world; b = p.world; dragging = true; ed.touch(); },
    move(ed, p) { if (dragging) { b = p.shift && a ? { x: p.world.x, y: a.y } : p.world; ed.touch(); } },
    up() { dragging = false; },
    cancel(ed) { a = b = null; dragging = false; ed.touch(); },
    key(ed, e) { if (e.key === 'Escape' && a) { a = b = null; ed.touch(); return true; } return false; },
    overlay(ed, ctx, s) {
      if (!a || !b) return;
      const g = ed.doc.gridSize, d = Math.hypot(b.x - a.x, b.y - a.y);
      const sq = d / g, ft = sq * 5;
      ctx.save();
      ctx.strokeStyle = '#facc15'; ctx.fillStyle = '#facc15'; ctx.lineWidth = 2 / s;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      for (const q of [a, b]) { ctx.beginPath(); ctx.arc(q.x, q.y, 4 / s, 0, Math.PI * 2); ctx.fill(); }
      if (d > 4) {
        const label = `${Math.round(ft * 10) / 10} ft · ${Math.round(sq * 10) / 10} sq`;
        ctx.font = `600 ${12 / s}px Inter, system-ui, sans-serif`;
        const w = ctx.measureText(label).width + 10 / s, h = 18 / s;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - 14 / s;
        ctx.fillStyle = 'rgba(15,17,20,0.9)'; ctx.fillRect(mx - w / 2, my - h / 2, w, h);
        ctx.fillStyle = '#facc15'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, mx, my);
      }
      ctx.restore();
    },
  };
}
