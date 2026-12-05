import { makeLabel } from '../core/elements';
import { layerOk } from './util';
import type { Tool } from './types';

/** Click to drop a label and type straight away. */
export function labelTool(): Tool {
  return {
    id: 'label',
    cursor: () => 'text',
    down(ed, p) {
      if (p.button !== 0 || !layerOk(ed)) return;
      const o = ed.options;
      const el = makeLabel({ x: p.world.x, y: p.world.y, text: 'Label', size: o.labelSize, color: o.labelColor, font: o.labelFont });
      ed.addElement(el);
      ed.startEditLabel(el.id);
    },
    move() {}, up() {},
  };
}
