import { describe, expect, it } from 'vitest';
import { planImport } from '../src/core/packs';
import { readZip, writeZip } from '../src/core/zip';

const f = (p: string) => { const parts = p.split('/'); return { path: parts.slice(0, -1), name: parts[parts.length - 1] }; };
const reader = (m: Record<string, string>, files: { path: string[]; name: string }[]) => async (i: number) => m[[...files[i].path, files[i].name].join('/')] ?? '';

describe('zip', () => {
  it('round-trips stored and deflated entries', async () => {
    const text = new TextEncoder().encode('hello zip '.repeat(200));
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    const blob = await writeZip([{ path: 'a/notes.txt', data: text }, { path: 'a/b/img.png', data: png }]);
    const list = await readZip(blob);
    expect(list.map((e) => e.path)).toEqual(['a/notes.txt', 'a/b/img.png']);
    expect(await list[0].data()).toEqual(text);
    expect(await list[1].data()).toEqual(png);
  });
  it('rejects non-zip data with a readable error', async () => {
    await expect(readZip(new Blob(['nope']))).rejects.toThrow(/not a ZIP/);
  });
});

describe('pack detection', () => {
  it('reads a Dungeondraft pack folder', async () => {
    const files = ['My Pack/pack.json', 'My Pack/textures/objects/Furniture/chair.png', 'My Pack/textures/walls/brick.png', 'My Pack/textures/portals/door.png', 'My Pack/textures/paths/dirt.png', 'My Pack/data/default.dungeondraft_tags'].map(f);
    const plan = await planImport(files, reader({ 'My Pack/pack.json': '{"id":"abc","name":"Rustic"}' }, files));
    expect(plan.kind).toBe('dungeondraft');
    expect(plan.name).toBe('Rustic');
    const cats = Object.fromEntries(plan.items.map((i) => [files[i.index].name, i.hint]));
    expect(cats['chair.png']).toMatchObject({ category: 'objects', ppg: 256, folder: ['Rustic', 'Furniture'] });
    expect(cats['brick.png'].category).toBe('walls');
    expect(cats['door.png'].category).toBe('portals');
    expect(cats['dirt.png'].category).toBe('tiles');
    expect(Object.keys(plan.skipped).length + plan.notes.length).toBe(0); // tags data file is metadata, not a problem
  });

  it('reads a Foundry module, fitting tokens to one square', async () => {
    const files = ['mod/module.json', 'mod/assets/tokens/orc.webp', 'mod/assets/tiles/floors/slate.png', 'mod/sounds/hit.ogg'].map(f);
    const plan = await planImport(files, reader({ 'mod/module.json': '{"id":"m","title":"Monsters"}' }, files));
    expect(plan.kind).toBe('foundry');
    const by = Object.fromEntries(plan.items.map((i) => [files[i.index].name, i.hint]));
    expect(by['orc.webp']).toMatchObject({ category: 'objects', fit: 1 });
    expect(by['slate.png'].category).toBe('tiles');
    expect(plan.skipped['.ogg']).toBe(1);
  });

  it('flags ProFantasy proprietary files and classifies fills and symbols', async () => {
    const files = ['CC3/Fill Styles/Bitmaps/stone.png', 'CC3/Symbol Catalogs/Dungeon/Furniture/bed.png', 'CC3/Symbols/dungeon.fsc'].map(f);
    const plan = await planImport(files, async () => '');
    expect(plan.kind).toBe('profantasy');
    const by = Object.fromEntries(plan.items.map((i) => [files[i.index].name, i.hint.category]));
    expect(by['stone.png']).toBe('tiles');
    expect(by['bed.png']).toBe('objects');
    expect(plan.notes.join(' ')).toMatch(/proprietary/);
  });

  it('restores metadata from a Dungeon Studio pack', async () => {
    const files = ['pack.json', 'objects/Props/barrel.png'].map(f);
    const manifest = JSON.stringify({ format: 'dungeon-studio-pack', name: 'x', assets: [{ path: 'objects/Props/barrel.png', name: 'Barrel', category: 'objects', folder: 'Props', w: 40, h: 40 }] });
    const plan = await planImport(files, reader({ 'pack.json': manifest }, files));
    expect(plan.kind).toBe('studio');
    expect(plan.items[0].hint).toMatchObject({ category: 'objects', folder: ['Props'] });
    expect(plan.items[0].hint.meta).toMatchObject({ name: 'Barrel', w: 40 });
  });

  it('plain folders fall back to name-based sorting and skips junk', async () => {
    const files = ['Dungeon/Doors/oak.png', 'Dungeon/Floors/slate.png', 'Dungeon/.DS_Store', '__MACOSX/x.png'].map(f);
    const plan = await planImport(files, async () => '');
    expect(plan.kind).toBe('generic');
    expect(plan.items.map((i) => i.hint.category).sort()).toEqual(['portals', 'tiles']);
  });

  it('companion atlas json produces frame rectangles', async () => {
    const files = ['sheet.png', 'sheet.json'].map(f);
    const atlas = JSON.stringify({ frames: { 'a.png': { frame: { x: 0, y: 0, w: 32, h: 32 } }, 'b.png': { frame: { x: 32, y: 0, w: 32, h: 32 } } } });
    const plan = await planImport(files, reader({ 'sheet.json': atlas }, files));
    expect(plan.items[0].hint.atlas?.map((r) => r.name)).toEqual(['a', 'b']);
  });
});
