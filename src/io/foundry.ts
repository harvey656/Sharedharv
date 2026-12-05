import type { MapDoc, Pt } from '../core/types';
import { occluderPaths, type AssetLookup } from '../core/elements';
import { collectCuts, cutPolyline } from '../core/portals';
import { DEG, rotatePoint } from '../core/geometry';

export interface FoundryOptions {
  /** Where the background image will live in Foundry's data folder, e.g. "maps/crypt.webp". */
  imagePath: string;
  /** Pixels per square in the exported image. */
  ppi: number;
  /** The image already contains the lighting: skip lights and darkness so it isn't applied twice. */
  bakedLighting: boolean;
  /** Distance represented by one square. */
  distance?: number;
  units?: string;
}

interface Wall { c: [number, number, number, number]; move: number; sense: number; door: number; ds: number }

// Foundry wall restriction values.
const NONE = 0, LIMITED = 10, NORMAL = 20;

/**
 * Builds a Foundry VTT Scene (import via the scene's "Import Data"). Coordinates are image pixels at `ppi`.
 * Fields for v10+ and the older flat names are both written; Foundry ignores what it does not use.
 */
export function buildFoundryScene(doc: MapDoc, assets: AssetLookup, o: FoundryOptions) {
  const k = o.ppi / doc.gridSize;
  const px = (p: Pt) => [Math.round(p.x * k * 100) / 100, Math.round(p.y * k * 100) / 100] as const;
  const walls: Wall[] = [];
  const lights: unknown[] = [];
  const cuts = collectCuts(doc);
  const dist = o.distance ?? 5;

  const addLine = (pts: Pt[], w: Omit<Wall, 'c'>) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = px(pts[i]), [x2, y2] = px(pts[i + 1]);
      if (x1 !== x2 || y1 !== y2) walls.push({ c: [x1, y1, x2, y2], ...w });
    }
  };

  for (let li = doc.layers.length - 1; li >= 0; li--) {
    const layer = doc.layers[li];
    if (!layer.visible) continue;
    for (const el of layer.elements) {
      if (el.hidden) continue;
      if (el.type === 'light' || (el.type === 'emitter' && el.lightRadius > 0)) {
        if (o.bakedLighting) continue;
        const e = el.type === 'light' ? el : { x: el.x, y: el.y, radius: el.lightRadius, color: el.lightColor, intensity: 0.9 };
        const dim = (e.radius / doc.gridSize) * dist;
        const [x, y] = px(e);
        lights.push({
          x, y, rotation: 0, walls: true, vision: false, hidden: false,
          config: { alpha: Math.min(1, 0.35 * (e.intensity ?? 1) + 0.15), angle: 360, bright: Math.round(dim / 2 * 10) / 10, dim: Math.round(dim * 10) / 10, color: e.color, coloration: 1, luminosity: 0.5, attenuation: 0.5, animation: { type: null, speed: 5, intensity: 5 }, darkness: { min: 0, max: 1 } },
        });
        continue;
      }
      if (el.type === 'portal') {
        if (el.kind === 'arch' || el.kind === 'opening') continue; // open to everything
        const rot = (el.rotation || 0) * DEG;
        const a = rotatePoint({ x: -el.w / 2, y: 0 }, rot), b = rotatePoint({ x: el.w / 2, y: 0 }, rot);
        const pts = [{ x: el.x + a.x, y: el.y + a.y }, { x: el.x + b.x, y: el.y + b.y }];
        if (el.kind === 'window') addLine(pts, { move: NORMAL, sense: LIMITED, door: 0, ds: 0 });
        else addLine(pts, { move: NORMAL, sense: NORMAL, door: el.kind === 'secret' ? 2 : 1, ds: el.open ? 1 : 0 });
        continue;
      }
      if (el.type === 'stamp' && assets.get(el.assetId)?.isDoor) { // door art placed as an object
        const rot = (el.rotation || 0) * DEG;
        const a = rotatePoint({ x: -el.w / 2, y: 0 }, rot), b = rotatePoint({ x: el.w / 2, y: 0 }, rot);
        addLine([{ x: el.x + a.x, y: el.y + a.y }, { x: el.x + b.x, y: el.y + b.y }], { move: NORMAL, sense: NORMAL, door: 1, ds: 0 });
        continue;
      }
      for (const path of occluderPaths(el, assets)) {
        if (path.kind === 'wall') for (const run of cutPolyline(path.pts, path.closed, cuts)) addLine(run, { move: NORMAL, sense: NORMAL, door: 0, ds: 0 });
        else { const pts = [...path.pts]; if (path.closed) pts.push(pts[0]); addLine(pts, { move: NONE, sense: NORMAL, door: 0, ds: 0 }); } // objects block sight, not movement
      }
    }
  }

  const width = Math.round(doc.cols * o.ppi), height = Math.round(doc.rows * o.ppi);
  const units = o.units ?? 'ft';
  const wallDocs = walls.map((w) => ({ ...w, dir: 0, light: w.sense, sight: w.sense, sound: w.move ? NORMAL : NONE, threshold: { light: null, sight: null, sound: null, attenuation: false }, flags: {} }));
  return {
    name: doc.title || 'Battlemap',
    active: false, navigation: false,
    img: o.imagePath, background: { src: o.imagePath },
    width, height, padding: 0, shiftX: 0, shiftY: 0,
    grid: { type: 1, size: Math.round(o.ppi), color: '#000000', alpha: 0.2, distance: dist, units },
    gridType: 1, gridDistance: dist, gridUnits: units,
    tokenVision: true, fogExploration: true,
    globalLight: o.bakedLighting, globalLightThreshold: null,
    darkness: o.bakedLighting ? 0 : Math.round(doc.ambientDarkness * 0.9 * 100) / 100,
    walls: wallDocs, lights, tokens: [], tiles: [], notes: [], drawings: [], sounds: [], templates: [],
    flags: { 'dungeon-studio': { source: 'Dungeon Studio Pro' } },
  };
}
