import { allElements } from '../src/core/elements';
import { describe, expect, it } from 'vitest';
import { applyRecipe, emitterParticles, fxRawCount, markOv, normalizeFxParams, recipeOf, resetFxKey, scaledCount, setFxScale } from '../src/core/fx';
import { FX_PRESETS } from '../src/core/fx-presets';
import { makeEmitter } from '../src/core/elements';
import { createDoc, normalizeDoc } from '../src/core/doc';
import type { EmitterEl, FxRecipe } from '../src/core/types';

const P = (id: string) => FX_PRESETS.find((p) => p.id === id)!.params;
const make = (id: string, extra: Partial<EmitterEl> = {}) => makeEmitter({ x: 0, y: 0, assetId: id, ...P(id), seed: 5, ...extra });

describe('fx v2', () => {
  it('rect areas keep particles inside the rectangle', () => {
    const el = make('fx_dust', { area: 'rect', aw: 200, ah: 60, arot: 0, turbulence: 0, length: 0 });
    for (const p of emitterParticles(el)) { expect(Math.abs(p.x)).toBeLessThanOrEqual(101); expect(Math.abs(p.y)).toBeLessThanOrEqual(31); }
  });
  it('line areas spawn along the line', () => {
    const el = make('fx_dust', { area: 'line', pts: [{ x: 0, y: 0 }, { x: 300, y: 0 }], radius: 0, turbulence: 0, length: 0 });
    for (const p of emitterParticles(el)) { expect(p.x).toBeGreaterThanOrEqual(-1); expect(p.x).toBeLessThanOrEqual(301); expect(Math.abs(p.y)).toBeLessThan(2); }
  });
  it('density scaling thins effects and never below one particle', () => {
    const el = make('fx_fire');
    setFxScale(0.5);
    const half = emitterParticles(el).length;
    setFxScale(1);
    expect(half).toBeLessThan(emitterParticles(el).length);
    expect(half).toBeGreaterThan(0);
    expect(scaledCount(100, 50, 100)).toBeGreaterThan(100);
    expect(fxRawCount(make('fx_campfire'))).toBeGreaterThan(fxRawCount(make('fx_fire')));
  });
  it('asset updates skip the settings an effect overrides', () => {
    const el = make('fx_fire');
    el.size0 = 99; markOv(el, 'size0');
    const next: FxRecipe = { ...recipeOf(make('fx_fire')), size0: 10, count: 7 };
    applyRecipe(el, next, true);
    expect(el.size0).toBe(99);
    expect(el.count).toBe(7);
  });
  it('resetting one setting restores the default and drops the override', () => {
    const el = make('fx_fire');
    const base = recipeOf(el);
    el.size0 = 99; el.count = 3; markOv(el, 'size0', 'count');
    resetFxKey(el, base, 'size0');
    expect(el.size0).toBe(base.size0);
    expect(el.ov).toEqual(['count']);
    applyRecipe(el, base, false);
    expect(el.count).toBe(base.count);
    expect(el.ov).toEqual([]);
  });
  it('layers round-trip through the document', () => {
    const el = make('fx_campfire');
    expect(el.layers?.length).toBeGreaterThan(0);
    const doc = createDoc();
    doc.layers[0].elements.push(el);
    const back = normalizeDoc(JSON.parse(JSON.stringify(doc)));
    const e2 = allElements(back).find((e) => e.type === 'emitter') as EmitterEl;
    expect(e2.layers).toEqual(el.layers);
    expect(emitterParticles(e2)).toEqual(emitterParticles(el));
  });
  it('normalisation clamps junk', () => {
    const n = normalizeFxParams({ count: 1e9, length: -5, gravity: 'x', blend: 'bogus', speed: 99 });
    expect(n.count).toBeLessThan(1e9);
    expect(n.length).toBeGreaterThanOrEqual(0);
    expect(['normal', 'screen', 'lighter', 'multiply', 'overlay']).toContain(n.blend);
    expect(n.speed ?? 1).toBeLessThanOrEqual(6);
  });
});
