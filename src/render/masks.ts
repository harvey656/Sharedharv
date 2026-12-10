import type { MapDoc } from '../core/types';

/** Raster layer and group masks: white (opaque) shows, transparent hides. Painted at reduced resolution over the whole map. */
export const MASK_MAX = 1024;
interface Rt { canvas: HTMLCanvasElement; src: string }
const cache = new Map<string, Rt>();
let onChange: () => void = () => {};
export const setMaskListener = (fn: () => void): void => { onChange = fn; };

export const layerKey = (id: string): string => `l:${id}`;
export const groupKey = (path: string): string => `g:${path}`;

export function maskSize(doc: Pick<MapDoc, 'cols' | 'rows' | 'gridSize'>): { w: number; h: number; k: number } {
  const mw = doc.cols * doc.gridSize, mh = doc.rows * doc.gridSize, k = Math.min(1, MASK_MAX / Math.max(mw, mh));
  return { w: Math.max(1, Math.ceil(mw * k)), h: Math.max(1, Math.ceil(mh * k)), k };
}
const blank = (doc: Pick<MapDoc, 'cols' | 'rows' | 'gridSize'>, opaque: boolean): HTMLCanvasElement => {
  const { w, h } = maskSize(doc), c = document.createElement('canvas');
  c.width = w; c.height = h;
  if (opaque) { const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); }
  return c;
};

function load(rt: Rt, src: string): void {
  const img = new Image();
  img.onload = () => { if (rt.src !== src) return; const x = rt.canvas.getContext('2d')!; x.globalCompositeOperation = 'copy'; x.drawImage(img, 0, 0, rt.canvas.width, rt.canvas.height); x.globalCompositeOperation = 'source-over'; onChange(); };
  img.src = src;
}

/** The mask's canvas for a saved mask string (decoded in the background; shows everything until it is ready). */
export function maskCanvas(doc: Pick<MapDoc, 'cols' | 'rows' | 'gridSize'>, key: string, src: string): HTMLCanvasElement {
  let rt = cache.get(key);
  const { w, h } = maskSize(doc);
  if (!rt || rt.src !== src || rt.canvas.width !== w || rt.canvas.height !== h) {
    rt = { canvas: blank(doc, true), src };
    cache.set(key, rt);
    load(rt, src);
  }
  return rt.canvas;
}

/** Makes a new mask (everything shown, or everything hidden) and returns its saved form. */
export function newMask(doc: Pick<MapDoc, 'cols' | 'rows' | 'gridSize'>, key: string, hidden: boolean): string {
  const canvas = blank(doc, !hidden), src = canvas.toDataURL('image/png');
  cache.set(key, { canvas, src });
  return src;
}
/** Writes the working canvas back as the saved string (call when a stroke ends). */
export function saveMask(key: string): string | null {
  const rt = cache.get(key);
  if (!rt) return null;
  rt.src = rt.canvas.toDataURL('image/png');
  return rt.src;
}
export function invertMask(key: string): string | null {
  const rt = cache.get(key);
  if (!rt) return null;
  const x = rt.canvas.getContext('2d')!, d = x.getImageData(0, 0, rt.canvas.width, rt.canvas.height);
  for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255 - d.data[i];
  x.putImageData(d, 0, 0);
  return saveMask(key);
}

/** One soft dab at world position (x, y); `hide` erases, otherwise it reveals. */
export function dab(doc: Pick<MapDoc, 'cols' | 'rows' | 'gridSize'>, key: string, src: string, x: number, y: number, radius: number, softness: number, hide: boolean): void {
  const c = maskCanvas(doc, key, src), { k } = maskSize(doc), ctx = c.getContext('2d')!;
  const r = Math.max(0.5, radius * k), cx = x * k, cy = y * k;
  const g = ctx.createRadialGradient(cx, cy, Math.max(0, Math.min(r - 0.75, r * (1 - Math.min(0.95, softness)))), cx, cy, r);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.save();
  ctx.globalCompositeOperation = hide ? 'destination-out' : 'source-over';
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** Waits for every saved mask in the document to decode (exports call this before rendering). */
export async function preloadMasks(doc: MapDoc): Promise<void> {
  const jobs: Promise<void>[] = [];
  const one = (key: string, src: string) => {
    const rt = cache.get(key);
    if (rt && rt.src === src && rt.canvas.width === maskSize(doc).w) return;
    jobs.push(new Promise((res) => {
      const next: Rt = { canvas: blank(doc, true), src };
      cache.set(key, next);
      const img = new Image();
      img.onload = () => { const x = next.canvas.getContext('2d')!; x.globalCompositeOperation = 'copy'; x.drawImage(img, 0, 0, next.canvas.width, next.canvas.height); x.globalCompositeOperation = 'source-over'; res(); };
      img.onerror = () => res();
      img.src = src;
    }));
  };
  const lists = doc.levels ? doc.levels.map((lv) => lv.layers) : [doc.layers];
  for (const ls of [...lists, doc.layers]) for (const l of ls) if (l.mask) one(layerKey(l.id), l.mask);
  for (const [p, g] of Object.entries(doc.groups ?? {})) if (g.mask) one(groupKey(p), g.mask);
  await Promise.all(jobs);
}
