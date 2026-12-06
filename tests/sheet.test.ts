import { describe, expect, it } from 'vitest';
import { autoBackground, detectRects, filled, foregroundMask, gridRects, keyOut, splitRect, trimRect, unionRect, type Pixels } from '../src/core/sheet';

function sheet(w: number, h: number, boxes: [number, number, number, number][], bg: [number, number, number, number] = [0, 0, 0, 0]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(bg, i * 4);
  for (const [x, y, bw, bh] of boxes) for (let j = y; j < y + bh; j++) for (let i = x; i < x + bw; i++) data.set([200, 50, 50, 255], (j * w + i) * 4);
  return { w, h, data };
}
const alpha = { mode: 'alpha', threshold: 8 } as const;

describe('sheet detection', () => {
  it('finds irregular sprites in reading order and ignores empty space', () => {
    const px = sheet(100, 60, [[60, 4, 20, 20], [5, 5, 30, 12], [10, 40, 8, 8]]);
    const r = detectRects(foregroundMask(px, alpha), 100, 60, { gap: 0, minSize: 2 });
    expect(r).toEqual([{ x: 5, y: 5, w: 30, h: 12 }, { x: 60, y: 4, w: 20, h: 20 }, { x: 10, y: 40, w: 8, h: 8 }]);
  });
  it('merges pieces closer than the gap, and filters specks', () => {
    const px = sheet(60, 30, [[2, 2, 10, 10], [16, 2, 10, 10], [50, 25, 1, 1]]);
    const m = foregroundMask(px, alpha);
    expect(detectRects(m, 60, 30, { gap: 0, minSize: 3 })).toHaveLength(2);
    expect(detectRects(m, 60, 30, { gap: 6, minSize: 3 })).toEqual([{ x: 2, y: 2, w: 24, h: 10 }]);
  });
  it('keys out a flat background colour', () => {
    const px = sheet(40, 20, [[2, 2, 10, 10], [20, 4, 12, 12]], [255, 0, 255, 255]);
    expect(autoBackground(px)).toEqual([255, 0, 255]);
    const m = foregroundMask(px, { mode: 'key', color: [255, 0, 255], tol: 10 });
    expect(detectRects(m, 40, 20, { gap: 0, minSize: 2 })).toHaveLength(2);
    expect(keyOut(px, [255, 0, 255], 10).data[3]).toBe(0);
  });
  it('grid by count and by cell size, with spacing and offset', () => {
    const base = { cols: 4, rows: 2, cw: 0, ch: 0, offX: 0, offY: 0, spX: 0, spY: 0 };
    expect(gridRects(100, 50, { ...base, by: 'count' })).toHaveLength(8);
    const g = gridRects(70, 30, { ...base, by: 'size', cw: 16, ch: 16, offX: 2, offY: 2, spX: 2, spY: 2 });
    expect(g).toHaveLength(3);
    expect(g[1]).toEqual({ x: 20, y: 2, w: 16, h: 16 });
  });
  it('counts, trims, unions and splits', () => {
    const px = sheet(30, 30, [[10, 10, 5, 5]]);
    const m = foregroundMask(px, alpha);
    expect(filled(m, 30, { x: 0, y: 0, w: 30, h: 30 })).toBe(25);
    expect(filled(m, 30, { x: 0, y: 0, w: 8, h: 8 })).toBe(0);
    expect(trimRect(m, 30, { x: 0, y: 0, w: 30, h: 30 }, 2, { w: 30, h: 30 })).toEqual({ x: 8, y: 8, w: 9, h: 9 });
    expect(trimRect(m, 30, { x: 0, y: 0, w: 5, h: 5 })).toBeNull();
    expect(unionRect([{ x: 0, y: 0, w: 5, h: 5 }, { x: 10, y: 3, w: 5, h: 5 }])).toEqual({ x: 0, y: 0, w: 15, h: 8 });
    expect(splitRect({ x: 0, y: 0, w: 10, h: 4 }, 2, 2)).toHaveLength(4);
  });
});
