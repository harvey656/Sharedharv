import type { MapDoc, MapElement, PortalEl, PortalKind, PortalStyle, Pt } from './types';
import { DEG, clamp, rotatePoint, snapValue } from './geometry';
import { flattenPath } from './path';

export const PORTAL_KINDS: { value: PortalKind; label: string }[] = [
  { value: 'door', label: 'Door' }, { value: 'double', label: 'Double door' }, { value: 'window', label: 'Window' },
  { value: 'arch', label: 'Archway' }, { value: 'gate', label: 'Portcullis' }, { value: 'secret', label: 'Secret door' }, { value: 'opening', label: 'Opening' },
];

/** Per-kind defaults: does it cut the wall, and does it block light while closed? */
export const PORTAL_DEFAULTS: Record<PortalKind, { cutsWall: boolean; blocksLight: boolean; color: string; style: PortalStyle }> = {
  door: { cutsWall: true, blocksLight: true, color: '#8a5a2b', style: 'wood' },
  double: { cutsWall: true, blocksLight: true, color: '#8a5a2b', style: 'wood' },
  window: { cutsWall: true, blocksLight: false, color: '#9ccfe8', style: 'glass' },
  arch: { cutsWall: true, blocksLight: false, color: '#7d8088', style: 'stone' },
  gate: { cutsWall: true, blocksLight: false, color: '#3a3d42', style: 'iron' },
  secret: { cutsWall: false, blocksLight: true, color: '#8a5a2b', style: 'wood' },
  opening: { cutsWall: true, blocksLight: false, color: '#7d8088', style: 'stone' },
};

const WOOD_STYLES: { value: PortalStyle; label: string }[] = [{ value: 'wood', label: 'Wood' }, { value: 'banded', label: 'Iron-banded' }, { value: 'iron', label: 'Iron' }, { value: 'stone', label: 'Stone' }];
/** Art variants offered for each kind (kinds without an entry have a single look). */
export const PORTAL_STYLES: Partial<Record<PortalKind, { value: PortalStyle; label: string }[]>> = {
  door: WOOD_STYLES, double: WOOD_STYLES, secret: WOOD_STYLES,
  window: [{ value: 'glass', label: 'Glass' }, { value: 'barred', label: 'Barred' }, { value: 'shuttered', label: 'Shuttered' }],
};

export const STYLE_COLOR: Record<PortalStyle, string> = {
  wood: '#8a5a2b', banded: '#7a4f26', iron: '#4b4f58', stone: '#8a8c93', glass: '#9ccfe8', barred: '#9ccfe8', shuttered: '#8a5a2b',
};

export interface Seg { a: Pt; b: Pt }

/** Local frame of a portal: u runs along the wall, v across it. */
export function portalCorners(el: PortalEl, pad = 0): Pt[] {
  const hw = el.w / 2 + pad, ht = el.thickness / 2 + pad, rot = (el.rotation || 0) * DEG;
  return [{ x: -hw, y: -ht }, { x: hw, y: -ht }, { x: hw, y: ht }, { x: -hw, y: ht }].map((p) => {
    const r = rotatePoint(p, rot);
    return { x: el.x + r.x, y: el.y + r.y };
  });
}

/** Wall-cutting portals on visible layers. */
export function collectCuts(doc: MapDoc): PortalEl[] {
  const out: PortalEl[] = [];
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    for (const el of layer.elements) if (el.type === 'portal' && !el.hidden && el.cutsWall) out.push(el);
  }
  return out;
}

/** Part of segment a→b that survives after removing every portal opening. */
export function cutSegment(a: Pt, b: Pt, cuts: PortalEl[]): Seg[] {
  let pieces: Seg[] = [{ a, b }];
  for (const c of cuts) {
    const rot = -(c.rotation || 0) * DEG, o = { x: c.x, y: c.y };
    const hw = c.w / 2, ht = c.thickness / 2 + 1.5;
    const next: Seg[] = [];
    for (const s of pieces) {
      const la = rotatePoint(s.a, rot, o), lb = rotatePoint(s.b, rot, o);
      const dx = lb.x - la.x, dy = lb.y - la.y;
      // Liang–Barsky against the opening's local rectangle.
      let t0 = 0, t1 = 1, hit = true;
      for (const [p, q] of [[-dx, la.x - (o.x - hw)], [dx, o.x + hw - la.x], [-dy, la.y - (o.y - ht)], [dy, o.y + ht - la.y]] as const) {
        if (p === 0) { if (q < 0) { hit = false; break; } continue; }
        const r = q / p;
        if (p < 0) { if (r > t1) { hit = false; break; } t0 = Math.max(t0, r); } else { if (r < t0) { hit = false; break; } t1 = Math.min(t1, r); }
      }
      if (!hit || t1 - t0 < 1e-9) { next.push(s); continue; }
      const at = (t: number): Pt => ({ x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t });
      if (t0 > 1e-6) next.push({ a: s.a, b: at(t0) });
      if (t1 < 1 - 1e-6) next.push({ a: at(t1), b: s.b });
    }
    pieces = next;
  }
  return pieces;
}

