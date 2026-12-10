import { firstTreeIndex, globalLayer, treeLayers } from '../core/layers';
import type { Editor } from '../core/editor';
import { newLayer } from '../core/doc';
import { buildElements, type GenMap } from '../core/gen/model';
import { makeStamp } from '../core/elements';
import type { MapElement } from '../core/types';
import { assetPrefs } from '../assets/prefs';

export interface CreateOpts { floor: string; wall: string; labels: boolean; mode: 'new' | 'add'; title?: string }

async function imageAsset(ed: Editor, map: GenMap): Promise<string | null> {
  if (!map.image) return null;
  const bin = atob(map.image.base64.replace(/^data:[^,]+,/, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const file = new File([bytes], `${map.title}.png`, { type: map.image.mime });
  const { added } = await ed.assets.importEntries([{ file, path: [] }], {
    category: 'objects', force: true, folder: 'Imported maps', autoDetect: false, blocksLight: false, tileSquares: 2, gridSize: ed.doc.gridSize, name: map.title,
  });
  if (added[0]) assetPrefs.touch(added[0].id);
  return added[0]?.id ?? null;
}

/** Turns a GenMap into a new map, or adds it to the open one as four new layers. */
export async function createFromGen(ed: Editor, map: GenMap, o: CreateOpts): Promise<void> {
  const art = await imageAsset(ed, map);
  const fresh = o.mode === 'new';
  const grid = fresh ? 70 : ed.doc.gridSize;
  const built = buildElements(map, { gridSize: grid, floor: o.floor, wall: o.wall, labels: o.labels, invisibleWalls: !!art });
  const base: MapElement[] = [...built.base];
  if (art) base.unshift(makeStamp({ assetId: art, x: (map.cols * grid) / 2, y: (map.rows * grid) / 2, w: map.cols * grid, h: map.rows * grid, height: 0, dropShadow: false, blocksLight: false }));
  if (fresh) {
    ed.newDocument({ title: o.title || map.title, cols: Math.max(8, map.cols), rows: Math.max(8, map.rows), gridSize: grid, baseFill: null });
    const T = treeLayers(ed.doc.layers), G = (k: 'lighting' | 'placeables') => globalLayer(ed.doc.layers, k)!;
    T[T.length - 1].elements.push(...base); T[0].elements.push(...built.walls); G('placeables').elements.push(...built.props); G('lighting').elements.push(...built.lights);
  } else {
    if (map.cols > ed.doc.cols || map.rows > ed.doc.rows) ed.resizeMap(Math.max(map.cols, ed.doc.cols), Math.max(map.rows, ed.doc.rows));
    const group = `Imported: ${map.title}`;
    // tree layers listed top→bottom: walls, floors; props and lights go to their global layers
    ed.doc.layers.splice(firstTreeIndex(ed.doc.layers), 0, newLayer(`${map.title} walls`, group, built.walls), newLayer(`${map.title} floors`, group, base));
    globalLayer(ed.doc.layers, 'placeables')!.elements.push(...built.props); globalLayer(ed.doc.layers, 'lighting')!.elements.push(...built.lights);
  }
  ed.commit();
  ed.fitToScreen();
  ed.toast(`Created “${map.title}”: ${map.floors.length + map.polys.length} floors, ${built.walls.length} walls and doors`);
}
