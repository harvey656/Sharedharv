import type { Editor } from '../core/editor';
import type { MapElement, Pt } from '../core/types';
import { elementBounds, findElement, pickElement, translateElement } from '../core/elements';
import { markOv } from '../core/fx';
import { DEG, clamp, unionRect, type Rect, nearestEdge, normalizeAngle, rectFromPoints, rectsIntersect } from '../core/geometry';
import { constrainAngle, cursorForHandle, getHandles, hitHandle, isResizeKind, rectOf, resizeRect, type Handle, type RotRect } from './handles';
import type { Pointer, Tool } from './types';
import { alignPortal } from './portal';

type Mode =
  | { kind: 'none' }
  | { kind: 'move'; start: Pt; originals: Map<string, MapElement>; anchor: Pt; bounds: Rect; snappable: boolean; moved: boolean }
  | { kind: 'handle'; handle: Handle; original: MapElement; startRect: RotRect | null; changed: boolean }
  | { kind: 'marquee'; start: Pt; end: Pt; base: string[] };

const ACCENT = '#3b99fc';

/** A representative point used to snap whole-element moves onto the grid. */
function anchorOf(el: MapElement): Pt {
  switch (el.type) {
    case 'wall': return { x: el.x1, y: el.y1 };
    case 'polygon': case 'terrain': case 'wallpath': return { x: el.points[0].x, y: el.points[0].y };
    default: return { x: el.x, y: el.y };
  }
}

