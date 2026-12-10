import { allElements } from '../src/core/elements';
import { describe, expect, it } from 'vitest';
import { createDoc, normalizeDoc } from '../src/core/doc';
import { elementBounds, hitTest, makeLabel } from '../src/core/elements';
import { labelBox } from '../src/core/labels';

describe('labels', () => {
  it('estimates a text box that grows with text and lines', () => {
    const a = labelBox(makeLabel({ x: 0, y: 0, text: 'A' }));
    const b = labelBox(makeLabel({ x: 0, y: 0, text: 'Armoury\nStores' }));
    expect(b.w).toBeGreaterThan(a.w);
    expect(b.h).toBeGreaterThan(a.h * 1.8);
  });

  it('hit-tests inside the (rotated) text box only', () => {
    const l = makeLabel({ x: 100, y: 100, text: 'Hall', size: 30 });
    expect(hitTest(l, 100, 100)).toBe(true);
    expect(hitTest(l, 100, 160)).toBe(false);
    const r = makeLabel({ x: 100, y: 100, text: 'Long label text', size: 30, rotation: 90 });
    const { w } = labelBox(r);
    expect(hitTest(r, 100, 100 + w / 2 - 2)).toBe(true);   // long axis now vertical
    expect(hitTest(r, 100 + w / 2 - 2, 100)).toBe(false);
    expect(elementBounds(r, { get: () => undefined }).h).toBeGreaterThan(elementBounds(r, { get: () => undefined }).w);
  });

  it('round-trips and sanitises', () => {
    const d = createDoc();
    d.layers[0].elements.push(makeLabel({ x: 1, y: 2, text: 'Trap!', gmOnly: true, outline: '', font: 'hand', size: 40 }));
    const back = normalizeDoc(JSON.parse(JSON.stringify(d)));
    const l = allElements(back)[0];
    expect(l.type === 'label' && l.gmOnly && l.outline === '' && l.font === 'hand' && l.size === 40 && l.text).toBe('Trap!');
    const odd = normalizeDoc({ layers: [{ elements: [{ type: 'label', x: 0, y: 0, text: 'x', font: 'comic', size: 9999, color: 'red' }] }] });
    const o = allElements(odd)[0];
    expect(o.type === 'label' && o.font === 'serif' && o.size === 400 && o.color).toBe('#f5f1e6');
  });
});
