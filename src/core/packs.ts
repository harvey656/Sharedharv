import type { AssetCategory } from './types';

/** What a pack format tells us about one image. */
export interface ImportHint {
  category: AssetCategory;
  /** Folder path inside the library (pack name first). */
  folder: string[];
  /** Source art resolution in pixels per grid square (scales objects/tiles/portals to the map grid). */
  ppg?: number;
  /** Fit the longest side to this many squares (tokens). */
  fit?: number;
  tileSquares?: number;
  atlas?: { name: string; x: number; y: number; w: number; h: number }[];
  /** Saved metadata from a Dungeon Studio pack; overrides defaults. */
  meta?: Record<string, unknown>;
}

export type PackKind = 'auto' | 'generic' | 'dungeondraft' | 'foundry' | 'profantasy' | 'studio';
export const PACK_KINDS: { value: PackKind; label: string }[] = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'generic', label: 'Plain folders / Dungeon Painter Studio' },
  { value: 'dungeondraft', label: 'Dungeondraft pack folder' },
  { value: 'foundry', label: 'Foundry VTT module / world' },
  { value: 'profantasy', label: 'ProFantasy (CC3+, Dungeon Designer…)' },
  { value: 'studio', label: 'Dungeon Studio pack' },
];

export interface RawRef { path: string[]; name: string }
export interface PackPlanItem { index: number; hint: ImportHint }
export interface PackPlan {
  kind: Exclude<PackKind, 'auto'>;
  name: string;
  items: PackPlanItem[];
  /** Counts of files that were ignored, by extension or reason. */
  skipped: Record<string, number>;
  notes: string[];
}

export const IMAGE_EXT = /\.(png|jpe?g|webp|svg|bmp|gif|avif)$/i;
const ext = (n: string) => (n.match(/\.([^.]+)$/)?.[1] ?? '').toLowerCase();
const stem = (n: string) => n.replace(/\.[^.]+$/, '');
const low = (a: string[]) => a.map((s) => s.toLowerCase());

/** Formats we recognise but cannot read, with where to get usable art from. */
const UNSUPPORTED: Record<string, string> = {
  dungeondraft_pack: 'Dungeondraft .dungeondraft_pack files are packed; import the pack’s source folder instead',
  fsc: 'ProFantasy symbol catalogues (.fsc) are proprietary; export symbols as PNG from CC3+ and import those',
  sym: 'ProFantasy .sym symbols are proprietary; export them as PNG from CC3+',
  fsd: 'ProFantasy .fsd files are proprietary', fsf: 'ProFantasy .fsf files are proprietary', fcw: 'ProFantasy maps (.fcw) cannot be read; export the map as an image',
  dungeondraft_map: 'Dungeondraft maps cannot be read; export the map as an image',
};

/** Whole-word match (plural allowed), so "Fireplace" is not "fire" and "Footsteps" is not "step". */
const W = (words: string) => new RegExp(`(^|[^a-z])(${words})(e?s)?($|[^a-z])`);
const GENERIC: { cat: AssetCategory; re: RegExp }[] = [
  { cat: 'portals', re: W('door|window|portal|gate|entrance') },
  { cat: 'stairs', re: W('stair|step|ladder|staircase') },
  { cat: 'lights', re: W('light|torch|gobo|aura|lamp') },
  { cat: 'fx', re: W('fx|effect|particle|smoke|fire|dust|mist|fog') },
  { cat: 'walls', re: W('wall|fence|barrier|masonry|border') },
  { cat: 'tiles', re: W('floor|tile|terrain|ground|carpet|texture|fill|bitmap fill|pattern|path|road|water|grass|cave') },
  { cat: 'objects', re: W('object|prop|token|stamp|furniture|decor|tree|item|symbol|monster|npc|creature|vehicle|building|castle') },
];

const classifyByName = (folders: string[]): AssetCategory | null => {
  for (let i = folders.length - 1; i >= 0; i--) { // deepest folder name wins
    const f = folders[i].toLowerCase();
    for (const r of GENERIC) if (r.re.test(f)) return r.cat;
  }
  return null;
};

