import type { LabelEl, LabelFont, Pt } from './types';
import { DEG, rotatePoint } from './geometry';

export const LABEL_FONTS: { value: LabelFont; label: string; stack: string }[] = [
  { value: 'serif', label: 'Serif', stack: 'Georgia, "Palatino Linotype", "Times New Roman", serif' },
  { value: 'sans', label: 'Sans', stack: 'Inter, system-ui, "Segoe UI", Roboto, sans-serif' },
  { value: 'mono', label: 'Mono', stack: 'ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace' },
  { value: 'hand', label: 'Handwritten', stack: '"Segoe Script", "Bradley Hand", "Comic Sans MS", cursive' },
];
export const fontStack = (f: LabelFont) => LABEL_FONTS.find((x) => x.value === f)?.stack ?? LABEL_FONTS[0].stack;

/** DOM-free size estimate of the text block (good enough for picking and selection frames). */
export function labelBox(el: LabelEl): { w: number; h: number } {
  const lines = (el.text || ' ').split('\n');
  const widest = Math.max(1, ...lines.map((l) => l.length));
  const k = el.font === 'mono' ? 0.62 : el.font === 'hand' ? 0.5 : 0.56;
  return { w: widest * el.size * k * (el.bold ? 1.08 : 1) + el.size * 0.3, h: lines.length * el.size * 1.2 + el.size * 0.1 };
}

export function labelCorners(el: LabelEl): Pt[] {
  const { w, h } = labelBox(el), rot = (el.rotation || 0) * DEG;
  return [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }].map((p) => {
    const r = rotatePoint(p, rot);
    return { x: el.x + r.x, y: el.y + r.y };
  });
}
