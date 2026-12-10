import type { LightingQuality, Layer, MapDoc, MapElement } from '../core/types';
import { buildTree, groupOpacity, groupProps, inGroup, within, type TreeNode } from '../core/groups';
import type { AssetLibrary } from '../assets/library';
import { collectScene, elevation, sortedByHeight } from '../core/elements';
import { hexToRgba } from '../core/geometry';
import { flicker, phaseOf } from '../core/anim';
import { setFxCycle } from './fx';
import { setFxScale } from '../core/fx';
import { drawAllFx, drawAllLabels, drawElement, drawGlow, drawTopFx, drawTopLabels, layerNeedsSurface, setLabelMode, setRooms, setWallCuts } from './elements';
import { collectCuts } from '../core/portals';
import { collectRooms } from '../core/rooms';
import { floorLevel } from '../core/material';
import { renderLighting } from './lighting';
import { drawWorld } from './world';
import { diag } from '../core/diag';
import { perf } from '../core/perf';
import { blitSurface, getSurface, scaleOf } from './surface';

/** What an export renders: the finished map or one isolated layer of it. */
export type ScenePass = 'full' | 'base' | 'lightmap' | 'effects' | 'labels' | 'grid' | { group: string };

export interface SceneOptions {
  /** Which pass to render (default 'full'). Non-full passes other than 'base' are transparent. */
  pass?: ScenePass;
  /** Animated exports: position in the loop (0..1) and how strongly lights flicker. */
  cycle?: number;
  flicker?: number;
  showGrid: boolean;
  showLighting: boolean;
  /** Draw the board drop shadow (interactive viewport only). */
  backdrop: boolean;
  /** Live viewport (cache + cull) vs. export (exact scale, everything drawn). Defaults to `backdrop`. */
  live?: boolean;
  /** Overrides the document's lighting quality (exports can render at ultra). */
  lightingQuality?: LightingQuality;
  /** Which labels to draw: everything (editor), only player-facing ones, or none (exports). */
  labels?: 'all' | 'public' | 'none';
  /** Layers of another level drawn faintly underneath (live view only). */
  underlay?: MapDoc['layers'] | null;
  /** A not-yet-committed element shown while drawing. */
  preview?: { layerId: string; el: MapElement } | null;
}

/** Draw order for deferred floors: lower elevation first, otherwise as listed. */
const sortedPairs = (list: [MapElement, number][]) => list.map((p, i) => ({ p, i })).sort((a, b) => elevation(a.p[0]) - elevation(b.p[0]) || a.i - b.i).map((x) => x.p);

export function drawGrid(ctx: CanvasRenderingContext2D, doc: MapDoc) {
  const w = doc.cols * doc.gridSize, h = doc.rows * doc.gridSize;
  ctx.save();
  ctx.strokeStyle = hexToRgba(doc.gridColor, doc.gridOpacity);
  ctx.lineWidth = Math.max(1, 1 / scaleOf(ctx));
  ctx.beginPath();
  for (let x = 0; x <= w; x += doc.gridSize) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
  for (let y = 0; y <= h; y += doc.gridSize) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();
  ctx.restore();
}

/**
 * Paints the whole map. The caller sets the transform (camera for the viewport, export scale for PNGs),
 * so the same code produces the live view and the exported image.
 */
