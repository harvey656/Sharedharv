#!/usr/bin/env node
// Sort loose asset folders (e.g. Dungeon Painter Studio workshop items) into Type/Subtype folders.
//   node tools/sort-assets.mjs <sourceDir> <destDir>            dry run: prints the plan, changes nothing
//   node tools/sort-assets.mjs <sourceDir> <destDir> --apply    copy files (originals untouched)
//   add --move to move instead of copy, --scan to just list what is in the source
// Identical files (same content) are kept once. A manifest.csv in destDir maps every file back to its origin.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const [src, dest] = args.filter((a) => !a.startsWith('--'));
if (!src || (!dest && !flags.has('--scan'))) { console.log('Usage: node tools/sort-assets.mjs <sourceDir> <destDir> [--apply] [--move] [--scan]'); process.exit(1); }
const IMG = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif', '.bmp', '.tga']);

// Main types, checked in order. Each is [name, keywords]. A keyword matches a whole word (plural 's' ignored).
const MAIN = [
  ['Doors', ['door', 'gate', 'portcullis', 'portal', 'window', 'archway', 'doorway', 'shutter', 'trapdoor', 'hatch']],
  ['Stairs', ['stair', 'staircase', 'ladder', 'step', 'ramp']],
  ['Lights', ['light', 'torch', 'lamp', 'lantern', 'candle', 'chandelier', 'brazier', 'sconce', 'glow', 'campfire', 'bonfire']],
  ['Effects', ['fx', 'effect', 'smoke', 'fire', 'dust', 'fog', 'mist', 'spark', 'particle', 'magic', 'spell', 'blood', 'splatter']],
  ['Walls', ['wall', 'fence', 'palisade', 'rampart', 'battlement', 'barricade', 'railing']],
  ['Roofs', ['roof', 'thatch', 'shingle', 'rooftop']],
  ['Paths', ['path', 'road', 'trail', 'cobble', 'bridge', 'river', 'stream', 'pond', 'lake', 'water']],
  ['Floors', ['floor', 'tile', 'flagstone', 'paving', 'carpet', 'rug', 'terrain', 'ground', 'texture', 'dirt', 'sand', 'snow', 'ice', 'mud', 'cave', 'cavern', 'plank', 'parquet', 'marble']],
  ['Tokens', ['token', 'monster', 'npc', 'character', 'creature', 'hero', 'miniature']],
];
// Sub types, checked in order within a main type's context; first match wins. '*' = applies to any main type.
const SUB = [
  ['Trees', ['tree', 'oak', 'pine', 'birch', 'willow', 'palm', 'stump', 'log', 'conifer', 'fir', 'spruce', 'maple', 'dead tree']],
  ['Bushes', ['bush', 'shrub', 'hedge', 'bramble', 'thicket']],
  ['Grass', ['grass', 'meadow', 'lawn', 'reed', 'fern', 'weed', 'moss']],
  ['Flowers', ['flower', 'rose', 'lily', 'tulip', 'mushroom', 'fungus', 'vine', 'ivy']],
  ['Rocks', ['rock', 'boulder', 'stone', 'pebble', 'stalagmite', 'stalactite', 'crystal', 'cliff', 'rubble', 'debris']],
  ['Water', ['water', 'river', 'stream', 'pond', 'lake', 'fountain', 'well', 'puddle']],
  ['Wood', ['wood', 'oak', 'pine', 'birch', 'wooden', 'plank', 'timber', 'parquet']],
  ['Stone', ['stone', 'brick', 'flagstone', 'cobble', 'dungeon', 'castle', 'masonry', 'slate', 'marble']],
  ['Dirt & Sand', ['dirt', 'sand', 'mud', 'earth', 'gravel', 'desert', 'cave', 'cavern']],
  ['Snow & Ice', ['snow', 'ice', 'frost', 'frozen']],
  ['Fabric', ['carpet', 'rug', 'cloth', 'banner', 'curtain', 'tapestry', 'tent']],
  ['Tables', ['table', 'desk', 'counter', 'bar']],
  ['Seating', ['chair', 'stool', 'bench', 'throne', 'pew', 'couch', 'sofa']],
  ['Beds', ['bed', 'bedroll', 'cot', 'hammock', 'coffin']],
  ['Storage', ['chest', 'barrel', 'crate', 'box', 'sack', 'bag', 'basket', 'shelf', 'bookcase', 'cabinet', 'wardrobe', 'urn', 'jar', 'pot', 'vase', 'cask', 'keg']],
  ['Containers & Food', ['food', 'bread', 'meat', 'fruit', 'cheese', 'bottle', 'mug', 'cup', 'plate', 'goblet', 'potion', 'drink', 'ale']],
  ['Books & Scrolls', ['book', 'scroll', 'map', 'paper', 'letter', 'tome', 'note']],
  ['Weapons & Armor', ['weapon', 'sword', 'axe', 'shield', 'armor', 'armour', 'bow', 'spear', 'helmet', 'dagger', 'mace', 'rack']],
  ['Treasure', ['treasure', 'gold', 'coin', 'gem', 'jewel', 'loot', 'hoard', 'idol']],
  ['Traps & Hazards', ['trap', 'spike', 'pit', 'lava', 'hazard', 'web', 'cobweb', 'acid']],
  ['Bones & Remains', ['bone', 'skull', 'skeleton', 'corpse', 'remains', 'grave', 'tomb', 'tombstone', 'sarcophagus']],
  ['Altars & Religious', ['altar', 'statue', 'shrine', 'pentagram', 'rune', 'circle', 'obelisk', 'pillar', 'column', 'totem', 'idol', 'temple']],
  ['Workshop & Tools', ['anvil', 'forge', 'furnace', 'tool', 'workbench', 'loom', 'cauldron', 'alchemy', 'lab', 'wheel', 'cart', 'wagon', 'barrow']],
  ['Kitchen', ['kitchen', 'stove', 'oven', 'hearth', 'fireplace', 'sink', 'tub', 'bath']],
  ['Rooms & Decor', ['decor', 'rug', 'mirror', 'painting', 'picture', 'frame', 'chandelier', 'clutter']],
  ['Ships & Docks', ['ship', 'boat', 'dock', 'pier', 'mast', 'sail', 'anchor', 'rope']],
  ['Camp', ['camp', 'campfire', 'tent', 'bedroll']],
];

