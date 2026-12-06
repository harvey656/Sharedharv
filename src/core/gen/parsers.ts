// Readers for other map tools' exports. Each returns a GenMap, or null when the file is not theirs.
import type { PortalKind, Pt } from '../types';
import { emptyGen, maskToRects, type GenMap } from './model';

type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);

// ------------------------------------------------------------------ donjon (Perl dungeon generator cell matrix)
const DJ = { room: 2, corridor: 4, arch: 0x10000, door: 0x20000, locked: 0x40000, trapped: 0x80000, secret: 0x100000, portc: 0x200000, stair_dn: 0x400000, stair_up: 0x800000, room_id: 0xffc0 };

export function parseDonjon(j: unknown): GenMap | null {
  if (!isObj(j) || !Array.isArray(j.cells) || !Array.isArray(j.cells[0])) return null;
  const cells = j.cells as number[][];
  const bits = { ...DJ, ...(isObj(j.cell_bit) ? (j.cell_bit as Record<string, number>) : {}) };
  const rows = cells.length, cols = cells[0].length;
  const doorMask = bits.arch | bits.door | bits.locked | bits.trapped | bits.secret | bits.portc;
  const stairMask = bits.stair_dn | bits.stair_up;
  const mask = new Uint8Array(cols * rows);
  const f = (r: number, c: number) => (r >= 0 && c >= 0 && r < rows && c < cols ? mask[r * cols + c] : 0);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const v = cells[r][c] | 0; if (v & (bits.room | bits.corridor | doorMask | stairMask)) mask[r * cols + c] = 1; }
  if (!mask.some(Boolean)) return null;
  const map = emptyGen(isObj(j.settings) && typeof j.settings.name === 'string' ? j.settings.name : 'Donjon Dungeon', cols, rows);
  map.floors = maskToRects(mask, cols, rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const v = cells[r][c] | 0;
    if (v & doorMask) {
      const eastWest = f(r, c - 1) && f(r, c + 1) && !(f(r - 1, c) && f(r + 1, c));
      const kind: PortalKind = v & bits.secret ? 'secret' : v & bits.portc ? 'gate' : v & (bits.door | bits.locked | bits.trapped) ? 'door' : 'arch';
      map.doors.push({ x: c + 0.5, y: r + 0.5, wall: eastWest ? 'v' : 'h', kind });
    }
    if (v & stairMask) {
      const open = (dr: number, dc: number) => f(r + dr, c + dc);
      // the run leaves away from the one open side
      const rot = open(1, 0) && !open(-1, 0) ? 0 : open(-1, 0) && !open(1, 0) ? 180 : open(0, -1) && !open(0, 1) ? 90 : open(0, 1) && !open(0, -1) ? 270 : 0;
      map.stairs.push({ x: c + 0.5, y: r + 0.5, dir: v & bits.stair_dn ? 'down' : 'up', rot });
    }
  }
  if (Array.isArray(j.stairs) && j.stairs.length) {
    // explicit stair list wins for direction of travel
    for (const s of j.stairs as J[]) {
      const m = map.stairs.find((q) => Math.floor(q.x) === num(s.col) && Math.floor(q.y) === num(s.row));
      if (m && typeof s.next_row === 'number' && typeof s.next_col === 'number') {
        const dr = s.next_row - num(s.row), dc = s.next_col - num(s.col);
        m.rot = dr < 0 ? 0 : dr > 0 ? 180 : dc > 0 ? 90 : 270;
      }
    }
  }
  const rooms = Array.isArray(j.rooms) ? (j.rooms as unknown[]).filter(isObj) : [];
  if (rooms.length) for (const r of rooms) map.labels.push({ x: num(r.col) + num(r.width) / 2, y: num(r.row) + num(r.height) / 2, text: String(r.id ?? '') });
  else {
    const acc = new Map<number, { x: number; y: number; n: number }>();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const v = cells[r][c] | 0; if (!(v & bits.room)) continue; const id = (v & bits.room_id) >> 6; if (!id) continue; const a = acc.get(id) ?? { x: 0, y: 0, n: 0 }; a.x += c + 0.5; a.y += r + 0.5; a.n++; acc.set(id, a); }
    for (const [id, a] of acc) map.labels.push({ x: a.x / a.n, y: a.y / a.n, text: String(id) });
  }
  return map;
}