export function renderScene(ctx: CanvasRenderingContext2D, doc: MapDoc, assets: AssetLibrary, opts: SceneOptions): void {
  const mapW = doc.cols * doc.gridSize, mapH = doc.rows * doc.gridSize;
  setWallCuts(collectCuts(doc));
  setRooms(collectRooms(doc));
  setLabelMode(opts.labels ?? 'all');
  setFxCycle(opts.cycle);
  setFxScale(doc.fxScale ?? 1);
  const pass = opts.pass ?? 'full';
  const drawsArt = pass === 'full' || pass === 'base' || typeof pass === 'object';
  ctx.save();

  if (pass === 'lightmap') {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, mapW, mapH); // the light map multiplies over white, so what remains is the map itself
  } else if (!drawsArt) {
    // transparent overlay passes start empty
  } else if (typeof pass === 'object') {
    // single layer group: keep transparent
  } else if (opts.backdrop) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 28 * scaleOf(ctx);
    ctx.shadowOffsetY = 8 * scaleOf(ctx);
    ctx.fillStyle = '#111215';
    ctx.fillRect(0, 0, mapW, mapH);
    ctx.restore();
  } else {
    ctx.fillStyle = '#111215';
    ctx.fillRect(0, 0, mapW, mapH);
  }

  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, mapW, mapH); ctx.clip();

  if (opts.underlay?.length) {
    setWallCuts(collectCuts({ layers: opts.underlay } as MapDoc));
    setRooms(collectRooms({ layers: opts.underlay }));
    ctx.save();
    ctx.globalAlpha = 0.3;
    for (let l = opts.underlay.length - 1; l >= 0; l--) {
      if (!opts.underlay[l].visible) continue;
      for (const el of sortedByHeight(opts.underlay[l].elements)) drawElement(ctx, el, assets);
    }
    ctx.restore();
    setWallCuts(collectCuts(doc));
    setRooms(collectRooms(doc));
  }

  // Floors set to "below" / "above" are drawn under / over every layer; the rest stay with their layer.
  const stacked: { below: [MapElement, number][]; above: [MapElement, number][] } = { below: [], above: [] };
  for (let l = doc.layers.length - 1; l >= 0 && drawsArt; l--) {
    const layer = doc.layers[l];
    if (!layer.visible || (typeof pass === 'object' && !inGroup(layer, pass.group))) continue;
    const gop = groupOpacity(doc, layer);
    for (const el of layer.elements) {
      const lv = floorLevel(el, assets);
      if (lv !== 'layer') stacked[lv].push([el, (layer.opacity / 100) * gop]);
    }
  }
  const tEl = (target: CanvasRenderingContext2D, el: MapElement) => {
    if (!diag.on) { drawElement(target, el, assets); return; }
    const s0 = performance.now();
    drawElement(target, el, assets);
    diag.element(`${el.type} ${'assetId' in el && el.assetId ? (assets.get(el.assetId)?.name ?? el.assetId) : el.id}`, performance.now() - s0);
  };
  const drawStacked = (list: [MapElement, number][]) => {
    for (const [el, op] of sortedPairs(list)) { ctx.save(); ctx.globalAlpha *= op; tEl(ctx, el); ctx.restore(); }
  };
  const mark = (name: string, since: number) => { if (diag.on) diag.phase(name, performance.now() - since); };
  const tArt = diag.on ? performance.now() : 0;
  drawStacked(stacked.below);

  const drawLayer = (layer: Layer, ctx: CanvasRenderingContext2D, depth: number) => {
    const grouped = layerNeedsSurface(layer);
    const surf = grouped ? getSurface(`layer${depth}`, ctx) : null;
    const target = surf ? surf.ctx : ctx;
    if (!grouped) { ctx.save(); }
    for (const el of sortedByHeight(layer.elements)) if (floorLevel(el, assets) === 'layer') tEl(target, el);
    if (opts.preview && opts.preview.layerId === layer.id) drawElement(target, opts.preview.el, assets);
    if (surf) blitSurface(ctx, surf, layer.opacity / 100, layer.blendMode);
    else ctx.restore();
  };
  // nodes are listed top first; the art is painted bottom up, a group through its own surface when it has opacity or a blend mode
  const drawNodes = (nodes: TreeNode[], ctx: CanvasRenderingContext2D, depth: number) => {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (n.kind === 'layer') {
        if (!n.layer.visible || (typeof pass === 'object' && !inGroup(n.layer, pass.group))) continue;
        drawLayer(n.layer, ctx, depth);
        continue;
      }
      if (typeof pass === 'object' && !within(n.path, pass.group) && !within(pass.group, n.path)) continue;
      if (!n.layers.some((l) => l.visible)) continue;
      const gp = groupProps(doc, n.path), op = (gp.opacity ?? 100) / 100, bm = gp.blend ?? 'source-over';
      if (op >= 1 && bm === 'source-over') { drawNodes(n.children, ctx, depth + 1); continue; }
      const surf = getSurface(`group${depth}`, ctx);
      drawNodes(n.children, surf.ctx, depth + 1);
      blitSurface(ctx, surf, op, bm);
    }
  };
  if (drawsArt) drawNodes([...doc.layers.filter((l) => l.global).map((layer): TreeNode => ({ kind: 'layer', layer })), ...buildTree(doc.layers)], ctx, 0);
  drawStacked(stacked.above);
  mark('art', tArt);
  const tLight = diag.on ? performance.now() : 0;

  if ((pass === 'full' && opts.showLighting) || pass === 'lightmap') {
    const scene = collectScene(doc, assets);
    const amount = opts.flicker ?? 0;
    const lights = opts.cycle !== undefined && amount > 0
      ? scene.lights.map((l) => ({ ...l, intensity: (l.intensity ?? 1) * flicker(opts.cycle!, phaseOf(l.id), amount) }))
      : scene.lights;
    const live = opts.live ?? opts.backdrop;
    renderLighting(ctx, doc, assets, lights, scene.occluders, live, live && !opts.lightingQuality ? perf.lighting(doc.lighting.quality) : opts.lightingQuality);
  }
  mark('lighting', tLight);
  const tFx = diag.on ? performance.now() : 0;
  if (pass === 'full') { drawGlow(ctx, doc, assets); drawTopFx(ctx, doc, assets); mark('fx', tFx); const tw = diag.on ? performance.now() : 0; drawWorld(ctx, doc, opts.cycle ?? 0); mark('world', tw); }
  if (pass === 'effects') { drawAllFx(ctx, doc, assets); drawGlow(ctx, doc, assets); }
  if (pass === 'labels') drawAllLabels(ctx, doc);
  if ((pass === 'full' && opts.showGrid) || pass === 'grid') drawGrid(ctx, doc);
  if (pass === 'full' && (opts.labels ?? 'all') !== 'none') drawTopLabels(ctx, doc);

  ctx.restore();
  ctx.restore();
  setFxCycle(undefined);
}
