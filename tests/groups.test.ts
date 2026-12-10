import { describe, expect, it } from 'vitest';
import { createDoc, newLayer, normalizeDoc } from '../src/core/doc';
import { buildTree, groupOpacity, inGroup, moveItem, regroup, renameGroup, ungroup } from '../src/core/groups';
import type { Layer } from '../src/core/types';

const mk = (name: string, group = ''): Layer => newLayer(name, group);
const names = (ls: Layer[]) => ls.filter((l) => !l.global).map((l) => `${l.group ? l.group + ':' : ''}${l.name}`);

describe('nested groups', () => {
  it('builds a tree from paths', () => {
    const t = buildTree([mk('a', 'G'), mk('b', 'G/H'), mk('c')]);
    expect(t.map((n) => n.kind)).toEqual(['group', 'layer']);
    const g = t[0] as Extract<(typeof t)[number], { kind: 'group' }>;
    expect(g.children.map((n) => n.kind)).toEqual(['layer', 'group']);
    expect(g.layers).toHaveLength(2);
  });
  it('regroup makes members contiguous', () => {
    const ls = [mk('a', 'G'), mk('x'), mk('b', 'G')];
    regroup(ls);
    expect(names(ls)).toEqual(['G:a', 'G:b', 'x']);
  });
  it('moves a layer into a group and a group into another', () => {
    const ls = [mk('a'), mk('b', 'G'), mk('c', 'H')];
    expect(moveItem(ls, undefined, { layer: ls[0].id }, { group: 'G', pos: 'into' })).toBe(true);
    expect(names(ls)).toEqual(['G:a', 'G:b', 'H:c']);
    expect(moveItem(ls, undefined, { group: 'H' }, { group: 'G', pos: 'into' })).toBe(true);
    expect(names(ls)).toEqual(['G/H:c', 'G:a', 'G:b'].sort((x, y) => names(ls).indexOf(x) - names(ls).indexOf(y)));
    expect(ls.find((l) => l.name === 'c')!.group).toBe('G/H');
  });
  it('refuses to move a group into itself', () => {
    const ls = [mk('a', 'G'), mk('b', 'G/H')];
    expect(moveItem(ls, undefined, { group: 'G' }, { group: 'G/H', pos: 'into' })).toBe(false);
  });
  it('rename and ungroup keep look settings and children', () => {
    const ls = [mk('a', 'G'), mk('b', 'G/H')];
    const props = { G: { opacity: 50 }, 'G/H': { opacity: 40 } };
    expect(renameGroup(ls, props, 'G', 'Z')).toBe(true);
    expect(ls.map((l) => l.group)).toEqual(['Z', 'Z/H']);
    expect(props).toEqual({ Z: { opacity: 50 }, 'Z/H': { opacity: 40 } });
    ungroup(ls, props, 'Z');
    expect(ls.map((l) => l.group)).toEqual(['', 'H']);
    expect(props).toEqual({});
  });
  it('group opacity multiplies down the tree', () => {
    const l = mk('b', 'G/H');
    expect(groupOpacity({ groups: { G: { opacity: 50 }, 'G/H': { opacity: 50 } } }, l)).toBeCloseTo(0.25);
    expect(inGroup(l, 'G')).toBe(true);
    expect(inGroup(l, 'GG')).toBe(false);
  });
  it('survives save and load', () => {
    const d = createDoc();
    d.layers.push(newLayer('x', 'A/B'));
    d.groups = { 'A/B': { opacity: 30, blend: 'multiply' }, gone: { opacity: 10 } };
    const back = normalizeDoc(JSON.parse(JSON.stringify(d)));
    expect(back.groups).toEqual({ 'A/B': { opacity: 30, blend: 'multiply' } });
    expect(back.layers.some((l) => l.group === 'A/B')).toBe(true);
  });
});

describe('clip and masks in documents', () => {
  const png = 'data:image/png;base64,AAAA';
  it('keeps clip and valid masks, drops junk', () => {
    const d = normalizeDoc({ layers: [{ name: 'a', clip: true, mask: png, elements: [] }, { name: 'b', clip: 'yes', mask: 'http://evil/x.png', elements: [] }], groups: {} });
    const t = d.layers.filter((l) => !l.global);
    expect(t[0].clip).toBe(true);
    expect(t[0].mask).toBe(png);
    expect(t[1].clip).toBeUndefined();
    expect(t[1].mask).toBeUndefined();
  });
  it('keeps group masks and drops masks of missing groups', () => {
    const d = normalizeDoc({ layers: [{ name: 'a', group: 'G', elements: [] }], groups: { G: { mask: png }, Z: { mask: png } } });
    expect(d.groups).toEqual({ G: { mask: png } });
  });
});
