import type { LightingQuality } from './types';

export type Profile = 'auto' | 'low' | 'balanced' | 'high';
export interface Caps {
  /** Decoded art kept in memory, in pixels. */
  imagePixels: number;
  /** Highest lighting quality used in the live view (exports can still go higher). */
  lighting: LightingQuality;
  importWorkers: number;
  exportSide: number; exportArea: number; animPixels: number;
  /** Particles drawn across a whole map before auto-scale starts thinning effects. */
  fxParticles: number;
}

const TABLE: Record<Exclude<Profile, 'auto'>, Caps> = {
  low: { imagePixels: 16_000_000, lighting: 'low', importWorkers: 2, exportSide: 6000, exportArea: 24_000_000, animPixels: 24_000_000, fxParticles: 4000 },
  balanced: { imagePixels: 32_000_000, lighting: 'medium', importWorkers: 4, exportSide: 10000, exportArea: 60_000_000, animPixels: 50_000_000, fxParticles: 12000 },
  high: { imagePixels: 48_000_000, lighting: 'ultra', importWorkers: 6, exportSide: 16384, exportArea: 200_000_000, animPixels: 90_000_000, fxParticles: 40000 },
};
const ORDER: LightingQuality[] = ['low', 'medium', 'high', 'ultra'];
const KEY = 'dsp.perf';

class Perf {
  profile: Profile = 'auto';
  private fns = new Set<() => void>();
  constructor() { try { const p = localStorage.getItem(KEY); if (p === 'low' || p === 'balanced' || p === 'high' || p === 'auto') this.profile = p; } catch { /* default */ } }
  subscribe(fn: () => void) { this.fns.add(fn); return () => { this.fns.delete(fn); }; }
  set(p: Profile) { this.profile = p; try { localStorage.setItem(KEY, p); } catch { /* ignore */ } this.fns.forEach((f) => f()); }
  /** What "auto" resolves to on this device. */
  detect(): Exclude<Profile, 'auto'> {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const mem = nav.deviceMemory ?? 8, cores = navigator.hardwareConcurrency || 4;
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    if (coarse) return mem <= 4 || cores <= 6 ? 'low' : 'balanced';
    return mem <= 4 ? 'balanced' : 'high';
  }
  get resolved(): Exclude<Profile, 'auto'> { return this.profile === 'auto' ? this.detect() : this.profile; }
  get caps(): Caps { return TABLE[this.resolved]; }
  /** Live-view lighting quality, never above the profile's cap. */
  lighting(q: LightingQuality): LightingQuality { return ORDER[Math.min(ORDER.indexOf(q), ORDER.indexOf(this.caps.lighting))]; }
}
export const perf = new Perf();
