import { describe, expect, it } from 'vitest';
import { clipRay, hexToRgb, nearestEdge, normalizeAngle, pointInPolygon, pointToSegmentDist, rectFromPoints, rotatePoint, unionRect } from '../src/core/geometry';
import { constrainAngle, getHandles, hitHandle, resizeRect } from '../src/tools/handles';
import { makeBox, makeStamp } from '../src/core/elements';

describe('geometry', () => {
  it('measures point to segment distance incl. endpoints', () => {
    expect(pointToSegmentDist(5, 5, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(pointToSegmentDist(-3, 4, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(pointToSegmentDist(1, 1, 2, 2, 2, 2)).toBeCloseTo(Math.SQRT2);
  });
  it('tests point in polygon', () => {
    const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    expect(pointInPolygon(5, 5, sq)).toBe(true);
    expect(pointInPolygon(15, 5, sq)).toBe(false);
  });
  it('rotates points', () => {
    const p = rotatePoint({ x: 1, y: 0 }, Math.PI / 2);
    expect(p.x).toBeCloseTo(0); expect(p.y).toBeCloseTo(1);
  });
  it('normalizes angles', () => {
    expect(normalizeAngle(-90)).toBe(270);
    expect(normalizeAngle(725)).toBe(5);
  });
  it('unions rects', () => {
    expect(unionRect(null, rectFromPoints({ x: 5, y: 5 }, { x: 1, y: 2 }))).toEqual({ x: 1, y: 2, w: 4, h: 3 });
    expect(unionRect({ x: 0, y: 0, w: 2, h: 2 }, { x: 5, y: 5, w: 1, h: 1 })).toEqual({ x: 0, y: 0, w: 6, h: 6 });
  });
  it('clips a ray against walls and honours the ignored owner', () => {
    const wall = { x1: 5, y1: -5, x2: 5, y2: 5, owner: 'w' };
    expect(clipRay(0, 0, 10, 0, [wall]).x).toBeCloseTo(5);
    expect(clipRay(0, 0, 10, 0, [wall], 'w').x).toBeCloseTo(10);
  });
  it('finds the nearest polygon edge', () => {
    const tri = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
    expect(nearestEdge({ x: 5, y: -1 }, tri).index).toBe(0);
  });
  it('parses hex colours incl. shorthand', () => {
    expect(hexToRgb('#ff8000')).toEqual({ r: 255, g: 128, b: 0 });
    expect(hexToRgb('#fff')).toEqual({ r: 255, g: 255, b: 255 });
  });
});

describe('transform handles', () => {
  it('resizes an axis-aligned rect from the south-east corner, keeping the north-west fixed', () => {
    const r = resizeRect({ cx: 50, cy: 50, w: 100, h: 100, rot: 0 }, 'se', { x: 200, y: 150 });
    expect(r.cx - r.w / 2).toBeCloseTo(0);
    expect(r.cy - r.h / 2).toBeCloseTo(0);
    expect(r.w).toBeCloseTo(200); expect(r.h).toBeCloseTo(150);
  });
  it('resizes along a single axis from an edge handle', () => {
    const r = resizeRect({ cx: 50, cy: 50, w: 100, h: 100, rot: 0 }, 'e', { x: 300, y: 999 });
    expect(r.h).toBe(100); expect(r.w).toBeCloseTo(300);
    expect(r.cx - r.w / 2).toBeCloseTo(0);
  });
  it('keeps aspect ratio when proportional', () => {
    const r = resizeRect({ cx: 50, cy: 25, w: 100, h: 50, rot: 0 }, 'se', { x: 200, y: 60 }, { proportional: true });
    expect(r.w / r.h).toBeCloseTo(2);
  });
  it('resizes correctly in a rotated frame (anchor stays put in world space)', () => {
    const start = { cx: 100, cy: 100, w: 40, h: 20, rot: 90 };
    const anchorBefore = rotatePoint({ x: -20, y: -10 }, Math.PI / 2); // nw corner offset
    const before = { x: 100 + anchorBefore.x, y: 100 + anchorBefore.y };
    const r = resizeRect(start, 'se', { x: 100 + 30, y: 100 + 40 });
    const a = rotatePoint({ x: -r.w / 2, y: -r.h / 2 }, Math.PI / 2);
    expect(r.cx + a.x).toBeCloseTo(before.x);
    expect(r.cy + a.y).toBeCloseTo(before.y);
  });
  it('enforces a minimum size', () => {
    expect(resizeRect({ cx: 50, cy: 50, w: 100, h: 100, rot: 0 }, 'se', { x: -500, y: -500 }).w).toBe(10);
  });
  it('offers 8 handles for boxes, plus rotate for stamps, and hit-tests them', () => {
    expect(getHandles(makeBox({ x: 0, y: 0, w: 100, h: 100, assetId: 't' }), 1)).toHaveLength(8);
    const s = makeStamp({ x: 0, y: 0, w: 40, h: 40, assetId: 'a' });
    const hs = getHandles(s, 1);
    expect(hs).toHaveLength(9);
    const rot = hs.find((h) => h.kind === 'rotate')!;
    expect(hitHandle(hs, rot.x + 2, rot.y, 1)?.kind).toBe('rotate');
    expect(hitHandle(hs, 500, 500, 1)).toBeNull();
  });
  it('constrains angles to 45 degree steps', () => {
    const p = constrainAngle({ x: 0, y: 0 }, { x: 100, y: 10 });
    expect(p.y).toBeCloseTo(0); expect(p.x).toBeCloseTo(Math.hypot(100, 10));
  });
});
