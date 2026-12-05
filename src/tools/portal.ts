import type { Editor } from '../core/editor';
import type { PortalEl } from '../core/types';
import { makePortal } from '../core/elements';
import { PORTAL_DEFAULTS, STYLE_COLOR, nearestWall, portalStyleFor, snapAlongWall, wallRuns } from '../core/portals';
import { drawPortal } from '../render/portal';
import { layerOk } from './util';
import type { Tool } from './types';

interface Place { x: number; y: number; rotation: number; thickness: number; onWall: boolean }

/** Finds where a portal at `at` would sit: glued to the nearest wall when one is close, free otherwise. */
export function placePortal(ed: Editor, at: { x: number; y: number }, free: boolean, thicknessFallback: number): Place {
  const hit = nearestWall(wallRuns(ed.doc), at, 22 / ed.view.zoom + 8);
  if (hit) {
    const h = ed.view.snap && !free ? snapAlongWall(hit, ed.doc.gridSize) : hit;
    return { x: h.x, y: h.y, rotation: h.rotation, thickness: h.thickness, onWall: true };
  }
  const p = free ? at : ed.snapPoint(at);
  return { x: p.x, y: p.y, rotation: 0, thickness: thicknessFallback, onWall: false };
}

/** Re-seats a (moved) portal onto the nearest wall. */
export function alignPortal(ed: Editor, el: PortalEl, free: boolean): void {
  if (free) return;
  const p = placePortal(ed, { x: el.x, y: el.y }, false, el.thickness);
  if (!p.onWall) return;
  el.x = p.x; el.y = p.y; el.rotation = p.rotation; el.thickness = p.thickness;
}

export function portalTool(): Tool {
  let ghost: Place | null = null;
  const build = (ed: Editor, pl: Place) => {
    const o = ed.options;
    const style = portalStyleFor(o.portalKind, o.portalStyle);
    return makePortal({
      x: pl.x, y: pl.y, rotation: pl.rotation, thickness: pl.thickness, w: o.portalWidth * ed.doc.gridSize,
      kind: o.portalKind, style, color: STYLE_COLOR[style], open: o.portalOpen, flip: o.portalFlip, assetId: o.portalAsset || undefined,
    });
  };
  return {
    id: 'portal',
    cursor: () => 'crosshair',
    down(ed, p) {
      if (p.button !== 0 || !layerOk(ed)) return;
      const pl = placePortal(ed, p.raw, p.free, ed.options.wallThickness);
      ed.addElement(build(ed, pl));
    },
    move(ed, p) { ghost = placePortal(ed, p.raw, p.free, ed.options.wallThickness); ed.touch(); },
    up() {},
    key(ed, e) {
      if (e.key.toLowerCase() === 'f') { ed.setOption('portalFlip', !ed.options.portalFlip); ghost = null; return true; }
      return false;
    },
    overlay(ed, ctx, s) {
      const art = ed.assets.get(ed.options.portalAsset)?.image;
      if (!ghost) return;
      const el = build(ed, ghost);
      ctx.save();
      ctx.globalAlpha = 0.7;
      if (el.kind === 'secret') { ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(el.x, el.y, 5 / s, 0, Math.PI * 2); ctx.fill(); }
      drawPortal(ctx, el, art);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = ghost.onWall ? '#4ade80' : '#f59e0b'; ctx.lineWidth = 1.25 / s; ctx.setLineDash([4 / s, 3 / s]);
      ctx.translate(el.x, el.y); ctx.rotate(el.rotation * Math.PI / 180);
      ctx.strokeRect(-el.w / 2, -el.thickness / 2, el.w, el.thickness);
      ctx.restore();
      void PORTAL_DEFAULTS;
    },
  };
}