export function createSelectTool(): Tool {
  let mode: Mode = { kind: 'none' };
  let hover: Handle | null = null;
  let hoverRot = 0;

  /** Handles are only offered for a single, editable selection. */
  const handlesFor = (ed: Editor): Handle[] => {
    if (ed.selection.length !== 1) return [];
    const el = ed.primary;
    const layer = el && findElement(ed.doc, el.id)?.layer;
    if (!el || !layer || layer.locked || !layer.visible) return [];
    return getHandles(el, ed.view.zoom);
  };

  const applyHandle = (ed: Editor, m: Extract<Mode, { kind: 'handle' }>, p: Pointer) => {
    const el = findElement(ed.doc, m.original.id)?.el;
    if (!el) return;
    const o = m.original;
    const k = m.handle.kind;
    const snaps = isResizeKind(k) || k === 'p1' || k === 'p2' || k === 'vertex';
    const pt = p.free || !snaps ? p.raw : ed.snapSmart(p.raw, [o.id]);
    if (p.free || !snaps) ed.setGuides(null);

    if (isResizeKind(k) && m.startRect) {
      const rotated = Math.abs(m.startRect.rot % 90) > 0.01; // no grid snap on rotated frames
      const r = resizeRect(m.startRect, k, rotated ? p.raw : pt, { proportional: p.shift });
      if (el.type === 'stamp' || el.type === 'stairs') { el.x = r.cx; el.y = r.cy; el.w = r.w; el.h = r.h; }
      else if (el.type === 'portal') { el.x = r.cx; el.y = r.cy; el.w = r.w; }
      else if (el.type === 'box' || el.type === 'wallbox') { el.x = r.cx - r.w / 2; el.y = r.cy - r.h / 2; el.w = r.w; el.h = r.h; }
      else if (el.type === 'emitter') { el.x = r.cx; el.y = r.cy; el.aw = Math.max(8, Math.round(r.w)); el.ah = Math.max(8, Math.round(r.h)); markOv(el, 'geom', 'count'); }
    } else if (k === 'rotate' && el.type === 'emitter') {
      el.arot = Math.round(normalizeAngle(Math.atan2(p.raw.y - el.y, p.raw.x - el.x) / DEG + 90));
      if (p.shift) el.arot = Math.round(el.arot / 15) * 15;
      markOv(el, 'geom');
    } else if (k === 'vertex' && el.type === 'emitter' && el.pts && m.handle.index !== undefined) {
      el.pts[m.handle.index] = { x: Math.round(pt.x - el.x), y: Math.round(pt.y - el.y) };
      markOv(el, 'geom');
    } else if (k === 'rotate' && (el.type === 'stamp' || el.type === 'label' || el.type === 'stairs')) {
      let deg = Math.atan2(p.raw.y - el.y, p.raw.x - el.x) / DEG + 90;
      if (p.shift) deg = Math.round(deg / 15) * 15;
      el.rotation = Math.round(normalizeAngle(deg) * 10) / 10;
    } else if ((k === 'p1' || k === 'p2') && el.type === 'wall' && o.type === 'wall') {
      const other = k === 'p1' ? { x: o.x2, y: o.y2 } : { x: o.x1, y: o.y1 };
      const target = p.shift ? ed.snapPoint(constrainAngle(other, p.raw), p.free) : pt;
      if (k === 'p1') { el.x1 = target.x; el.y1 = target.y; } else { el.x2 = target.x; el.y2 = target.y; }
    } else if (k === 'vertex' && (el.type === 'polygon' || el.type === 'wallpath') && m.handle.index !== undefined) {
      el.points[m.handle.index] = { x: pt.x, y: pt.y };
    } else if (k === 'radius' && el.type === 'emitter') {
      el.radius = clamp(Math.round(Math.hypot(p.raw.x - el.x, p.raw.y - el.y)), 0, 2000);
      markOv(el, 'radius');
    } else if (k === 'plume' && el.type === 'emitter') {
      el.length = clamp(Math.round(Math.hypot(p.raw.x - el.x, p.raw.y - el.y)), 0, 4000);
      let deg = Math.atan2(p.raw.y - el.y, p.raw.x - el.x) / DEG;
      if (p.shift) deg = Math.round(deg / 15) * 15;
      el.angle = Math.round(deg);
      markOv(el, 'length', 'angle');
    } else if (k === 'radius' && el.type === 'light') {
      el.radius = clamp(Math.round(Math.hypot(p.raw.x - el.x, p.raw.y - el.y)), 20, 4000);
    }
    m.changed = true;
    ed.touch();
  };

  return {
    id: 'select',

    cursor() {
      if (mode.kind === 'move' && mode.moved) return 'move';
      if (hover) return cursorForHandle(hover.kind, hoverRot);
      return 'default';
    },

    down(ed, p) {
      if (p.button === 2) { // right-click a polygon corner removes it
        const h = hitHandle(handlesFor(ed), p.raw.x, p.raw.y, ed.view.zoom);
        const el = ed.primary;
        if (h?.kind === 'vertex' && (el?.type === 'polygon' || el?.type === 'wallpath') && el.points.length > (el.type === 'polygon' ? 3 : 2) && h.index !== undefined) {
          el.points.splice(h.index, 1);
          ed.commit();
        }
        return;
      }
      const under = pickElement(ed.doc, p.raw.x, p.raw.y, 5 / ed.view.zoom);
      // A room's edge handles sit on its walls: a click there picks the wall when one is under the cursor.
      const wallBeneath = !!under && under.el.id !== ed.primary?.id && (under.el.type === 'wall' || under.el.type === 'wallbox' || under.el.type === 'wallpath');
      const handle = wallBeneath ? null : hitHandle(handlesFor(ed), p.raw.x, p.raw.y, ed.view.zoom);
      if (handle && ed.primary) {
        const original = structuredClone(ed.primary);
        mode = { kind: 'handle', handle, original, startRect: rectOf(original), changed: false };
        return;
      }
      const hit = pickElement(ed.doc, p.raw.x, p.raw.y, 5 / ed.view.zoom);
      if (hit) {
        if (p.shift || ed.multiSelect) {
          ed.toggleSelect(hit.el.id);
          if (!ed.selection.includes(hit.el.id)) return;
        } else if (!ed.selection.includes(hit.el.id)) ed.select([hit.el.id]);
        else ed.setActiveLayer(hit.layer.id);

        const originals = new Map<string, MapElement>();
        for (const el of ed.selectedElements()) {
          const f = findElement(ed.doc, el.id);
          if (f && !f.layer.locked) originals.set(el.id, structuredClone(el));
        }
        const prim = originals.get(hit.el.id) ?? [...originals.values()][0];
        if (!prim) return;
        mode = { kind: 'move', start: p.raw, originals, anchor: anchorOf(prim), bounds: [...originals.values()].reduce<Rect | null>((a, e) => unionRect(a, elementBounds(e, ed.assets)), null)!, snappable: prim.type !== 'terrain', moved: false };
      } else {
        mode = { kind: 'marquee', start: p.raw, end: p.raw, base: p.shift || ed.multiSelect ? [...ed.selection] : [] };
        if (!p.shift && !ed.multiSelect) ed.clearSelection();
      }
    },

    move(ed, p) {
      if (mode.kind === 'none') {
        const next = hitHandle(handlesFor(ed), p.raw.x, p.raw.y, ed.view.zoom);
        hover = next;
        const prim = ed.primary;
        hoverRot = (prim && rectOf(prim)?.rot) || 0;
        return;
      }
      if (mode.kind === 'handle') { applyHandle(ed, mode, p); return; }

      if (mode.kind === 'move') {
        const m = mode;
        let dx = p.raw.x - m.start.x, dy = p.raw.y - m.start.y;
        if (!m.moved && Math.hypot(dx, dy) * ed.view.zoom < 3) return; // still a click
        if (p.shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } // axis lock
        if (m.snappable && ed.view.snap && !p.free) {
          const ids = [...m.originals.keys()];
          const aligned = ed.snapRectMove(m.bounds, dx, dy, ids);
          if (aligned) { dx = aligned.dx; dy = aligned.dy; }
          else {
            const target = ed.snapPoint({ x: m.anchor.x + dx, y: m.anchor.y + dy });
            dx = target.x - m.anchor.x; dy = target.y - m.anchor.y;
          }
        } else ed.setGuides(null);
        m.moved = true;
        for (const [id, orig] of m.originals) {
          const el = findElement(ed.doc, id)?.el;
          if (!el) continue;
          const c = structuredClone(orig);
          translateElement(c, dx, dy);
          if (c.type === 'portal' && m.originals.size === 1) alignPortal(ed, c, p.free);
          Object.assign(el, c);
        }
        ed.touch();
        return;
      }

      // marquee
      mode.end = p.raw;
      const r = rectFromPoints(mode.start, mode.end);
      const ids: string[] = [];
      for (const layer of ed.doc.layers) {
        if (!layer.visible || layer.locked) continue;
        for (const el of layer.elements) if (!el.hidden && rectsIntersect(r, elementBounds(el, ed.assets))) ids.push(el.id);
      }
      ed.selection = [...new Set([...mode.base, ...ids])];
      ed.emit('selection');
    },

    up(ed) {
      const m = mode;
      mode = { kind: 'none' };
      if ((m.kind === 'move' && m.moved) || (m.kind === 'handle' && m.changed)) ed.commit();
      else if (m.kind === 'marquee') ed.emit('selection', 'meta');
      ed.touch();
    },

    dblclick(ed, p) {
      const el = ed.primary;
      if (el?.type === 'portal') { el.open = !el.open; ed.commit(); return; }
      if (el?.type === 'label') { ed.startEditLabel(el.id); return; }
      if (el?.type !== 'polygon' && el?.type !== 'wallpath') return;
      const near = nearestEdge(p.raw, el.points, el.type === 'polygon' || el.closed);
      if (near.index >= 0 && near.dist * ed.view.zoom < 10) {
        el.points.splice(near.index + 1, 0, { x: p.world.x, y: p.world.y });
        ed.commit();
      }
    },

    key(ed, e) {
      const step = e.shiftKey ? ed.doc.gridSize : ed.doc.gridSize / 10;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (arrows[e.key] && ed.selection.length) { ed.nudge(...arrows[e.key]); return true; }
      if (e.key === 'Escape') { mode = { kind: 'none' }; ed.clearSelection(); return true; }
      return false;
    },

    cancel(ed) { mode = { kind: 'none' }; ed.touch(); },

    overlay(_ed, ctx, s) {
      if (mode.kind !== 'marquee') return;
      const r = rectFromPoints(mode.start, mode.end);
      ctx.save();
      ctx.fillStyle = 'rgba(59,153,252,0.12)'; ctx.strokeStyle = ACCENT; ctx.lineWidth = 1 / s; ctx.setLineDash([5 / s, 3 / s]);
      ctx.fillRect(r.x, r.y, r.w, r.h); ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.restore();
    },
  };
}
