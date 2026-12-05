import type { Editor } from '../core/editor';
import { makeEmitter } from '../core/elements';
import { CUSTOM_FX } from '../core/fx';
import { DEG } from '../core/geometry';
import type { EmitterEl } from '../core/types';
import { drawEmitter } from '../render/fx';
import { layerOk } from './util';
import type { Tool } from './types';

/** Click to place the selected effect; drag to point and stretch the plume. */
export function fxTool(): Tool {
  let start: { x: number; y: number } | null = null;
  let aim: { angle: number; length: number } | null = null;
  let ghostAt: { x: number; y: number } | null = null;

  const build = (ed: Editor, at: { x: number; y: number }): EmitterEl | null => {
    const a = ed.assets.get(ed.selectedAsset.fx);
    if (!a) return null;
    const f = { ...(a.fx ?? CUSTOM_FX) }, k = ed.options.fxScale;
    f.radius *= k; f.length *= k; f.size0 *= k; f.size1 *= k;
    f.count = Math.max(1, Math.round(f.count * ed.options.fxDensity * k));
    if (aim) { f.angle = aim.angle; f.length = aim.length; }
    return makeEmitter({ x: at.x, y: at.y, assetId: a.id, ...f });
  };

  return {
    id: 'fx',
    cursor: () => 'crosshair',
    down(ed, p) {
      if (p.button !== 0 || !layerOk(ed)) return;
      start = ed.snapPoint(p.raw, p.free); aim = null; ghostAt = start;
    },
    move(ed, p) {
      if (start) {
        const d = Math.hypot(p.raw.x - start.x, p.raw.y - start.y);
        if (d > 12 / ed.view.zoom) {
          let deg = Math.atan2(p.raw.y - start.y, p.raw.x - start.x) / DEG;
          if (p.shift) deg = Math.round(deg / 15) * 15;
          aim = { angle: Math.round(deg), length: Math.round(d) };
        }
      } else ghostAt = ed.snapPoint(p.raw, p.free);
      ed.touch();
    },
    up(ed) {
      if (!start) return;
      const el = build(ed, start);
      if (el) { const f = ed.activeLayer; if (f) ed.addElement(el); }
      start = null; aim = null;
    },
    cancel() { start = null; aim = null; },
    overlay(ed, ctx) {
      const at = start ?? ghostAt;
      const el = at && build(ed, at);
      if (!el) return;
      ctx.save(); ctx.globalAlpha = 0.7; drawEmitter(ctx, el, ed.assets); ctx.restore();
    },
  };
}
