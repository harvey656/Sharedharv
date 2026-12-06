import type { MapElement, Pt } from '../core/types';
import { DEG, rotatePoint } from '../core/geometry';
import { labelBox } from '../core/labels';
import { areaOf } from '../core/fx';

export type HandleKind = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate' | 'p1' | 'p2' | 'vertex' | 'radius' | 'plume';

export interface Handle { kind: HandleKind; x: number; y: number; index?: number }

const DIR: Record<string, [number, number]> = {
  nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0],
};
export const isResizeKind = (k: HandleKind) => k in DIR;

export interface RotRect { cx: number; cy: number; w: number; h: number; rot: number } // rot in degrees

export function rectOf(el: MapElement): RotRect | null {
  if (el.type === 'box' || el.type === 'wallbox') return { cx: el.x + el.w / 2, cy: el.y + el.h / 2, w: el.w, h: el.h, rot: 0 };
  if (el.type === 'stamp' || el.type === 'stairs') return { cx: el.x, cy: el.y, w: el.w, h: el.h, rot: el.rotation || 0 };
  if (el.type === 'portal') return { cx: el.x, cy: el.y, w: el.w, h: el.thickness, rot: el.rotation || 0 };
  if (el.type === 'emitter' && areaOf(el) === 'rect') return { cx: el.x, cy: el.y, w: el.aw ?? 140, h: el.ah ?? 140, rot: el.arot || 0 };
  return null;
}

/** Handles for a single selected element, in world space. `zoom` keeps the rotate handle a fixed screen distance away. */
export function getHandles(el: MapElement, zoom: number): Handle[] {
  const r = rectOf(el);
  if (r) {
    const rot = r.rot * DEG;
    const out: Handle[] = [];
    for (const [kind, [dx, dy]] of Object.entries(DIR)) {
      if (el.type === 'portal' && kind !== 'e' && kind !== 'w') continue; // width only
      const p = rotatePoint({ x: (dx * r.w) / 2, y: (dy * r.h) / 2 }, rot);
      out.push({ kind: kind as HandleKind, x: r.cx + p.x, y: r.cy + p.y });
    }
    if (el.type === 'stamp' || el.type === 'stairs' || el.type === 'emitter') {
      const p = rotatePoint({ x: 0, y: -r.h / 2 - 28 / zoom }, rot);
      out.push({ kind: 'rotate', x: r.cx + p.x, y: r.cy + p.y });
    }
    if (el.type === 'emitter') out.push(plume(el, zoom));
    return out;
  }
  switch (el.type) {
    case 'label': {
      const p = rotatePoint({ x: 0, y: -labelBox(el).h / 2 - 28 / zoom }, (el.rotation || 0) * DEG);
      return [{ kind: 'rotate', x: el.x + p.x, y: el.y + p.y }];
    }
    case 'wall': return [{ kind: 'p1', x: el.x1, y: el.y1 }, { kind: 'p2', x: el.x2, y: el.y2 }];
    case 'polygon': case 'wallpath': return el.points.map((p, i) => ({ kind: 'vertex' as const, x: p.x, y: p.y, index: i }));
    case 'light': return [{ kind: 'radius', x: el.x + el.radius, y: el.y }];
    case 'emitter': {
      const area = areaOf(el);
      if (area === 'line' || area === 'poly') return [...el.pts!.map((p, i) => ({ kind: 'vertex' as const, x: el.x + p.x, y: el.y + p.y, index: i })), plume(el, zoom)];
      return [{ kind: 'radius', x: el.x + Math.max(el.radius, 8), y: el.y }, plume(el, zoom)];
    }
    default: return [];
  }
}

function plume(el: Extract<MapElement, { type: 'emitter' }>, zoom: number): Handle {
  const a = el.angle * DEG, L = Math.max(el.length, 24 / zoom);
  return { kind: 'plume', x: el.x + Math.cos(a) * L, y: el.y + Math.sin(a) * L };
}

export function hitHandle(handles: Handle[], wx: number, wy: number, zoom: number, px = 8): Handle | null {
  const tol = px / zoom;
  let best: Handle | null = null, bestD = Infinity;
  for (const h of handles) {
    const d = Math.hypot(h.x - wx, h.y - wy);
    if (d <= tol && d < bestD) { best = h; bestD = d; }
  }
  return best;
}

export function cursorForHandle(kind: HandleKind, rot = 0): string {
  switch (kind) {
    case 'rotate': return 'crosshair';
    case 'p1': case 'p2': case 'vertex': case 'radius': case 'plume': return 'move';
    default: {
      const [dx, dy] = DIR[kind];
      const a = (Math.atan2(dy, dx) / DEG + rot + 360) % 180; // axis angle
      if (a < 22.5 || a >= 157.5) return 'ew-resize';
      if (a < 67.5) return 'nwse-resize';
      if (a < 112.5) return 'ns-resize';
      return 'nesw-resize';
    }
  }
}

/**
 * Resizes a (possibly rotated) rectangle by dragging one of its 8 handles. The opposite edge/corner
 * stays fixed. `proportional` keeps the aspect ratio on corner drags.
 */
export function resizeRect(start: RotRect, kind: HandleKind, pointer: Pt, opts: { proportional?: boolean; min?: number } = {}): RotRect {
  const [dx, dy] = DIR[kind];
  const min = opts.min ?? 10;
  const rot = start.rot * DEG;
  const lp = rotatePoint({ x: pointer.x - start.cx, y: pointer.y - start.cy }, -rot); // pointer in local space
  const ax = -dx * (start.w / 2), ay = -dy * (start.h / 2); // anchor (opposite side) in local space
  let w = dx ? Math.max(min, dx * (lp.x - ax)) : start.w;
  let h = dy ? Math.max(min, dy * (lp.y - ay)) : start.h;
  if (opts.proportional && dx && dy) {
    const k = Math.max(w / start.w, h / start.h);
    w = Math.max(min, start.w * k); h = Math.max(min, start.h * k);
  }
  const lcx = dx ? ax + (dx * w) / 2 : 0;
  const lcy = dy ? ay + (dy * h) / 2 : 0;
  const c = rotatePoint({ x: lcx, y: lcy }, rot);
  return { cx: start.cx + c.x, cy: start.cy + c.y, w, h, rot: start.rot };
}

/** Constrains a point to the nearest 45° ray from `origin` (used by Shift while drawing/editing walls). */
export function constrainAngle(origin: Pt, p: Pt): Pt {
  const a = Math.atan2(p.y - origin.y, p.x - origin.x);
  const snapped = Math.round(a / (Math.PI / 4)) * (Math.PI / 4);
  const d = Math.hypot(p.x - origin.x, p.y - origin.y);
  return { x: origin.x + Math.cos(snapped) * d, y: origin.y + Math.sin(snapped) * d };
}
