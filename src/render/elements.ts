import { roomOf, type Room } from '../core/rooms';
import type { Layer, MapDoc, MapElement, PortalEl } from '../core/types';
import type { AssetLibrary } from '../assets/library';
import { DEG } from '../core/geometry';
import { elevation, elementBounds, hasWallStroke, sortedByHeight } from '../core/elements';
import { flattenPath } from '../core/path';
import { portalCorners } from '../core/portals';
import { rectsIntersect, boundsOfPoints } from '../core/geometry';
import { drawPortal } from './portal';
import { drawStairs } from './stairs';
import { drawEmitter } from './fx';
import { drawLabel, type LabelMode } from './label';
import { drawTerrain } from './terrain';
import { scaleOf } from './surface';
import { hasMaterial, materialOf } from '../core/material';

const FALLBACK_FLOOR = '#3d4047';
const FALLBACK_WALL = '#222428';

/** Walled rooms, for keeping objects inside them; set once per frame by the scene renderer. */
let rooms: Room[] = [];
export function setRooms(r: Room[]): void { rooms = r; }

/** Openings that currently cut walls; set once per frame by the scene renderer. */
let wallCuts: { el: PortalEl; poly: { x: number; y: number }[]; bounds: ReturnType<typeof boundsOfPoints> }[] = [];
export function setWallCuts(portals: PortalEl[]): void {
  wallCuts = portals.map((el) => { const poly = portalCorners(el, 0.5); return { el, poly, bounds: boundsOfPoints(poly) }; });
}

/** Runs `draw` with the wall area under any overlapping portal clipped away. */
function cutDraw(ctx: CanvasRenderingContext2D, el: MapElement, assets: AssetLibrary, draw: () => void) {
  if (!wallCuts.length) { draw(); return; }
  const b = elementBounds(el, assets);
  const hits = wallCuts.filter((c) => rectsIntersect(c.bounds, b));
  if (!hits.length) { draw(); return; }
  const clip = new Path2D();
  clip.rect(b.x - 1e4, b.y - 1e4, b.w + 2e4, b.h + 2e4);
  for (const h of hits) { h.poly.forEach((p, i) => (i ? clip.lineTo(p.x, p.y) : clip.moveTo(p.x, p.y))); clip.closePath(); }
  ctx.save();
  ctx.clip(clip, 'evenodd');
  draw();
  ctx.restore();
}

function pathTo(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], closed: boolean) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  if (closed) ctx.closePath();
}

let labelMode: LabelMode = 'all';
export function setLabelMode(m: LabelMode): void { labelMode = m; }

function applyDropShadow(ctx: CanvasRenderingContext2D, el: MapElement) {
  const z = elevation(el);
  if (!el.dropShadow || z <= 0) return;
  // Canvas shadow parameters are in device pixels (they ignore the transform), so scale them.
  const k = Math.max(0.4, Math.min(3.5, z / 5)) * scaleOf(ctx);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = (el.shadowBlur ?? 12) * k;
  ctx.shadowOffsetX = 2.5 * k;
  ctx.shadowOffsetY = 3.5 * k;
}

let solidStroke: string | null = null;
function strokeWall(ctx: CanvasRenderingContext2D, assets: AssetLibrary, assetId: string | undefined, width: number) {
  ctx.strokeStyle = solidStroke ?? assets.pattern(assetId) ?? FALLBACK_WALL;
  ctx.lineWidth = width;
}

function placeholder(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = 'rgba(255,0,255,0.18)';
  ctx.strokeStyle = '#ff4fd8';
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 2;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeRect(-w / 2, -h / 2, w, h);
}

