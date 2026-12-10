import type { BlendMode, Layer, MapDoc } from './types';

/** Layer groups nest by path: a layer's `group` is "Architecture/Ground floor". Members of a group are always contiguous in the layer list. */
export interface GroupProps { opacity?: number; blend?: BlendMode; mask?: string }

export const SEP = '/';
export const cleanName = (s: string): string => s.replace(/[\/\\]/g, '-').trim().slice(0, 60) || 'Group';
export const nameOf = (path: string): string => path.slice(path.lastIndexOf(SEP) + 1);
export const parentOf = (path: string): string => (path.includes(SEP) ? path.slice(0, path.lastIndexOf(SEP)) : '');
export const join = (parent: string, name: string): string => (parent ? `${parent}${SEP}${name}` : name);
export const depthOf = (path: string): number => (path ? path.split(SEP).length : 0);
/** Is `group` the path itself or somewhere inside it? */
export const within = (group: string, path: string): boolean => group === path || group.startsWith(path + SEP);
export const inGroup = (l: Layer, path: string): boolean => !l.global && within(l.group, path);

/** Every group path (ancestors included), in the order the layer list reaches them. */
export function allGroups(layers: Layer[]): string[] {
  const out: string[] = [];
  for (const l of layers) {
    if (l.global || !l.group) continue;
    const parts = l.group.split(SEP);
    for (let i = 1; i <= parts.length; i++) { const p = parts.slice(0, i).join(SEP); if (!out.includes(p)) out.push(p); }
  }
  return out;
}

export type TreeNode = { kind: 'group'; path: string; name: string; children: TreeNode[]; layers: Layer[] } | { kind: 'layer'; layer: Layer };

/** The layer tree (top first). Assumes members are contiguous; run regroup() first if unsure. */
export function buildTree(layers: Layer[]): TreeNode[] {
  const root: TreeNode[] = [];
  const nodes = new Map<string, Extract<TreeNode, { kind: 'group' }>>();
  for (const l of layers) {
    if (l.global) continue;
    let into = root;
    if (l.group) {
      const parts = l.group.split(SEP);
      for (let i = 1; i <= parts.length; i++) {
        const path = parts.slice(0, i).join(SEP);
        let g = nodes.get(path);
        if (!g) { g = { kind: 'group', path, name: parts[i - 1], children: [], layers: [] }; nodes.set(path, g); into.push(g); }
        g.layers.push(l);
        into = g.children;
      }
    }
    into.push({ kind: 'layer', layer: l });
  }
  return root;
}

/** Re-orders the list so each group's layers sit together (a group lands where its first layer was). Globals stay on top. */
export function regroup(layers: Layer[]): void {
  const globals = layers.filter((l) => l.global), flat: Layer[] = [];
  const walk = (ns: TreeNode[]) => { for (const n of ns) { if (n.kind === 'layer') flat.push(n.layer); else walk(n.children); } };
  walk(buildTree(layers));
  layers.splice(0, layers.length, ...globals, ...flat);
}

export type Drag = { layer: string } | { group: string };
export type Drop = { layer: string; pos: 'before' | 'after' } | { group: string; pos: 'before' | 'after' | 'into' };

/** Moves a layer or a whole group next to / into another. Returns false when the move makes no sense (into itself, onto a global layer). */
export function moveItem(layers: Layer[], groups: Record<string, GroupProps> | undefined, drag: Drag, drop: Drop): boolean {
  const moving = 'layer' in drag ? layers.filter((l) => l.id === drag.layer && !l.global) : layers.filter((l) => inGroup(l, drag.group));
  if (!moving.length) return false;
  const tgtLayer = 'layer' in drop ? layers.find((l) => l.id === drop.layer) : undefined;
  if (tgtLayer?.global) return false;
  if ('group' in drop && 'group' in drag && within(drop.group, drag.group)) return false;   // a group cannot go inside itself
  if (tgtLayer && moving.includes(tgtLayer)) return false;
  let parent: string, at: Layer | null, after = false;
  if (tgtLayer) { parent = tgtLayer.group; at = tgtLayer; after = drop.pos === 'after'; }
  else {
    const d = drop as { group: string; pos: 'before' | 'after' | 'into' };
    const members = layers.filter((l) => inGroup(l, d.group));
    if (!members.length) return false;
    parent = d.pos === 'into' ? d.group : parentOf(d.group);
    at = d.pos === 'after' ? members[members.length - 1] : members[0];
    after = d.pos === 'after';
  }
  // new path for what moves
  let newPath = '';
  if ('group' in drag) {
    let name = nameOf(drag.group), n = 2;
    const sibling = (p: string) => layers.some((l) => !moving.includes(l) && within(l.group, p));
    const base = name;
    while (sibling(join(parent, name))) name = `${base} ${n++}`;
    newPath = join(parent, name);
    if (groups) {
      for (const k of Object.keys(groups)) if (within(k, drag.group)) { groups[newPath + k.slice(drag.group.length)] = groups[k]; if (newPath !== drag.group) delete groups[k]; }
    }
    for (const l of moving) l.group = newPath + l.group.slice(drag.group.length);
  } else moving[0].group = parent;
  const rest = layers.filter((l) => !moving.includes(l));
  let i = at ? rest.indexOf(at) : rest.length;
  if (at && after) i++;
  rest.splice(Math.max(i, rest.findIndex((l) => !l.global) < 0 ? rest.length : rest.findIndex((l) => !l.global)), 0, ...moving);
  layers.splice(0, layers.length, ...rest);
  regroup(layers);
  return true;
}

export const groupProps = (doc: Pick<MapDoc, 'groups'>, path: string): GroupProps => doc.groups?.[path] ?? {};

/** Renames a group (and everything inside it), keeping its look settings. Returns false if the name is taken or empty. */
export function renameGroup(layers: Layer[], groups: Record<string, GroupProps> | undefined, path: string, name: string): boolean {
  const nn = cleanName(name);
  const target = join(parentOf(path), nn);
  if (target === path) return true;
  if (layers.some((l) => within(l.group, target))) return false;
  for (const l of layers) if (!l.global && within(l.group, path)) l.group = target + l.group.slice(path.length);
  if (groups) for (const k of Object.keys(groups)) if (within(k, path)) { groups[target + k.slice(path.length)] = groups[k]; delete groups[k]; }
  return true;
}

/** Dissolves a group: its layers move up to the parent. */
export function ungroup(layers: Layer[], groups: Record<string, GroupProps> | undefined, path: string): void {
  const parent = parentOf(path);
  for (const l of layers) {
    if (l.global || !within(l.group, path)) continue;
    l.group = l.group === path ? parent : join(parent, l.group.slice(path.length + 1));
  }
  if (groups) for (const k of Object.keys(groups)) if (within(k, path)) delete groups[k];
  regroup(layers);
}

/** Product of the opacities of every group the layer sits in (0..1). */
export function groupOpacity(doc: Pick<MapDoc, 'groups'>, layer: Layer): number {
  if (!layer.group || !doc.groups) return 1;
  const parts = layer.group.split(SEP);
  let k = 1;
  for (let i = 1; i <= parts.length; i++) k *= (groupProps(doc, parts.slice(0, i).join(SEP)).opacity ?? 100) / 100;
  return k;
}
