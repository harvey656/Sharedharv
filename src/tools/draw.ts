import { maskTool } from './mask';
import type { Editor } from '../core/editor';
import type { BoxEl, PolygonEl, ToolId, WallBoxEl, MapElement } from '../core/types';
import { makeBox, makeLight, makePolygon, makeStamp, makeTerrain, makeWallBox } from '../core/elements';
import { dist, rectFromPoints } from '../core/geometry';
import { pickElement } from '../core/elements';
import type { Pt } from '../core/types';
import type { Pointer, Tool } from './types';
import { layerOk } from './util';
import { wallTool } from './wall';
import { fxTool } from './fx';
import { stairsTool } from './stairs';
import { portalTool } from './portal';
import { rulerTool } from './measure';
import { labelTool } from './label';

// ------------------------------------------------------------------ room box & wall box (drag a rectangle)
function rectTool(id: 'box' | 'wallbox' | 'ellipse'): Tool {
  let start: Pt | null = null;
  const build = (ed: Editor, a: Pt, b: Pt, square: boolean): BoxEl | WallBoxEl | PolygonEl => {
    let end = b;
    if (square) { const d = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)); end = { x: a.x + Math.sign(b.x - a.x || 1) * d, y: a.y + Math.sign(b.y - a.y || 1) * d }; }
    const r = rectFromPoints(a, end);
    const o = ed.options;
    if (id === 'ellipse') {
      const n = 48, cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      return makePolygon({
        points: Array.from({ length: n }, (_, i) => ({ x: cx + (Math.cos((i / n) * Math.PI * 2) * r.w) / 2, y: cy + (Math.sin((i / n) * Math.PI * 2) * r.h) / 2 })),
        assetId: ed.selectedAsset.tiles, wallAssetId: ed.selectedAsset.walls, autoWall: o.autoWall, wallThickness: o.wallThickness,
        height: o.autoWall ? o.defaultHeight || 10 : 0, dropShadow: o.autoWall && o.castShadow, blocksLight: o.autoWall && o.castShadow,
      });
    }
    if (id === 'box') {
      return makeBox({
        ...r, assetId: ed.selectedAsset.tiles, wallAssetId: ed.selectedAsset.walls,
        autoWall: o.autoWall, wallThickness: o.wallThickness,
        height: o.autoWall ? o.defaultHeight || 10 : 0,
        dropShadow: o.autoWall && o.castShadow, blocksLight: o.autoWall && o.castShadow,
      });
    }
    return makeWallBox({
      ...r, assetId: ed.selectedAsset.walls, thickness: o.wallThickness,
      height: Math.max(2, o.defaultHeight || 10), dropShadow: o.castShadow, blocksLight: o.castShadow,
    });
  };
  return {
    id,
    cursor: () => 'crosshair',
    down(ed, p) {
      if (!layerOk(ed)) return;
      start = p.world;
      { const el = build(ed, start, start, false); ed.preview = { layerId: ed.routeLayerId(el), el }; }
    },
    move(ed, p) {
      if (!start || !ed.preview) return;
      { const el = build(ed, start, p.world, p.shift); ed.preview = { layerId: ed.routeLayerId(el), el }; }
      ed.touch();
    },
    up(ed, p) {
      if (!start) return;
      const el = build(ed, start, p.world, p.shift);
      start = null; ed.preview = null;
      const big = el.type === 'polygon' ? Math.abs(Math.max(...el.points.map((q) => q.x)) - Math.min(...el.points.map((q) => q.x))) >= 15 && Math.abs(Math.max(...el.points.map((q) => q.y)) - Math.min(...el.points.map((q) => q.y))) >= 15 : el.w >= 15 && el.h >= 15;
      if (big) ed.addElement(el); else ed.touch();
    },
    cancel(ed) { start = null; ed.preview = null; ed.touch(); },
    key(ed, e) { if (e.key === 'Escape' && start) { this.cancel!(ed); return true; } return false; },
  };
}

