import type {
  Material, BoxEl, Layer, LabelEl, LightEl, MapDoc, MapElement, PortalEl, StairsEl, EmitterEl, FxParams, Pt, PolygonEl, ShadowShape, StampEl, TerrainEl, WallBoxEl, WallEl, WallPathEl,
} from './types';
import { DEG, boundsOfPoints, pointInPolygon, pointToSegmentDist, rotatePoint, type Rect } from './geometry';
import { uid } from './ids';
import { labelBox, labelCorners } from './labels';
import { CUSTOM_FX as DEFAULT_FX, fxFootprint, fxHit, fxLayers, fxLights } from './fx';
import { distToPolyline, flattenPath } from './path';
import { materialOf } from './material';
import { PORTAL_DEFAULTS, collectCuts, cutSegment, portalBlocker, portalCorners } from './portals';

/** What the core needs to know about an asset (kept tiny so core stays DOM-free and testable). */
export interface AssetMeta {
  w?: number; h?: number;
  shadowShape?: ShadowShape;
  contour?: Pt[] | null;
  isDoor?: boolean;
  material?: Material;
}
export interface AssetLookup { get(id: string): AssetMeta | undefined }

export const WALL_DEFAULT_HEIGHT = 10;

export function elevation(el: MapElement): number {
  return el.height ?? (el.type === 'wall' || el.type === 'wallbox' || el.type === 'wallpath' || el.type === 'portal' ? WALL_DEFAULT_HEIGHT : 0);
}

/** Stable ascending-height order used for drawing and hit-testing inside a layer. */
export function sortedByHeight(elements: MapElement[]): MapElement[] {
  return elements
    .map((el, i) => ({ el, i }))
    .sort((a, b) => elevation(a.el) - elevation(b.el) || a.i - b.i)
    .map((e) => e.el);
}

export function findElement(doc: MapDoc, id: string): { el: MapElement; layer: Layer } | null {
  for (const layer of doc.layers) {
    const el = layer.elements.find((e) => e.id === id);
    if (el) return { el, layer };
  }
  return null;
}

export function allElements(doc: MapDoc): MapElement[] {
  return doc.layers.flatMap((l) => l.elements);
}

// ---------------------------------------------------------------- factories

type Common = Pick<MapElement, 'opacity' | 'height' | 'dropShadow' | 'shadowBlur' | 'blocksLight'>;
const common = (o: Partial<Common> = {}): Common => ({
  opacity: 100, height: 0, dropShadow: false, shadowBlur: 12, blocksLight: false, ...o,
});

