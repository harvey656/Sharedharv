import type { MapDoc, StairsEl } from './types';
import { makeStairs } from './elements';
import { uid } from './ids';
import { levelCount, levelIndex, layersOfLevel } from './levels';

/** Level a staircase leads to, if that level exists. */
export function stairsTarget(doc: MapDoc, el: StairsEl): number | null {
  const t = levelIndex(doc) + (el.dir === 'up' ? 1 : -1);
  return t >= 0 && t < levelCount(doc) ? t : null;
}

/** Where the linked partner of `el` lives (level index + element), if it exists. */
export function findLinked(doc: MapDoc, el: StairsEl): { level: number; el: StairsEl } | null {
  if (!el.linkId) return null;
  for (let i = 0; i < levelCount(doc); i++) {
    for (const l of layersOfLevel(doc, i)) {
      for (const e of l.elements) if (e.type === 'stairs' && e.linkId === el.linkId && e.id !== el.id) return { level: i, el: e };
    }
  }
  return null;
}

/**
 * Creates the matching flight on the adjacent level: same footprint, opposite direction, turned around
 * (you arrive at the far end of the run). Both get a shared link id. Returns false when there is no such level.
 */
export function addStairsCounterpart(doc: MapDoc, el: StairsEl): boolean {
  const t = stairsTarget(doc, el);
  if (t === null || findLinked(doc, el)) return false;
  const layers = layersOfLevel(doc, t).filter((l) => !l.locked);
  const layer = layers.find((l) => /room|floor/i.test(l.name)) ?? layers[0];
  if (!layer) return false;
  el.linkId ??= uid();
  layer.elements.push(makeStairs({
    x: el.x, y: el.y, w: el.w, h: el.h, steps: el.steps, style: el.style,
    rotation: (el.rotation + 180) % 360, dir: el.dir === 'up' ? 'down' : 'up', linkId: el.linkId,
  }));
  return true;
}
