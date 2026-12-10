import { allElements } from '../src/core/elements';
import { describe, expect, it } from 'vitest';
import { createDemoDoc, createDoc, normalizeDoc, normalizeElement } from '../src/core/doc';
import { History } from '../src/core/history';
import { collectScene, elementBounds, hitTest, occluderPaths, pickElement, sortedByHeight, stampPolygon, makeStamp, makeWall, makeWallBox, makeLight, makeBox, makePolygon, type AssetLookup } from '../src/core/elements';
import { parseProject, FORMAT_ID } from '../src/io/project';
import { buildUvtt } from '../src/io/uvtt';

const assets: AssetLookup = {
  get: (id) => ({
    obj_door: { isDoor: true, w: 70, h: 20 },
    obj_pillar: { shadowShape: 'circle' as const },
    obj_tree: { shadowShape: 'custom' as const, contour: [{ x: 0, y: -0.4 }, { x: 0.4, y: 0.4 }, { x: -0.4, y: 0.4 }] },
  } as Record<string, object>)[id],
};

describe('documents', () => {
  it('creates a document with global layers, a wall layer and a base floor', () => {
    const d = createDoc({ cols: 10, rows: 8, baseFill: 'tile_grass' });
    expect(d.layers.map((l) => l.global ?? 'tree')).toEqual(['lighting', 'fx', 'placeables', 'tree', 'tree']);
    expect(d.layers[4].elements[0]).toMatchObject({ type: 'box', w: 700, h: 560, assetId: 'tile_grass' });
  });
  it('clamps map size', () => {
    const d = createDoc({ cols: 1, rows: 9999 });
    expect(d.cols).toBe(4); expect(d.rows).toBe(100);
  });
  it('creates the demo map with unique ids', () => {
    const d = createDemoDoc();
    const ids = d.layers.flatMap((l) => [l.id, ...l.elements.map((e) => e.id)]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(d.layers.flatMap((l) => l.elements).filter((e) => e.type === 'light')).toHaveLength(3);
  });
  it('round-trips through JSON + normalize', () => {
    const d = createDemoDoc();
    expect(normalizeDoc(JSON.parse(JSON.stringify(d)))).toEqual(JSON.parse(JSON.stringify(d)));
  });
  it('repairs hostile or partial input instead of crashing', () => {
    const d = normalizeDoc({ layers: [{ elements: [{ type: 'box', x: 'bad', w: NaN }, { type: 'nope' }, null, { type: 'polygon', points: [{ x: 1, y: 1 }] }] }, 7], cols: 9999, ambientDarkness: 55 });
    expect(d.cols).toBe(100);
    expect(d.ambientDarkness).toBe(1);
    expect(d.layers).toHaveLength(4);
    expect(allElements(d)).toHaveLength(1);
    expect(allElements(d)[0]).toMatchObject({ type: 'box', x: 0, w: 70 });
  });
  it('rejects non-documents', () => {
    expect(() => normalizeDoc(null)).toThrow();
    expect(() => normalizeDoc({})).toThrow(/no layers/);
  });
  it('deduplicates colliding ids', () => {
    const e = { type: 'box', id: 'same', x: 0, y: 0, w: 10, h: 10 };
    const d = normalizeDoc({ layers: [{ id: 'a', elements: [e, e] }] });
    expect(new Set(allElements(d).map((x) => x.id)).size).toBe(2);
  });
  it('opens files saved by the original single-file app (v1) and rejects foreign JSON', () => {
    const v1 = JSON.stringify({ mapTitle: 'The_Sunken_Tavern.dps', cols: 22, rows: 15, gridSize: 70, ambientDarkness: 0.45, ambientColor: '#090d1e', sunlight: { enabled: true, angle: 90 }, layers: [{ id: 'lyr_a', name: 'A', group: 'G', elements: [{ id: 'el_1', type: 'stamp', assetId: 'obj_table', x: 1, y: 2, w: 130, h: 66, height: 3, rotation: 0 }] }] });
    const p = parseProject(v1);
    expect(p.legacy).toBe(true);
    expect(p.doc.title).toBe('The_Sunken_Tavern');
    expect(p.doc.sunlight.enabled).toBe(true);
    expect(allElements(p.doc)[0]).toMatchObject({ type: 'stamp', w: 130 });
    expect(() => parseProject('{"hello":1}')).toThrow(/not a Dungeon Studio/);
    expect(() => parseProject('nope')).toThrow(/not valid JSON/);
    expect(() => parseProject(JSON.stringify({ format: FORMAT_ID, version: 99, doc: {} }))).toThrow(/newer version/);
  });
  it('normalizes elements individually', () => {
    expect(normalizeElement({ type: 'light', x: 1, y: 2, color: 'red', radius: 1e9 })).toMatchObject({ color: '#ff9838', radius: 4000 });
    expect(normalizeElement({ type: 'terrain', points: [{ x: 1, y: 2 }] })).toMatchObject({ points: [{ x: 1, y: 2 }] });
  });
});

describe('history', () => {
  it('undoes and redoes, drops no-op pushes, truncates redo on new edits', () => {
    const d = createDoc();
    const h = new History(); h.reset(d);
    expect(h.push(d)).toBe(false);
    d.title = 'one'; expect(h.push(d)).toBe(true);
    d.title = 'two'; h.push(d);
    expect(h.undo()!.title).toBe('one');
    expect(h.undo()!.title).toBe('Untitled Battlemap');
    expect(h.undo()).toBeNull();
    expect(h.redo()!.title).toBe('one');
    d.title = 'branch'; h.push(d);
    expect(h.canRedo).toBe(false);
  });
  it('caps the number of entries', () => {
    const d = createDoc(); const h = new History(5); h.reset(d);
    for (let i = 0; i < 20; i++) { d.title = `t${i}`; h.push(d); }
    let n = 0; while (h.undo()) n++;
    expect(n).toBe(4);
  });
});

describe('elements', () => {
  it('draws low elements before high ones and keeps insertion order for ties', () => {
    const a = makeBox({ x: 0, y: 0, w: 1, h: 1, assetId: 'a' }), b = makeStamp({ x: 0, y: 0, assetId: 'b', height: 3 }), c = makeStamp({ x: 0, y: 0, assetId: 'c', height: 3 }), w = makeWallBox({ x: 0, y: 0, w: 1, h: 1, assetId: 'w' });
    expect(sortedByHeight([w, c, b, a]).map((e) => (e as { assetId: string }).assetId)).toEqual(['a', 'c', 'b', 'w']);
  });
  it('hit-tests rotated stamps in their own frame', () => {
    const s = makeStamp({ x: 100, y: 100, w: 100, h: 20, rotation: 90, assetId: 'a' });
    expect(hitTest(s, 100, 140)).toBe(true);  // inside once rotated to vertical
    expect(hitTest(s, 140, 100)).toBe(false); // would be inside an unrotated box
  });
  it('hit-tests wall boxes only near their edges', () => {
    const w = makeWallBox({ x: 0, y: 0, w: 200, h: 200, assetId: 'w' });
    expect(hitTest(w, 100, 2)).toBe(true);
    expect(hitTest(w, 100, 100)).toBe(false);
  });
  it('picks the topmost visible, unlocked element', () => {
    const d = createDoc({ baseFill: 'tile_cobble' });
    const room = makeBox({ x: 0, y: 0, w: 200, h: 200, assetId: 't' });
    d.layers[3].elements.push(room);
    expect(pickElement(d, 50, 50)?.el.id).toBe(room.id);
    d.layers[3].locked = true;
    expect(pickElement(d, 50, 50)?.layer.id).toBe(d.layers[4].id);
    d.layers[4].visible = false;
    expect(pickElement(d, 50, 50)).toBeNull();
  });
  it('builds stamp shadow polygons per profile', () => {
    expect(stampPolygon(makeStamp({ x: 0, y: 0, w: 50, h: 50, assetId: 'obj_pillar' }), assets)).toHaveLength(12);
    expect(stampPolygon(makeStamp({ x: 0, y: 0, w: 50, h: 50, assetId: 'obj_tree', shadowShape: 'custom' }), assets)).toHaveLength(3);
    expect(stampPolygon(makeStamp({ x: 0, y: 0, w: 50, h: 50, assetId: 'none' }), assets)).toHaveLength(4);
  });
  it('computes bounds incl. rotation and thickness', () => {
    const b = elementBounds(makeStamp({ x: 100, y: 100, w: 100, h: 20, rotation: 90, assetId: 'a' }), assets);
    expect(b.w).toBeCloseTo(20); expect(b.h).toBeCloseTo(100);
    expect(elementBounds(makeWall({ x1: 0, y1: 0, x2: 100, y2: 0, thickness: 20, assetId: 'w' }), assets)).toMatchObject({ x: -10, w: 120, h: 20 });
  });
  it('collects occluders only from visible, light-blocking, elevated elements', () => {
    const d = createDoc({ baseFill: null });
    d.layers[2].elements.push(
      makeWallBox({ x: 0, y: 0, w: 100, h: 100, assetId: 'w' }),
      makeWall({ x1: 0, y1: 0, x2: 50, y2: 0, assetId: 'w', blocksLight: false }),
      makeStamp({ x: 10, y: 10, assetId: 'obj_pillar', height: 0 }),
      makeBox({ x: 0, y: 0, w: 10, h: 10, assetId: 't', autoWall: true, blocksLight: true, height: 10 }),
      makePolygon({ points: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 5 }], assetId: 't' }),
    );
    d.layers[0].elements.push(makeLight({ x: 5, y: 5 }));
    const { occluders, lights } = collectScene(d, assets);
    expect(occluders).toHaveLength(8);
    expect(lights).toHaveLength(1);
    d.layers[2].visible = false;
    expect(collectScene(d, assets).occluders).toHaveLength(0);
  });
  it('closes wall-box paths and keeps wall segments open', () => {
    expect(occluderPaths(makeWallBox({ x: 0, y: 0, w: 10, h: 10, assetId: 'w' }), assets)[0]).toMatchObject({ closed: true, kind: 'wall' });
    expect(occluderPaths(makeWall({ x1: 0, y1: 0, x2: 10, y2: 0, assetId: 'w' }), assets)[0]).toMatchObject({ closed: false });
  });
});