export function drawElement(ctx: CanvasRenderingContext2D, el: MapElement, assets: AssetLibrary, glow = false): void {
  if (el.hidden || el.type === 'light') return;
  ctx.save();
  ctx.globalAlpha *= (el.opacity ?? 100) / 100;
  if (hasMaterial(el)) {
    const m = materialOf(el, assets);
    if (glow) { ctx.globalAlpha *= (m.glow ?? 0) / 100; ctx.globalCompositeOperation = 'screen'; } // self-lit pass, after lighting
    else if (m.blend && m.blend !== 'source-over') ctx.globalCompositeOperation = m.blend;
  }
  if (!glow) applyDropShadow(ctx, el);

  switch (el.type) {
    case 'box': {
      ctx.fillStyle = assets.pattern(el.assetId) ?? FALLBACK_FLOOR;
      ctx.fillRect(el.x, el.y, el.w, el.h);
      if (el.autoWall && el.wallThickness > 0) {
        cutDraw(ctx, el, assets, () => {
          strokeWall(ctx, assets, el.wallAssetId || 'wall_stone', el.wallThickness);
          ctx.lineJoin = 'miter';
          ctx.strokeRect(el.x, el.y, el.w, el.h);
        });
      }
      break;
    }
    case 'wallbox': {
      cutDraw(ctx, el, assets, () => {
        strokeWall(ctx, assets, el.assetId || 'wall_stone', el.thickness || 14);
        ctx.lineJoin = 'miter';
        ctx.strokeRect(el.x, el.y, el.w, el.h);
      });
      break;
    }
    case 'polygon': {
      if (el.points.length < 3) break;
      ctx.beginPath();
      el.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = assets.pattern(el.assetId) ?? FALLBACK_FLOOR;
      ctx.fill();
      if (el.autoWall && el.wallThickness > 0) {
        cutDraw(ctx, el, assets, () => {
          strokeWall(ctx, assets, el.wallAssetId || 'wall_stone', el.wallThickness);
          ctx.lineJoin = 'round';
          ctx.stroke();
        });
      }
      break;
    }
    case 'terrain': drawTerrain(ctx, el, assets); break;
    case 'wall': {
      cutDraw(ctx, el, assets, () => {
        strokeWall(ctx, assets, el.assetId || 'wall_stone', el.thickness || 14);
        ctx.lineCap = 'square';
        ctx.beginPath(); ctx.moveTo(el.x1, el.y1); ctx.lineTo(el.x2, el.y2); ctx.stroke();
      });
      break;
    }
    case 'wallpath': {
      if (el.points.length < 2) break;
      cutDraw(ctx, el, assets, () => {
        strokeWall(ctx, assets, el.assetId || 'wall_stone', el.thickness || 14);
        ctx.lineJoin = 'round'; ctx.lineCap = el.closed ? 'butt' : 'square';
        pathTo(ctx, flattenPath(el.points, el.closed, el.smooth), el.closed && el.points.length >= 3);
        ctx.stroke();
      });
      break;
    }
    case 'portal': drawPortal(ctx, el, assets.get(el.assetId ?? '')?.image); break;
    case 'stairs': drawStairs(ctx, el, assets.get(el.assetId ?? '')?.image); break;
    case 'emitter': drawEmitter(ctx, el, assets, undefined, 'base'); break;
    case 'label': if (!el.aboveLight) drawLabel(ctx, el, labelMode); break;
    case 'stamp': {
      const a = assets.get(el.assetId);
      const room = roomOf(rooms, el);
      if (room) { ctx.beginPath(); room.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.clip(); }
      ctx.translate(el.x, el.y);
      ctx.rotate((el.rotation || 0) * DEG);
      if (a?.image) ctx.drawImage(a.image, -el.w / 2, -el.h / 2, el.w, el.h);
      else placeholder(ctx, el.w, el.h);
      break;
    }
  }
  ctx.restore();
}

/** Strokes only the wall part of an element (no floor fill). */
function strokeWallOf(ctx: CanvasRenderingContext2D, el: MapElement, assets: AssetLibrary) {
  ctx.save();
  cutDraw(ctx, el, assets, () => {
    switch (el.type) {
      case 'wall':
        strokeWall(ctx, assets, el.assetId || 'wall_stone', el.thickness || 14);
        ctx.lineCap = 'square';
        ctx.beginPath(); ctx.moveTo(el.x1, el.y1); ctx.lineTo(el.x2, el.y2); ctx.stroke();
        break;
      case 'wallpath':
        if (el.points.length < 2) break;
        strokeWall(ctx, assets, el.assetId || 'wall_stone', el.thickness || 14);
        ctx.lineJoin = 'round'; ctx.lineCap = el.closed ? 'butt' : 'square';
        pathTo(ctx, flattenPath(el.points, el.closed, el.smooth), el.closed && el.points.length >= 3);
        ctx.stroke();
        break;
      case 'wallbox':
        strokeWall(ctx, assets, el.assetId || 'wall_stone', el.thickness || 14);
        ctx.lineJoin = 'miter'; ctx.strokeRect(el.x, el.y, el.w, el.h);
        break;
      case 'box':
        strokeWall(ctx, assets, el.wallAssetId || 'wall_stone', el.wallThickness);
        ctx.lineJoin = 'miter'; ctx.strokeRect(el.x, el.y, el.w, el.h);
        break;
      case 'polygon':
        strokeWall(ctx, assets, el.wallAssetId || 'wall_stone', el.wallThickness);
        ctx.lineJoin = 'round';
        pathTo(ctx, el.points, true); ctx.stroke();
        break;
    }
  });
  ctx.restore();
}