export function makeBox(p: Partial<BoxEl> & Pick<BoxEl, 'x' | 'y' | 'w' | 'h' | 'assetId'>): BoxEl {
  return { id: uid(), type: 'box', wallAssetId: 'wall_stone', autoWall: false, wallThickness: 14, ...common({ shadowBlur: 16 }), ...p };
}
export function makePolygon(p: Partial<PolygonEl> & Pick<PolygonEl, 'points' | 'assetId'>): PolygonEl {
  return { id: uid(), type: 'polygon', wallAssetId: 'wall_stone', autoWall: false, wallThickness: 14, ...common({ shadowBlur: 16 }), ...p };
}
export function makeWallBox(p: Partial<WallBoxEl> & Pick<WallBoxEl, 'x' | 'y' | 'w' | 'h' | 'assetId'>): WallBoxEl {
  return { id: uid(), type: 'wallbox', thickness: 14, ...common({ height: 10, dropShadow: true, shadowBlur: 16, blocksLight: true }), ...p };
}
export function makeWall(p: Partial<WallEl> & Pick<WallEl, 'x1' | 'y1' | 'x2' | 'y2' | 'assetId'>): WallEl {
  return { id: uid(), type: 'wall', thickness: 14, ...common({ height: 10, dropShadow: true, shadowBlur: 14, blocksLight: true }), ...p };
}
export function makeWallPath(p: Partial<WallPathEl> & Pick<WallPathEl, 'points' | 'assetId'>): WallPathEl {
  return { id: uid(), type: 'wallpath', closed: false, smooth: false, thickness: 14, ...common({ height: 10, dropShadow: true, shadowBlur: 14, blocksLight: true }), ...p };
}
export function makePortal(p: Partial<PortalEl> & Pick<PortalEl, 'x' | 'y'>): PortalEl {
  const kind = p.kind ?? 'door';
  const d = PORTAL_DEFAULTS[kind];
  return {
    id: uid(), type: 'portal', rotation: 0, w: 70, thickness: 14, kind, style: d.style, open: false, flip: false, cutsWall: d.cutsWall, color: d.color,
    ...common({ height: 10, dropShadow: false, blocksLight: d.blocksLight }), ...p,
  };
}
export function makeStairs(p: Partial<StairsEl> & Pick<StairsEl, 'x' | 'y'>): StairsEl {
  const h = p.h ?? 140;
  return { id: uid(), type: 'stairs', rotation: 0, w: 140, h, dir: 'up', style: 'stone', steps: Math.max(3, Math.round(h / 20)), ...common({ height: 0, dropShadow: false, blocksLight: false }), ...p };
}
export function makeEmitter(p: Partial<EmitterEl> & Pick<EmitterEl, 'x' | 'y' | 'assetId'> & Partial<FxParams>): EmitterEl {
  return { id: uid(), type: 'emitter', seed: Math.floor(Math.random() * 1e9), ...DEFAULT_FX, ...common({ height: 0, dropShadow: false, blocksLight: false }), ...p };
}
export function makeLabel(p: Partial<LabelEl> & Pick<LabelEl, 'x' | 'y'>): LabelEl {
  return {
    id: uid(), type: 'label', text: 'Label', size: 28, color: '#f5f1e6', outline: '#000000', font: 'serif', bold: true,
    rotation: 0, aboveLight: true, gmOnly: false, ...common(), ...p,
  };
}
export function makeTerrain(p: Partial<TerrainEl> & Pick<TerrainEl, 'points' | 'assetId'>): TerrainEl {
  return { id: uid(), type: 'terrain', brushTip: 'soft', brushSize: 120, softness: 0.65, ...common(), ...p };
}
export function makeStamp(p: Partial<StampEl> & Pick<StampEl, 'x' | 'y' | 'assetId'>): StampEl {
  return { id: uid(), type: 'stamp', w: 70, h: 70, rotation: 0, shadowShape: 'auto', ...common({ height: 5, dropShadow: true, blocksLight: true }), ...p };
}
export function makeLight(p: Partial<LightEl> & Pick<LightEl, 'x' | 'y'>): LightEl {
  return { id: uid(), type: 'light', color: '#ff9838', radius: 280, intensity: 1, size: 10, ...common({ height: 7 }), ...p };
}

export function cloneElement<T extends MapElement>(el: T, newId = true): T {
  const c = structuredClone(el);
  if (newId) c.id = uid();
  return c;
}

export function typeLabel(el: MapElement): string {
  switch (el.type) {
    case 'box': return 'Room Floor';
    case 'polygon': return 'Polygon Floor';
    case 'wallbox': return 'Wall Box';
    case 'wall': return 'Wall';
    case 'wallpath': return el.smooth ? 'Curved Wall' : 'Wall Path';
    case 'portal': return { door: 'Door', double: 'Double Door', window: 'Window', arch: 'Archway', gate: 'Portcullis', secret: 'Secret Door', opening: 'Opening' }[el.kind];
    case 'terrain': return 'Terrain Stroke';
    case 'label': return 'Label';
    case 'stamp': return 'Object';
    case 'stairs': return el.dir === 'down' ? 'Stairs Down' : 'Stairs Up';
    case 'light': return 'Light';
    case 'emitter': return 'Effect';
  }
}

// ---------------------------------------------------------------- geometry

export function translateElement(el: MapElement, dx: number, dy: number): void {
  switch (el.type) {
    case 'wall': el.x1 += dx; el.y1 += dy; el.x2 += dx; el.y2 += dy; break;
    case 'polygon': case 'terrain': case 'wallpath': for (const p of el.points) { p.x += dx; p.y += dy; } break;
    default: el.x += dx; el.y += dy;
  }
}

