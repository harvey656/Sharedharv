import { describe, expect, it } from 'vitest';
import { materialOf, floorLevel, isFloor, isWall } from '../src/core/material';
import { occluderPaths } from '../src/core/elements';

const assets: any = { get: (id: string) => (id === 'g' ? { id: 'g', material: { opacity: 60, level: 'above', glow: 20 } } : undefined) };

describe('material', () => {
  it('merges asset defaults with overrides', () => {
    const el: any = { type: 'box', assetId: 'g', mat: { glow: 80 } };
    expect(materialOf(el, assets)).toEqual({ opacity: 60, level: 'above', glow: 80 });
    expect(floorLevel(el, assets)).toBe('above');
  });
  it('defaults to layer', () => {
    expect(floorLevel({ type: 'box' } as any, assets)).toBe('layer');
    expect(isFloor({ type: 'polygon' } as any)).toBe(true);
    expect(isWall({ type: 'wall' } as any)).toBe(true);
  });
  it('passLight removes occluders', () => {
    const w: any = { type: 'wall', id: 'w', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], mat: { passLight: true } };
    expect(occluderPaths(w, assets)).toEqual([]);
  });
});
