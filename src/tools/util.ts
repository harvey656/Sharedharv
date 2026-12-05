import type { Editor } from '../core/editor';

/** Every drawing tool refuses to act on a locked or hidden layer, with a short toast. */
export function layerOk(ed: Editor): boolean {
  const l = ed.activeLayer;
  if (!l) return false;
  if (l.locked) { ed.toast('Active layer is locked.'); return false; }
  if (!l.visible) { ed.toast('Active layer is hidden.'); return false; }
  return true;
}
