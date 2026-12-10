import { describe, expect, it } from 'vitest';
import { createDoc, normalizeDoc } from '../src/core/doc';
import { makeBox } from '../src/core/elements';
import { addLevel, layersOfLevel, levelCount, levelDoc, levelIndex, removeLevel, stripActive, switchLevel } from '../src/core/levels';
import { History } from '../src/core/history';

const box = (x = 0) => makeBox({ x, y: 0, w: 70, h: 70, assetId: 't' });

describe('levels', () => {
  it('starts single-level and grows on demand', () => {
    const d = createDoc();
    expect(levelCount(d)).toBe(1);
    d.layers[3].elements.push(box());
    addLevel(d, false);
    expect(levelCount(d)).toBe(2);
    expect(levelIndex(d)).toBe(1);
    expect(d.layers.every((l) => l.elements.length === 0)).toBe(true);
    expect(layersOfLevel(d, 0)[3].elements).toHaveLength(1);
  });

  it('switching keeps each level\'s content', () => {
    const d = createDoc();
    d.layers[3].elements.push(box(1));
    addLevel(d, false);
    d.layers[3].elements.push(box(2), box(3));
    switchLevel(d, 0);
    expect(d.layers[3].elements).toHaveLength(1);
    switchLevel(d, 1);
    expect(d.layers[3].elements).toHaveLength(2);
  });

  it('duplicating copies content with fresh ids', () => {
    const d = createDoc();
    d.layers[3].elements.push(box());
    const id = d.layers[3].elements[0].id;
    addLevel(d, true);
    expect(d.layers[3].elements).toHaveLength(1);
    expect(d.layers[3].elements[0].id).not.toBe(id);
  });

  it('removing the second-to-last level collapses back to a single level', () => {
    const d = createDoc();
    addLevel(d, false);
    expect(removeLevel(d, 1)).toBe(true);
    expect(d.levels).toBeUndefined();
    expect(removeLevel(d, 0)).toBe(false);
  });

  it('survives history snapshots and JSON round-trips', () => {
    const d = createDoc();
    d.layers[3].elements.push(box(1));
    addLevel(d, false);
    d.layers[3].elements.push(box(2));
    const h = new History();
    h.reset(d);
    d.layers[3].elements.push(box(3));
    h.push(d);
    const prev = h.undo()!;
    expect(prev.layers[3].elements).toHaveLength(1);
    expect(prev.levels![0].layers[3].elements).toHaveLength(1);
    expect(prev.levels![1].layers).toBe(prev.layers);

    const saved = JSON.parse(JSON.stringify(stripActive(d)));
    expect(saved.levels[1].layers).toEqual([]);
    const back = normalizeDoc(saved);
    expect(levelCount(back)).toBe(2);
    expect(levelIndex(back)).toBe(1);
    expect(back.layers[3].elements).toHaveLength(2);
    expect(layersOfLevel(back, 0)[3].elements).toHaveLength(1);
  });

  it('levelDoc shows a different level without disturbing the working one', () => {
    const d = createDoc();
    d.layers[3].elements.push(box());
    addLevel(d, false);
    expect(levelDoc(d, 0).layers[3].elements).toHaveLength(1);
    expect(levelDoc(d, 1)).toBe(d);
  });
});
