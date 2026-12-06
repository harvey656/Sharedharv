import { describe, expect, it } from 'vitest';
import {
  defaultLayout, floatPanels, groupOf, hidePanel, isVisible, moveFloat, normalizeLayout, place, resizeSplit, setSideWidth, showPanel,
} from '../src/ui/dock/model';

const ids = (l: ReturnType<typeof defaultLayout>, side: 'left' | 'right') => l[side].map((g) => g.tabs.filter((t) => t !== 'world').join('+')).filter(Boolean); // World is checked in world.test.ts

describe('dock layout', () => {
  it('starts with three stacked panels on the right', () => {
    expect(ids(defaultLayout(), 'right')).toEqual(['assets', 'inspector', 'layers']);
  });
  it('merges a panel into another group as a tab and removes the emptied group', () => {
    const l0 = defaultLayout();
    const target = groupOf(l0, 'layers')!.id;
    const l = place(l0, ['inspector'], { kind: 'group', groupId: target });
    expect(ids(l, 'right')).toEqual(['assets', 'layers+inspector']);
    expect(groupOf(l, 'inspector')!.active).toBe('inspector');
  });
  it('dropping a lone panel on its own group changes nothing', () => {
    const l0 = defaultLayout();
    const l = place(l0, ['assets'], { kind: 'group', groupId: groupOf(l0, 'assets')!.id });
    expect(ids(l, 'right')).toEqual(['assets', 'inspector', 'layers']);
  });
  it('moves a panel to the left sidebar and back', () => {
    const l = place(defaultLayout(), ['layers'], { kind: 'side', side: 'left', index: 0 });
    expect(ids(l, 'left')).toEqual(['layers']);
    expect(ids(l, 'right')).toEqual(['assets', 'inspector']);
    const back = place(l, ['layers'], { kind: 'side', side: 'right', index: 0 });
    expect(ids(back, 'right')).toEqual(['layers', 'assets', 'inspector']);
    expect(ids(back, 'left')).toEqual([]);
  });
  it('reordering within one column keeps the insertion point after the source is removed', () => {
    const l = place(defaultLayout(), ['assets'], { kind: 'side', side: 'right', index: 3 });
    expect(ids(l, 'right')).toEqual(['inspector', 'layers', 'assets']);
  });
  it('floats, hides and reveals panels; every panel exists in exactly one place', () => {
    let l = floatPanels(defaultLayout(), ['inspector'], 50, 60);
    expect(l.floats).toHaveLength(1);
    expect(ids(l, 'right')).toEqual(['assets', 'layers']);
    l = hidePanel(l, 'inspector');
    expect(isVisible(l, 'inspector')).toBe(false);
    expect(l.floats).toHaveLength(0);
    l = showPanel(l, 'inspector');
    expect(ids(l, 'right')).toEqual(['assets', 'layers', 'inspector']);
    const all = [...l.left, ...l.right, ...l.floats].flatMap((g) => g.tabs);
    expect(new Set(all).size).toBe(all.length);
  });
  it('a sidebar can be left with just one panel', () => {
    let l = hidePanel(defaultLayout(), 'assets');
    l = hidePanel(l, 'layers');
    expect(ids(l, 'right')).toEqual(['inspector']);
  });
  it('resizes splitters within limits and clamps sidebar width', () => {
    const l0 = defaultLayout();
    const l = resizeSplit(l0, 'right', 0, 99);
    expect(l.right[1].weight).toBeGreaterThanOrEqual(0.25);
    expect(l.right[0].weight + l.right[1].weight).toBeCloseTo(l0.right[0].weight + l0.right[1].weight);
    expect(setSideWidth(l0, 'right', 5000).rightW).toBe(640);
    expect(setSideWidth(l0, 'right', 10).rightW).toBe(220);
  });
  it('keeps floating windows a minimum size', () => {
    const l = floatPanels(defaultLayout(), ['layers'], 10, 10);
    expect(moveFloat(l, l.floats[0].id, 0, 0, 5, 5).floats[0]).toMatchObject({ w: 220, h: 140 });
  });
  it('normalizes damaged stored layouts', () => {
    expect(ids(normalizeLayout(null), 'right')).toEqual(['assets', 'inspector', 'layers']);
    expect(ids(normalizeLayout({ right: [{ tabs: ['layers', 'bogus', 'layers'] }, { tabs: ['layers'] }], left: 3, floats: 'x' }), 'right')).toEqual(['layers']);
    expect(normalizeLayout({ right: [] }).right).toEqual([]);
  });
});
