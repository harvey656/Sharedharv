import type { LightingQuality, Layer, MapDoc, MapElement } from '../core/types';
import { maskCanvas, groupKey, layerKey } from './masks';
import { buildTree, groupOpacity, groupProps, inGroup, type TreeNode } from '../core/groups';
import type { AssetLibrary } from '../assets/library';
import { collectScene, elevation, sortedByHeight } from '../core/elements';
import { hexToRgba } from '../core/geometry';
import { flicker, phaseOf } from '../core/anim';
import { setFxCycle } from './fx';
import { setFxScale } from '../core/fx';
import { drawAllFx, drawAllLabels, drawElement, drawGlow, drawTopFx, drawTopLabels, setLabelMode, setRooms, setWallCuts } from './elements';
import { collectCuts } from '../core/portals';
import { collectRooms } from '../core/rooms';
import { floorLevel } from '../core/material';
import { renderLighting } from './lighting';
import { drawWorld } from './world';
import { diag } from '../core/diag';
import { perf } from '../core/perf';
import { blitSurface, getSurface, scaleOf } from './surface';

/** What an export renders: the finished map or one isolated layer of it. */
export type ScenePass = 'full' | 'base' | 'lightmap' | 'effects' | 'labels' | 'grid' | { group: string } | { layer: string };
/** Does this pass include the layer? (Only group and single-layer passes filter.) */
const passAllows = (l: Layer, pass: ScenePass): boolean => typeof pass !== 'object' || ('group' in pass ? inGroup(l, pass.group) : l.id === pass.layer);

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
    if (!layer.visible || !passAllows(layer, pass)) continue;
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

  const paintLayer = (layer: Layer, target: CanvasRenderingContext2D) => {
    for (const el of sortedByHeight(layer.elements)) if (floorLevel(el, assets) === 'layer') tEl(target, el);
    if (opts.preview && opts.preview.layerId === layer.id) drawElement(target, opts.preview.el, assets);
  };
  const mapMask = (target: CanvasRenderingContext2D, key: string, src: string | undefined) => {
    if (!src) return;
    target.save();
    target.globalCompositeOperation = 'destination-in';
    target.drawImage(maskCanvas(doc, key, src), 0, 0, mapW, mapH);
    target.restore();
  };
  const nodeLook = (n: TreeNode): { op: number; blend: GlobalCompositeOperation; mask: string | undefined; key: string } => {
    if (n.kind === 'layer') return { op: n.layer.opacity / 100, blend: n.layer.blendMode, mask: n.layer.mask, key: layerKey(n.layer.id) };
    const gp = groupProps(doc, n.path);
    return { op: (gp.opacity ?? 100) / 100, blend: gp.blend ?? 'source-over', mask: gp.mask, key: groupKey(n.path) };
  };
  const visibleNode = (n: TreeNode) => (n.kind === 'layer' ? n.layer.visible && passAllows(n.layer, pass) : n.layers.some((l) => l.visible && passAllows(l, pass)));
  // the node's own content, before its opacity, blend and mask
  const paintNode = (n: TreeNode, target: CanvasRenderingContext2D, depth: number) => {
    if (n.kind === 'layer') paintLayer(n.layer, target); else drawNodes(n.children, target, depth);
  };
  // nodes are listed top first; the art is painted bottom up. A node with opacity, a blend mode or a mask goes through its own surface,
  // and layers set to clip are folded into the node below them.
  const drawNodes = (nodes: TreeNode[], ctx: CanvasRenderingContext2D, depth: number) => {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (!visibleNode(n)) { while (i > 0 && isClipped(nodes[i - 1])) i--; continue; } // a hidden base hides what clips to it
      const clipped: Extract<TreeNode, { kind: 'layer' }>[] = [];
      while (i > 0 && isClipped(nodes[i - 1])) { i--; const c = nodes[i] as Extract<TreeNode, { kind: 'layer' }>; if (visibleNode(c)) clipped.push(c); }
      const look = nodeLook(n);
      if (!clipped.length && look.op >= 1 && look.blend === 'source-over' && !look.mask) {
        if (n.kind === 'layer') { ctx.save(); paintLayer(n.layer, ctx); ctx.restore(); } else drawNodes(n.children, ctx, depth + 1);
        continue;
      }
      const surf = getSurface(`node${depth}`, ctx);
      paintNode(n, surf.ctx, depth + 1);
      for (const c of clipped) {
        const t = getSurface(`clip${depth}`, ctx);
        paintLayer(c.layer, t.ctx);
        mapMask(t.ctx, layerKey(c.layer.id), c.layer.mask);
        surf.ctx.save();
        surf.ctx.setTransform(1, 0, 0, 1, 0, 0);
        surf.ctx.globalCompositeOperation = 'source-atop';
        surf.ctx.globalAlpha = c.layer.opacity / 100;
        surf.ctx.drawImage(t.canvas, 0, 0);
        surf.ctx.restore();
      }
      mapMask(surf.ctx, look.key, look.mask);
      blitSurface(ctx, surf, look.op, look.blend);
    }
  };
  const isClipped = (n: TreeNode) => n.kind === 'layer' && !!n.layer.clip;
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
