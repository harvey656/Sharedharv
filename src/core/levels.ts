import type { Layer, Level, MapDoc } from './types';
import { newLayer } from './doc';
import { uid } from './ids';

export const levelCount = (d: MapDoc): number => d.levels?.length ?? 1;
export const levelIndex = (d: MapDoc): number => (d.levels ? d.activeLevel ?? 0 : 0);
export const levelName = (d: MapDoc, i: number): string => d.levels?.[i]?.name ?? 'Level 1';

/** Layers of any level (the active one is `doc.layers`). */
export function layersOfLevel(d: MapDoc, i: number): Layer[] {
  if (!d.levels) return d.layers;
  return i === levelIndex(d) ? d.layers : d.levels[i]?.layers ?? [];
}

/** A view of the document showing one level (shares layer objects; never mutate it). */
export function levelDoc(d: MapDoc, i: number): MapDoc {
  return i === levelIndex(d) ? d : { ...d, layers: layersOfLevel(d, i), levels: undefined, activeLevel: undefined };
}

function ensure(d: MapDoc): Level[] {
  if (!d.levels) { d.levels = [{ id: uid('lvl'), name: 'Level 1', layers: d.layers }]; d.activeLevel = 0; }
  return d.levels;
}

/** Writes the working layers back into the level list before switching away. */
function sync(d: MapDoc): void { if (d.levels) d.levels[levelIndex(d)].layers = d.layers; }

export function cloneLayers(layers: Layer[]): Layer[] {
  return structuredClone(layers).map((l) => ({ ...l, id: uid('lyr'), elements: l.elements.map((e) => ({ ...e, id: uid() })) }));
}

export function switchLevel(d: MapDoc, i: number): boolean {
  if (!d.levels || i < 0 || i >= d.levels.length || i === levelIndex(d)) return false;
  sync(d);
  d.activeLevel = i;
  d.layers = d.levels[i].layers;
  return true;
}

/** Adds a level after the active one — empty (same layer names) or a copy of it — and switches to it. */
export function addLevel(d: MapDoc, copy: boolean): number {
  const levels = ensure(d);
  sync(d);
  const at = levelIndex(d) + 1;
  const layers = copy ? cloneLayers(d.layers) : d.layers.map((l) => ({ ...newLayer(l.name, l.group), ...(l.global ? { global: l.global } : {}), blendMode: l.blendMode, opacity: l.opacity }));
  levels.splice(at, 0, { id: uid('lvl'), name: nextName(levels), layers });
  d.activeLevel = at;
  d.layers = layers;
  return at;
}

function nextName(levels: Level[]): string {
  let n = levels.length + 1;
  while (levels.some((l) => l.name === `Level ${n}`)) n++;
  return `Level ${n}`;
}

export function removeLevel(d: MapDoc, i: number): boolean {
  if (!d.levels || d.levels.length < 2 || i < 0 || i >= d.levels.length) return false;
  sync(d);
  const active = levelIndex(d);
  d.levels.splice(i, 1);
  if (d.levels.length === 1) { d.layers = d.levels[0].layers; delete d.levels; delete d.activeLevel; return true; }
  const next = i < active ? active - 1 : Math.min(active, d.levels.length - 1);
  d.activeLevel = next;
  d.layers = d.levels[next].layers;
  return true;
}

export function renameLevel(d: MapDoc, i: number, name: string): void {
  const n = name.trim().slice(0, 60);
  if (!d.levels || !n || !d.levels[i]) return;
  d.levels[i].name = n;
}

export function levelHasContent(d: MapDoc, i: number): boolean {
  return layersOfLevel(d, i).some((l) => l.elements.length > 0);
}

/** Serializable copy without the (redundant) saved copy of the active level's layers. */
export function stripActive(d: MapDoc): MapDoc {
  if (!d.levels) return d;
  const active = levelIndex(d);
  return { ...d, levels: d.levels.map((lv, i) => (i === active ? { ...lv, layers: [] } : lv)) };
}

/** Re-links the active level after a document was parsed from a snapshot. */
export function relinkActive(d: MapDoc): MapDoc {
  if (d.levels) d.levels[levelIndex(d)].layers = d.layers;
  return d;
}
