import type { Editor } from '../core/editor';
import type { Pt } from '../core/types';
import { dab, saveMask } from '../render/masks';
import type { Tool } from './types';

/** Paints the active layer's (or selected group's) mask: hides by default, Alt reveals (or the reverse in Reveal mode). */
export function maskTool(): Tool {
  let last: Pt | null = null, hide = true, key = '';
  const stroke = (ed: Editor, p: Pt) => {
    const t = ed.maskTarget();
    if (!t?.src) return;
    const r = ed.options.brushSize / 2, soft = ed.options.brushSoftness, step = Math.max(2, r * 0.15);
    const a = last ?? p, n = Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.y - a.y) / step));
    for (let i = 1; i <= n; i++) dab(ed.doc, t.key, t.src, a.x + ((p.x - a.x) * i) / n, a.y + ((p.y - a.y) * i) / n, r, soft, hide);
    last = p;
    ed.touch();
  };
  return {
    id: 'mask',
    cursor: () => 'crosshair',
    down(ed, p) {
      const t = ed.maskTarget();
      if (!t) { ed.toast('This layer has no mask. Add one in the Layers panel first.'); return; }
      if (!t.src) return;
      hide = (ed.options.maskMode === 'hide') !== p.alt;
      last = null; key = t.key;
      stroke(ed, p.raw);
    },
    move(ed, p) { if (key) stroke(ed, p.raw); },
    up(ed) {
      if (!key) return;
      const t = ed.maskTarget(), saved = saveMask(key);
      if (t && saved) { t.set(saved); ed.commit(); }
      key = ''; last = null;
    },
  };
}
