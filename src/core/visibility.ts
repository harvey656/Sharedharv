import type { Pt } from './types';

export interface Seg { x1: number; y1: number; x2: number; y2: number }

/**
 * Ray-cast visibility polygon: everything an observer at (ox, oy) can see within `radius`.
 * Rays go to every segment endpoint (nudged either side) and the nearest hit is kept, so the result is exact
 * for straight walls. A bounding box keeps the polygon finite.
 */
export function visibilityPolygon(ox: number, oy: number, segs: readonly Seg[], radius: number): Pt[] {
  const R = radius * 1.15;
  const box: Seg[] = [
    { x1: ox - R, y1: oy - R, x2: ox + R, y2: oy - R }, { x1: ox + R, y1: oy - R, x2: ox + R, y2: oy + R },
    { x1: ox + R, y1: oy + R, x2: ox - R, y2: oy + R }, { x1: ox - R, y1: oy + R, x2: ox - R, y2: oy - R },
  ];
  const all = segs.concat(box);
  const angles: number[] = [];
  const EPS = 1e-4;
  for (const s of all) {
    for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]] as const) {
      const a = Math.atan2(y - oy, x - ox);
      angles.push(a - EPS, a, a + EPS);
    }
  }
  angles.sort((a, b) => a - b);
  const out: Pt[] = [];
  let prev = NaN;
  for (const a of angles) {
    if (a - prev < 1e-7) continue; // duplicate ray
    prev = a;
    const dx = Math.cos(a), dy = Math.sin(a);
    let best = Infinity;
    for (const s of all) {
      const sx = s.x2 - s.x1, sy = s.y2 - s.y1;
      const den = dx * sy - dy * sx;
      if (Math.abs(den) < 1e-12) continue;
      const px = s.x1 - ox, py = s.y1 - oy;
      const t = (px * sy - py * sx) / den;
      if (t < 0 || t >= best) continue;
      const u = (px * dy - py * dx) / den;
      if (u < -1e-9 || u > 1 + 1e-9) continue;
      best = t;
    }
    if (best < Infinity) out.push({ x: ox + dx * best, y: oy + dy * best });
  }
  return out;
}

/** Vogel-spiral sample `i` of `n` on a disk of radius `r` (even coverage for soft-shadow sampling). */
export function diskSample(i: number, n: number, r: number): Pt {
  if (n <= 1) return { x: 0, y: 0 };
  const rr = r * Math.sqrt((i + 0.5) / n), a = i * 2.399963229728653;
  return { x: Math.cos(a) * rr, y: Math.sin(a) * rr };
}

export const polygonArea = (pts: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
  return a / 2;
};
