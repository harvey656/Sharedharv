import { describe, expect, it } from 'vitest';
import { createDoc } from '../src/core/doc';
import { hitTest, makeBox, makeEmitter, makeWallBox, pickElement } from '../src/core/elements';

describe('picking', () => {
  it('walls win over the floor under them, whichever layer is on top', () => {
    const doc = createDoc();
    const floor = makeBox({ x: 100, y: 100, w: 300, h: 200, assetId: 't' });
    const wall = makeWallBox({ x: 100, y: 100, w: 300, h: 200, assetId: 'w' });
    doc.layers[0].elements.push(wall);
    doc.layers[doc.layers.length - 1].elements.push(floor); // floor on a layer listed after the wall's
    doc.layers[0].elements.reverse();
    expect(pickElement(doc, 100, 200, 4)?.el.id).toBe(wall.id);
    expect(pickElement(doc, 250, 200, 4)?.el.id).toBe(floor.id);
  });
  it('a room-sized effect does not block the floor', () => {
    const doc = createDoc();
    const floor = makeBox({ x: 0, y: 0, w: 300, h: 300, assetId: 't' });
    const fx = makeEmitter({ x: 150, y: 150, assetId: 'f', area: 'rect', aw: 300, ah: 300 });
    doc.layers[0].elements.push(fx);
    doc.layers[1].elements.push(floor);
    expect(pickElement(doc, 40, 40, 0)?.el.id).toBe(floor.id);
    expect(pickElement(doc, 150, 150, 0)?.el.id).toBe(fx.id);
  });
});

describe('auto-wall rooms', () => {
  it('the outer half of the wall ring selects the room', () => {
    const room = makeBox({ x: 100, y: 100, w: 300, h: 200, assetId: 't', autoWall: true, wallThickness: 14 });
    expect(hitTest(room, 95, 200, 0)).toBe(true);
    expect(hitTest(room, 85, 200, 0)).toBe(false);
  });
});
