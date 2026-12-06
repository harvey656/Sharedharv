import { describe, expect, it } from 'vitest';
import { planImport } from '../src/core/packs';

const plan = (folder: string) => planImport([{ path: [folder], name: 'a.png' }], async () => '', 'auto', 'tiles');

describe('folder-name classification', () => {
  it('matches whole words only', async () => {
    expect((await plan('Fireplace')).items[0].hint.category).toBe('tiles'); // not "fire"
    expect((await plan('Footsteps in mud')).items[0].hint.category).toBe('tiles');
    expect((await plan('Campfire')).items[0].hint.category).toBe('tiles');
  });
  it('still recognises real type folders, singular or plural', async () => {
    expect((await plan('Torches')).items[0].hint.category).toBe('lights');
    expect((await plan('Doors')).items[0].hint.category).toBe('portals');
    expect((await plan('Fire')).items[0].hint.category).toBe('fx');
    expect((await plan('Stone walls')).items[0].hint.category).toBe('walls');
  });
});
