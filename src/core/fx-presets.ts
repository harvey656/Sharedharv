import type { FxRecipe } from './types';

export type SpriteShape = 'flame' | 'smoke' | 'soft' | 'spark' | 'mote' | 'ring' | 'drop' | 'flake' | 'leaf' | 'star' | 'rune' | 'bolt' | 'bubble' | 'splat' | 'ripple' | 'beam';

type Part = Partial<FxRecipe> & Pick<FxRecipe, 'count' | 'radius' | 'length' | 'size0' | 'size1' | 'alpha'>;
const P = (o: Part): FxRecipe => ({
  angle: -90, fade: 1, colorA: '#ffffff', colorB: '#ffffff', tint: true, blend: 'normal', emissive: false, orient: false,
  turbulence: 0.5, lightRadius: 0, lightColor: '#ff9838', ...o,
});

export interface FxPreset { id: string; name: string; shape: SpriteShape; folder: string; params: FxRecipe }

/** Built-in particle effects. `shape` picks the generated sprite. */
export const FX_PRESETS: FxPreset[] = [
  // ---- fire & smoke
  { id: 'fx_fire', name: 'Fire', shape: 'flame', folder: 'Fire & Smoke', params: P({ count: 48, radius: 14, length: 70, size0: 30, size1: 10, alpha: 1, fade: 0.9, colorA: '#ffd45a', colorB: '#e0420f', blend: 'screen', emissive: true, orient: true, turbulence: 0.55, lightRadius: 220, lightColor: '#ff9838', sway: 6, flicker: 0.3 }) },
  { id: 'fx_torch', name: 'Torch Flame', shape: 'flame', folder: 'Fire & Smoke', params: P({ count: 20, radius: 5, length: 32, size0: 15, size1: 5, alpha: 1, fade: 0.9, colorA: '#ffd45a', colorB: '#e0420f', blend: 'screen', emissive: true, orient: true, turbulence: 0.4, lightRadius: 170, lightColor: '#ff9838', sway: 5, flicker: 0.3 }) },
  { id: 'fx_embers', name: 'Embers', shape: 'spark', folder: 'Fire & Smoke', params: P({ count: 30, radius: 42, length: 100, size0: 6, size1: 2, alpha: 0.95, fade: 0.6, colorA: '#ffd27a', colorB: '#ff4d12', blend: 'screen', emissive: true, turbulence: 0.9, wind: 14, flicker: 0.5 }) },
  { id: 'fx_smoke', name: 'Smoke', shape: 'smoke', folder: 'Fire & Smoke', params: P({ count: 26, radius: 14, length: 130, size0: 30, size1: 78, alpha: 0.5, fade: 1.2, colorA: '#7a7a80', colorB: '#38383d', turbulence: 0.85, wind: 20 }) },
  { id: 'fx_steam', name: 'Steam', shape: 'smoke', folder: 'Fire & Smoke', params: P({ count: 20, radius: 12, length: 90, size0: 20, size1: 60, alpha: 0.42, fade: 1.3, colorA: '#f1f5f9', colorB: '#cbd5e1', turbulence: 0.7 }) },
  { id: 'fx_explosion', name: 'Explosion', shape: 'flame', folder: 'Fire & Smoke', params: P({ count: 70, radius: 10, length: 130, size0: 40, size1: 14, alpha: 1, fade: 1, colorA: '#fff1a8', colorM: '#ff8a1f', colorB: '#6b1d0b', blend: 'screen', emissive: true, orient: true, turbulence: 0.3, burst: true, phase: 0.45, spread: 360, speedVar: 0.5, lightRadius: 320, lightColor: '#ff7a1f', speed: 1 }) },
  { id: 'fx_campfire', name: 'Campfire', shape: 'flame', folder: 'Fire & Smoke', params: P({
    count: 34, radius: 20, length: 56, size0: 26, size1: 8, alpha: 1, fade: 0.9, colorA: '#ffd45a', colorB: '#e0420f', blend: 'screen', emissive: true, orient: true, turbulence: 0.5, lightRadius: 260, lightColor: '#ff9838', sway: 6, flicker: 0.3,
    layers: [
      { assetId: 'fx_embers', count: 18, radius: 24, length: 110, size0: 5, size1: 2, alpha: 0.95, angle: -90, fade: 0.6, colorA: '#ffd27a', colorB: '#ff4d12', tint: true, blend: 'screen', emissive: true, orient: false, turbulence: 0.9, lightRadius: 0, lightColor: '#ff9838', wind: 16, flicker: 0.5 },
      { assetId: 'fx_smoke', count: 12, radius: 14, length: 150, size0: 26, size1: 70, alpha: 0.3, angle: -90, fade: 1.2, colorA: '#6b6b72', colorB: '#2f2f34', tint: true, blend: 'normal', emissive: false, orient: false, turbulence: 0.8, lightRadius: 0, lightColor: '#ff9838', wind: 24 },
    ],
  }) },
  // ---- air
  { id: 'fx_dust', name: 'Dust Motes', shape: 'mote', folder: 'Air & Gas', params: P({ count: 90, radius: 90, length: 0, size0: 5, size1: 5, alpha: 0.55, fade: 0.2, colorA: '#e7d9b8', colorB: '#cdbb94', turbulence: 1 }) },
  { id: 'fx_mist', name: 'Mist', shape: 'smoke', folder: 'Air & Gas', params: P({ count: 18, radius: 120, length: 0, size0: 110, size1: 110, alpha: 0.2, fade: 0, colorA: '#d5deec', colorB: '#c3cfe2', turbulence: 1 }) },
  { id: 'fx_gas', name: 'Poison Gas', shape: 'smoke', folder: 'Air & Gas', params: P({ count: 24, radius: 60, length: 0, size0: 70, size1: 70, alpha: 0.26, fade: 0, colorA: '#8fd14f', colorB: '#4d8f2a', turbulence: 1 }) },
  // ---- weather & nature
  { id: 'fx_rain', name: 'Rain', shape: 'drop', folder: 'Weather & Nature', params: P({ count: 240, radius: 0, length: 170, size0: 16, size1: 16, alpha: 0.6, angle: 76, fade: 0, colorA: '#c4d9ff', colorB: '#9db8f0', orient: true, turbulence: 0, area: 'rect', aw: 420, ah: 280, speedVar: 0.15, sizeVar: 0.25, alphaCurve: 'bell', speed: 2, spread: 0 }) },
  { id: 'fx_snow', name: 'Snow', shape: 'flake', folder: 'Weather & Nature', params: P({ count: 170, radius: 0, length: 190, size0: 9, size1: 9, alpha: 0.9, angle: 82, fade: 0, colorA: '#ffffff', colorB: '#dbe7ff', turbulence: 0.35, area: 'rect', aw: 420, ah: 280, wind: 38, speedVar: 0.4, spin: 0.6, sizeVar: 0.5, alphaCurve: 'bell' }) },
  { id: 'fx_leaves', name: 'Falling Leaves', shape: 'leaf', folder: 'Weather & Nature', params: P({ count: 36, radius: 0, length: 220, size0: 15, size1: 15, alpha: 0.95, angle: 68, fade: 0, colorA: '#d99a2b', colorM: '#9aa52a', colorB: '#6b3f1d', turbulence: 0.5, area: 'rect', aw: 360, ah: 240, wind: 70, speedVar: 0.5, spin: 1.4, hueVar: 25, sizeVar: 0.4, alphaCurve: 'bell', sway: 18 }) },
  { id: 'fx_fireflies', name: 'Fireflies', shape: 'mote', folder: 'Weather & Nature', params: P({ count: 24, radius: 160, length: 0, size0: 8, size1: 8, alpha: 0.95, fade: 0, colorA: '#e6ff9a', colorB: '#c6f26a', blend: 'screen', emissive: true, turbulence: 1, flicker: 0.9, pulse: 0.4, speed: 2, alphaCurve: 'bell', lightRadius: 70, lightColor: '#d9ff7a', lightIntensity: 0.5 }) },
  // ---- magic & combat
  { id: 'fx_magic', name: 'Magic Motes', shape: 'ring', folder: 'Magic & Combat', params: P({ count: 40, radius: 46, length: 70, size0: 9, size1: 3, alpha: 0.9, fade: 0.7, colorA: '#9ad0ff', colorB: '#c084fc', blend: 'screen', emissive: true, turbulence: 0.9, lightRadius: 150, lightColor: '#8b5cf6' }) },
  { id: 'fx_sparkles', name: 'Sparkles', shape: 'star', folder: 'Magic & Combat', params: P({ count: 34, radius: 46, length: 30, size0: 16, size1: 4, alpha: 1, fade: 0.4, colorA: '#fff7c2', colorB: '#f0abfc', blend: 'lighter', emissive: true, turbulence: 0.9, flicker: 0.9, spin: 0.4, speed: 2, sizeVar: 0.6, alphaCurve: 'bell' }) },
  { id: 'fx_lightning', name: 'Lightning', shape: 'bolt', folder: 'Magic & Combat', params: P({ count: 9, radius: 6, length: 0, size0: 22, size1: 22, alpha: 0.95, fade: 0, colorA: '#e8f4ff', colorB: '#8cc8ff', blend: 'lighter', emissive: true, turbulence: 0, area: 'line', beam: true, flicker: 1, speed: 3, sizeVar: 0.5, lightRadius: 240, lightColor: '#9ad0ff', lightIntensity: 1 }) },
  { id: 'fx_rune', name: 'Rune Circle', shape: 'rune', folder: 'Magic & Combat', params: P({ count: 1, radius: 0, length: 0, size0: 170, size1: 170, alpha: 0.9, fade: 0, colorA: '#7dd3fc', colorB: '#7dd3fc', blend: 'screen', emissive: true, turbulence: 0, spin: 0.5, pulse: 0.5, sizeVar: 0, alphaVar: 0, lightRadius: 150, lightColor: '#38bdf8', lightIntensity: 0.7 }) },
  { id: 'fx_heal', name: 'Healing Glow', shape: 'star', folder: 'Magic & Combat', params: P({ count: 44, radius: 36, length: 100, size0: 12, size1: 3, alpha: 0.95, angle: -90, fade: 0.8, colorA: '#d9ffe3', colorB: '#4ade80', blend: 'screen', emissive: true, turbulence: 0.6, sway: 10, flicker: 0.5, sizeVar: 0.5, lightRadius: 130, lightColor: '#4ade80', lightIntensity: 0.6 }) },
  { id: 'fx_blood', name: 'Blood Splatter', shape: 'splat', folder: 'Magic & Combat', params: P({ count: 22, radius: 12, length: 70, size0: 16, size1: 11, alpha: 0.92, fade: 0, colorA: '#9b1c1f', colorB: '#5a0b0d', turbulence: 0.2, burst: true, phase: 0.95, spread: 360, speedVar: 0.8, sizeVar: 0.6, alphaVar: 0.3 }) },
  // ---- dungeon & environment
  { id: 'fx_drips', name: 'Water Drips', shape: 'drop', folder: 'Dungeon', params: P({ count: 7, radius: 4, length: 34, size0: 10, size1: 10, alpha: 0.85, angle: 90, fade: 0, colorA: '#bfe3ff', colorB: '#8fc4f0', orient: true, turbulence: 0, gravity: 70, alphaCurve: 'bell', speedVar: 0.2 }) },
  { id: 'fx_ripples', name: 'Water Ripples', shape: 'ripple', folder: 'Dungeon', params: P({ count: 6, radius: 36, length: 0, size0: 6, size1: 64, alpha: 0.7, fade: 1.2, colorA: '#cfeeff', colorB: '#9fd2f2', turbulence: 0, burst: false, sizeVar: 0.1, alphaVar: 0.2 }) },
  { id: 'fx_lightshaft', name: 'Light Shaft', shape: 'beam', folder: 'Dungeon', params: P({ count: 6, radius: 36, length: 0, size0: 70, size1: 70, alpha: 0.2, fade: 0, colorA: '#fff3c4', colorB: '#ffe9a8', blend: 'screen', emissive: true, turbulence: 0, area: 'line', beam: true, pulse: 0.3, sizeVar: 0.4, alphaCurve: 'bell' }) },
  { id: 'fx_lava', name: 'Lava Pool', shape: 'soft', folder: 'Dungeon', params: P({
    count: 9, radius: 70, length: 0, size0: 90, size1: 90, alpha: 0.65, fade: 0, colorA: '#ff8a1f', colorB: '#d62a0a', blend: 'screen', emissive: true, turbulence: 1, pulse: 0.5, lightRadius: 230, lightColor: '#ff6a1a', alphaCurve: 'bell',
    layers: [
      { assetId: 'fx_embers', count: 14, radius: 64, length: 70, size0: 5, size1: 2, alpha: 0.9, angle: -90, fade: 0.6, colorA: '#ffd27a', colorB: '#ff4d12', tint: true, blend: 'screen', emissive: true, orient: false, turbulence: 0.9, lightRadius: 0, lightColor: '#ff9838', flicker: 0.5 },
    ],
  }) },
];
