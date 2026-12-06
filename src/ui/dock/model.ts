/** Pure layout model for the dockable side panels (no DOM, fully unit-tested). */
export type PanelId = 'assets' | 'inspector' | 'layers' | 'world';
export const PANEL_IDS: PanelId[] = ['assets', 'inspector', 'layers', 'world'];
export const PANEL_TITLES: Record<PanelId, string> = { assets: 'Assets', inspector: 'Properties', layers: 'Layers', world: 'World' };
export type Side = 'left' | 'right';

export interface Group { id: string; tabs: PanelId[]; active: PanelId; weight: number }
export interface Floating extends Group { x: number; y: number; w: number; h: number }
export interface Layout { left: Group[]; right: Group[]; floats: Floating[]; leftW: number; rightW: number; /** Layout schema: 2 added the World panel. */ v?: number }

/** Where a dragged panel (or whole group) can land. */
export type DropTarget =
  | { kind: 'group'; groupId: string }
  | { kind: 'side'; side: Side; index: number };

export const MIN_SIDE_W = 220;
export const MAX_SIDE_W = 640;
export const FLOAT_MIN = { w: 220, h: 140 };

let seq = 0;
const gid = () => `g${Date.now().toString(36)}${(seq++).toString(36)}`;
const mk = (tabs: PanelId[], weight = 1): Group => ({ id: gid(), tabs, active: tabs[0], weight });

export function defaultLayout(): Layout {
  return {
    left: [], leftW: 280, rightW: 310, v: 2,
    right: [mk(['assets'], 2.6), mk(['inspector', 'world'], 2.4), mk(['layers'], 1.6)],
    floats: [],
  };
}

const clone = (l: Layout): Layout => JSON.parse(JSON.stringify(l)) as Layout;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

export function allGroups(l: Layout): Group[] { return [...l.left, ...l.right, ...l.floats]; }
export function findGroup(l: Layout, id: string): Group | undefined { return allGroups(l).find((g) => g.id === id); }
export function groupOf(l: Layout, p: PanelId): Group | undefined { return allGroups(l).find((g) => g.tabs.includes(p)); }
export function isVisible(l: Layout, p: PanelId): boolean { return !!groupOf(l, p); }

function tidy(l: Layout): Layout {
  for (const k of ['left', 'right'] as const) l[k] = l[k].filter((g) => g.tabs.length);
  l.floats = l.floats.filter((g) => g.tabs.length);
  for (const g of allGroups(l)) if (!g.tabs.includes(g.active)) g.active = g.tabs[0];
  return l;
}

function detach(l: Layout, panels: PanelId[]): void {
  for (const g of allGroups(l)) g.tabs = g.tabs.filter((t) => !panels.includes(t));
}

/** Move panels (one tab, or a whole group's tabs) to a target. */
export function place(src: Layout, panels: PanelId[], target: DropTarget): Layout {
  if (!panels.length) return src;
  const l = clone(src);
  // Resolve the target group *before* detaching so indices stay meaningful.
  let side: Side | null = null, index = 0, into: string | null = null;
  if (target.kind === 'group') into = target.groupId;
  else {
    side = target.side;
    const ref = l[side][target.index];
    // Remember by id: detaching may remove groups ahead of the insertion point.
    const before = ref?.id ?? null;
    detach(l, panels);
    l[side] = l[side].filter((g) => g.tabs.length);
    index = before ? l[side].findIndex((g) => g.id === before) : l[side].length;
    if (index < 0) index = l[side].length;
    const g = mk(panels, 1);
    const sum = l[side].reduce((s, x) => s + x.weight, 0);
    g.weight = l[side].length ? sum / l[side].length : 1;
    l[side].splice(index, 0, g);
    return tidy(l);
  }
  const dest = findGroup(l, into!);
  if (!dest) return src;
  detach(l, panels);
  // The destination may have been emptied (dragging its only tab onto itself): keep it.
  dest.tabs.push(...panels.filter((p) => !dest.tabs.includes(p)));
  dest.active = panels[0];
  return tidy(l);
}

export function floatPanels(src: Layout, panels: PanelId[], x: number, y: number, w = 300, h = 420): Layout {
  if (!panels.length) return src;
  const l = clone(src);
  detach(l, panels);
  l.floats.push({ ...mk(panels, 1), x, y, w, h });
  return tidy(l);
}

export function hidePanel(src: Layout, p: PanelId): Layout { const l = clone(src); detach(l, [p]); return tidy(l); }

/** Reveal a panel: activate it if docked/floating, otherwise add it as a new group on the right. */
export function showPanel(src: Layout, p: PanelId): Layout {
  const g = groupOf(src, p);
  if (g) return setActive(src, p);
  const l = clone(src);
  l.right.push(mk([p], l.right.length ? l.right.reduce((s, x) => s + x.weight, 0) / l.right.length : 1));
  return tidy(l);
}

