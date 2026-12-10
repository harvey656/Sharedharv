import { describe, expect, it } from 'vitest';
import { createDoc, normalizeDoc } from '../src/core/doc';
import { makeBox, makeEmitter, makeLabel, makeLight, makeStamp } from '../src/core/elements';
import { ensureGlobals, globalLayer, routeLayer } from '../src/core/layers';

describe('global layers', () => {
  it('new maps have the three global layers pinned on top', () => {
    const d = createDoc();
    expect(d.layers.slice(0, 3).map((l) => l.global)).toEqual(['lighting', 'fx', 'placeables']);
    expect(d.layers.slice(3).every((l) => !l.global)).toBe(true);
  });
  it('old maps migrate lights, effects and labels out of tree layers', () => {
    const d = normalizeDoc({ layers: [{ name: 'A', group: 'G', elements: [makeLight({ x: 0, y: 0 }), makeEmitter({ x: 0, y: 0, assetId: 'f' }), makeLabel({ x: 0, y: 0 }), makeBox({ x: 0, y: 0, w: 70, h: 70, assetId: 't' }), makeStamp({ x: 0, y: 0, assetId: 's' })] }] });
    expect(globalLayer(d.layers, 'lighting')!.elements).toHaveLength(1);
    expect(globalLayer(d.layers, 'fx')!.elements).toHaveLength(1);
    expect(globalLayer(d.layers, 'placeables')!.elements).toHaveLength(1); // the label
    const tree = d.layers.filter((l) => !l.global);
    expect(tree).toHaveLength(1);
    expect(tree[0].elements.map((e) => e.type).sort()).toEqual(['box', 'stamp']); // existing props stay where they were
  });
  it('is idempotent', () => {
    const d = createDoc();
    const ids = d.layers.map((l) => l.id);
    ensureGlobals(d.layers);
    expect(d.layers.map((l) => l.id)).toEqual(ids);
  });
  it('routes new elements by type', () => {
    const d = createDoc();
    const tree = d.layers[3];
    expect(routeLayer(d, makeLight({ x: 0, y: 0 }), tree.id)?.global).toBe('lighting');
    expect(routeLayer(d, makeEmitter({ x: 0, y: 0, assetId: 'f' }), tree.id)?.global).toBe('fx');
    expect(routeLayer(d, makeStamp({ x: 0, y: 0, assetId: 's' }), tree.id)?.global).toBe('placeables');
    expect(routeLayer(d, makeBox({ x: 0, y: 0, w: 1, h: 1, assetId: 't' }), tree.id)?.id).toBe(tree.id);
    expect(routeLayer(d, makeBox({ x: 0, y: 0, w: 1, h: 1, assetId: 't' }), d.layers[0].id)?.global).toBeUndefined(); // active layer is a global: use a tree layer
  });
});
