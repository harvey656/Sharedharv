/**
 * Scratch canvases that mirror a target context's pixel size and transform, so layers can be
 * composited as groups (correct opacity/blend modes) while still being drawn in world coordinates.
 */
export interface Surface { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }

const pool = new Map<string, Surface>();

export function getSurface(slot: string, target: CanvasRenderingContext2D): Surface {
  let s = pool.get(slot);
  if (!s) {
    const canvas = document.createElement('canvas');
    s = { canvas, ctx: canvas.getContext('2d')! };
    pool.set(slot, s);
  }
  const w = target.canvas.width, h = target.canvas.height;
  if (s.canvas.width !== w || s.canvas.height !== h) { s.canvas.width = w; s.canvas.height = h; }
  s.ctx.setTransform(1, 0, 0, 1, 0, 0);
  s.ctx.globalAlpha = 1;
  s.ctx.globalCompositeOperation = 'source-over';
  s.ctx.clearRect(0, 0, w, h);
  s.ctx.setTransform(target.getTransform());
  return s;
}

/** Composite a surface (device-space) back onto the target with the target's clip intact. */
export function blitSurface(target: CanvasRenderingContext2D, s: Surface, alpha = 1, op: GlobalCompositeOperation = 'source-over') {
  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.globalAlpha *= alpha;
  target.globalCompositeOperation = op;
  target.drawImage(s.canvas, 0, 0);
  target.restore();
}

export const scaleOf = (ctx: CanvasRenderingContext2D) => Math.hypot(ctx.getTransform().a, ctx.getTransform().b) || 1;
