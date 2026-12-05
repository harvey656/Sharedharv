import type { Pt } from './types';

export const DEG = Math.PI / 180;

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2, 0, 1);
  return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
}

/** Index of the polygon edge nearest to p, and the distance to it. */
export function nearestEdge(p: Pt, pts: Pt[], closed = true): { index: number; dist: number } {
  let best = { index: -1, dist: Infinity };
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const d = pointToSegmentDist(p.x, p.y, a.x, a.y, b.x, b.y);
    if (d < best.dist) best = { index: i, dist: d };
  }
  return best;
}

export function pointInPolygon(x: number, y: number, vs: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
    const xi = vs[i].x, yi = vs[i].y, xj = vs[j].x, yj = vs[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function rotatePoint(p: Pt, angleRad: number, origin: Pt = { x: 0, y: 0 }): Pt {
  const c = Math.cos(angleRad), s = Math.sin(angleRad);
  const dx = p.x - origin.x, dy = p.y - origin.y;
  return { x: origin.x + dx * c - dy * s, y: origin.y + dx * s + dy * c };
}

export interface Rect { x: number; y: number; w: number; h: number }

export function rectFromPoints(a: Pt, b: Pt): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}
export function unionRect(a: Rect | null, b: Rect): Rect {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}
export function pointInRect(p: Pt, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}
export function boundsOfPoints(pts: Pt[]): Rect {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Ray (x1,y1)->(x2,y2) against a segment; returns the closest hit fraction along the ray or 1. */
export function clipRay(x1: number, y1: number, x2: number, y2: number,
  segs: { x1: number; y1: number; x2: number; y2: number; owner?: string }[], ignoreOwner?: string): Pt {
  let bestT = 1;
  const rdx = x2 - x1, rdy = y2 - y1;
  for (const w of segs) {
    if (ignoreOwner && w.owner === ignoreOwner) continue;
    const sdx = w.x2 - w.x1, sdy = w.y2 - w.y1;
    const denom = rdx * sdy - rdy * sdx;
    if (Math.abs(denom) < 1e-6) continue;
    const t = ((w.x1 - x1) * sdy - (w.y1 - y1) * sdx) / denom;
    const u = ((w.x1 - x1) * rdy - (w.y1 - y1) * rdx) / denom;
    if (t > 0.02 && t < bestT && u >= -0.01 && u <= 1.01) bestT = t;
  }
  return { x: x1 + rdx * bestT, y: y1 + rdy * bestT };
}

export function snapValue(v: number, step: number): number {
  return Math.round(v / step) * step;
}

export function normalizeAngle(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return { r: 0, g: 0, b: 0 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
