// Rebuilds floors from a picture of a grid map (any generator's PNG): finds the grid, decides which cells are floor.
import type { Pixels } from '../sheet';
import { emptyGen, maskToRects, type GenMap } from './model';

const lum = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Finds the grid spacing from repeating edges. Null when nothing periodic stands out. */
export function detectGrid(px: Pixels): { size: number; ox: number; oy: number } | null {
  const { w, h, data } = px;
  const ex = new Float64Array(w), ey = new Float64Array(h);
  const step = Math.max(1, Math.floor(Math.min(w, h) / 400));
  for (let y = 0; y < h - 1; y += step) for (let x = 0; x < w - 1; x += step) {
    const i = (y * w + x) * 4, a = lum(data, i);
    ex[x] += Math.abs(a - lum(data, i + 4)); ey[y] += Math.abs(a - lum(data, i + w * 4));
  }
  const score = (e: Float64Array, L: number) => { let s = 0, n = 0; for (let k = 0; k + L < e.length; k++) { s += e[k] * e[k + L]; n += e[k] * e[k]; } return n ? s / n : 0; };
  const maxL = Math.min(200, Math.floor(Math.min(w, h) / 4));
  const sc: number[] = [];
  for (let L = 8; L <= maxL; L++) sc[L] = score(ex, L) + score(ey, L);
  const best = Math.max(...sc.filter((v) => v !== undefined));
  if (!(best > 0.2)) return null;
  let L = 8;
  for (; L <= maxL; L++) if (sc[L] >= best * 0.9 && sc[L] >= (sc[L - 1] ?? 0) && sc[L] >= (sc[L + 1] ?? 0)) break;
  if (L > maxL) return null;
  const phase = (e: Float64Array) => { let bo = 0, bs = -1; for (let o = 0; o < L; o++) { let s = 0; for (let k = o; k < e.length; k += L) s += e[k]; if (s > bs) { bs = s; bo = o; } } return bo; };
  return { size: L, ox: phase(ex), oy: phase(ey) };
}

export interface TraceOpts { gridPx?: number; invert?: boolean }

/** Cells whose interior differs from the background (the cluster the border belongs to) are floor. */
export function traceImage(px: Pixels, o: TraceOpts = {}): { map: GenMap; gridPx: number } | null {
  const g = o.gridPx ? { size: o.gridPx, ox: 0, oy: 0 } : detectGrid(px);
  if (!g) return null;
  const { size, ox, oy } = g, { w, h, data } = px;
  const x0 = ox % size, y0 = oy % size;
  const cols = Math.floor((w - x0) / size), rows = Math.floor((h - y0) / size);
  if (cols < 2 || rows < 2) return null;
  const mean = new Float64Array(cols * rows);
  const inset = Math.max(1, Math.round(size * 0.25));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let s = 0, n = 0;
    for (let y = y0 + r * size + inset; y < y0 + (r + 1) * size - inset; y += 2) for (let x = x0 + c * size + inset; x < x0 + (c + 1) * size - inset; x += 2) { s += lum(data, (y * w + x) * 4); n++; }
    mean[r * cols + c] = n ? s / n : 0;
  }
  // Otsu threshold over cell means
  const hist = new Array(256).fill(0);
  for (const m of mean) hist[Math.min(255, Math.max(0, Math.round(m)))]++;
  let total = mean.length, sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wB = 0, sB = 0, bestV = -1, thr = 128;
  for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = total - wB; if (!wF) break; sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > bestV) { bestV = v; thr = i; } }
  if (bestV < 0) return null;
  // the side holding most of the outer ring is background
  let borderHi = 0, borderN = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (r === 0 || c === 0 || r === rows - 1 || c === cols - 1) { borderN++; if (mean[r * cols + c] > thr) borderHi++; }
  const bgIsHigh = borderHi * 2 > borderN;
  const mask = new Uint8Array(cols * rows);
  for (let i = 0; i < mask.length; i++) mask[i] = ((mean[i] > thr) !== bgIsHigh) !== !!o.invert ? 1 : 0;
  if (!mask.some(Boolean) || mask.every(Boolean)) return null;
  const map = emptyGen('Traced map', cols, rows);
  map.floors = maskToRects(mask, cols, rows);
  (map.notes ??= []).push('Traced from a picture: floors and walls only. Add doors, stairs and labels by hand.');
  return { map, gridPx: size };
}
