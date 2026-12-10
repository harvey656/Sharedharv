import { describe, expect, it } from 'vitest';
import { createDoc } from '../src/core/doc';
import { makeBox, makePolygon, makeStamp, makeWallBox } from '../src/core/elements';
import { collectRooms, roomOf } from '../src/core/rooms';

describe('keep objects inside rooms', () => {
  const doc = () => { const d = createDoc(); d.layers[3].elements.push(makeWallBox({ x: 100, y: 100, w: 300, h: 200, thickness: 20, assetId: 'w' })); return d; };
  it('a wall box is a room inset to the wall\'s inner face', () => {
    const r = collectRooms(doc());
    expect(r).toHaveLength(1);
    expect(Math.min(...r[0].pts.map((p) => p.x))).toBe(110);
    expect(Math.max(...r[0].pts.map((p) => p.y))).toBe(290);
  });
  it('finds the room around an object and honours the per-object switch', () => {
    const rooms = collectRooms(doc());
    const inside = makeStamp({ x: 115, y: 200, w: 40, h: 40, assetId: 's' });
    expect(roomOf(rooms, inside)).not.toBeNull();
    expect(roomOf(rooms, { ...inside, clipRoom: false })).toBeNull();
    expect(roomOf(rooms, makeStamp({ x: 600, y: 200, assetId: 's' }))).toBeNull();      // open ground
    expect(roomOf(rooms, makeStamp({ x: 100, y: 200, assetId: 's' }))).toBeNull();      // a door sitting in the wall
    expect(roomOf(rooms, makeStamp({ x: 250, y: 200, w: 900, h: 900, assetId: 's' }))).toBeNull(); // map-sized art
  });
  it('auto-wall floors count, plain floors do not; the smallest room wins', () => {
    const d = createDoc();
    d.layers[3].elements.push(makeBox({ x: 0, y: 0, w: 500, h: 500, assetId: 't' }), makeBox({ x: 50, y: 50, w: 100, h: 100, assetId: 't', autoWall: true, wallThickness: 10 }), makePolygon({ points: [{ x: 300, y: 300 }, { x: 400, y: 300 }, { x: 350, y: 400 }], assetId: 't', autoWall: true }));
    const rooms = collectRooms(d);
    expect(rooms).toHaveLength(2);
    expect(roomOf(rooms, makeStamp({ x: 100, y: 100, w: 20, h: 20, assetId: 's' }))?.area).toBe(90 * 90);
  });
});
