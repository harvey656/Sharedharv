import { describe, expect, it } from 'vitest';
import { diskSample, polygonArea, visibilityPolygon } from '../src/core/visibility';

const wall = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 });

describe('visibilityPolygon', () => {
  it('sees a full box when nothing is in the way', () => {
    const poly = visibilityPolygon(0, 0, [], 100);
    expect(Math.abs(polygonArea(poly))).toBeCloseTo((2 * 115) ** 2, -1);
  });

  it('is limited by enclosing walls', () => {
    const room = [wall(-50, -50, 50, -50), wall(50, -50, 50, 50), wall(50, 50, -50, 50), wall(-50, 50, -50, -50)];
    const poly = visibilityPolygon(0, 0, room, 300);
    expect(Math.abs(polygonArea(poly))).toBeCloseTo(100 * 100, -1);
  });

  it('casts a shadow behind a pillar', () => {
    const pillar = [wall(40, -10, 40, 10)];
    const poly = visibilityPolygon(0, 0, pillar, 200);
    const free = Math.abs(polygonArea(visibilityPolygon(0, 0, [], 200)));
    expect(Math.abs(polygonArea(poly))).toBeLessThan(free * 0.97);
    // a point right behind the pillar is not visible: the polygon edge there is at the pillar
    const hit = poly.filter((p) => Math.abs(p.x - 40) < 0.5 && Math.abs(p.y) < 11);
    expect(hit.length).toBeGreaterThan(0);
  });

  it('is fast enough for dense scenes', () => {
    const segs = Array.from({ length: 120 }, (_, i) => wall(Math.cos(i) * 200, Math.sin(i * 1.7) * 200, Math.cos(i) * 200 + 30, Math.sin(i * 1.7) * 200 + 10));
    const t = performance.now();
    for (let i = 0; i < 20; i++) visibilityPolygon(0, 0, segs, 300);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe('diskSample', () => {
  it('stays inside the disk and spreads out', () => {
    const pts = Array.from({ length: 32 }, (_, i) => diskSample(i, 32, 10));
    expect(pts.every((p) => Math.hypot(p.x, p.y) <= 10)).toBe(true);
    const cx = pts.reduce((s, p) => s + p.x, 0) / 32, cy = pts.reduce((s, p) => s + p.y, 0) / 32;
    expect(Math.hypot(cx, cy)).toBeLessThan(1.5);
    expect(diskSample(0, 1, 10)).toEqual({ x: 0, y: 0 });
  });
});
