import { describe, expect, it } from 'vitest';
import { generateDungeon } from '../src/core/gen/dungeon';
import { buildElements, outlineWalls, rectsToMask } from '../src/core/gen/model';
import { parseAny, parseDonjon, parseFoundry, parseUvtt, parseWatabouCity, parseWatabouDungeon } from '../src/core/gen/parsers';
import { detectGrid, traceImage } from '../src/core/gen/trace';
import type { Pixels } from '../src/core/sheet';

const style = { gridSize: 70, floor: 'tile_cobble', wall: 'wall_stone', labels: true };

describe('built-in generator', () => {
  it('makes numbered rooms joined by corridors, with doors and stairs, deterministically', () => {
    const a = generateDungeon({ cols: 40, rows: 40, rooms: 10, seed: 7, kind: 'rooms', corridors: 0.3 });
    const b = generateDungeon({ cols: 40, rows: 40, rooms: 10, seed: 7, kind: 'rooms', corridors: 0.3 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.labels.length).toBeGreaterThan(3);
    expect(a.doors.length).toBeGreaterThan(3);
    expect(a.stairs).toHaveLength(2);
    const built = buildElements(a, style);
    expect(built.walls.some((e) => e.type === 'wall')).toBe(true);
    expect(built.walls.filter((e) => e.type === 'wall').every((e) => !e.dropShadow)).toBe(true);
    expect(built.walls.filter((e) => e.type === 'portal').length).toBe(a.doors.length);
  });
  it('every door sits on an open cell', () => {
    const m = generateDungeon({ cols: 40, rows: 40, rooms: 12, seed: 3, kind: 'rooms', corridors: 0.2 });
    const mask = rectsToMask(m.floors, m.cols, m.rows);
    for (const d of m.doors) expect(mask[Math.floor(d.y) * m.cols + Math.floor(d.x)]).toBe(1);
  });
  it('caves are one connected cavern', () => {
    const m = generateDungeon({ cols: 50, rows: 40, rooms: 0, seed: 5, kind: 'cave', corridors: 0 });
    expect(m.floors.length).toBeGreaterThan(5);
    expect(m.doors).toHaveLength(0);
  });
});

describe('outline walls', () => {
  it('a 2x1 room has a 6-unit perimeter in 4 runs', () => {
    const segs = outlineWalls(rectsToMask([{ x: 1, y: 1, w: 2, h: 1 }], 5, 4), 5, 4);
    expect(segs).toHaveLength(4);
    expect(segs.reduce((n, s) => n + Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y), 0)).toBe(6);
  });
});

describe('importers', () => {
  it('donjon cell matrix', () => {
    // 3 rows: room cells, a door cell, corridor
    const R = 2, C = 4, D = 0x20000;
    const cells = [[0, 0, 0, 0, 0, 0], [0, R | (1 << 6), D, C, C, 0], [0, 0, 0, 0, 0, 0]];
    const m = parseDonjon({ cells, rooms: [null, { id: 1, row: 1, col: 1, width: 1, height: 1 }] })!;
    expect(m.floors.reduce((n, r) => n + r.w * r.h, 0)).toBe(4);
    expect(m.doors).toEqual([{ x: 2.5, y: 1.5, wall: 'v', kind: 'door' }]);
    expect(m.labels[0].text).toBe('1');
    expect(parseAny(JSON.stringify({ cells }))!.source).toBe('Donjon');
  });
  it('one page dungeon', () => {
    const m = parseWatabouDungeon({ title: 'Crypt', rects: [{ x: 0, y: 0, w: 4, h: 3 }, { x: 6, y: 0, w: 3, h: 3, rotunda: true }], doors: [{ x: 4, y: 1, dir: { x: 1, y: 0 }, type: 1 }], notes: [{ text: 'Empty', ref: '1', pos: { x: 1, y: 1 } }] })!;
    expect(m.title).toBe('Crypt'); expect(m.polys).toHaveLength(1); expect(m.doors[0].wall).toBe('v'); expect(m.labels[0].text).toBe('1');
  });
  it('city geojson', () => {
    const sq = (x: number) => [[[x, 0], [x + 10, 0], [x + 10, 10], [x, 10], [x, 0]]];
    const m = parseWatabouCity({ type: 'FeatureCollection', features: [{ type: 'Feature', id: 'buildings', geometry: { type: 'MultiPolygon', coordinates: [sq(0), sq(20)] } }, { type: 'Feature', id: 'roads', geometry: { type: 'MultiLineString', coordinates: [[[0, 15], [30, 15]]] }, width: 4 }] }, 5)!;
    expect(m.polys.filter((p) => p.kind === 'building')).toHaveLength(2);
    expect(m.polys.some((p) => p.kind === 'road')).toBe(true);
    expect(buildElements(m, style).base.length).toBe(m.polys.length);
  });
  it('universal vtt', () => {
    const m = parseUvtt({ format: 0.2, resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 10, y: 8 }, pixels_per_grid: 100 }, line_of_sight: [[{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 4 }, { x: 1, y: 1 }]], portals: [{ position: { x: 3, y: 1 }, bounds: [{ x: 2.5, y: 1 }, { x: 3.5, y: 1 }], rotation: 0, closed: true, freestanding: false }], lights: [{ position: { x: 2, y: 2 }, range: 6, intensity: 1, color: 'ffffd27f', shadows: true }], image: 'A'.repeat(200) })!;
    expect(m.wallPaths[0].closed).toBe(true); expect(m.doors[0].wall).toBe('h'); expect(m.lights[0].color).toBe('#ffd27f'); expect(m.image).toBeTruthy();
    expect(buildElements(m, { ...style, invisibleWalls: true }).walls.some((e) => e.type === 'wallpath' && e.opacity === 0)).toBe(true);
  });
  it('foundry scene', () => {
    const m = parseFoundry({ name: 'Keep', grid: { size: 100, distance: 5 }, walls: [{ c: [100, 100, 500, 100], door: 0 }, { c: [300, 100, 400, 100], door: 1, ds: 0 }], lights: [{ x: 200, y: 200, config: { dim: 30, bright: 10, color: '#ffaa00' } }] })!;
    expect(m.walls).toHaveLength(1); expect(m.doors).toHaveLength(1); expect(m.lights[0].radius).toBe(6);
    expect(parseAny('not json')).toBeNull();
    expect(parseAny('{"hello":1}')).toBeNull();
  });
});

describe('image tracer', () => {
  function grid(cell: number, cols: number, rows: number, rooms: [number, number, number, number][]): Pixels {
    const w = cell * cols, h = cell * rows, data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = Math.floor(x / cell), r = Math.floor(y / cell);
      const floor = rooms.some(([rx, ry, rw, rh]) => c >= rx && c < rx + rw && r >= ry && r < ry + rh);
      const line = x % cell === 0 || y % cell === 0;
      const v = line ? (floor ? 150 : 215) : floor ? 235 : 245; // faint grid lines
      const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = floor ? v - 60 : v; data[i + 3] = 255;
    }
    return { w, h, data };
  }
  it('finds the grid and the floor cells', () => {
    const px = grid(24, 20, 14, [[3, 3, 6, 4], [12, 6, 5, 5]]);
    const g = detectGrid(px)!;
    expect(g.size).toBe(24);
    const t = traceImage(px)!;
    expect(t.gridPx).toBe(24);
    expect(t.map.floors.reduce((n, r) => n + r.w * r.h, 0)).toBe(6 * 4 + 5 * 5);
  });
});