// ------------------------------------------------------------------ Watabou One Page Dungeon
const WATABOU_DOOR: PortalKind[] = ['arch', 'door', 'door', 'gate', 'secret', 'door'];

export function parseWatabouDungeon(j: unknown): GenMap | null {
  if (!isObj(j) || !Array.isArray(j.rects) || !j.rects.length) return null;
  const rects = (j.rects as J[]).filter((r) => isObj(r) && typeof r.w === 'number');
  if (!rects.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const grow = (x: number, y: number) => { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); };
  for (const r of rects) { grow(num(r.x), num(r.y)); grow(num(r.x) + num(r.w), num(r.y) + num(r.h)); }
  const doors = Array.isArray(j.doors) ? (j.doors as J[]) : [];
  for (const d of doors) grow(num(d.x), num(d.y));
  const pad = 1, ox = pad - x1, oy = pad - y1;
  const map = emptyGen(typeof j.title === 'string' && j.title ? j.title : 'One Page Dungeon', Math.ceil(x2 - x1) + pad * 2 + 1, Math.ceil(y2 - y1) + pad * 2 + 1);
  for (const r of rects) {
    const x = num(r.x) + ox, y = num(r.y) + oy, w = num(r.w), h = num(r.h);
    if (r.rotunda === true) {
      const cx = x + w / 2, cy = y + h / 2, n = 20;
      map.polys.push({ points: Array.from({ length: n }, (_, i) => ({ x: cx + (Math.cos((i / n) * Math.PI * 2) * w) / 2, y: cy + (Math.sin((i / n) * Math.PI * 2) * h) / 2 })), kind: 'room', walled: true });
    } else map.floors.push({ x, y, w, h });
  }
  for (const d of doors) {
    const dir = isObj(d.dir) ? d.dir : {};
    const cx = num(d.x) + ox, cy = num(d.y) + oy;
    map.doors.push({ x: cx + 0.5, y: cy + 0.5, wall: num(dir.x) !== 0 ? 'v' : 'h', kind: WATABOU_DOOR[num(d.type)] ?? 'door' });
    map.floors.push({ x: cx, y: cy, w: 1, h: 1 }); // the doorway cell joins its two sides
  }
  const notes = Array.isArray(j.notes) ? (j.notes as J[]) : [];
  for (const n of notes) {
    const p = isObj(n.pos) ? n.pos : {};
    if (n.ref !== undefined) map.labels.push({ x: num(p.x) + ox + 0.5, y: num(p.y) + oy + 0.5, text: String(n.ref) });
    if (typeof n.text === 'string') (map.notes ??= []).push(`${n.ref ?? ''} ${n.text}`.trim());
  }
  return map;
}

// ------------------------------------------------------------------ Watabou Medieval Fantasy City (GeoJSON)
const CITY: Record<string, 'building' | 'road' | 'water' | 'field' | null> = {
  buildings: 'building', roads: 'road', squares: 'road', plaza: 'road', rivers: 'water', water: 'water', fields: 'field', greens: 'field', farms: 'field',
};
function ringsOf(g: unknown): Pt[][] {
  if (!isObj(g) || !Array.isArray(g.coordinates)) return [];
  const toPts = (r: unknown): Pt[] => (Array.isArray(r) ? (r as number[][]).map((c) => ({ x: c[0], y: c[1] })) : []);
  if (g.type === 'Polygon') return [toPts((g.coordinates as unknown[])[0])];
  if (g.type === 'MultiPolygon') return (g.coordinates as unknown[][]).map((p) => toPts(p[0]));
  return [];
}
function linesOf(g: unknown): Pt[][] {
  if (!isObj(g) || !Array.isArray(g.coordinates)) return [];
  const toPts = (r: unknown): Pt[] => (Array.isArray(r) ? (r as number[][]).map((c) => ({ x: c[0], y: c[1] })) : []);
  if (g.type === 'LineString') return [toPts(g.coordinates)];
  if (g.type === 'MultiLineString') return (g.coordinates as unknown[]).map(toPts);
  return [];
}
/** A road centreline as a chain of rectangles of the given width. */
function bufferLine(line: Pt[], width: number): Pt[][] {
  const out: Pt[][] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * (width / 2), ny = (dx / len) * (width / 2);
    out.push([{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }]);
  }
  return out;
}