// ------------------------------------------------------------------ polygon room (click corners)
function polygonTool(): Tool {
  let pts: Pt[] = [];
  let hover: Pt | null = null;
  const finish = (ed: Editor) => {
    if (pts.length < 3) return;
    const o = ed.options;
    const el = makePolygon({
      points: pts.map((p) => ({ ...p })), assetId: ed.selectedAsset.tiles, wallAssetId: ed.selectedAsset.walls,
      autoWall: o.autoWall, wallThickness: o.wallThickness, height: o.autoWall ? o.defaultHeight || 10 : 0,
      dropShadow: o.autoWall && o.castShadow, blocksLight: o.autoWall && o.castShadow,
    });
    pts = []; hover = null;
    ed.addElement(el);
  };
  return {
    id: 'polygon',
    cursor: () => 'crosshair',
    down(ed, p) {
      if (p.button === 2) { pts.pop(); ed.touch(); return; }
      if (!layerOk(ed)) return;
      // Clicking near the first corner closes the shape.
      if (pts.length >= 3 && dist(p.raw, pts[0]) * ed.view.zoom < 12) { finish(ed); return; }
      const last = pts[pts.length - 1];
      if (last && dist(last, p.world) * ed.view.zoom < 5) return; // the repeated click of a double-click
      pts.push({ ...p.world });
      ed.touch();
    },
    move(ed, p) { hover = p.world; if (pts.length) ed.touch(); },
    up() {},
    dblclick(ed) { if (pts.length >= 3) finish(ed); },
    cancel(ed) { pts = []; hover = null; ed.touch(); },
    key(ed, e) {
      if (e.key === 'Enter' && pts.length >= 3) { finish(ed); return true; }
      if (e.key === 'Escape' && pts.length) { this.cancel!(ed); return true; }
      if (e.key === 'Backspace' && pts.length) { pts.pop(); ed.touch(); return true; }
      return false;
    },
    overlay(ed, ctx, s) {
      if (!pts.length) return;
      ctx.save();
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2 / s; ctx.setLineDash([6 / s, 4 / s]);
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
      if (hover) ctx.lineTo(hover.x, hover.y);
      ctx.stroke(); ctx.setLineDash([]);
      pts.forEach((p, i) => {
        ctx.fillStyle = i === 0 ? '#facc15' : '#ffffff'; ctx.strokeStyle = '#0b3b52';
        ctx.beginPath(); ctx.arc(p.x, p.y, (i === 0 ? 6 : 4) / s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
      ctx.restore();
      void ed;
    },
  };
}

// ------------------------------------------------------------------ terrain brush
function terrainTool(): Tool {
  let el: ReturnType<typeof makeTerrain> | null = null;
  let lastEnd: Pt | null = null;
  let pen = false, pSum = 0, pN = 0;
  /** Stylus pressure sizes the stroke (a stroke has one size, so it follows the running average). */
  const sample = (p: { pressure: number; pen?: boolean }) => { if (!pen) return; pSum += p.pressure; pN++; if (el) el.brushSize = Math.max(4, Math.round(ed0.options.brushSize * (0.3 + 1.1 * (pSum / pN)))); };
  let ed0: Editor = null as never;
  const spacingOf = (t: { brushTip: string; brushSize: number }) => (t.brushTip === 'splatter' || t.brushTip === 'stipple' ? 20 : Math.max(6, t.brushSize * 0.12));
  return {
    id: 'terrain',
    cursor: () => 'none',
    down(ed, p) {
      if (!layerOk(ed)) return;
      ed0 = ed; pen = !!p.pen; pSum = 0; pN = 0;
      const o = ed.options;
      el = makeTerrain({
        assetId: ed.selectedAsset.tiles, brushTip: o.brushTip, brushSize: o.brushSize, softness: o.brushSoftness,
        points: [{ x: p.raw.x, y: p.raw.y, seed: Math.random() }],
      });
      // Shift-click continues from the end of the previous stroke in a straight line.
      if (p.shift && lastEnd) {
        const a = lastEnd, n = Math.max(1, Math.ceil(dist(a, p.raw) / spacingOf(el)));
        el.points = Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((p.raw.x - a.x) * i) / n, y: a.y + ((p.raw.y - a.y) * i) / n, seed: Math.random() }));
      }
      sample(p);
      (ed.doc.layers.find((l) => l.id === ed.routeLayerId(el!)) ?? ed.activeLayer!).elements.push(el!); // live in the layer so layer order is correct while painting
      ed.touch();
    },
    move(ed, p) {
      if (!el) return;
      sample(p);
      const last = el.points[el.points.length - 1];
      if (dist(p.raw, last) > spacingOf(el)) { el.points.push({ x: p.raw.x, y: p.raw.y, seed: Math.random() }); ed.touch(); }
    },
    up(ed) { if (el) { const e = el.points[el.points.length - 1]; lastEnd = { x: e.x, y: e.y }; el = null; ed.commit(); } },
    cancel(ed) { if (el) ed.deleteElements([el.id], false); el = null; },
    overlay(ed, ctx, s) {
      const r = ed.options.brushSize / 2;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.5 / s;
      ctx.beginPath(); ctx.arc(ed.cursor.x, ed.cursor.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.setLineDash([4 / s, 4 / s]); ctx.stroke();
      ctx.restore();
    },
  };
}

// ------------------------------------------------------------------ stamp & light placement
function stampTool(): Tool {
  return {
    id: 'stamp',
    cursor: () => 'copy',
    down(ed, p) {
      if (p.button !== 0 || !layerOk(ed)) return;
      const a = ed.assets.get(ed.selectedAsset.objects);
      if (!a) return;
      const o = ed.options;
      const el: MapElement = makeStamp({
        assetId: a.id, x: p.world.x, y: p.world.y, w: a.w || 70, h: a.h || 70,
        height: o.defaultHeight ?? a.defaultHeight ?? 5, rotation: o.stampRotation,
        dropShadow: o.castShadow, blocksLight: !!a.blocksLight && o.castShadow, shadowShape: a.shadowShape || 'auto',
      });
      ed.addElement(el);
    },
    move() {}, up() {},
    overlay(ed, ctx, s) {
      const a = ed.assets.get(ed.selectedAsset.objects);
      if (!a?.image || ed.preview) return;
      const c = ed.cursorSnap;
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.translate(c.x, c.y);
      ctx.rotate((ed.options.stampRotation * Math.PI) / 180);
      ctx.drawImage(a.image, -(a.w || 70) / 2, -(a.h || 70) / 2, a.w || 70, a.h || 70);
      ctx.restore();
      void s;
    },
  };
}

function lightTool(): Tool {
  return {
    id: 'light',
    cursor: () => 'copy',
    down(ed, p) {
      if (p.button !== 0 || !layerOk(ed)) return;
      const a = ed.assets.get(ed.selectedAsset.lights);
      ed.addElement(makeLight({
        x: p.world.x, y: p.world.y, color: a?.color ?? '#ff9838', radius: a?.radius ?? 280, size: a?.lightSize ?? 10,
        height: Math.max(1, ed.options.defaultHeight || 7),
      }));
    },
    move() {}, up() {},
    overlay(ed, ctx, s) {
      const a = ed.assets.get(ed.selectedAsset.lights);
      const c = ed.cursorSnap;
      ctx.save();
      ctx.strokeStyle = a?.color ?? '#ff9838'; ctx.globalAlpha = 0.6; ctx.lineWidth = 1.5 / s; ctx.setLineDash([6 / s, 5 / s]);
      ctx.beginPath(); ctx.arc(c.x, c.y, a?.radius ?? 280, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    },
  };
}

// ------------------------------------------------------------------ eraser & pan
function eraserTool(): Tool {
  let active = false, removed = 0;
  const erase = (ed: Editor, p: Pointer) => {
    const hit = pickElement(ed.doc, p.raw.x, p.raw.y, 4 / ed.view.zoom);
    if (hit) removed += ed.deleteElements([hit.el.id], false);
  };
  return {
    id: 'eraser',
    cursor: () => 'not-allowed',
    down(ed, p) { active = true; removed = 0; erase(ed, p); },
    move(ed, p) { if (active) erase(ed, p); },
    up(ed) { if (active && removed) ed.commit(); active = false; },
  };
}

function panTool(): Tool {
  return { id: 'pan', cursor: () => 'grab', down() {}, move() {}, up() {} };
}

export const drawTools = (): Record<Exclude<ToolId, 'select'>, Tool> => ({
  box: rectTool('box'), wallbox: rectTool('wallbox'), ellipse: rectTool('ellipse'), wall: wallTool(), portal: portalTool(), stairs: stairsTool(), fx: fxTool(), ruler: rulerTool(), label: labelTool(), polygon: polygonTool(),
  terrain: terrainTool(), stamp: stampTool(), light: lightTool(), eraser: eraserTool(), pan: panTool(), mask: maskTool(),
});
