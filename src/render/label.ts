import type { LabelEl } from '../core/types';
import { DEG } from '../core/geometry';
import { fontStack, labelBox } from '../core/labels';

export type LabelMode = 'all' | 'public' | 'none';

/** Draws a label (halo + fill) centred on its position. `all` is the editor view and marks GM-only labels. */
export function drawLabel(ctx: CanvasRenderingContext2D, el: LabelEl, mode: LabelMode): void {
  if (el.hidden || mode === 'none' || (mode === 'public' && el.gmOnly) || !el.text) return;
  ctx.save();
  ctx.globalAlpha *= (el.opacity ?? 100) / 100;
  ctx.translate(el.x, el.y);
  ctx.rotate((el.rotation || 0) * DEG);
  ctx.font = `${el.bold ? 700 : 500} ${el.size}px ${fontStack(el.font)}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const lines = el.text.split('\n'), lh = el.size * 1.2;
  const top = (-(lines.length - 1) * lh) / 2;
  lines.forEach((line, i) => {
    const y = top + i * lh;
    if (el.outline) { ctx.strokeStyle = el.outline; ctx.lineWidth = Math.max(2, el.size * 0.2); ctx.strokeText(line, 0, y); }
    ctx.fillStyle = el.color; ctx.fillText(line, 0, y);
  });
  if (el.gmOnly && mode === 'all') {
    const { w, h } = labelBox(el);
    ctx.setLineDash([4, 3]); ctx.strokeStyle = 'rgba(245,158,11,0.8)'; ctx.lineWidth = 1.2;
    ctx.strokeRect(-w / 2, -h / 2, w, h);
  }
  ctx.restore();
}
