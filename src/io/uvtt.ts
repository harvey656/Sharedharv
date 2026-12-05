import type { MapDoc, Pt } from '../core/types';
import { hexToRgb, DEG, rotatePoint } from '../core/geometry';
import { occluderPaths, type AssetLookup } from '../core/elements';
import { collectCuts, cutPolyline } from '../core/portals';

/** Universal VTT (.dd2vtt / .uvtt) — read by Foundry (via module), Roll20 Pro tools, Fantasy Grounds, Arkenforge, etc. */
export interface UniversalVTT {
  format: number;
  resolution: { map_origin: Pt; map_size: Pt; pixels_per_grid: number };
  line_of_sight: Pt[][];
  objects_line_of_sight: Pt[][];
  portals: { position: Pt; bounds: Pt[]; rotation: number; closed: boolean; freestanding: boolean }[];
  environment: { baked_lighting: boolean; ambient_light: string };
  lights: { position: Pt; range: number; intensity: number; color: string; shadows: boolean }[];
  image: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const argb = (hex: string) => {
  const { r, g, b } = hexToRgb(hex);
  return 'ff' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
};

/** Builds the metadata. All coordinates are in grid squares, as the format requires. */
export function buildUvtt(doc: MapDoc, assets: AssetLookup, ppi: number, imageBase64: string, bakedLighting: boolean): UniversalVTT {
  const g = doc.gridSize;
  const toGrid = (p: Pt): Pt => ({ x: r2(p.x / g), y: r2(p.y / g) });
  const los: Pt[][] = [], objLos: Pt[][] = [];
  const portals: UniversalVTT['portals'] = [];
  const lights: UniversalVTT['lights'] = [];
  const cuts = collectCuts(doc);

  for (let li = doc.layers.length - 1; li >= 0; li--) {
    const layer = doc.layers[li];
    if (!layer.visible) continue;
    for (const el of layer.elements) {
      if (el.hidden) continue;
      if (el.type === 'light') {
        lights.push({ position: toGrid(el), range: r2(el.radius / g), intensity: r2(el.intensity ?? 1), color: argb(el.color), shadows: true });
        continue;
      }
      if (el.type === 'portal') {
        // Windows and openings don't block movement-sight in a way VTTs model; doors/gates/secret doors are portals.
        if (el.kind === 'window' || el.kind === 'arch' || el.kind === 'opening') continue;
        const rot = (el.rotation || 0) * DEG;
        const a = rotatePoint({ x: -el.w / 2, y: 0 }, rot), b = rotatePoint({ x: el.w / 2, y: 0 }, rot);
        portals.push({
          position: toGrid(el),
          bounds: [toGrid({ x: el.x + a.x, y: el.y + a.y }), toGrid({ x: el.x + b.x, y: el.y + b.y })],
          rotation: r2(rot), closed: !el.open, freestanding: false,
        });
        continue;
      }
      if (el.type === 'stamp' && assets.get(el.assetId)?.isDoor) {
        const rot = (el.rotation || 0) * DEG;
        const a = rotatePoint({ x: -el.w / 2, y: 0 }, rot), b = rotatePoint({ x: el.w / 2, y: 0 }, rot);
        portals.push({
          position: toGrid(el),
          bounds: [toGrid({ x: el.x + a.x, y: el.y + a.y }), toGrid({ x: el.x + b.x, y: el.y + b.y })],
          rotation: r2(rot), closed: true, freestanding: false,
        });
        continue;
      }
      for (const path of occluderPaths(el, assets)) {
        if (path.kind === 'wall') {
          for (const run of cutPolyline(path.pts, path.closed, cuts)) los.push(run.map(toGrid));
          continue;
        }
        const pts = path.pts.map(toGrid);
        if (path.closed) pts.push(pts[0]);
        objLos.push(pts);
      }
    }
  }

  const ambient = hexToRgb(doc.ambientColor);
  const d = doc.ambientDarkness;
  const lvl = (c: number) => Math.round(255 * (1 - d) + c * d).toString(16).padStart(2, '0');
  return {
    format: 0.3,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: doc.cols, y: doc.rows }, pixels_per_grid: ppi },
    line_of_sight: los, objects_line_of_sight: objLos, portals,
    environment: { baked_lighting: bakedLighting, ambient_light: 'ff' + lvl(ambient.r) + lvl(ambient.g) + lvl(ambient.b) },
    lights, image: imageBase64,
  };
}