// Materials only make sense for floors/walls; furniture and nature props only for objects.
const SURF_ONLY = new Set(['Wood', 'Stone', 'Dirt & Sand', 'Snow & Ice', 'Fabric']);
const OBJ_ONLY = new Set(['Trees', 'Bushes', 'Flowers', 'Rocks', 'Tables', 'Seating', 'Beds', 'Storage', 'Containers & Food', 'Books & Scrolls', 'Weapons & Armor', 'Treasure', 'Traps & Hazards', 'Bones & Remains', 'Altars & Religious', 'Workshop & Tools', 'Kitchen', 'Rooms & Decor', 'Ships & Docks', 'Camp']);
const tokens = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  .map((t) => (t.length > 3 && t.endsWith('ies') ? t.slice(0, -3) + 'y' : t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t));
const hit = (words, keys) => keys.some((k) => { const p = k.split(' '); return p.length === 1 ? words.includes(k) : words.join(' ').includes(k); });
const titleCase = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/** Filename counts most, then nearest folders; the workshop id (top folder) is ignored. */
function classify(rel) {
  const parts = rel.split(path.sep);
  const file = tokens(path.parse(parts.at(-1)).name);
  const folders = parts.slice(1, -1).map(tokens);
  const levels = [file, ...folders.reverse()];
  const pick = (table) => { for (const lv of levels) for (const [name, keys] of table) if (hit(lv, keys)) return name; return null; };
  const main = pick(MAIN) ?? 'Objects';
  let sub = null;
  const surface = ['Floors', 'Walls', 'Paths', 'Roofs'].includes(main);
  if (main !== 'Doors' && main !== 'Stairs' && main !== 'Lights') sub = pick(SUB.filter(([n]) => (surface ? !OBJ_ONLY.has(n) : !SURF_ONLY.has(n))));
  if (!sub && main === 'Objects') sub = 'Misc';
  if (!sub && (main === 'Lights' || main === 'Effects' || main === 'Walls' || main === 'Doors' || main === 'Stairs')) {
    const f = levels.flat().find((w) => w.length > 3 && !['light', 'wall', 'door', 'stair'].includes(w)); // keep a recognisable bucket
    sub = f && folders.length ? titleCase(parts.at(-2)) : 'General';
  }
  return { main, sub: sub ?? 'General' };
}

const files = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    const full = path.join(d, n);
    const st = statSync(full);
    if (st.isDirectory()) walk(full); else if (IMG.has(path.extname(n).toLowerCase())) files.push(full);
  }
})(src);

if (flags.has('--scan')) {
  const byExt = {}, tops = {};
  const all = [];
  (function walk(d) { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) walk(f); else all.push(f); } })(src);
  for (const f of all) { const e = path.extname(f).toLowerCase() || '(none)'; byExt[e] = (byExt[e] ?? 0) + 1; const t = path.relative(src, f).split(path.sep)[0]; tops[t] = (tops[t] ?? 0) + 1; }
  console.log('File types:', byExt);
  console.log(`${Object.keys(tops).length} top-level items. First 15:`, Object.entries(tops).slice(0, 15));
  console.log('Sample paths:'); all.slice(0, 40).forEach((f) => console.log('  ' + path.relative(src, f)));
  process.exit(0);
}

const seen = new Map();           // content hash -> first destination
const plan = [], dupes = [], tally = {};
const taken = new Set();
for (const f of files.sort()) {
  const rel = path.relative(src, f);
  const hash = createHash('sha1').update(readFileSync(f)).digest('hex');
  if (seen.has(hash)) { dupes.push([rel, seen.get(hash)]); continue; }
  const { main, sub } = classify(rel);
  const dir = path.join(dest, main, sub);
  let name = path.basename(f), n = 1;
  while (taken.has(path.join(dir, name).toLowerCase()) || existsSync(path.join(dir, name))) name = `${path.parse(f).name}_${++n}${path.extname(f)}`;
  const target = path.join(dir, name);
  taken.add(target.toLowerCase()); seen.set(hash, target);
  plan.push({ from: f, to: target, rel, main, sub });
  tally[`${main} / ${sub}`] = (tally[`${main} / ${sub}`] ?? 0) + 1;
}

console.log(`${files.length} images found, ${plan.length} unique, ${dupes.length} duplicates skipped.\n`);
for (const [k, v] of Object.entries(tally).sort()) console.log(`  ${String(v).padStart(5)}  ${k}`);
if (!flags.has('--apply')) { console.log('\nDry run only. Add --apply to write files.'); process.exit(0); }

for (const p of plan) {
  mkdirSync(path.dirname(p.to), { recursive: true });
  if (flags.has('--move')) { try { renameSync(p.from, p.to); } catch { cpSync(p.from, p.to); } } else cpSync(p.from, p.to);
}
const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
writeFileSync(path.join(dest, 'manifest.csv'), ['original,sorted,type,subtype', ...plan.map((p) => [q(p.rel), q(path.relative(dest, p.to)), q(p.main), q(p.sub)].join(','))].join('\n'));
console.log(`\nDone. ${plan.length} files written to ${dest}; manifest.csv lists where each came from.`);
