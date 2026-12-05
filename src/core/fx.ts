import type { EmitterEl, FxParams } from './types';
import { mulberry32 } from '../assets/rng';

const P = (o: Partial<FxParams> & Pick<FxParams, 'count' | 'radius' | 'length' | 'size0' | 'size1' | 'alpha'>): FxParams => ({
  angle: -90, fade: 1, colorA: '#ffffff', colorB: '#ffffff', tint: true, blend: 'normal', emissive: false, orient: false,
  turbulence: 0.5, lightRadius: 0, lightColor: '#ff9838', ...o,
});

export type SpriteShape = 'flame' | 'smoke' | 'soft' | 'spark' | 'mote' | 'ring';

/** Built-in particle effects. `shape` picks the generated sprite. */
export const FX_PRESETS: { id: string; name: string; shape: SpriteShape; params: FxParams }[] = [
  { id: 'fx_fire', name: 'Fire', shape: 'flame', params: P({ count: 48, radius: 14, length: 70, size0: 30, size1: 10, alpha: 1, fade: 0.9, colorA: '#ffd45a', colorB: '#e0420f', blend: 'screen', emissive: true, orient: true, turbulence: 0.55, lightRadius: 220, lightColor: '#ff9838' }) },
  { id: 'fx_torch', name: 'Torch Flame', shape: 'flame', params: P({ count: 20, radius: 5, length: 32, size0: 15, size1: 5, alpha: 1, fade: 0.9, colorA: '#ffd45a', colorB: '#e0420f', blend: 'screen', emissive: true, orient: true, turbulence: 0.4, lightRadius: 170, lightColor: '#ff9838' }) },
  { id: 'fx_embers', name: 'Embers', shape: 'spark', params: P({ count: 30, radius: 42, length: 100, size0: 6, size1: 2, alpha: 0.95, fade: 0.6, colorA: '#ffd27a', colorB: '#ff4d12', blend: 'screen', emissive: true, turbulence: 0.9 }) },
  { id: 'fx_smoke', name: 'Smoke', shape: 'smoke', params: P({ count: 26, radius: 14, length: 130, size0: 30, size1: 78, alpha: 0.5, fade: 1.2, colorA: '#7a7a80', colorB: '#38383d', turbulence: 0.85 }) },
  { id: 'fx_steam', name: 'Steam', shape: 'smoke', params: P({ count: 20, radius: 12, length: 90, size0: 20, size1: 60, alpha: 0.42, fade: 1.3, colorA: '#f1f5f9', colorB: '#cbd5e1', turbulence: 0.7 }) },
  { id: 'fx_dust', name: 'Dust Motes', shape: 'mote', params: P({ count: 90, radius: 90, length: 0, size0: 5, size1: 5, alpha: 0.55, fade: 0.2, colorA: '#e7d9b8', colorB: '#cdbb94', turbulence: 1 }) },
  { id: 'fx_mist', name: 'Mist', shape: 'smoke', params: P({ count: 18, radius: 120, length: 0, size0: 110, size1: 110, alpha: 0.2, fade: 0, colorA: '#d5deec', colorB: '#c3cfe2', turbulence: 1 }) },
  { id: 'fx_magic', name: 'Magic Motes', shape: 'ring', params: P({ count: 40, radius: 46, length: 70, size0: 9, size1: 3, alpha: 0.9, fade: 0.7, colorA: '#9ad0ff', colorB: '#c084fc', blend: 'screen', emissive: true, turbulence: 0.9, lightRadius: 150, lightColor: '#8b5cf6' }) },
  { id: 'fx_gas', name: 'Poison Gas', shape: 'smoke', params: P({ count: 24, radius: 60, length: 0, size0: 70, size1: 70, alpha: 0.26, fade: 0, colorA: '#8fd14f', colorB: '#4d8f2a', turbulence: 1 }) },
];

/** Parameters for importing a plain image as a particle sprite. */
export const CUSTOM_FX: FxParams = P({ count: 30, radius: 30, length: 60, size0: 24, size1: 24, alpha: 0.8, fade: 0.5, tint: false, turbulence: 0.6 });

export interface Particle { x: number; y: number; size: number; rot: number; alpha: number; t: number }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Deterministic snapshot of the plume: same seed, same picture, on screen and in exports. */
export function emitterParticles(el: EmitterEl, cycle?: number): Particle[] {
  const rnd = mulberry32(el.seed | 0);
  const a = (el.angle * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a);
  const out: Particle[] = [];
  const n = Math.max(0, Math.min(2000, Math.round(el.count)));
  for (let i = 0; i < n; i++) {
    const u0 = rnd();
    // Animated frames advance every particle's age by `cycle` (0..1) of its life, wrapping; the age mapping
    // is periodic, so cycle 1 is exactly cycle 0 and a loop of whole cycles has no seam.
    const u = cycle === undefined ? u0 : (u0 + cycle) % 1;
    const t = el.length > 0 ? Math.pow(u, 1.35) : u;
    const ang = rnd() * Math.PI * 2, rr = el.radius * Math.sqrt(rnd()) * (1 - 0.55 * (el.length > 0 ? t : 0));
    const lat = (rnd() - 0.5) * 2 * el.turbulence * (el.radius + el.length * t * 0.32);
    const along = el.length * Math.pow(t, 0.85);
    let x = el.x + Math.cos(ang) * rr + dx * along - dy * lat;
    let y = el.y + Math.sin(ang) * rr + dy * along + dx * lat;
    if (cycle !== undefined && el.length <= 0) { // stationary clouds and motes drift in small closed loops
      const w = Math.min(el.radius * 0.18, el.size0 * 0.6) + 2, th = (u0 + cycle) * Math.PI * 2;
      x += Math.cos(th) * w; y += Math.sin(th) * w;
    }
    const size = lerp(el.size0, el.size1, t) * (0.7 + 0.6 * rnd());
    const env = cycle === undefined ? 1 : Math.min(1, u / 0.1, (1 - u) / 0.1); // fade in and out so wrap-around is invisible
    const alpha = el.alpha * Math.pow(1 - t, el.fade) * (0.6 + 0.4 * rnd()) * env;
    const rot = el.orient ? a + Math.PI / 2 + (rnd() - 0.5) * 0.9 : rnd() * Math.PI * 2;
    out.push({ x, y, size, rot, alpha, t });
  }
  return out.sort((p, q) => q.t - p.t); // older first so fresh particles sit on top
}

const KEYS: (keyof FxParams)[] = ['count', 'radius', 'length', 'angle', 'size0', 'size1', 'alpha', 'fade', 'colorA', 'colorB', 'tint', 'blend', 'emissive', 'orient', 'turbulence', 'lightRadius', 'lightColor'];
/** The recipe part of an emitter (everything except position, seed and element bookkeeping). */
export function fxParamsOf(el: FxParams): FxParams {
  const out = {} as Record<string, unknown>;
  for (const k of KEYS) out[k] = el[k];
  return out as unknown as FxParams;
}

export const fxExtent = (el: EmitterEl): number => el.radius + el.length + el.size1 + el.size0;
