import type { Editor } from '../core/editor';
import type { MapElement } from '../core/types';
import { routeLayer } from '../core/layers';

/** Every drawing tool refuses to act on a locked or hidden layer, with a short toast. */
export function layerOk(ed: Editor): boolean {
  const kind = ({ light: 'lighting', fx: 'fx', stamp: 'placeables', portal: 'placeables', stairs: 'placeables', label: 'placeables' } as Record<string, string>)[ed.tool];
  const l = kind ? ed.doc.layers.find((x) => x.global === kind) : routeLayer(ed.doc, { type: 'wall' } as MapElement, ed.activeLayerId);
  if (!l) return false;
  if (l.locked) { ed.toast('Active layer is locked.'); return false; }
  if (!l.visible) { ed.toast('Active layer is hidden.'); return false; }
  return true;
}
