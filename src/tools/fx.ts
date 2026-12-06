import type { Editor } from '../core/editor';
import { DEG } from '../core/geometry';
import type { EmitterEl, Pt } from '../core/types';
import { drawEmitter } from '../render/fx';
import { layerOk } from './util';
import type { Tool } from './types';

/**
 * Places the selected effect. Point: click, or drag to aim the plume. Area: drag a rectangle or circle.
 * Line: drag a line, or click several points and press Enter (beams, drips along a wall, mist down a corridor).
 */
export function fxTool(): Tool {
  let start: Pt | null = null;
  let end: Pt | null = null;
  let chain: Pt[] = [];
  let hover: Pt | null = null;

  const build = (ed: Editor, at: Pt, to: Pt | null): EmitterEl | null => {
    const a = ed.assets.get(ed.selectedAsset.fx);
    if (!a) return null;
    const mode = ed.options.fxMode;
    if (mode === 'point') {
      if (!to) return ed.makeFx(a, at.x, at.y);
      const d = Math.hypot(to.x - at.x, to.y - at.y);
      return d > 12 / ed.view.zoom ? ed.makeFx(a, at.x, at.y, { angle: Math.round(Math.atan2(to.y - at.y, to.x - at.x) / DEG), length: Math.round(d) }) : ed.makeFx(a, at.x, at.y);
    }
    if (mode === 'area') {
      if (!to || Math.hypot(to.x - at.x, to.y - at.y) < 8 / ed.view.zoom) return ed.makeFx(a, at.x, at.y);
      if (ed.options.fxShape === 'circle') return ed.makeFx(a, at.x, at.y, { area: 'circle', radius: Math.round(Math.hypot(to.x - at.x, to.y - at.y)) });
      const w = Math.abs(to.x - at.x), h = Math.abs(to.y - at.y);
      return ed.makeFx(a, (at.x + to.x) / 2, (at.y + to.y) / 2, { area: 'rect', aw: Math.max(8, Math.round(w)), ah: Math.max(8, Math.round(h)), arot: 0, radius: 0 });
    }
    // line
    const pts = [...chain, ...(to ? [to] : [])];
    if (pts.length < 2) return ed.makeFx(a, at.x, at.y);
    const o = pts[0];
    return ed.makeFx(a, o.x, o.y, { area: 'line', pts: pts.map((p) => ({ x: Math.round(p.x - o.x), y: Math.round(p.y - o.y) })) });
  };

  const reset = () => { start = null; end = null; chain = []; hover = null; };
  const finishLine = (ed: Editor) => {
    if (chain.length >= 2) { const el = build(ed, chain[0], null); if (el && layerOk(ed)) ed.addElement(el); }
    reset(); ed.touch();
  };

  return {
    id: 'fx',
    cursor: () => 'crosshair',
    down(ed, p) {
      if (p.button !== 0 || !layerOk(ed)) return;
      start = ed.snapPoint(p.raw, p.free); end = start; hover = start;
    },
    move(ed, p) {
      const pt = ed.snapPoint(p.raw, p.free);
      hover = pt;
      if (start) end = p.shift && ed.options.fxMode === 'area' ? { x: start.x + (Math.abs(pt.x - start.x) > Math.abs(pt.y - start.y) ? pt.x - start.x : Math.sign(pt.x - start.x || 1) * Math.abs(pt.y - start.y)), y: pt.y } : pt;
      ed.touch();
    },
    up(ed, p) {
      if (!start) return;
      const mode = ed.options.fxMode;
      const to = ed.snapPoint(p.raw, p.free);
      const dragged = Math.hypot(to.x - start.x, to.y - start.y) > 12 / ed.view.zoom;
      if (mode === 'line') {
        if (!chain.length) { chain = [start]; if (dragged) { chain.push(to); start = null; finishLine(ed); return; } }
        else {
          const last = chain[chain.length - 1];
          if (Math.hypot(to.x - last.x, to.y - last.y) < 10 / ed.view.zoom) { start = null; finishLine(ed); return; }
          chain.push(to);
        }
        start = null; ed.touch(); return;
      }
      const el = build(ed, start, dragged ? end : null);
      if (el) ed.addElement(el);
      start = null; end = null;
    },
    dblclick(ed) { if (ed.options.fxMode === 'line') finishLine(ed); },
    key(ed, e) {
      if (ed.options.fxMode !== 'line' || !chain.length) return false;
      if (e.key === 'Enter') { finishLine(ed); return true; }
      if (e.key === 'Escape') { reset(); ed.touch(); return true; }
      if (e.key === 'Backspace') { chain.pop(); ed.touch(); return true; }
      return false;
    },
    cancel() { reset(); },
    overlay(ed, ctx, s) {
      const at = start ?? hover;
      if (!at) return;
      const el = ed.options.fxMode === 'line' ? (chain.length ? build(ed, chain[0], hover) : null) : build(ed, start ?? at, start ? end : null);
      ctx.save();
      if (el) { ctx.globalAlpha = 0.7; drawEmitter(ctx, el, ed.assets); ctx.globalAlpha = 1; }
      ctx.strokeStyle = '#3b99fc'; ctx.lineWidth = 1.5 / s; ctx.setLineDash([5 / s, 3 / s]);
      if (el?.area === 'rect') { ctx.translate(el.x, el.y); ctx.strokeRect(-(el.aw ?? 0) / 2, -(el.ah ?? 0) / 2, el.aw ?? 0, el.ah ?? 0); }
      else if (el?.area === 'circle' && el.radius > 0) { ctx.beginPath(); ctx.arc(el.x, el.y, el.radius, 0, Math.PI * 2); ctx.stroke(); }
      else if (el?.area === 'line' && el.pts) { ctx.beginPath(); el.pts.forEach((q, i) => (i ? ctx.lineTo(el.x + q.x, el.y + q.y) : ctx.moveTo(el.x + q.x, el.y + q.y))); ctx.stroke(); }
      if (ed.options.fxMode === 'line') { ctx.fillStyle = '#facc15'; for (const q of chain) { ctx.beginPath(); ctx.arc(q.x, q.y, 4 / s, 0, Math.PI * 2); ctx.fill(); } }
      ctx.restore();
    },
  };
}
