/** Animated GIF89a encoder: shared 256-colour palette, stable ordered dithering, infinite loop. */

export interface GifFrame { data: Uint8ClampedArray }

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Median-cut palette from a 15-bit colour histogram. */
export function buildPalette(frames: GifFrame[], w: number, h: number): Uint8Array {
  const hist = new Uint32Array(32768);
  const step = Math.max(1, Math.floor((w * h) / 60000));
  for (const f of frames) for (let p = 0; p < w * h; p += step) {
    const i = p * 4;
    hist[((f.data[i] >> 3) << 10) | ((f.data[i + 1] >> 3) << 5) | (f.data[i + 2] >> 3)]++;
  }
  let boxes: number[][] = [[]];
  for (let k = 0; k < 32768; k++) if (hist[k]) boxes[0].push(k);
  if (!boxes[0].length) boxes[0].push(0);
  const chan = (k: number, c: number) => (c === 0 ? k >> 10 : c === 1 ? (k >> 5) & 31 : k & 31);
  const range = (b: number[]) => {
    let best = 0, bc = 0;
    for (let c = 0; c < 3; c++) {
      let lo = 31, hi = 0;
      for (const k of b) { const v = chan(k, c); if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi - lo >= best) { best = hi - lo; bc = c; }
    }
    return { best, bc };
  };
  while (boxes.length < 256) {
    let idx = -1, score = 0;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      let n = 0; for (const k of b) n += hist[k];
      const s = range(b).best * Math.sqrt(n);
      if (s > score) { score = s; idx = i; }
    });
    if (idx < 0) break;
    const b = boxes[idx], { bc } = range(b);
    b.sort((p, q) => chan(p, bc) - chan(q, bc));
    let total = 0; for (const k of b) total += hist[k];
    let acc = 0, cut = 1;
    for (let i = 0; i < b.length - 1; i++) { acc += hist[b[i]]; if (acc >= total / 2) { cut = i + 1; break; } cut = i + 1; }
    boxes.splice(idx, 1, b.slice(0, cut), b.slice(cut));
  }
  const pal = new Uint8Array(256 * 3);
  boxes.forEach((b, i) => {
    let r = 0, g = 0, bl = 0, n = 0;
    for (const k of b) { const c = hist[k]; r += (k >> 10) * c; g += ((k >> 5) & 31) * c; bl += (k & 31) * c; n += c; }
    n = n || 1;
    pal[i * 3] = Math.min(255, Math.round((r / n) * 8 + 4)); pal[i * 3 + 1] = Math.min(255, Math.round((g / n) * 8 + 4)); pal[i * 3 + 2] = Math.min(255, Math.round((bl / n) * 8 + 4));
  });
  return pal;
}

function buildLut(pal: Uint8Array, colors: number): Uint8Array {
  const lut = new Uint8Array(32768);
  for (let k = 0; k < 32768; k++) {
    const r = ((k >> 10) << 3) + 4, g = (((k >> 5) & 31) << 3) + 4, b = ((k & 31) << 3) + 4;
    let best = 0, bd = Infinity;
    for (let c = 0; c < colors; c++) {
      const dr = r - pal[c * 3], dg = g - pal[c * 3 + 1], db = b - pal[c * 3 + 2];
      const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
      if (d < bd) { bd = d; best = c; }
    }
    lut[k] = best;
  }
  return lut;
}

function lzw(indices: Uint8Array, minCode = 8): Uint8Array {
  const clear = 1 << minCode, eoi = clear + 1;
  const out: number[] = [];
  let bits = 0, nbits = 0;
  const put = (code: number, size: number) => {
    bits |= code << nbits; nbits += size;
    while (nbits >= 8) { out.push(bits & 255); bits >>>= 8; nbits -= 8; }
  };
  let size = minCode + 1, next = eoi + 1;
  let dict = new Map<number, number>();
  put(clear, size);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const c = indices[i], key = (prefix << 8) | c;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    put(prefix, size);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > (1 << size) && size < 12) size++;
    } else { put(clear, size); dict = new Map(); size = minCode + 1; next = eoi + 1; }
    prefix = c;
  }
  put(prefix, size);
  put(eoi, size);
  if (nbits > 0) out.push(bits & 255);
  return Uint8Array.from(out);
}

/**
 * Encodes frames as a looping GIF. `delayCs` is the per-frame delay in hundredths of a second (an integer,
 * so 100/delayCs fps is exact). Frames should cover exactly one animation period so the loop has no seam.
 */
export function encodeGif(frames: GifFrame[], w: number, h: number, delayCs: number): Blob {
  const pal = buildPalette(frames, w, h);
  const lut = buildLut(pal, 256);
  const parts: Uint8Array[] = [];
  const u16 = (n: number) => [n & 255, (n >> 8) & 255];
  parts.push(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, ...u16(w), ...u16(h), 0xf7, 0, 0]), pal);
  parts.push(Uint8Array.from([0x21, 0xff, 0x0b, ...'NETSCAPE2.0'.split('').map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0]));
  const idx = new Uint8Array(w * h);
  for (const f of frames) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, d = (BAYER[(y & 3) * 4 + (x & 3)] - 7.5) * 1.1;
      const r = Math.max(0, Math.min(255, f.data[i] + d)), g = Math.max(0, Math.min(255, f.data[i + 1] + d)), b = Math.max(0, Math.min(255, f.data[i + 2] + d));
      idx[y * w + x] = lut[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)];
    }
    parts.push(Uint8Array.from([0x21, 0xf9, 4, 0x04, ...u16(delayCs), 0, 0])); // disposal 1: leave in place
    parts.push(Uint8Array.from([0x2c, 0, 0, 0, 0, ...u16(w), ...u16(h), 0, 8]));
    const data = lzw(idx);
    for (let o = 0; o < data.length; o += 255) {
      const n = Math.min(255, data.length - o);
      parts.push(Uint8Array.from([n]), data.subarray(o, o + n));
    }
    parts.push(Uint8Array.from([0]));
  }
  parts.push(Uint8Array.from([0x3b]));
  return new Blob(parts as BlobPart[], { type: 'image/gif' });
}
