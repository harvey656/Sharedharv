import type { Layer, MapDoc, MapElement } from './types';
import { newLayer } from './doc';

/** Global layers: one each per level, pinned above the layer tree, filled automatically by element type. */
export type GlobalKind = 'lighting' | 'fx' | 'placeables';
export const GLOBALS: { kind: GlobalKind; name: string; types: MapElement['type'][] }[] = [
  { kind: 'lighting', name: 'Lighting', types: ['light'] },
  { kind: 'fx', name: 'Effects', types: ['emitter'] },
  { kind: 'placeables', name: 'Placeables', types: ['stamp', 'portal', 'stairs', 'label'] },
];
/** What a tree layer never keeps: these always live in their global layer. */
const ALWAYS_GLOBAL = new Set<MapElement['type']>(['light', 'emitter', 'label']);

export const isGlobal = (l: Layer): boolean => !!l.global;
export const globalKindOf = (el: MapElement): GlobalKind | null => GLOBALS.find((g) => g.types.includes(el.type))?.kind ?? null;
export const globalLayer = (layers: Layer[], kind: GlobalKind): Layer | undefined => layers.find((l) => l.global === kind);
export const treeLayers = (layers: Layer[]): Layer[] => layers.filter((l) => !l.global);

/**
 * Makes sure every global layer exists and sits on top, a tree layer exists, and lights, effects and labels
 * are in their global layer. Safe to run on any layer list, any number of times.
 */
export function ensureGlobals(layers: Layer[]): Layer[] {
  const globals: Layer[] = GLOBALS.map((g) => {
    const found = layers.find((l) => l.global === g.kind);
    if (found) { found.name = g.name; found.group = ''; return found; }
    const l = newLayer(g.name, '');
    l.global = g.kind;
    return l;
  });
  const tree = layers.filter((l) => !l.global);
  if (!tree.length) tree.push(newLayer('Rooms & Walls', 'Architecture'));
  for (const t of tree) {
    const keep: MapElement[] = [];
    for (const el of t.elements) {
      const k = ALWAYS_GLOBAL.has(el.type) ? globalKindOf(el) : null;
      if (k) globals.find((g) => g.global === k)!.elements.push(el); else keep.push(el);
    }
    t.elements = keep;
  }
  // a global layer never holds a type that belongs elsewhere
  for (const g of globals) {
    const keep: MapElement[] = [];
    for (const el of g.elements) {
      const k = globalKindOf(el);
      if (k === g.global) keep.push(el); else if (k) globals.find((x) => x.global === k)!.elements.push(el); else tree[0].elements.push(el);
    }
    g.elements = keep;
  }
  layers.splice(0, layers.length, ...globals, ...tree);
  return layers;
}

/** The layer a new element should be filed in: its global layer, or the active tree layer (else the first usable one). */
export function routeLayer(doc: Pick<MapDoc, 'layers'>, el: MapElement, activeId: string): Layer | undefined {
  const k = globalKindOf(el);
  if (k) return globalLayer(doc.layers, k);
  const active = doc.layers.find((l) => l.id === activeId);
  if (active && !active.global) return active;
  const tree = treeLayers(doc.layers);
  return tree.find((l) => !l.locked && /room|floor/i.test(l.name)) ?? tree.find((l) => !l.locked) ?? tree[0];
}

/** Where a fresh tree layer goes: just below the global layers. */
export const firstTreeIndex = (layers: Layer[]): number => { const i = layers.findIndex((l) => !l.global); return i < 0 ? layers.length : i; };
