import { allElements } from '../src/core/elements';
import { describe, expect, it } from 'vitest';
import { flattenPath } from '../src/core/path';
import { cutPolyline, cutSegment, nearestWall, portalStyleFor, snapAlongWall, wallRuns } from '../src/core/portals';
import { collectScene, makeBox, makePortal, makeWall, makeWallPath } from '../src/core/elements';
import { createDoc, normalizeDoc } from '../src/core/doc';

const door = (x: number, y: number, w = 70) => makePortal({ x, y, w, rotation: 0, thickness: 14, kind: 'door' });

describe('flattenPath', () => {
  it('keeps straight paths as-is and densifies curves', () => {
    const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 100 }];
    expect(flattenPath(pts, false, false)).toHaveLength(3);
    const curve = flattenPath(pts, false, true);
    expect(curve.length).toBeGreaterThan(8);
    expect(curve[0]).toEqual({ x: 0, y: 0 });
    expect(curve[curve.length - 1]).toEqual({ x: 200, y: 100 });
  });
  it('wraps closed splines', () => {
    const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
    const c = flattenPath(sq, true, true);
    expect(c.length).toBeGreaterThan(16);
  });
});

describe('portal cuts', () => {
  it('splits a wall around an opening', () => {
    const parts = cutSegment({ x: 0, y: 0 }, { x: 300, y: 0 }, [door(150, 0)]);
    expect(parts).toHaveLength(2);
    expect(parts[0].b.x).toBeCloseTo(115);
    expect(parts[1].a.x).toBeCloseTo(185);
  });
  it('leaves walls alone when the opening is elsewhere', () => {
    expect(cutSegment({ x: 0, y: 0 }, { x: 300, y: 0 }, [door(150, 80)])).toHaveLength(1);
  });
  it('removes a wall that fits entirely inside the opening', () => {
    expect(cutSegment({ x: 140, y: 0 }, { x: 160, y: 0 }, [door(150, 0)])).toHaveLength(0);
  });
  it('handles rotated openings', () => {
    const p = makePortal({ x: 0, y: 150, w: 70, rotation: 90, thickness: 14 });
    const parts = cutSegment({ x: 0, y: 0 }, { x: 0, y: 300 }, [p]);
    expect(parts).toHaveLength(2);
    expect(parts[0].b.y).toBeCloseTo(115);
  });
  it('cuts closed polylines into runs', () => {
    const sq = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 0, y: 300 }];
    const runs = cutPolyline(sq, true, [door(150, 0)]);
    expect(runs).toHaveLength(1); // the loop opens up into one continuous run
    expect(runs[0][0].x).toBeCloseTo(185);
  });
});

describe('light occluders', () => {
  const docWith = (...els: ReturnType<typeof makePortal | typeof makeWall>[]) => {
    const d = createDoc();
    d.layers[0].elements.push(...els);
    return d;
  };
  it('closed doors block light, open doors and windows do not, openings cut the wall', () => {
    const wall = makeWall({ x1: 0, y1: 0, x2: 300, y2: 0, assetId: 'w' });
    const closed = collectScene(docWith(wall, door(150, 0)), { get: () => undefined });
    expect(closed.occluders.length).toBe(3); // two wall halves + the door leaf
    const open = collectScene(docWith(wall, makePortal({ x: 150, y: 0, w: 70, kind: 'door', open: true })), { get: () => undefined });
    expect(open.occluders.length).toBe(2);
    const win = collectScene(docWith(wall, makePortal({ x: 150, y: 0, w: 70, kind: 'window' })), { get: () => undefined });
    expect(win.occluders.length).toBe(2);
  });
});

describe('finding walls', () => {
  it('locates the nearest wall and snaps along axis-aligned walls', () => {
    const d = createDoc();
    d.layers[0].elements.push(makeWall({ x1: 0, y1: 100, x2: 400, y2: 100, assetId: 'w', thickness: 16 }), makeBox({ x: 500, y: 500, w: 100, h: 100, assetId: 't', autoWall: true, wallThickness: 20 }));
    const runs = wallRuns(d);
    expect(runs).toHaveLength(2);
    const hit = nearestWall(runs, { x: 133, y: 108 }, 30)!;
    expect(hit.y).toBeCloseTo(100);
    expect(hit.thickness).toBe(16);
    expect(snapAlongWall(hit, 70).x).toBe(140);
    expect(nearestWall(runs, { x: 133, y: 300 }, 30)).toBeNull();
    const boxHit = nearestWall(runs, { x: 600, y: 560 }, 30)!;
    expect(boxHit.rotation).toBeCloseTo(90);
  });
});

describe('persistence', () => {
  it('round-trips wall paths and portals', () => {
    const d = createDoc();
    d.layers[0].elements.push(makeWallPath({ points: [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 70 }], assetId: 'w', smooth: true }), makePortal({ x: 10, y: 10, kind: 'gate', open: true }));
    const back = normalizeDoc(JSON.parse(JSON.stringify(d)));
    const path = allElements(back).find((e) => e.type === 'wallpath')!, portal = allElements(back).find((e) => e.type === 'portal')!;
    expect(path.type === 'wallpath' && path.smooth && path.points.length).toBe(3);
    expect(portal.type === 'portal' && portal.kind === 'gate' && portal.open).toBe(true);
  });
  it('drops degenerate paths and unknown portal kinds fall back to door', () => {
    const d = normalizeDoc({ layers: [{ elements: [{ type: 'wallpath', points: [{ x: 0, y: 0 }] }, { type: 'portal', kind: 'banana', x: 1, y: 2 }] }] });
    expect(allElements(d)).toHaveLength(1);
    const p0 = allElements(d)[0];
    expect(p0.type === 'portal' && p0.kind).toBe('door');
  });
});

describe('portal styles', () => {
  it('only keeps styles a kind offers', () => {
    expect(portalStyleFor('door', 'banded')).toBe('banded');
    expect(portalStyleFor('window', 'banded')).toBe('glass');
    expect(portalStyleFor('gate', 'stone')).toBe('iron');
  });
  it('defaults and persists style', () => {
    const d = createDoc();
    d.layers[0].elements.push(makePortal({ x: 0, y: 0, kind: 'window', style: 'barred' }), makePortal({ x: 0, y: 0, kind: 'door' }));
    const back = normalizeDoc(JSON.parse(JSON.stringify(d)));
    const [a, b] = allElements(back).filter((e) => e.type === 'portal');
    expect(a.type === 'portal' && a.style).toBe('barred');
    expect(b.type === 'portal' && b.style).toBe('wood');
    const old = normalizeDoc({ layers: [{ elements: [{ type: 'portal', kind: 'gate', x: 0, y: 0 }] }] });
    const op = allElements(old)[0];
    expect(op.type === 'portal' && op.style).toBe('iron');
  });
});