/** Paints every wall top as solid white; used to mask lighting that only applies to wall tops. */
export function drawWallMask(ctx: CanvasRenderingContext2D, doc: MapDoc, assets: AssetLibrary): void {
  solidStroke = '#ffffff';
  for (let l = doc.layers.length - 1; l >= 0; l--) {
    const layer = doc.layers[l];
    if (!layer.visible) continue;
    for (const el of layer.elements) if (!el.hidden && hasWallStroke(el)) strokeWallOf(ctx, el, assets);
  }
  solidStroke = null;
}

/** Every label regardless of layer or lighting order (used by the labels-only export pass). */
export function drawAllLabels(ctx: CanvasRenderingContext2D, doc: MapDoc): void {
  for (let l = doc.layers.length - 1; l >= 0; l--) {
    const layer = doc.layers[l];
    if (!layer.visible) continue;
    ctx.save();
    ctx.globalAlpha *= layer.opacity / 100;
    for (const el of layer.elements) if (el.type === 'label') drawLabel(ctx, el, labelMode);
    ctx.restore();
  }
}

/** Every particle effect regardless of glow setting (effects-only export pass). */
export function drawAllFx(ctx: CanvasRenderingContext2D, doc: MapDoc, assets: AssetLibrary): void {
  for (let l = doc.layers.length - 1; l >= 0; l--) {
    const layer = doc.layers[l];
    if (!layer.visible) continue;
    ctx.save();
    ctx.globalAlpha *= layer.opacity / 100;
    for (const el of layer.elements) if (el.type === 'emitter' && !el.hidden) { ctx.save(); ctx.globalAlpha *= (el.opacity ?? 100) / 100; drawEmitter(ctx, el, assets); ctx.restore(); }
    ctx.restore();
  }
}

/** Glowing effects (fire, embers, magic) drawn after lighting so they stay bright in the dark. */
export function drawTopFx(ctx: CanvasRenderingContext2D, doc: MapDoc, assets: AssetLibrary): void {
  for (let l = doc.layers.length - 1; l >= 0; l--) {
    const layer = doc.layers[l];
    if (!layer.visible) continue;
    ctx.save();
    ctx.globalAlpha *= layer.opacity / 100;
    for (const el of layer.elements) if (el.type === 'emitter' && !el.hidden) { ctx.save(); ctx.globalAlpha *= (el.opacity ?? 100) / 100; drawEmitter(ctx, el, assets, undefined, 'glow'); ctx.restore(); }
    ctx.restore();
  }
}

/** Labels that float above lighting; drawn after the light pass. */
export function drawTopLabels(ctx: CanvasRenderingContext2D, doc: MapDoc): void {
  for (let l = doc.layers.length - 1; l >= 0; l--) {
    const layer = doc.layers[l];
    if (!layer.visible) continue;
    ctx.save();
    ctx.globalAlpha *= layer.opacity / 100;
    for (const el of layer.elements) if (el.type === 'label' && el.aboveLight) drawLabel(ctx, el, labelMode);
    ctx.restore();
  }
}

export function layerNeedsSurface(layer: Layer): boolean {
  return layer.opacity < 100 || layer.blendMode !== 'source-over';
}

/** Self-lit floors and walls (lava, glowing runes) drawn again after lighting so the dark does not swallow them. */
export function drawGlow(ctx: CanvasRenderingContext2D, doc: MapDoc, assets: AssetLibrary): void {
  for (let l = doc.layers.length - 1; l >= 0; l--) {
    const layer = doc.layers[l];
    if (!layer.visible) continue;
    let any = false;
    for (const el of layer.elements) if (!el.hidden && hasMaterial(el) && (materialOf(el, assets).glow ?? 0) > 0) { any = true; break; }
    if (!any) continue;
    ctx.save();
    ctx.globalAlpha *= layer.opacity / 100;
    for (const el of sortedByHeight(layer.elements)) if (!el.hidden && hasMaterial(el) && (materialOf(el, assets).glow ?? 0) > 0) drawElement(ctx, el, assets, true);
    ctx.restore();
  }
}
