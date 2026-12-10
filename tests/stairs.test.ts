import { allElements } from '../src/core/elements';
import { describe, expect, it } from 'vitest';
import { createDoc, normalizeDoc } from '../src/core/doc';
import { hitTest, makeStairs, elementBounds } from '../src/core/elements';
import { addLevel, layersOfLevel, switchLevel } from '../src/core/levels';
import { addStairsCounterpart, findLinked, stairsTarget } from '../src/core/stairs';
import type { StairsEl } from '../src/core/types';

describe('stairs', () => {
  it('hit-tests and bounds follow rotation', () => {
    const s = makeStairs({ x: 100, y: 100, w: 50, h: 150, rotation: 90 });
    expect(hitTest(s, 100, 100)).toBe(true);
    expect(hitTest(s, 160, 100)).toBe(true);   // long axis now horizontal
    expect(hitTest(s, 100, 160)).toBe(false);
    const b = elementBounds(s, { get: () => undefined });
    expect(Math.round(b.w)).toBe(150);
  });

  it('survives save/load normalisation', () => {
    const d = createDoc();
    d.layers[0].elements.push(makeStairs({ x: 10, y: 20, dir: 'down', style: 'spiral', steps: 12 }));
    const back = normalizeDoc(JSON.parse(JSON.stringify(d)));
    const el = allElements(back).find((e) => e.type === 'stairs') as StairsEl;
    expect(el.type).toBe('stairs');
    expect(el.dir).toBe('down');
    expect(el.style).toBe('spiral');
    expect(el.steps).toBe(12);
  });

  it('creates a reversed partner on the adjacent level', () => {
    const d = createDoc();
    const up = makeStairs({ x: 140, y: 140, rotation: 0, dir: 'up' });
    d.layers[0].elements.push(up);
    expect(stairsTarget(d, up)).toBeNull();
    addLevel(d, false);
    switchLevel(d, 0);
    expect(stairsTarget(d, up)).toBe(1);
    expect(addStairsCounterpart(d, up)).toBe(true);
    const partner = layersOfLevel(d, 1).flatMap((l) => l.elements).find((e) => e.type === 'stairs') as StairsEl;
    expect(partner.dir).toBe('down');
    expect(partner.rotation).toBe(180);
    expect(partner.linkId).toBe(up.linkId);
    expect(findLinked(d, up)?.level).toBe(1);
    expect(addStairsCounterpart(d, up)).toBe(false); // already linked
  });
});
