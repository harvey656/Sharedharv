// Sprite-sheet analysis: pure functions over RGBA pixels, no DOM.
export interface Rect { x: number; y: number; w: number; h: number }
export interface Pixels { w: number; h: number; data: Uint8ClampedArray }
export type Background = { mode: 'alpha'; threshold: number } | { mode: 'key'; color: [number, number, number]; tol: number };

const near = (d: Uint8ClampedArray, i: number, c: [number, number, number], tol: number) =>
  Math.abs(d[i] - c[0]) <= tol && Math.abs(d[i + 1] - c[1]) <= tol && Math.abs(d[i + 2] - c[2]) <= tol;

/** 1 where a pixel belongs to a sprite, 0 where it is background (transparent, or close to the key colour). */
export function foregroundMask(px: Pixels, bg: Background): Uint8Array {
  const m = new Uint8Array(px.w * px.h);
  const d = px.data;
  for (let p = 0, i = 0; p < m.length; p++, i += 4) {
    if (bg.mode === 'alpha') m[p] = d[i + 3] > bg.threshold ? 1 : 0;
    else m[p] = d[i + 3] > 8 && !near(d, i, bg.color, bg.tol) ? 1 : 0;
  }
  return m;
}

/** Colour of the sheet's corners when they agree and are opaque (a flat background to key out), else null. */
export function autoBackground(px: Pixels): [number, number, number] | null {
  const { w, h, data: d } = px;
  const at = (x: number, y: number) => (y * w + x) * 4;
  const cs = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
  if (cs.some((i) => d[i + 3] < 250)) return null;
  const c: [number, number, number] = [d[cs[0]], d[cs[0] + 1], d[cs[0] + 2]];
  return cs.filter((i) => near(d, i, c, 12)).length >= 3 ? c : null;
}

/** Makes background pixels transparent (hard key, with the tolerance as the cut-off). */
export function keyOut(px: Pixels, color: [number, number, number], tol: number): Pixels {
  const data = new Uint8ClampedArray(px.data);
  for (let i = 0; i < data.length; i += 4) if (near(data, i, color, tol)) data[i + 3] = 0;
  return { w: px.w, h: px.h, data };
}

interface Blob { x0: number; y0: number; x1: number; y1: number }

/** Finds sprites as connected blobs of foreground; blobs closer than `gap` pixels are treated as one sprite. */
export function detectRects(mask: Uint8Array, w: number, h: number, o: { gap: number; minSize: number }): Rect[] {
  const seen = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  let blobs: Blob[] = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    let sp = 0; stack[sp++] = s; seen[s] = 1;
    const b = { x0: w, y0: h, x1: 0, y1: 0 };
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p / w) | 0;
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy; if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx; if (nx < 0 || nx >= w) continue;
          const q = ny * w + nx;
          if (mask[q] && !seen[q]) { seen[q] = 1; stack[sp++] = q; }
        }
      }
    }
    blobs.push(b);
  }
  const g = Math.max(0, o.gap);
  // merge blobs whose boxes, grown by the gap, overlap
  for (let again = true; again && blobs.length > 1;) {
    again = false;
    const next: Blob[] = [];
    const used = new Uint8Array(blobs.length);
    for (let i = 0; i < blobs.length; i++) {
      if (used[i]) continue;
      const a = { ...blobs[i] };
      for (let j = i + 1; j < blobs.length; j++) {
        if (used[j]) continue;
        const b = blobs[j];
        if (b.x0 <= a.x1 + g + 1 && b.x1 >= a.x0 - g - 1 && b.y0 <= a.y1 + g + 1 && b.y1 >= a.y0 - g - 1) {
          a.x0 = Math.min(a.x0, b.x0); a.y0 = Math.min(a.y0, b.y0); a.x1 = Math.max(a.x1, b.x1); a.y1 = Math.max(a.y1, b.y1);
          used[j] = 1; again = true;
        }
      }
      next.push(a);
    }
    blobs = next;
  }
  const rects = blobs.map((b) => ({ x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 })).filter((r) => r.w >= o.minSize && r.h >= o.minSize);
  return sortReading(rects);
}

/** Left-to-right, top-to-bottom, tolerant of slightly uneven rows. */
export function sortReading(rects: Rect[]): Rect[] {
  const byY = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Rect[][] = [];
  let top = 0, bottom = 0;
  for (const r of byY) {
    const cy = r.y + r.h / 2;
    if (rows.length && cy <= bottom && cy >= top) { rows[rows.length - 1].push(r); bottom = Math.max(bottom, r.y + r.h); }
    else { rows.push([r]); top = r.y; bottom = r.y + r.h; }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

export interface GridSpec { by: 'count' | 'size'; cols: number; rows: number; cw: number; ch: number; offX: number; offY: number; spX: number; spY: number }

export function gridRects(w: number, h: number, g: GridSpec): Rect[] {
  let cols = g.cols, rows = g.rows, cw = g.cw, ch = g.ch;
  if (g.by === 'count') {
    cols = Math.max(1, cols); rows = Math.max(1, rows);
    cw = (w - g.offX - (cols - 1) * g.spX) / cols; ch = (h - g.offY - (rows - 1) * g.spY) / rows;
  } else {
    cw = Math.max(1, cw); ch = Math.max(1, ch);
    cols = Math.max(1, Math.floor((w - g.offX + g.spX) / (cw + g.spX))); rows = Math.max(1, Math.floor((h - g.offY + g.spY) / (ch + g.spY)));
  }
  const out: Rect[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = Math.round(g.offX + c * (cw + g.spX)), y = Math.round(g.offY + r * (ch + g.spY));
    const rect = { x, y, w: Math.round(cw), h: Math.round(ch) };
    if (rect.w >= 1 && rect.h >= 1 && x < w && y < h) out.push({ ...rect, w: Math.min(rect.w, w - x), h: Math.min(rect.h, h - y) });
  }
  return out;
}

/** Foreground pixel count inside a rectangle. */
export function filled(mask: Uint8Array, w: number, r: Rect): number {
  let n = 0;
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x, p = y * w + x; x < r.x + r.w; x++, p++) n += mask[p];
  return n;
}

/** Tightest box around the foreground inside a rectangle (null when empty). */
export function trimRect(mask: Uint8Array, w: number, r: Rect, pad = 0, bounds?: { w: number; h: number }): Rect | null {
  let x0 = r.x + r.w, y0 = r.y + r.h, x1 = -1, y1 = -1;
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (mask[y * w + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const bw = bounds?.w ?? Infinity, bh = bounds?.h ?? Infinity;
  const nx = Math.max(0, x0 - pad), ny = Math.max(0, y0 - pad);
  return { x: nx, y: ny, w: Math.min(bw, x1 + 1 + pad) - nx, h: Math.min(bh, y1 + 1 + pad) - ny };
}

export function unionRect(rs: Rect[]): Rect {
  const x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y));
  return { x: x0, y: y0, w: Math.max(...rs.map((r) => r.x + r.w)) - x0, h: Math.max(...rs.map((r) => r.y + r.h)) - y0 };
}

export function splitRect(r: Rect, cols: number, rows: number): Rect[] {
  const out: Rect[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = r.x + Math.round((i * r.w) / cols), y = r.y + Math.round((j * r.h) / rows);
    out.push({ x, y, w: r.x + Math.round(((i + 1) * r.w) / cols) - x, h: r.y + Math.round(((j + 1) * r.h) / rows) - y });
  }
  return out;
}
