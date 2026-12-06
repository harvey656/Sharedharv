import type { PortalKind } from '../types';
import { emptyGen, maskToRects, type GenMap } from './model';

export interface DungeonOpts { cols: number; rows: number; rooms: number; seed: number; kind: 'rooms' | 'cave'; corridors: number }

function rngOf(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

interface Room { x: number; y: number; w: number; h: number; id: number }

/** Room-and-corridor dungeon in the donjon style: numbered rooms, one-cell corridors, doors where they meet. */
export function generateDungeon(o: DungeonOpts): GenMap {
  const { cols, rows } = o;
  const rnd = rngOf(o.seed);
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  if (o.kind === 'cave') return generateCave(o, rnd);

  const map = emptyGen('Generated Dungeon', cols, rows);
  const mask = new Uint8Array(cols * rows);
  const rooms: Room[] = [];
  const free = (x: number, y: number, w: number, h: number) => {
    if (x < 1 || y < 1 || x + w > cols - 1 || y + h > rows - 1) return false;
    for (const r of rooms) if (x < r.x + r.w + 2 && x + w + 2 > r.x && y < r.y + r.h + 2 && y + h + 2 > r.y) return false;
    return true;
  };
  for (let tries = 0; tries < o.rooms * 40 && rooms.length < o.rooms; tries++) {
    const w = ri(3, 9), h = ri(3, 9), x = ri(1, cols - w - 1), y = ri(1, rows - h - 1);
    if (free(x, y, w, h)) rooms.push({ x, y, w, h, id: rooms.length + 1 });
  }
  if (!rooms.length) return map;
  const inRoom = (x: number, y: number) => rooms.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  for (const r of rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) mask[y * cols + x] = 1;

  // connect: each room to the nearest already-connected one, plus a few loops
  const centre = (r: Room) => ({ x: Math.floor(r.x + r.w / 2), y: Math.floor(r.y + r.h / 2) });
  const links: [Room, Room][] = [];
  const done = [rooms[0]];
  for (const r of rooms.slice(1)) {
    const c = centre(r);
    done.sort((a, b) => Math.hypot(centre(a).x - c.x, centre(a).y - c.y) - Math.hypot(centre(b).x - c.x, centre(b).y - c.y));
    links.push([r, done[0]]); done.push(r);
  }
  for (let i = 0; i < Math.round(rooms.length * o.corridors); i++) { const a = rooms[ri(0, rooms.length - 1)], b = rooms[ri(0, rooms.length - 1)]; if (a !== b) links.push([a, b]); }

  const kinds: PortalKind[] = ['door', 'door', 'door', 'door', 'arch', 'secret', 'gate'];
  const doorAt = new Set<string>();
  for (const [a, b] of links) {
    const ca = centre(a), cb = centre(b);
    const path: { x: number; y: number }[] = [];
    const horizFirst = rnd() < 0.5;
    const walkH = (y: number, x0: number, x1: number) => { for (let x = x0; ; x += Math.sign(x1 - x0) || 1) { path.push({ x, y }); if (x === x1) break; } };
    const walkV = (x: number, y0: number, y1: number) => { for (let y = y0; ; y += Math.sign(y1 - y0) || 1) { path.push({ x, y }); if (y === y1) break; } };
    if (horizFirst) { walkH(ca.y, ca.x, cb.x); walkV(cb.x, ca.y, cb.y); } else { walkV(ca.x, ca.y, cb.y); walkH(cb.y, ca.x, cb.x); }
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      if (!mask[p.y * cols + p.x]) mask[p.y * cols + p.x] = 1;
      // a door where the path first leaves (or re-enters) a room
      const here = inRoom(p.x, p.y), prev = i ? inRoom(path[i - 1].x, path[i - 1].y) : here;
      const next = i < path.length - 1 ? inRoom(path[i + 1].x, path[i + 1].y) : here;
      let door: { x: number; y: number; dx: number; dy: number } | null = null;
      if (!here && prev && i) door = { x: p.x, y: p.y, dx: p.x - path[i - 1].x, dy: p.y - path[i - 1].y };
      else if (!here && next && i < path.length - 1) door = { x: p.x, y: p.y, dx: path[i + 1].x - p.x, dy: path[i + 1].y - p.y };
      if (door && !doorAt.has(`${door.x},${door.y}`)) {
        doorAt.add(`${door.x},${door.y}`);
        map.doors.push({ x: door.x + 0.5, y: door.y + 0.5, wall: door.dx !== 0 ? 'v' : 'h', kind: kinds[ri(0, kinds.length - 1)] });
      }
    }
  }
  map.floors = maskToRects(mask, cols, rows);
  for (const r of rooms) map.labels.push({ x: r.x + r.w / 2, y: r.y + r.h / 2, text: String(r.id) });
  if (rooms.length > 1) {
    const first = rooms[0], last = rooms[rooms.length - 1];
    map.stairs.push({ x: first.x + 0.5, y: first.y + 0.5, dir: 'up', rot: 0 }, { x: last.x + last.w - 0.5, y: last.y + last.h - 0.5, dir: 'down', rot: 0 });
  }
  return map;
}

function generateCave(o: DungeonOpts, rnd: () => number): GenMap {
  const { cols, rows } = o;
  let m = new Uint8Array(cols * rows);
  for (let i = 0; i < m.length; i++) m[i] = rnd() < 0.46 ? 1 : 0;
  const n = (a: Uint8Array, x: number, y: number) => { let c = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { if (!i && !j) continue; const xx = x + i, yy = y + j; c += xx < 0 || yy < 0 || xx >= cols || yy >= rows ? 0 : a[yy * cols + xx]; } return c; };
  for (let it = 0; it < 4; it++) { const nx = new Uint8Array(m.length); for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const c = n(m, x, y); nx[y * cols + x] = m[y * cols + x] ? (c >= 4 ? 1 : 0) : (c >= 5 ? 1 : 0); } m = nx; }
  // keep only the largest connected cavern
  const lab = new Int32Array(m.length).fill(-1); let best = -1, bestN = 0, id = 0;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || lab[s] >= 0) continue;
    const st = [s]; lab[s] = id; let cnt = 0;
    while (st.length) { const p = st.pop()!; cnt++; const x = p % cols, y = (p / cols) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= cols || yy >= rows) continue; const q = yy * cols + xx; if (m[q] && lab[q] < 0) { lab[q] = id; st.push(q); } } }
    if (cnt > bestN) { bestN = cnt; best = id; }
    id++;
  }
  const keep = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) keep[i] = lab[i] === best ? 1 : 0;
  const map = emptyGen('Generated Cave', cols, rows);
  map.floors = maskToRects(keep, cols, rows);
  return map;
}
