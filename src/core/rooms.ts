import type { MapDoc, Pt, StampEl } from './types';
import { pointInPolygon } from './geometry';
import { flattenPath } from './path';

/** The inside of a walled room: where "keep inside room" objects are allowed to show. */
export interface Room { pts: Pt[]; area: number }

const areaOf = (pts: Pt[]): number => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a) / 2; };
const rect = (x: number, y: number, w: number, h: number): Pt[] => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];

/** Walled rooms: independent wall boxes and closed wall paths, plus floors with auto-walls (inset to the wall's inner face). */
export function collectRooms(doc: Pick<MapDoc, 'layers'>): Room[] {
  const out: Room[] = [];
  const add = (pts: Pt[]) => { if (pts.length >= 3) { const area = areaOf(pts); if (area > 1) out.push({ pts, area }); } };
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    for (const el of layer.elements) {
      if (el.hidden) continue;
      switch (el.type) {
        case 'wallbox': { const t = Math.max(0, el.thickness) / 2; if (el.w > 2 * t && el.h > 2 * t) add(rect(el.x + t, el.y + t, el.w - 2 * t, el.h - 2 * t)); break; }
        case 'box': if (el.autoWall) { const t = Math.max(0, el.wallThickness) / 2; if (el.w > 2 * t && el.h > 2 * t) add(rect(el.x + t, el.y + t, el.w - 2 * t, el.h - 2 * t)); } break;
        case 'polygon': if (el.autoWall) add(el.points); break;
        case 'wallpath': if (el.closed) add(el.smooth ? flattenPath(el.points, true, true) : el.points); break;
        default:
      }
    }
  }
  return out;
}

/** The smallest room holding the object's centre, or null (open ground, or art bigger than the room such as a map background). */
export function roomOf(rooms: Room[], el: Pick<StampEl, 'x' | 'y' | 'w' | 'h' | 'clipRoom'>): Room | null {
  if (el.clipRoom === false) return null;
  let best: Room | null = null;
  for (const r of rooms) if ((!best || r.area < best.area) && pointInPolygon(el.x, el.y, r.pts)) best = r;
  return best && el.w * el.h <= best.area ? best : null;
}