/** Reads a (small) manifest as JSON, returning null on anything unexpected. */
async function json(read: (i: number) => Promise<string>, i: number): Promise<Record<string, unknown> | null> {
  try { const v = JSON.parse(await read(i)); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

/**
 * Looks at every file in a dropped folder / archive and decides how each image should be imported.
 * `read` fetches a file's text (only called for small manifests).
 */
export async function planImport(files: RawRef[], read: (i: number) => Promise<string>, forced: PackKind = 'auto', fallback: AssetCategory = 'objects'): Promise<PackPlan> {
  const skipped: Record<string, number> = {};
  const notes: string[] = [];
  const bump = (k: string) => { skipped[k] = (skipped[k] ?? 0) + 1; };
  const junk = (f: RawRef) => /^(\.ds_store|thumbs\.db|desktop\.ini)$/i.test(f.name) || f.path.some((s) => s === '__MACOSX' || s.startsWith('.'));

  const live = files.map((f, i) => ({ f, i })).filter(({ f }) => !junk(f));
  const manifests = live.filter(({ f }) => /^(pack|module|world|system)\.json$/i.test(f.name));

  // ---- detect
  let kind: PackPlan['kind'] = 'generic';
  let name = '';
  let base: string[] = [];
  const studio = await (async () => {
    for (const m of manifests) { const j = await json(read, m.i); if (j?.format === 'dungeon-studio-pack') return { m, j }; }
    return null;
  })();
  const dd = await (async () => {
    for (const m of manifests.filter(({ f }) => /^pack\.json$/i.test(f.name))) {
      const j = await json(read, m.i);
      if (j && typeof j.id === 'string' && typeof j.name === 'string' && j.format !== 'dungeon-studio-pack') return { m, j };
    }
    return null;
  })();
  const foundry = await (async () => {
    for (const m of manifests.filter(({ f }) => /^(module|world|system)\.json$/i.test(f.name))) {
      const j = await json(read, m.i);
      if (j && (typeof j.id === 'string' || typeof j.name === 'string')) return { m, j };
    }
    return null;
  })();
  const pf = live.some(({ f }) => ['fsc', 'sym', 'fsd', 'fsf', 'fcw', 'fpt'].includes(ext(f.name)))
    || live.some(({ f }) => f.path.some((s) => /^(symbol catalogs?|fill styles?|cc3\+?|campaign cartographer)$/i.test(s)));

  const auto = forced === 'auto';
  if ((auto || forced === 'studio') && studio) { kind = 'studio'; base = studio.m.f.path; name = String(studio.j.name ?? ''); }
  else if ((auto || forced === 'dungeondraft') && (dd || live.some(({ f }) => low(f.path).join('/').includes('textures/objects')))) {
    kind = 'dungeondraft';
    if (dd) { base = dd.m.f.path; name = String(dd.j.name); }
  } else if ((auto || forced === 'foundry') && foundry) { kind = 'foundry'; base = foundry.m.f.path; name = String(foundry.j.title ?? foundry.j.name ?? ''); }
  else if (forced === 'dungeondraft' || forced === 'foundry' || forced === 'studio') kind = forced;
  else if (forced === 'profantasy' || (auto && pf)) kind = 'profantasy';
  const rel = (f: RawRef) => (base.length && base.every((s, i) => f.path[i] === s) ? f.path.slice(base.length) : f.path);
  if (!name) name = (base[base.length - 1] ?? files.find((f) => f.path.length)?.path[0] ?? '').toString();

  // ---- companion atlas manifests (TexturePacker-style .json next to a sheet)
  const atlases = new Map<string, PackPlanItem['hint']['atlas']>();
  for (const { f, i } of live) {
    if (ext(f.name) !== 'json' || /^(pack|module|world|system)\.json$/i.test(f.name)) continue;
    const j = await json(read, i);
    const fr = j?.frames as unknown;
    if (!fr) continue;
    const list = Array.isArray(fr) ? fr : Object.entries(fr as object).map(([k, v]) => ({ ...(v as object), filename: k }));
    const rects = (list as { filename?: string; frame?: { x: number; y: number; w: number; h: number } }[])
      .filter((e) => e.frame && e.frame.w > 0 && e.frame.h > 0)
      .map((e, n) => ({ name: stem(String(e.filename ?? `frame ${n + 1}`).split('/').pop()!), ...e.frame! }));
    if (rects.length > 1) atlases.set([...f.path, stem(f.name)].join('/').toLowerCase(), rects);
  }

  // ---- classify
  const items: PackPlanItem[] = [];
  let studioMeta: Map<string, Record<string, unknown>> | null = null;
  if (kind === 'studio' && studio) {
    studioMeta = new Map();
    for (const a of (studio.j.assets as { path?: string }[] | undefined) ?? []) if (a?.path) studioMeta.set(String(a.path).toLowerCase(), a as Record<string, unknown>);
  }
  for (const { f, i } of live) {
    const e = ext(f.name);
    if (!IMAGE_EXT.test(f.name)) {
      if ((e.startsWith('dungeondraft_') && !UNSUPPORTED[e]) || e === 'json' || e === 'txt' || e === 'md' || e === 'html' || e === 'css' || e === 'js' || e === 'mjs' || e === 'lock' || e === 'db' || e === 'cfg' || e === 'xml') continue; // metadata, not art
      bump(UNSUPPORTED[e] ? e : `.${e || 'unknown'}`);
      continue;
    }
    const folders = rel(f);
    const lf = low(folders);
    const atlas = atlases.get([...f.path, stem(f.name)].join('/').toLowerCase());
    const pack = name ? [name] : [];
    let hint: ImportHint;
    if (kind === 'dungeondraft') {
      const t = lf.indexOf('textures');
      const after = t >= 0 ? folders.slice(t + 1) : folders;
      const top = (after[0] ?? '').toLowerCase();
      const sub = after.slice(1);
      const cat: AssetCategory = top === 'objects' ? 'objects' : top === 'walls' ? 'walls' : top === 'portals' ? 'portals' : top === 'lights' ? 'lights'
        : ['paths', 'terrain', 'tilesets', 'patterns', 'roofs', 'materials', 'caves', 'water'].includes(top) ? 'tiles' : (classifyByName(after) ?? 'objects');
      hint = { category: cat, folder: [...pack, ...(sub.length ? sub : top ? [top[0].toUpperCase() + top.slice(1)] : [])], ppg: 256 };
    } else if (kind === 'foundry') {
      const cat = classifyByName(folders) ?? 'objects';
      const tokens = lf.some((s) => /^tokens?$/.test(s));
      const trimmed = folders.filter((s) => !/^(assets?|art|images?|img|modules?|worlds?|systems?)$/i.test(s));
      hint = { category: cat, folder: [...pack, ...trimmed.slice(-3)], ...(tokens ? { fit: 1 } : { ppg: 100 }) };
    } else if (kind === 'profantasy') {
      const cat = classifyByName(folders) ?? 'objects';
      hint = { category: cat, folder: [...pack, ...folders.slice(-3)] };
    } else if (kind === 'studio') {
      const m = studioMeta?.get([...folders, f.name].join('/').toLowerCase());
      const cat = ((m?.category as AssetCategory | undefined) ?? classifyByName(folders) ?? fallback);
      hint = { category: cat, folder: m?.folder ? String(m.folder).split('/') : [...folders.slice(1)], meta: m };
    } else {
      hint = { category: classifyByName(folders) ?? fallback, folder: folders };
    }
    if (atlas) hint.atlas = atlas;
    items.push({ index: i, hint });
  }
  for (const [k, n] of Object.entries(skipped)) {
    if (UNSUPPORTED[k]) { notes.push(`${n} × ${UNSUPPORTED[k]}.`); delete skipped[k]; }
  }
  if (kind === 'profantasy' && !items.length) notes.push('No images found. Export symbols/fills from the ProFantasy tool as PNG (File → Export) and import the folder.');
  return { kind, name, items, skipped, notes };
}