export function parseWatabouCity(j: unknown, unitsPerSquare?: number): GenMap | null {
  if (!isObj(j) || j.type !== 'FeatureCollection' || !Array.isArray(j.features)) return null;
  const feats = (j.features as J[]).filter(isObj);
  const known = feats.filter((f) => typeof f.id === 'string' && (CITY[f.id as string] !== undefined || f.id === 'walls'));
  if (!known.length) return null;
  type Item = { pts: Pt[]; kind: 'building' | 'road' | 'water' | 'field' } | { line: Pt[]; closed: boolean };
  const items: Item[] = [];
  for (const f of known) {
    const id = f.id as string;
    if (id === 'walls') { for (const l of linesOf(f.geometry)) items.push({ line: l, closed: false }); for (const r of ringsOf(f.geometry)) items.push({ line: r, closed: true }); continue; }
    const kind = CITY[id]!;
    for (const r of ringsOf(f.geometry)) if (r.length >= 3) items.push({ pts: r, kind });
    const w = num(f.width, id === 'rivers' ? 8 : 4);
    for (const l of linesOf(f.geometry)) for (const q of bufferLine(l, w)) items.push({ pts: q, kind });
  }
  const all: Pt[] = items.flatMap((i) => ('pts' in i ? i.pts : i.line));
  if (!all.length) return null;
  const x1 = Math.min(...all.map((p) => p.x)), y1 = Math.min(...all.map((p) => p.y)), x2 = Math.max(...all.map((p) => p.x)), y2 = Math.max(...all.map((p) => p.y));
  const ups = unitsPerSquare && unitsPerSquare > 0 ? unitsPerSquare : Math.max(1, Math.max(x2 - x1, y2 - y1) / 120);
  const T = (p: Pt): Pt => ({ x: (p.x - x1) / ups + 1, y: (p.y - y1) / ups + 1 });
  const map = emptyGen('City', Math.ceil((x2 - x1) / ups) + 3, Math.ceil((y2 - y1) / ups) + 3);
  map.autoWalls = false;
  for (const it of items) {
    if ('pts' in it) map.polys.push({ points: it.pts.map(T), kind: it.kind, walled: it.kind === 'building' });
    else map.wallPaths.push({ points: it.line.map(T), closed: it.closed, thick: 20 });
  }
  // draw water, fields and roads first so buildings sit on top
  const order = { water: 0, field: 1, road: 2, building: 3, room: 4 } as const;
  map.polys.sort((a, b) => order[a.kind] - order[b.kind]);
  return map;
}

// ------------------------------------------------------------------ Universal VTT (.dd2vtt / .uvtt)
export function parseUvtt(j: unknown): GenMap | null {
  if (!isObj(j) || !isObj(j.resolution) || !Array.isArray(j.line_of_sight)) return null;
  const res = j.resolution as J, size = isObj(res.map_size) ? res.map_size : {}, origin = isObj(res.map_origin) ? res.map_origin : {};
  const cols = Math.max(1, Math.ceil(num(size.x, 20))), rows = Math.max(1, Math.ceil(num(size.y, 20)));
  const ox = num(origin.x), oy = num(origin.y);
  const P = (p: unknown): Pt => ({ x: num((p as Pt)?.x) - ox, y: num((p as Pt)?.y) - oy });
  const map = emptyGen('Imported map', cols, rows);
  map.autoWalls = false;
  const lines = [...(j.line_of_sight as unknown[][]), ...(Array.isArray(j.objects_line_of_sight) ? (j.objects_line_of_sight as unknown[][]) : [])];
  for (const l of lines) if (Array.isArray(l) && l.length >= 2) {
    const pts = l.map(P), closed = pts.length > 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.01;
    map.wallPaths.push({ points: closed ? pts.slice(0, -1) : pts, closed, thick: 6 });
  }
  for (const p of Array.isArray(j.portals) ? (j.portals as J[]) : []) {
    const pos = P(p.position), b = Array.isArray(p.bounds) ? (p.bounds as unknown[]).map(P) : [];
    const horizontal = b.length >= 2 ? Math.abs(b[1].x - b[0].x) >= Math.abs(b[1].y - b[0].y) : Math.abs(Math.cos(num(p.rotation))) > 0.7;
    map.doors.push({ x: pos.x, y: pos.y, wall: horizontal ? 'h' : 'v', kind: p.freestanding ? 'opening' : 'door', open: p.closed === false, across: false });
  }
  for (const l of Array.isArray(j.lights) ? (j.lights as J[]) : []) {
    const p = P(l.position), c = typeof l.color === 'string' ? l.color.slice(-6) : 'ffd27f';
    map.lights.push({ x: p.x, y: p.y, radius: Math.max(1, num(l.range, 4)), color: '#' + c });
  }
  if (typeof j.image === 'string' && j.image.length > 100) map.image = { base64: j.image, mime: 'image/png' };
  return map;
}

