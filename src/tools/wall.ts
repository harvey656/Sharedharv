import type { Editor } from '../core/editor';
import type { Pt } from '../core/types';
import { makeWall, makeWallPath } from '../core/elements';
import { dist } from '../core/geometry';
import { constrainAngle } from './handles';
import { layerOk } from './util';
import type { Pointer, Tool } from './types';

/** Wall tool: single line (drag or click-click), multi-point chain, or smooth curve through the points. */
export function wallTool(): Tool {
  let start: Pt | null = null;  // line mode anchor
  let pending = false;           // line mode, waiting for the second click
  let pts: Pt[] = [];            // chain/curve points
  let hover: Pt | null = null;
  let usedMode = '';

  const reset = (ed: Editor) => { start = null; pending = false; pts = []; hover = null; ed.preview = null; ed.touch(); };
  const common = (ed: Editor) => ({
    assetId: ed.selectedAsset.walls, thickness: ed.options.wallThickness,
    height: Math.max(2, ed.options.defaultHeight || 10), dropShadow: ed.options.castShadow, blocksLight: ed.options.castShadow,
  });
  const end = (ed: Editor, p: Pointer, from: Pt | undefined) => (p.shift && from ? ed.snapPoint(constrainAngle(from, p.raw), p.free) : p.world);

  const refresh = (ed: Editor) => {
    const mode = ed.options.wallMode;
    if (mode === 'line') {
      { const w = start ? makeWall({ x1: start.x, y1: start.y, x2: (hover ?? start).x, y2: (hover ?? start).y, ...common(ed) }) : null; ed.preview = w ? { layerId: ed.routeLayerId(w), el: w } : null; }
    } else if (pts.length) {
      const pp = hover && dist(hover, pts[pts.length - 1]) > 1 ? [...pts, hover] : pts;
      { const w = pp.length >= 2 ? makeWallPath({ points: pp, smooth: mode === 'curve', ...common(ed) }) : null; ed.preview = w ? { layerId: ed.routeLayerId(w), el: w } : null; }
    } else ed.preview = null;
    ed.touch();
  };

  const finishLine = (ed: Editor, b: Pt) => {
    const a = start!;
    const el = makeWall({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...common(ed) });
    reset(ed);
    if (Math.hypot(el.x2 - el.x1, el.y2 - el.y1) >= 10) ed.addElement(el);
  };
  const finishPath = (ed: Editor, closed: boolean) => {
    if (pts.length < 2) { reset(ed); return; }
    const el = makeWallPath({ points: pts.map((q) => ({ ...q })), closed: closed && pts.length >= 3, smooth: ed.options.wallMode === 'curve', ...common(ed) });
    reset(ed);
    ed.addElement(el);
  };
  const sync = (ed: Editor) => { if (usedMode !== ed.options.wallMode) { usedMode = ed.options.wallMode; reset(ed); } };

  return {
    id: 'wall',
    cursor: () => 'crosshair',
    down(ed, p) {
      sync(ed);
      if (p.button === 2) { if (pts.length > 1) { pts.pop(); refresh(ed); } else reset(ed); return; }
      if (!layerOk(ed)) return;
      if (ed.options.wallMode === 'line') {
        if (pending && start) { finishLine(ed, end(ed, p, start)); return; }
        start = p.world; pending = false; hover = start; refresh(ed);
        return;
      }
      const last = pts[pts.length - 1];
      if (pts.length >= 3 && dist(p.raw, pts[0]) * ed.view.zoom < 12) { finishPath(ed, true); return; }
      const q = end(ed, p, last);
      if (last && dist(last, q) * ed.view.zoom < 5) return; // the repeated click of a double-click
      pts.push({ ...q }); hover = q; refresh(ed);
    },
    move(ed, p) {
      sync(ed);
      if (ed.options.wallMode === 'line') { if (!start) return; hover = end(ed, p, start); refresh(ed); return; }
      if (!pts.length) return;
      hover = end(ed, p, pts[pts.length - 1]); refresh(ed);
    },
    up(ed, p) {
      if (ed.options.wallMode !== 'line' || !start || pending) return;
      const b = end(ed, p, start);
      if (dist(start, b) * ed.view.zoom < 6) { pending = true; hover = b; refresh(ed); } else finishLine(ed, b);
    },
    dblclick(ed) { if (ed.options.wallMode !== 'line' && pts.length >= 2) finishPath(ed, false); },
    cancel(ed) { reset(ed); },
    key(ed, e) {
      const active = start || pts.length;
      if (e.key === 'Escape' && active) { reset(ed); return true; }
      if (e.key === 'Enter' && pts.length >= 2) { finishPath(ed, e.shiftKey); return true; }
      if (e.key === 'Backspace' && pts.length) { pts.pop(); if (pts.length) refresh(ed); else reset(ed); return true; }
      return false;
    },
    overlay(ed, ctx, s) {
      if (!pts.length) return;
      ctx.save();
      pts.forEach((q, i) => {
        const closable = i === 0 && pts.length >= 3;
        ctx.fillStyle = closable ? '#facc15' : '#ffffff'; ctx.strokeStyle = '#0b3b52'; ctx.lineWidth = 1.25 / s;
        ctx.beginPath(); ctx.arc(q.x, q.y, (closable ? 6 : 4) / s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
      ctx.restore();
      void ed;
    },
  };
}
