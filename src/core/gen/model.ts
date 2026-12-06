// Neutral description of a generated/imported map, in grid cells. Every importer produces this; one builder turns it into elements.
import type { MapElement, PortalKind, Pt } from '../types';
import { makeBox, makeLabel, makeLight, makePolygon, makePortal, makeStairs, makeWall, makeWallPath } from '../elements';

export interface CellRect { x: number; y: number; w: number; h: number }
export type PolyKind = 'room' | 'building' | 'road' | 'water' | 'field';
export interface GenDoor { x: number; y: number; wall: 'h' | 'v'; kind: PortalKind; open?: boolean; across?: boolean }
export interface GenStairs { x: number; y: number; dir: 'up' | 'down'; rot: number }
export interface GenMap {
  title: string;
  cols: number; rows: number;
  /** Cell-aligned floor rectangles; walls are derived from their outline. */
  floors: CellRect[];
  /** Free-form floor shapes (rotundas, city blocks). They get their own wall outline. */
  polys: { points: Pt[]; kind: PolyKind; walled: boolean }[];
  /** Explicit wall lines (imports that carry their own). */
  walls: { a: Pt; b: Pt }[];
  wallPaths: { points: Pt[]; closed: boolean; thick?: number }[];
  doors: GenDoor[];
  stairs: GenStairs[];
  labels: { x: number; y: number; text: string }[];
  lights: { x: number; y: number; radius: number; color: string }[];
  /** Derive walls around `floors` (cell-based generators). */
  autoWalls: boolean;
  /** Embedded background art (Universal VTT). */
  image?: { base64: string; mime: string };
  notes?: string[];
}

export const emptyGen = (title: string, cols: number, rows: number): GenMap => ({
  title, cols, rows, floors: [], polys: [], walls: [], wallPaths: [], doors: [], stairs: [], labels: [], lights: [], autoWalls: true,
});

export interface BuildStyle {
  gridSize: number;
  floor: string; wall: string;
  labels: boolean;
  /** Draw explicit walls invisibly (the map image already shows them) */
  invisibleWalls?: boolean;
  /** Offset in cells, for adding into an existing map */
  at?: Pt;
}
export interface Built { base: MapElement[]; walls: MapElement[]; props: MapElement[]; lights: MapElement[] }

const POLY_ASSET: Record<PolyKind, string | null> = { room: null, building: 'tile_wood', road: 'tile_dirt', water: 'tile_water', field: 'tile_grass' };

/** Merges a cell mask into rectangles: horizontal runs, joined vertically when identical. */
export function maskToRects(mask: Uint8Array, cols: number, rows: number): CellRect[] {
  const open: CellRect[] = [], out: CellRect[] = [];
  let prev = new Map<string, CellRect>();
  for (let y = 0; y < rows; y++) {
    const cur = new Map<string, CellRect>();
    for (let x = 0; x < cols;) {
      if (!mask[y * cols + x]) { x++; continue; }
      let e = x; while (e < cols && mask[y * cols + e]) e++;
      const key = `${x}:${e - x}`, up = prev.get(key);
      if (up) { up.h++; cur.set(key, up); } else { const r = { x, y, w: e - x, h: 1 }; out.push(r); cur.set(key, r); }
      x = e;
    }
    prev = cur;
  }
  void open;
  return out;
}

export function rectsToMask(rects: CellRect[], cols: number, rows: number): Uint8Array {
  const m = new Uint8Array(cols * rows);
  for (const r of rects) for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(rows, Math.ceil(r.y + r.h)); y++) for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(cols, Math.ceil(r.x + r.w)); x++) m[y * cols + x] = 1;
  return m;
}

/** Wall segments (cell units) along every edge between open and closed cells, joined into long runs. */
export function outlineWalls(mask: Uint8Array, cols: number, rows: number): { a: Pt; b: Pt }[] {
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < cols && y < rows ? mask[y * cols + x] : 0);
  const out: { a: Pt; b: Pt }[] = [];
  for (let y = 0; y <= rows; y++) for (let x = 0; x < cols;) {
    if (at(x, y - 1) === at(x, y)) { x++; continue; }
    let e = x; while (e < cols && at(e, y - 1) !== at(e, y)) e++;
    out.push({ a: { x, y }, b: { x: e, y } }); x = e;
  }
  for (let x = 0; x <= cols; x++) for (let y = 0; y < rows;) {
    if (at(x - 1, y) === at(x, y)) { y++; continue; }
    let e = y; while (e < rows && at(x - 1, e) !== at(x, e)) e++;
    out.push({ a: { x, y }, b: { x, y: e } }); y = e;
  }
  return out;
}

export function buildElements(map: GenMap, st: BuildStyle): Built {
  const g = st.gridSize, k = g / 70, ox = st.at?.x ?? 0, oy = st.at?.y ?? 0;
  const P = (p: Pt): Pt => ({ x: (p.x + ox) * g, y: (p.y + oy) * g });
  const out: Built = { base: [], walls: [], props: [], lights: [] };
  // Hundreds of individually blurred shadows per frame are hard on graphics memory; generated walls go without.
  const wallOpts = st.invisibleWalls ? { opacity: 0, dropShadow: false } : { dropShadow: false };
  const thick = Math.round(14 * k);

  for (const r of map.floors) out.base.push(makeBox({ x: (r.x + ox) * g, y: (r.y + oy) * g, w: r.w * g, h: r.h * g, assetId: st.floor, wallThickness: 0 }));
  for (const p of map.polys) {
    if (p.points.length < 3) continue;
    out.base.push(makePolygon({ points: p.points.map(P), assetId: POLY_ASSET[p.kind] ?? st.floor, autoWall: p.walled, wallAssetId: st.wall, wallThickness: thick }));
  }
  const segs = [...map.walls];
  if (map.autoWalls && map.floors.length) {
    const mask = rectsToMask(map.floors, map.cols, map.rows);
    segs.push(...outlineWalls(mask, map.cols, map.rows));
  }
  for (const d of map.doors) if (d.across !== false) {
    segs.push(d.wall === 'v' ? { a: { x: d.x, y: d.y - 0.5 }, b: { x: d.x, y: d.y + 0.5 } } : { a: { x: d.x - 0.5, y: d.y }, b: { x: d.x + 0.5, y: d.y } });
  }
  for (const s of segs) {
    const a = P(s.a), b = P(s.b);
    out.walls.push(makeWall({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, assetId: st.wall, thickness: thick, ...wallOpts }));
  }
  for (const w of map.wallPaths) out.walls.push(makeWallPath({ points: w.points.map(P), closed: w.closed, assetId: st.wall, thickness: Math.round((w.thick ?? 14) * k), ...wallOpts }));
  for (const d of map.doors) {
    const p = P(d);
    out.walls.push(makePortal({ x: p.x, y: p.y, rotation: d.wall === 'v' ? 90 : 0, w: g, thickness: thick, kind: d.kind, open: !!d.open }));
  }
  for (const s of map.stairs) {
    const p = P(s);
    out.props.push(makeStairs({ x: p.x, y: p.y, rotation: s.rot, w: g, h: g, dir: s.dir, steps: 5 }));
  }
  if (st.labels) for (const l of map.labels) {
    const p = P(l);
    out.props.push(makeLabel({ x: p.x, y: p.y, text: l.text, size: Math.round(26 * k) }));
  }
  for (const l of map.lights) { const p = P(l); out.lights.push(makeLight({ x: p.x, y: p.y, radius: l.radius * g, color: l.color })); }
  return out;
}
