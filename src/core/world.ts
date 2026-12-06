import type { MapDoc, World } from './types';

export const defaultWorld = (): World => ({
  time: 12, brightness: 100, contrast: 100, saturation: 100, hue: 0, sepia: 0, gray: 0, temperature: 0, tint: 0,
  vignette: 0, grain: 0, haze: 0, hazeColor: '#cfd8e3', rain: 0, snow: 0,
});

const RANGE: Record<Exclude<keyof World, 'hazeColor'>, [number, number]> = {
  time: [0, 24], brightness: [20, 200], contrast: [20, 200], saturation: [0, 250], hue: [-180, 180], sepia: [0, 100], gray: [0, 100],
  temperature: [-100, 100], tint: [-100, 100], vignette: [0, 100], grain: [0, 100], haze: [0, 100], rain: [0, 100], snow: [0, 100],
};

export function normalizeWorld(raw: unknown): World | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const w = defaultWorld();
  for (const k of Object.keys(RANGE) as (keyof typeof RANGE)[]) {
    const v = r[k];
    if (typeof v === 'number' && isFinite(v)) w[k] = Math.min(RANGE[k][1], Math.max(RANGE[k][0], v));
  }
  if (typeof r.hazeColor === 'string' && /^#[0-9a-f]{6}$/i.test(r.hazeColor)) w.hazeColor = r.hazeColor;
  return w;
}

/** True when nothing would be drawn, so the extra pass is skipped. */
export function isNeutral(w: World | undefined): boolean {
  if (!w) return true;
  return w.brightness === 100 && w.contrast === 100 && w.saturation === 100 && w.hue === 0 && w.sepia === 0 && w.gray === 0 &&
    w.temperature === 0 && w.tint === 0 && w.vignette === 0 && w.grain === 0 && w.haze === 0 && w.rain === 0 && w.snow === 0;
}

export const GRADE_KEYS = ['brightness', 'contrast', 'saturation', 'hue', 'sepia', 'gray', 'temperature', 'tint'] as const;

export const LOOKS: { id: string; label: string; set: Partial<World> }[] = [
  { id: 'none', label: 'Natural', set: {} },
  { id: 'warm', label: 'Warm', set: { temperature: 45, saturation: 110, contrast: 105 } },
  { id: 'cold', label: 'Cold', set: { temperature: -50, saturation: 90, brightness: 98 } },
  { id: 'sepia', label: 'Sepia', set: { sepia: 85, contrast: 105, vignette: 30 } },
  { id: 'noir', label: 'Noir', set: { gray: 100, contrast: 135, brightness: 92, vignette: 45, grain: 25 } },
  { id: 'vivid', label: 'Vivid', set: { saturation: 150, contrast: 112 } },
  { id: 'faded', label: 'Faded', set: { saturation: 70, contrast: 88, brightness: 108, tint: 10 } },
  { id: 'toxic', label: 'Toxic', set: { hue: 55, saturation: 120, tint: -40 } },
];

export const WEATHER: { id: string; label: string; set: Partial<World> }[] = [
  { id: 'clear', label: 'Clear', set: { haze: 0, rain: 0, snow: 0 } },
  { id: 'haze', label: 'Haze', set: { haze: 30, rain: 0, snow: 0, hazeColor: '#e6dcc8' } },
  { id: 'fog', label: 'Fog', set: { haze: 65, rain: 0, snow: 0, hazeColor: '#cfd8e3' } },
  { id: 'rain', label: 'Rain', set: { haze: 15, rain: 50, snow: 0, hazeColor: '#9aa8b8' } },
  { id: 'storm', label: 'Storm', set: { haze: 25, rain: 100, snow: 0, hazeColor: '#6b7684' } },
  { id: 'snow', label: 'Snow', set: { haze: 20, rain: 0, snow: 70, hazeColor: '#e8f0f8' } },
];

/** Resets every grade value, then applies a look. */
export function applyLook(w: World, look: string): void {
  const base = defaultWorld();
  for (const k of [...GRADE_KEYS, 'vignette', 'grain'] as const) w[k] = base[k];
  Object.assign(w, LOOKS.find((l) => l.id === look)?.set ?? {});
}

// ------------------------------------------------------------ time of day
interface Key { t: number; ambient: string; dark: number; sun: string; power: number; angle: number; len: number }
const KEYS: Key[] = [
  { t: 0, ambient: '#0a0e24', dark: 0.82, sun: '#8aa0ff', power: 0, angle: 90, len: 120 },
  { t: 5, ambient: '#1a2042', dark: 0.68, sun: '#8aa0ff', power: 0, angle: 80, len: 200 },
  { t: 6.5, ambient: '#5a4a6e', dark: 0.38, sun: '#ffb070', power: 0.5, angle: 90, len: 230 },
  { t: 9, ambient: '#b4bcd0', dark: 0.1, sun: '#fff0d8', power: 0.8, angle: 120, len: 140 },
  { t: 12, ambient: '#ffffff', dark: 0, sun: '#ffffff', power: 1, angle: 180, len: 40 },
  { t: 15, ambient: '#e8e8f0', dark: 0.05, sun: '#fff4e0', power: 0.85, angle: 240, len: 120 },
  { t: 18, ambient: '#7a5060', dark: 0.36, sun: '#ff8a40', power: 0.55, angle: 270, len: 260 },
  { t: 19.5, ambient: '#2a2a50', dark: 0.58, sun: '#ff9a60', power: 0.12, angle: 275, len: 300 },
  { t: 21.5, ambient: '#10142e', dark: 0.76, sun: '#8aa0ff', power: 0, angle: 280, len: 200 },
  { t: 24, ambient: '#0a0e24', dark: 0.82, sun: '#8aa0ff', power: 0, angle: 90, len: 120 },
];
export const TIME_PRESETS: { label: string; t: number }[] = [
  { label: 'Dawn', t: 6.5 }, { label: 'Morning', t: 9 }, { label: 'Noon', t: 12 }, { label: 'Sunset', t: 18 }, { label: 'Dusk', t: 19.5 }, { label: 'Night', t: 23 },
];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, f: number) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * f).toString(16).padStart(2, '0')).join('');

export function timeLabel(t: number): string {
  const m = Math.round((((t % 24) + 24) % 24) * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Sets ambient and sun for an hour of the day. Everything stays editable afterwards. */
export function applyTimeOfDay(doc: MapDoc, t: number): void {
  const time = Math.min(24, Math.max(0, t));
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].t <= time) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const f = b.t === a.t ? 0 : (time - a.t) / (b.t - a.t);
  const lerp = (x: number, y: number) => x + (y - x) * f;
  doc.ambientColor = mix(a.ambient, b.ambient, f);
  doc.ambientDarkness = Math.round(lerp(a.dark, b.dark) * 100) / 100;
  const power = lerp(a.power, b.power);
  doc.sunlight = {
    ...doc.sunlight, enabled: power > 0.05, color: mix(a.sun, b.sun, f), intensity: Math.round(power * 100) / 100,
    angle: Math.round(lerp(a.angle, b.angle)), shadowLength: Math.round(lerp(a.len, b.len)),
  };
  (doc.world ??= defaultWorld()).time = time;
}