export function setActive(src: Layout, p: PanelId): Layout {
  const l = clone(src);
  const g = groupOf(l, p);
  if (g) g.active = p;
  return l;
}

export function reorderTab(src: Layout, p: PanelId, before: PanelId | null): Layout {
  const l = clone(src);
  const g = groupOf(l, p);
  if (!g) return src;
  g.tabs = g.tabs.filter((t) => t !== p);
  const i = before ? g.tabs.indexOf(before) : -1;
  if (i < 0) g.tabs.push(p); else g.tabs.splice(i, 0, p);
  g.active = p;
  return l;
}

/** Move the splitter after group `i` by `fraction` of the column (positive = down). */
export function resizeSplit(src: Layout, side: Side, i: number, deltaWeight: number): Layout {
  const l = clone(src);
  const a = l[side][i], b = l[side][i + 1];
  if (!a || !b) return src;
  const min = 0.25;
  const d = clamp(deltaWeight, min - a.weight, b.weight - min);
  a.weight += d; b.weight -= d;
  return l;
}

export function setSideWidth(src: Layout, side: Side, w: number): Layout {
  const l = clone(src);
  if (side === 'left') l.leftW = clamp(w, MIN_SIDE_W, MAX_SIDE_W); else l.rightW = clamp(w, MIN_SIDE_W, MAX_SIDE_W);
  return l;
}

export function moveFloat(src: Layout, id: string, x: number, y: number, w?: number, h?: number): Layout {
  const l = clone(src);
  const f = l.floats.find((g) => g.id === id);
  if (!f) return src;
  f.x = x; f.y = y;
  if (w !== undefined) f.w = Math.max(FLOAT_MIN.w, w);
  if (h !== undefined) f.h = Math.max(FLOAT_MIN.h, h);
  return l;
}

/** Keep floating windows reachable after the app window shrinks. */
export function clampFloats(src: Layout, vw: number, vh: number): Layout {
  let changed = false;
  const l = clone(src);
  for (const f of l.floats) {
    const x = clamp(f.x, -f.w + 80, Math.max(0, vw - 80)), y = clamp(f.y, 0, Math.max(0, vh - 40));
    if (x !== f.x || y !== f.y) { f.x = x; f.y = y; changed = true; }
  }
  return changed ? l : src;
}

/** Accept anything from storage; drop unknown/duplicate panels; fall back to the default if nothing usable. */
export function normalizeLayout(raw: unknown): Layout {
  const def = defaultLayout();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Partial<Layout>;
  const seen = new Set<PanelId>();
  const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
  const group = (g: unknown): Group | null => {
    if (!g || typeof g !== 'object') return null;
    const o = g as Partial<Group>;
    const tabs: PanelId[] = [];
    for (const t of Array.isArray(o.tabs) ? o.tabs : []) {
      if (PANEL_IDS.includes(t as PanelId) && !seen.has(t as PanelId)) { seen.add(t as PanelId); tabs.push(t as PanelId); }
    }
    if (!tabs.length) return null;
    return { id: typeof o.id === 'string' ? o.id : gid(), tabs, active: tabs.includes(o.active as PanelId) ? (o.active as PanelId) : tabs[0], weight: clamp(num(o.weight, 1), 0.25, 20) };
  };
  const side = (a: unknown) => (Array.isArray(a) ? a.map(group).filter((g): g is Group => !!g) : []);
  const left = side(r.left), right = side(r.right);
  const floats: Floating[] = [];
  if (Array.isArray(r.floats)) for (const f of r.floats) {
    const g = group(f);
    if (!g) continue;
    const o = f as Partial<Floating>;
    floats.push({ ...g, x: num(o.x, 80), y: num(o.y, 80), w: Math.max(FLOAT_MIN.w, num(o.w, 300)), h: Math.max(FLOAT_MIN.h, num(o.h, 400)) });
  }
  if (!left.length && !right.length && !floats.length && !Array.isArray(r.right)) return def;
  const out: Layout = { left, right, floats, v: 2, leftW: clamp(num(r.leftW, def.leftW), MIN_SIDE_W, MAX_SIDE_W), rightW: clamp(num(r.rightW, def.rightW), MIN_SIDE_W, MAX_SIDE_W) };
  // layouts saved before the World panel existed: give it a tab next to Properties
  if ((r.v ?? 1) < 2 && !seen.has('world')) {
    const home = allGroups(out).find((g) => g.tabs.includes('inspector')) ?? out.right[0] ?? out.left[0] ?? out.floats[0];
    if (home) home.tabs.push('world'); // a layout with everything hidden stays that way
  }
  return out;
}
