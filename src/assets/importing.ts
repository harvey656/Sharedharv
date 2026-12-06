import type { AssetCategory, Pt } from '../core/types';
import type { ImportHint } from '../core/packs';

export const IMAGE_RE = /\.(png|jpe?g|webp|svg|bmp|gif|avif)$/i;
export const isImageFile = (f: { name: string; type?: string }) => !!f.type?.startsWith('image/') || IMAGE_RE.test(f.name);

const RULES: { cat: AssetCategory; re: RegExp }[] = [
  { cat: 'tiles', re: /^(floors?|tiles?|terrain|ground|carpets?|textures?)$/i },
  { cat: 'walls', re: /^(walls?|fences?|barriers?|masonry)$/i },
  { cat: 'objects', re: /^(objects?|props?|tokens?|stamps?|furniture|decor|trees?|items?)$/i },
  { cat: 'fx', re: /^(fx|effects?|particles?|smoke|fire|dust|mist|fog)$/i },
  { cat: 'portals', re: /^(doors?|portals?|windows?|gates?|entrances?)$/i },
  { cat: 'stairs', re: /^(stairs?|steps?|staircases?|ladders?)$/i },
  { cat: 'lights', re: /^(lights?|lighting|torches|gobos?|auras?)$/i },
];

/** Picks an asset category from folder names (e.g. "MyPack/Walls/Brick" -> walls) and strips the generic segment. */
export function detectCategory(segments: string[], fallback: AssetCategory, autoDetect = true): { category: AssetCategory; segments: string[] } {
  if (!autoDetect) return { category: fallback, segments };
  let found: AssetCategory | null = null;
  const cleaned: string[] = [];
  for (const seg of segments) {
    const rule: { cat: AssetCategory; re: RegExp } | null | undefined = found ? null : RULES.find((r) => r.re.test(seg.trim()));
    if (rule) {
      found = rule.cat;
      if (segments.length === 1) cleaned.push(seg);
    } else cleaned.push(seg);
  }
  return { category: found ?? fallback, segments: cleaned.length ? cleaned : segments };
}

/** Small preview for the library grid, so thousands of assets never decode their full-size art just to be listed. */
export function makeThumb(img: CanvasImageSource & { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }, size = 112, w0?: number, h0?: number): string {
  const w = w0 || img.naturalWidth || (img.width as number) || size, h = h0 || img.naturalHeight || (img.height as number) || size;
  const k = Math.min(1, size / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.8);
}

export const prettify = (s: string) => s.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

export interface ImportEntry { file: File; path: string[]; hint?: ImportHint; /** Batch label (a zip's name); otherwise the top folder is used. */ group?: string }

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif' };
export const mimeFor = (name: string) => MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

export function readAsDataURL(file: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error ?? new Error('Could not read file'));
    r.readAsDataURL(file);
  });
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Could not decode image'));
    img.src = src;
  });
}

/**
 * Approximates an object's silhouette by ray-casting from the centre and keeping the outermost
 * opaque pixel on each ray. Returns points normalised to -0.5..0.5 of the image size.
 */
export function traceAlphaContour(img: HTMLImageElement, rays = 20): Pt[] | null {
  const max = 128;
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  return traceFrom(img, Math.max(2, Math.round(img.naturalWidth * k)), Math.max(2, Math.round(img.naturalHeight * k)), rays);
}

/** Same silhouette, but the image is decoded and shrunk off the main thread first (much faster for big batches). */
export async function traceContourFromBlob(file: Blob, nw: number, nh: number, rays = 20): Promise<Pt[] | null> {
  try {
    const k = Math.min(1, 128 / Math.max(nw, nh));
    const w = Math.max(2, Math.round(nw * k)), h = Math.max(2, Math.round(nh * k));
    const bmp = await createImageBitmap(file, { resizeWidth: w, resizeHeight: h, resizeQuality: 'low' });
    const out = traceFrom(bmp, w, h, rays);
    bmp.close();
    return out;
  } catch { return null; }
}

export function traceFrom(src: CanvasImageSource, w: number, h: number, rays: number): Pt[] | null {
  try {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(src, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const cx = w / 2, cy = h / 2, maxR = Math.hypot(cx, cy);
    const out: Pt[] = [];
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
      let far = 0.12 * Math.min(w, h);
      for (let r = maxR; r >= 1; r -= 1) {
        const px = Math.round(cx + cos * r), py = Math.round(cy + sin * r);
        if (px >= 0 && px < w && py >= 0 && py < h && data[(py * w + px) * 4 + 3] > 40) { far = r; break; }
      }
      out.push({ x: +((cos * far) / w).toFixed(3), y: +((sin * far) / h).toFixed(3) });
    }
    return out;
  } catch {
    return null; // tainted canvas etc. — fall back to a box silhouette
  }
}

/** Walks dropped files/folders (webkitGetAsEntry) and returns every file with its folder path; the importer decides what is art. */
export async function collectDropped(dt: DataTransfer): Promise<ImportEntry[]> {
  const out: ImportEntry[] = [];
  const items = Array.from(dt.items ?? []);
  const entries = items.map((i) => (i.kind === 'file' ? i.webkitGetAsEntry?.() : null)).filter(Boolean) as FileSystemEntry[];
  if (!entries.length) {
    for (const f of Array.from(dt.files)) out.push({ file: f, path: [] });
    return out;
  }
  const walk = async (e: FileSystemEntry, path: string[]): Promise<void> => {
    if (e.isFile) {
      const file = await new Promise<File>((res, rej) => (e as FileSystemFileEntry).file(res, rej));
      out.push({ file, path });
    } else if (e.isDirectory) {
      const reader = (e as FileSystemDirectoryEntry).createReader();
      const all: FileSystemEntry[] = [];
      for (;;) { // readEntries returns batches; loop until empty
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        all.push(...batch);
      }
      for (const child of all) await walk(child, [...path, e.name]);
    }
  };
  for (const e of entries) await walk(e, []);
  return out;
}