/** World-space polygon of a stamp's shadow silhouette, honouring shape profile and rotation. */
export function stampPolygon(el: StampEl, assets: AssetLookup): Pt[] {
  const meta = assets.get(el.assetId);
  const w = el.w || meta?.w || 70;
  const h = el.h || meta?.h || 70;
  let profile: ShadowShape = el.shadowShape || 'auto';
  if (profile === 'auto') profile = meta?.shadowShape && meta.shadowShape !== 'auto' ? meta.shadowShape : 'rect';

  let local: Pt[];
  if (profile === 'circle') {
    local = Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return { x: Math.cos(a) * w * 0.44, y: Math.sin(a) * h * 0.44 };
    });
  } else if (profile === 'custom' && meta?.contour?.length) {
    local = meta.contour.map((p) => ({ x: p.x * w, y: p.y * h }));
  } else {
    const hw = w * 0.45, hh = h * 0.45;
    local = [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }];
  }
  const rot = (el.rotation || 0) * DEG;
  return local.map((p) => {
    const r = rotatePoint(p, rot);
    return { x: el.x + r.x, y: el.y + r.y };
  });
}

/** Axis-aligned bounds in world space (rotation and wall thickness included). */
export function elementBounds(el: MapElement, assets: AssetLookup): Rect {
  switch (el.type) {
    case 'box': return { x: el.x, y: el.y, w: el.w, h: el.h };
    case 'wallbox': {
      const t = el.thickness / 2;
      return { x: el.x - t, y: el.y - t, w: el.w + el.thickness, h: el.h + el.thickness };
    }
    case 'wall': {
      const t = el.thickness / 2;
      const x = Math.min(el.x1, el.x2) - t, y = Math.min(el.y1, el.y2) - t;
      return { x, y, w: Math.abs(el.x2 - el.x1) + el.thickness, h: Math.abs(el.y2 - el.y1) + el.thickness };
    }
    case 'polygon': return boundsOfPoints(el.points);
    case 'wallpath': {
      const b = boundsOfPoints(flattenPath(el.points, el.closed, el.smooth)), t = el.thickness / 2;
      return { x: b.x - t, y: b.y - t, w: b.w + el.thickness, h: b.h + el.thickness };
    }
    case 'portal': return boundsOfPoints(portalCorners(el));
    case 'label': return boundsOfPoints(labelCorners(el));
    case 'terrain': {
      const b = boundsOfPoints(el.points);
      const r = el.brushSize / 2;
      return { x: b.x - r, y: b.y - r, w: b.w + el.brushSize, h: b.h + el.brushSize };
    }
    case 'stamp': case 'stairs': return boundsOfPoints(stampCorners(el));
    case 'light': return { x: el.x - 12, y: el.y - 12, w: 24, h: 24 };
    case 'emitter': {
      const f = fxFootprint(el), e = Math.max(...fxLayers(el).map((l) => l.length * 0.6 + Math.abs(l.gravity ?? 0) + Math.abs(l.wind ?? 0) + l.size0 * 0.5));
      return { x: f.x - e, y: f.y - e, w: f.w + e * 2, h: f.h + e * 2 };
    }
  }
  void assets;
}

export function stampCorners(el: { x: number; y: number; w: number; h: number; rotation: number }): Pt[] {
  const hw = el.w / 2, hh = el.h / 2, rot = (el.rotation || 0) * DEG;
  return [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }].map((p) => {
    const r = rotatePoint(p, rot);
    return { x: el.x + r.x, y: el.y + r.y };
  });
}

