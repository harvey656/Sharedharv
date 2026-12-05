import type { Editor } from '../core/editor';
import { makeStairs } from '../core/elements';
import { DEG, normalizeAngle } from '../core/geometry';
import { layerOk } from './util';
import { drawStairs } from '../render/stairs';
import type { Tool } from './types';

/** Click to place; drag to aim the run (the direction you drag is the direction of travel). */
export function stairsTool(): Tool {
  let start: { x: number; y: number } | null = null;
  let rot = 0;
  let ghostAt: { x: number; y: number } | null = null;
  const dims = (ed: Editor) => {
    const g = ed.doc.gridSize, w = ed.options.stairsWidth * g;
    return { w, h: ed.options.stairsStyle === 'spiral' ? w : Math.max(g * 2, w * 1.25) };
  };
  const build = (ed: Editor, at: { x: number; y: number }, r: number) => {
    const { w, h } = dims(ed), o = ed.options;
    return makeStairs({ x: at.x, y: at.y, w, h, rotation: r, dir: o.stairsDir, style: o.stairsStyle, assetId: o.stairsAsset || undefined, steps: Math.max(3, Math.round(h / 20)) });
  };
  return {
    id: 'stairs',
    cursor: () => 'crosshair',
    down(ed, p) {
      if (p.button !== 0 || !layerOk(ed)) return;
      start = ed.snapPoint(p.raw, p.free); rot = 0; ghostAt = start;
    },
    move(ed, p) {
      if (start) {
        if (Math.hypot(p.raw.x - start.x, p.raw.y - start.y) > 12 / ed.view.zoom) {
          let d = Math.atan2(p.raw.y - start.y, p.raw.x - start.x) / DEG + 90;
          if (!p.free) d = Math.round(d / 15) * 15;
          rot = normalizeAngle(d);
        }
      } else ghostAt = ed.snapPoint(p.raw, p.free);
      ed.touch();
    },
    up(ed) {
      if (!start) return;
      ed.addElement(build(ed, start, rot));
      start = null;
    },
    cancel() { start = null; },
    key(ed, e) {
      if (e.key.toLowerCase() === 'f') { ed.setOption('stairsDir', ed.options.stairsDir === 'up' ? 'down' : 'up'); return true; }
      return false;
    },
    overlay(ed, ctx, s) {
      const at = start ?? ghostAt;
      if (!at) return;
      const el = build(ed, at, rot);
      void s;
      ctx.save(); ctx.globalAlpha = 0.75; drawStairs(ctx, el, ed.assets.get(ed.options.stairsAsset)?.image); ctx.restore();
    },
  };
}