/** Cuts a polyline into the continuous runs that remain. */
export function cutPolyline(pts: Pt[], closed: boolean, cuts: PortalEl[]): Pt[][] {
  if (!cuts.length) return [closed ? [...pts, pts[0]] : pts];
  const runs: Pt[][] = [];
  let cur: Pt[] = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    for (const s of cutSegment(pts[i], pts[(i + 1) % pts.length], cuts)) {
      const last = cur[cur.length - 1];
      if (last && Math.hypot(last.x - s.a.x, last.y - s.a.y) < 0.01) cur.push(s.b);
      else { if (cur.length > 1) runs.push(cur); cur = [s.a, s.b]; }
    }
  }
  if (cur.length > 1) runs.push(cur);
  if (closed && runs.length > 1) { // a loop opened between two cuts is one run that wraps around the start
    const first = runs[0], last = runs[runs.length - 1], a = last[last.length - 1], b = first[0];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 0.01) { runs.pop(); runs[0] = [...last, ...first.slice(1)]; }
  }
  return runs;
}

/** The segment a closed portal draws across its opening (null when it never blocks light). */
export function portalBlocker(el: PortalEl): Seg | null {
  if (!el.blocksLight || el.open) return null;
  const rot = (el.rotation || 0) * DEG;
  const a = rotatePoint({ x: -el.w / 2, y: 0 }, rot), b = rotatePoint({ x: el.w / 2, y: 0 }, rot);
  return { a: { x: el.x + a.x, y: el.y + a.y }, b: { x: el.x + b.x, y: el.y + b.y } };
}

// ---------------------------------------------------------------- finding walls

export interface WallRun { pts: Pt[]; closed: boolean; thickness: number; owner: string }

/** Centrelines of everything that acts as a wall. */
export function wallRuns(doc: MapDoc): WallRun[] {
  const out: WallRun[] = [];
  const rect = (e: { x: number; y: number; w: number; h: number }): Pt[] => [{ x: e.x, y: e.y }, { x: e.x + e.w, y: e.y }, { x: e.x + e.w, y: e.y + e.h }, { x: e.x, y: e.y + e.h }];
  const add = (el: MapElement) => {
    switch (el.type) {
      case 'wall': out.push({ pts: [{ x: el.x1, y: el.y1 }, { x: el.x2, y: el.y2 }], closed: false, thickness: el.thickness, owner: el.id }); break;
      case 'wallpath': out.push({ pts: flattenPath(el.points, el.closed, el.smooth), closed: el.closed, thickness: el.thickness, owner: el.id }); break;
      case 'wallbox': out.push({ pts: rect(el), closed: true, thickness: el.thickness, owner: el.id }); break;
      case 'box': if (el.autoWall) out.push({ pts: rect(el), closed: true, thickness: el.wallThickness, owner: el.id }); break;
      case 'polygon': if (el.autoWall && el.points.length >= 3) out.push({ pts: el.points, closed: true, thickness: el.wallThickness, owner: el.id }); break;
    }
  };
  for (const layer of doc.layers) if (layer.visible) for (const el of layer.elements) if (!el.hidden) add(el);
  return out;
}

export interface WallHit { x: number; y: number; rotation: number; thickness: number; dist: number }

/** Nearest wall centreline to `p`, with a placement frame for a portal sitting on it. */
export function nearestWall(runs: WallRun[], p: Pt, maxDist: number): WallHit | null {
  let best: WallHit | null = null;
  for (const run of runs) {
    const n = run.closed ? run.pts.length : run.pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = run.pts[i], b = run.pts[(i + 1) % run.pts.length];
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      if (l2 < 1e-6) continue;
      const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1);
      const x = a.x + dx * t, y = a.y + dy * t;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= maxDist && (!best || d < best.dist)) {
        let rot = Math.atan2(dy, dx) / DEG;
        if (rot > 90) rot -= 180; else if (rot <= -90) rot += 180; // keep doors upright-ish
        best = { x, y, rotation: Math.round(rot * 100) / 100, thickness: run.thickness, dist: d };
      }
    }
  }
  return best;
}

/** Sliding along an axis-aligned wall lands on half-grid positions; slanted walls stay free. */
export function snapAlongWall(hit: WallHit, grid: number): WallHit {
  const r = ((hit.rotation % 180) + 180) % 180;
  if (r < 0.01 || r > 179.99) return { ...hit, x: snapValue(hit.x, grid / 2) };
  if (Math.abs(r - 90) < 0.01) return { ...hit, y: snapValue(hit.y, grid / 2) };
  return hit;
}

/** Keeps a style choice only if that kind offers it. */
export function portalStyleFor(kind: PortalKind, style: PortalStyle): PortalStyle {
  const list = PORTAL_STYLES[kind];
  return list?.some((s) => s.value === style) ? style : PORTAL_DEFAULTS[kind].style;
}
