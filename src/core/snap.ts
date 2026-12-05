import type { MapElement, Pt } from './types';
import type { Rect } from './geometry';
import { elementBounds } from './elements';
import type { AssetLookup } from './elements';

export interface Guides { x: number | null; y: number | null }
export interface SnapLines { xs: number[]; ys: number[] }

/** Alignment lines contributed by one element: edges, centre and vertices (wall centrelines, not thickness). */
function linesOf(el: MapElement, assets: AssetLookup, out: SnapLines) {
  const pt = (p: Pt) => { out.xs.push(p.x); out.ys.push(p.y); };
  switch (el.type) {
    case 'terrain': return;
    case 'box': case 'wallbox':
      out.xs.push(el.x, el.x + el.w / 2, el.x + el.w); out.ys.push(el.y, el.y + el.h / 2, el.y + el.h); return;
    case 'wall': pt({ x: el.x1, y: el.y1 }); pt({ x: el.x2, y: el.y2 }); return;
    case 'polygon': case 'wallpath': el.points.forEach(pt); return;
    case 'portal': case 'label': case 'emitter': pt(el); return;
    case 'light': pt(el); return;
    case 'stamp': case 'stairs': {
      const b = elementBounds(el, assets);
      out.xs.push(b.x, el.x, b.x + b.w); out.ys.push(b.y, el.y, b.y + b.h); return;
    }
  }
}

export function collectLines(layers: { visible: boolean; elements: MapElement[] }[], assets: AssetLookup, exclude: ReadonlySet<string>): SnapLines {
  const out: SnapLines = { xs: [], ys: [] };
  for (const l of layers) {
    if (!l.visible) continue;
    for (const el of l.elements) if (!el.hidden && !exclude.has(el.id)) linesOf(el, assets, out);
  }
  return out;
}

/** Nearest line to `v` (or to any of `probes`) within `thr`; returns the shift to apply and the line hit. */
export function nearest(probes: number[], lines: number[], thr: number): { shift: number; line: number } | null {
  let best: { shift: number; line: number } | null = null;
  for (const p of probes) for (const l of lines) {
    const d = l - p;
    if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.shift))) best = { shift: d, line: l };
  }
  return best;
}

export const rectProbes = (r: Rect) => ({ xs: [r.x, r.x + r.w / 2, r.x + r.w], ys: [r.y, r.y + r.h / 2, r.y + r.h] });
