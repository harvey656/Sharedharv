import { allElements } from '../src/core/elements';
import { describe, expect, it } from 'vitest';
import { emitterParticles, fxParamsOf } from '../src/core/fx';
import { FX_PRESETS } from '../src/core/fx-presets';
import { makeEmitter, hitTest, collectScene, elementBounds } from '../src/core/elements';
import { flicker } from '../src/core/anim';
import { createDoc, normalizeDoc } from '../src/core/doc';
import type { EmitterEl } from '../src/core/types';

const fire = FX_PRESETS[0].params;

describe('effects', () => {
  it('particle plumes are deterministic per seed', () => {
    const a = makeEmitter({ x: 0, y: 0, assetId: 'fx_fire', ...fire, seed: 7 });
    const b = makeEmitter({ x: 0, y: 0, assetId: 'fx_fire', ...fire, seed: 7 });
    const c = makeEmitter({ x: 0, y: 0, assetId: 'fx_fire', ...fire, seed: 8 });
    expect(emitterParticles(a)).toEqual(emitterParticles(b));
    expect(emitterParticles(a)).not.toEqual(emitterParticles(c));
    expect(emitterParticles(a)).toHaveLength(fire.count);
  });

  it('drifts in the chosen direction', () => {
    const up = makeEmitter({ x: 0, y: 0, assetId: 's', ...fire, angle: -90, seed: 1, turbulence: 0 });
    const ps = emitterParticles(up);
    const oldest = ps[0], youngest = ps[ps.length - 1];
    expect(oldest.y).toBeLessThan(youngest.y); // older particles are further up the map
  });

  it('dust with no drift stays inside its area', () => {
    const d = FX_PRESETS.find((p) => p.id === 'fx_dust')!.params;
    const el = makeEmitter({ x: 100, y: 100, assetId: 's', ...d, turbulence: 0, seed: 3 });
    for (const p of emitterParticles(el)) expect(Math.hypot(p.x - 100, p.y - 100)).toBeLessThanOrEqual(d.radius + 0.01);
  });

  it('survives normalisation, is hit-testable and contributes a light when it has one', () => {
    const d = createDoc();
    const el = makeEmitter({ x: 50, y: 60, assetId: 'fx_fire', ...fire, seed: 5 });
    d.layers[0].elements.push(el);
    const back = normalizeDoc(JSON.parse(JSON.stringify(d)));
    const e2 = allElements(back).find((e) => e.type === 'emitter') as EmitterEl;
    expect(e2.seed).toBe(5);
    expect(e2.count).toBe(fire.count);
    expect(hitTest(e2, 52, 62)).toBe(true);
    expect(elementBounds(e2, { get: () => undefined }).w).toBeGreaterThan(20);
    const { lights } = collectScene(back, { get: () => undefined });
    expect(lights.some((l) => l.radius === fire.lightRadius)).toBe(true);
  });

  it('extracts just the recipe from an emitter', () => {
    const el = makeEmitter({ x: 5, y: 5, assetId: 'fx_fire', ...fire, count: 12, seed: 9 });
    const p = fxParamsOf(el) as unknown as Record<string, unknown>;
    expect(p.count).toBe(12);
    expect('seed' in p || 'x' in p || 'id' in p).toBe(false);
  });

  it('animation loops exactly: cycle 1 equals cycle 0 for every effect and flicker', () => {
    for (const pr of FX_PRESETS) {
      const el = makeEmitter({ x: 10, y: 20, assetId: pr.id, ...pr.params, seed: 99 });
      const a = emitterParticles(el, 0), b = emitterParticles(el, 1);
      expect(b).toHaveLength(a.length);
      a.forEach((p, i) => { for (const k of ['x', 'y', 'size', 'alpha', 'rot'] as const) expect(b[i][k]).toBeCloseTo(p[k], 6); });
    }
    for (const ph of [0, 0.2, 0.77]) expect(flicker(1, ph, 0.3)).toBeCloseTo(flicker(0, ph, 0.3), 9);
  });

  it('animated particles are invisible where they wrap around', () => {
    const el = makeEmitter({ x: 0, y: 0, assetId: 'x', ...FX_PRESETS[3].params, seed: 4 });
    for (let k = 0; k < 40; k++) for (const p of emitterParticles(el, k / 40)) if (p.t > 0.995 || p.t < 0.0007) expect(p.alpha).toBeLessThan(0.05);
  });

  it('frames differ over the loop (it actually moves)', () => {
    const el = makeEmitter({ x: 0, y: 0, assetId: 'x', ...fire, seed: 4 });
    expect(emitterParticles(el, 0)).not.toEqual(emitterParticles(el, 0.5));
  });
});