/** `tol` is a world-space pick tolerance (so thin walls stay clickable when zoomed out). */
export function hitTest(el: MapElement, wx: number, wy: number, tol = 0): boolean {
  switch (el.type) {
    case 'light': return Math.hypot(wx - el.x, wy - el.y) <= 22 + tol;
    case 'emitter': return fxHit(el, wx, wy, tol);
    case 'stamp': case 'stairs': {
      const l = rotatePoint({ x: wx, y: wy }, -(el.rotation || 0) * DEG, { x: el.x, y: el.y });
      return Math.abs(l.x - el.x) <= el.w / 2 + tol && Math.abs(l.y - el.y) <= el.h / 2 + tol;
    }
    case 'wallbox': {
      const t = Math.max(12, el.thickness) / 2 + tol;
      const d = Math.min(
        pointToSegmentDist(wx, wy, el.x, el.y, el.x + el.w, el.y),
        pointToSegmentDist(wx, wy, el.x + el.w, el.y, el.x + el.w, el.y + el.h),
        pointToSegmentDist(wx, wy, el.x + el.w, el.y + el.h, el.x, el.y + el.h),
        pointToSegmentDist(wx, wy, el.x, el.y + el.h, el.x, el.y),
      );
      return d <= t;
    }
    case 'box': {
      const m = el.autoWall ? el.wallThickness / 2 : 0; // the auto-wall straddles the edge, half of it outside the floor
      return wx >= el.x - m && wx <= el.x + el.w + m && wy >= el.y - m && wy <= el.y + el.h + m;
    }
    case 'wall': return pointToSegmentDist(wx, wy, el.x1, el.y1, el.x2, el.y2) <= Math.max(12, el.thickness) / 2 + tol;
    case 'polygon': return el.points.length >= 3 && (pointInPolygon(wx, wy, el.points) || (el.autoWall && distToPolyline(wx, wy, el.points, true) <= el.wallThickness / 2 + tol));
    case 'label': {
      const { w, h } = labelBox(el);
      const l = rotatePoint({ x: wx, y: wy }, -(el.rotation || 0) * DEG, { x: el.x, y: el.y });
      return Math.abs(l.x - el.x) <= w / 2 + tol && Math.abs(l.y - el.y) <= h / 2 + tol;
    }
    case 'wallpath': return distToPolyline(wx, wy, flattenPath(el.points, el.closed, el.smooth), el.closed) <= Math.max(12, el.thickness) / 2 + tol;
    case 'portal': {
      const l = rotatePoint({ x: wx, y: wy }, -(el.rotation || 0) * DEG, { x: el.x, y: el.y });
      return Math.abs(l.x - el.x) <= el.w / 2 + tol && Math.abs(l.y - el.y) <= Math.max(10, el.thickness / 2) + tol;
    }
    case 'terrain': {
      const r = el.brushSize / 2 + tol;
      return el.points.some((p) => Math.hypot(wx - p.x, wy - p.y) <= r);
    }
  }
}

/** Walls, doors, props and labels beat floors, and floors beat the big area of an effect, whatever layer they are on. */
function pickTier(el: MapElement, wx: number, wy: number, tol: number): number {
  switch (el.type) {
    case 'box': case 'polygon': case 'terrain': return 1;
    case 'emitter': return Math.hypot(wx - el.x, wy - el.y) <= 22 + tol ? 0 : 2;
    default: return 0;
  }
}

/** Top-most visible, unlocked element under the point. Layers are listed top-first. */
export function pickElement(doc: MapDoc, wx: number, wy: number, tol = 0): { el: MapElement; layer: Layer } | null {
  const best: ({ el: MapElement; layer: Layer } | null)[] = [null, null, null];
  for (const layer of doc.layers) {
    if (!layer.visible || layer.locked) continue;
    const sorted = sortedByHeight(layer.elements);
    for (let i = sorted.length - 1; i >= 0; i--) {
      const el = sorted[i];
      if (el.hidden || !hitTest(el, wx, wy, tol)) continue;
      const t = pickTier(el, wx, wy, tol);
      if (!best[t]) best[t] = { el, layer };
      if (t === 0) return { el, layer };
    }
  }
  return best[1] ?? best[2];
}

// ---------------------------------------------------------------- occluders & lights