// ------------------------------------------------------------------ Foundry VTT scene
export function parseFoundry(j: unknown): GenMap | null {
  if (!isObj(j)) return null;
  const scene = Array.isArray(j.scenes) && isObj(j.scenes[0]) ? j.scenes[0] : j;
  if (!Array.isArray(scene.walls)) return null;
  const gridObj = isObj(scene.grid) ? scene.grid : null;
  const gs = num(gridObj?.size ?? scene.grid, 100) || 100, dist = num(gridObj?.distance ?? scene.gridDistance, 5) || 5;
  const walls = (scene.walls as J[]).filter((w) => Array.isArray(w.c) && (w.c as number[]).length >= 4);
  const lights = Array.isArray(scene.lights) ? (scene.lights as J[]) : [];
  const all: Pt[] = [...walls.flatMap((w) => [{ x: (w.c as number[])[0], y: (w.c as number[])[1] }, { x: (w.c as number[])[2], y: (w.c as number[])[3] }]), ...lights.map((l) => ({ x: num(l.x), y: num(l.y) }))];
  if (!all.length) return null;
  const x1 = Math.min(...all.map((p) => p.x)), y1 = Math.min(...all.map((p) => p.y)), x2 = Math.max(...all.map((p) => p.x)), y2 = Math.max(...all.map((p) => p.y));
  const T = (x: number, y: number): Pt => ({ x: (x - x1) / gs + 1, y: (y - y1) / gs + 1 });
  const map = emptyGen(typeof scene.name === 'string' && scene.name ? scene.name : 'Foundry scene', Math.ceil((x2 - x1) / gs) + 3, Math.ceil((y2 - y1) / gs) + 3);
  map.autoWalls = false;
  for (const w of walls) {
    const c = w.c as number[], a = T(c[0], c[1]), b = T(c[2], c[3]);
    if (num(w.door) > 0) {
      const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
      map.doors.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, wall: horizontal ? 'h' : 'v', kind: num(w.door) === 2 ? 'secret' : 'door', open: num(w.ds) === 1, across: false });
    } else map.walls.push({ a, b });
  }
  for (const l of lights) {
    const cfg = isObj(l.config) ? l.config : l;
    const p = T(num(l.x), num(l.y)), r = Math.max(num(cfg.dim), num(cfg.bright));
    const color = isObj(cfg.color) ? '#ffd27f' : typeof (cfg.color ?? cfg.tintColor) === 'string' ? String(cfg.color ?? cfg.tintColor) : '#ffd27f';
    map.lights.push({ x: p.x, y: p.y, radius: Math.max(1, r / dist), color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#ffd27f' });
  }
  return map;
}

/** Tries every known format on parsed JSON. Returns the map and the tool it came from. */
export function parseAny(text: string, opts: { unitsPerSquare?: number } = {}): { map: GenMap; source: string } | null {
  let j: unknown;
  try { j = JSON.parse(text); } catch { return null; }
  const tries: [string, () => GenMap | null][] = [
    ['Donjon', () => parseDonjon(j)],
    ['One Page Dungeon', () => parseWatabouDungeon(j)],
    ['Medieval Fantasy City', () => parseWatabouCity(j, opts.unitsPerSquare)],
    ['Universal VTT', () => parseUvtt(j)],
    ['Foundry VTT scene', () => parseFoundry(j)],
  ];
  for (const [source, fn] of tries) { const map = fn(); if (map) return { map, source }; }
  return null;
}