describe('Universal VTT export', () => {
  it('emits grid-unit walls, objects, portals and lights', () => {
    const d = createDoc({ cols: 10, rows: 10, gridSize: 70, baseFill: null });
    d.layers[2].elements.push(
      makeWallBox({ x: 70, y: 70, w: 140, h: 70, assetId: 'w' }),
      makeStamp({ x: 350, y: 350, w: 56, h: 56, assetId: 'obj_pillar', height: 12 }),
      makeStamp({ x: 210, y: 105, w: 70, h: 20, assetId: 'obj_door', rotation: 90, height: 8 }),
    );
    d.layers[0].elements.push(makeLight({ x: 140, y: 140, radius: 280, color: '#ff9838' }));
    const u = buildUvtt(d, assets, 140, 'AAAA', true);
    expect(u.format).toBe(0.3);
    expect(u.resolution).toEqual({ map_origin: { x: 0, y: 0 }, map_size: { x: 10, y: 10 }, pixels_per_grid: 140 });
    expect(u.line_of_sight).toHaveLength(1);
    expect(u.line_of_sight[0]).toHaveLength(5); // closed loop repeats the first point
    expect(u.line_of_sight[0][0]).toEqual({ x: 1, y: 1 });
    expect(u.objects_line_of_sight).toHaveLength(1);
    expect(u.portals).toHaveLength(1);
    expect(u.portals[0].position).toEqual({ x: 3, y: 1.5 });
    expect(u.portals[0].bounds[0].x).toBeCloseTo(3); // rotated to vertical: spans along y
    expect(Math.abs(u.portals[0].bounds[0].y - u.portals[0].bounds[1].y)).toBeCloseTo(1);
    expect(u.lights[0]).toMatchObject({ position: { x: 2, y: 2 }, range: 4, color: 'ffff9838', shadows: true });
    expect(u.environment.baked_lighting).toBe(true);
    expect(u.environment.ambient_light).toMatch(/^ff[0-9a-f]{6}$/);
    expect(u.image).toBe('AAAA');
  });
  it('ignores hidden layers and elements', () => {
    const d = createDoc({ baseFill: null });
    d.layers[2].elements.push(makeWallBox({ x: 0, y: 0, w: 70, h: 70, assetId: 'w' }), { ...makeWallBox({ x: 0, y: 0, w: 70, h: 70, assetId: 'w' }), hidden: true });
    expect(buildUvtt(d, assets, 70, '', false).line_of_sight).toHaveLength(1);
    d.layers[2].visible = false;
    expect(buildUvtt(d, assets, 70, '', false).line_of_sight).toHaveLength(0);
  });
});