export interface Occluder {
  x1: number; y1: number; x2: number; y2: number;
  height: number;
  owner: string;
  isStamp: boolean;
  /** Stamp silhouette; lets a light sitting inside an object ignore that object. */
  poly?: Pt[];
}

export interface OccluderPath {
  pts: Pt[]; closed: boolean; kind: 'wall' | 'object'; height: number; owner: string;
}

/** Light-blocking geometry as polylines (used for VTT export). */
export function occluderPaths(el: MapElement, assets: AssetLookup): OccluderPath[] {
  if (el.hidden || el.type === 'light' || !el.blocksLight) return [];
  if (materialOf(el, assets).passLight) return []; // bars, glass: light and sight go through
  const h = elevation(el);
  if (h <= 0) return [];
  const o = el.id;
  switch (el.type) {
    case 'wall': return [{ pts: [{ x: el.x1, y: el.y1 }, { x: el.x2, y: el.y2 }], closed: false, kind: 'wall', height: h, owner: o }];
    case 'wallbox': return [{ pts: rectPts(el), closed: true, kind: 'wall', height: h, owner: o }];
    case 'wallpath': return el.points.length >= 2 ? [{ pts: flattenPath(el.points, el.closed, el.smooth), closed: el.closed && el.points.length >= 3, kind: 'wall', height: h, owner: o }] : [];
    case 'box': return el.autoWall ? [{ pts: rectPts(el), closed: true, kind: 'wall', height: h, owner: o }] : [];
    case 'polygon': return el.autoWall && el.points.length >= 3 ? [{ pts: el.points, closed: true, kind: 'wall', height: h, owner: o }] : [];
    case 'stamp': {
      const poly = stampPolygon(el, assets);
      return poly.length >= 3 ? [{ pts: poly, closed: true, kind: 'object', height: h, owner: o }] : [];
    }
    default: return [];
  }
}
const rectPts = (r: { x: number; y: number; w: number; h: number }): Pt[] => [
  { x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h },
];

export function collectScene(doc: MapDoc, assets: AssetLookup): { occluders: Occluder[]; lights: LightEl[] } {
  const occluders: Occluder[] = [];
  const lights: LightEl[] = [];
  const cuts = collectCuts(doc);
  for (let l = doc.layers.length - 1; l >= 0; l--) {
    const layer = doc.layers[l];
    if (!layer.visible) continue;
    for (const el of layer.elements) {
      if (el.hidden) continue;
      if (el.type === 'light') { lights.push(el); continue; }
      if (el.type === 'emitter') { // fire and magic also light their surroundings
        for (const l of fxLights(el)) lights.push({ id: el.id, type: 'light', x: el.x, y: el.y, color: l.color, radius: l.radius, intensity: l.intensity, size: l.size, height: 7, opacity: el.opacity } as LightEl);
        continue;
      }
      if (el.type === 'portal') {
        const seg = portalBlocker(el);
        if (seg && elevation(el) > 0) occluders.push({ x1: seg.a.x, y1: seg.a.y, x2: seg.b.x, y2: seg.b.y, height: elevation(el), owner: el.id, isStamp: false });
        continue;
      }
      for (const path of occluderPaths(el, assets)) {
        const n = path.closed ? path.pts.length : path.pts.length - 1;
        for (let i = 0; i < n; i++) {
          const a = path.pts[i], b = path.pts[(i + 1) % path.pts.length];
          const isObj = path.kind === 'object';
          const parts = isObj || !cuts.length ? [{ a, b }] : cutSegment(a, b, cuts);
          for (const s of parts) {
            occluders.push({
              x1: s.a.x, y1: s.a.y, x2: s.b.x, y2: s.b.y, height: path.height, owner: path.owner,
              isStamp: isObj, poly: isObj ? path.pts : undefined,
            });
          }
        }
      }
    }
  }
  return { occluders, lights };
}

export function hasWallStroke(el: MapElement): boolean {
  return el.type === 'wall' || el.type === 'wallbox' || el.type === 'wallpath'
    || ((el.type === 'box' || el.type === 'polygon') && el.autoWall && el.wallThickness > 0);
}
