export type ImageFormat = 'png' | 'webp' | 'jpeg';
export const FORMAT_INFO: Record<ImageFormat, { mime: string; ext: string; label: string; lossy: boolean }> = {
  png: { mime: 'image/png', ext: 'png', label: 'PNG', lossy: false },
  webp: { mime: 'image/webp', ext: 'webp', label: 'WebP', lossy: true },
  jpeg: { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG', lossy: true },
};

const toBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode image.'))), type, q));

/** Draws onto an opaque background so formats without alpha don't turn transparent areas black. */
function flatten(src: HTMLCanvasElement, w: number, h: number, opaque: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  if (opaque) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  return c;
}

export interface Encoded { blob: Blob; width: number; height: number; quality: number; scaled: boolean }

/**
 * Encodes a canvas. With `maxBytes`, lowers quality (lossy formats) and then resolution until the file fits,
 * so uploads to VTTs with size caps succeed.
 */
export async function encodeImage(canvas: HTMLCanvasElement, fmt: ImageFormat, quality = 0.9, maxBytes = 0): Promise<Encoded> {
  const info = FORMAT_INFO[fmt];
  let w = canvas.width, h = canvas.height, q = quality;
  const make = async () => {
    const src = w === canvas.width && fmt !== 'jpeg' ? canvas : flatten(canvas, w, h, fmt === 'jpeg');
    return toBlob(src, info.mime, info.lossy ? q : undefined);
  };
  let blob = await make();
  if (maxBytes > 0) {
    if (info.lossy) while (blob.size > maxBytes && q > 0.5) { q = Math.max(0.5, q - 0.1); blob = await make(); }
    for (let i = 0; blob.size > maxBytes && i < 12 && Math.min(w, h) > 64; i++) {
      const k = Math.max(0.6, Math.min(0.92, Math.sqrt(maxBytes / blob.size) * 0.97));
      w = Math.round(w * k); h = Math.round(h * k);
      blob = await make();
    }
  }
  return { blob, width: w, height: h, quality: q, scaled: w !== canvas.width };
}
