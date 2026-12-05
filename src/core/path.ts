import type { Pt } from './types';
import { pointToSegmentDist } from './geometry';

/** Catmull-Rom spline through `pts` (open ends clamped, closed loops wrap), sampled into a polyline. */
export function flattenPath(pts: Pt[], closed: boolean, smooth: boolean, perSeg = 14): Pt[] {
  const n = pts.length;
  if (n < 2) return pts.map((p) => ({ x: p.x, y: p.y }));
  if (!smooth || n < 3) return closed && n >= 3 ? pts.map((p) => ({ x: p.x, y: p.y })) : pts.map((p) => ({ x: p.x, y: p.y }));
  const at = (i: number): Pt => (closed ? pts[((i % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const out: Pt[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const steps = Math.max(4, Math.min(40, Math.ceil((Math.hypot(p2.x - p1.x, p2.y - p1.y) / 70) * perSeg / 2)));
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  if (!closed) out.push({ x: pts[n - 1].x, y: pts[n - 1].y });
  return out;
}

/** Distance from a point to a polyline. */
export function distToPolyline(x: number, y: number, pts: Pt[], closed: boolean): number {
  let d = Infinity;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    d = Math.min(d, pointToSegmentDist(x, y, a.x, a.y, b.x, b.y));
  }
  return d;
}
