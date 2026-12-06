import type { Editor } from '../core/editor';
import { planImport, type PackKind } from '../core/packs';
import { readZip } from '../core/zip';
import type { ImportEntry } from '../assets/importing';
import { detectCategory, mimeFor } from '../assets/importing';
import { assetPrefs } from '../assets/prefs';
import type { AssetCategory } from '../core/types';
import { saveBinaryFile } from '../io/platform';
import type { ImportSettings } from './ui-store';
import { uiStore } from './ui-store';

const KIND_NAME: Record<string, string> = {
  dungeondraft: 'Dungeondraft', foundry: 'Foundry VTT', profantasy: 'ProFantasy', studio: 'Dungeon Studio', generic: 'folder',
};

/** Unpacks any .zip files into their contents so they import like dropped folders. */
export async function expandZips(entries: ImportEntry[], problems: string[]): Promise<ImportEntry[]> {
  const out: ImportEntry[] = [];
  for (const e of entries) {
    if (!/\.zip$/i.test(e.file.name)) { out.push(e); continue; }
    try {
      for (const z of await readZip(e.file)) {
        const parts = z.path.split('/').filter(Boolean);
        const name = parts.pop()!;
        out.push({ file: new File([(await z.data()) as BlobPart], name, { type: mimeFor(name) }), path: [...e.path, ...parts], group: e.group ?? e.file.name.replace(/\.zip$/i, '') });
      }
    } catch (err) { problems.push(`${e.file.name}: ${err instanceof Error ? err.message : 'could not read'}`); }
  }
  return out;
}

let lastToast = 0;
const progress = (ed: Editor, total: number) => (done: number) => {
  const now = performance.now();
  if (total > 20 && (now - lastToast > 400 || done === total)) { lastToast = now; ed.toast(`Importing ${done} / ${total}…`); }
};

/** Shared by the import dialog, the asset panel and drag-and-drop: images, folders, archives and known pack layouts. */
export async function importEntries(ed: Editor, input: ImportEntry[], s: ImportSettings, collect?: string[]): Promise<number> {
  if (!collect) ed.toast('Reading files…');
  const problems: string[] = [];
  const category: AssetCategory = s.category === 'auto' ? 'objects' : s.category;
  const entries = await expandZips(input, problems);
  const kind: PackKind = s.pack;
  const plan = await planImport(
    entries.map((e) => ({ path: e.path, name: e.file.name })),
    (i) => entries[i].file.text(),
    kind, category,
  );
  const usePack = plan.kind !== 'generic';
  // A recognised game pack knows its own layout; a plain folder obeys the category you picked.
  const force = s.category !== 'auto' && !usePack;
  let work: ImportEntry[];
  if (usePack) work = plan.items.map((it) => ({ file: entries[it.index].file, path: [], hint: it.hint }));
  else {
    const keep = new Set(plan.items.map((it) => it.index));
    work = entries.filter((_, i) => keep.has(i)).map((e) => ({ ...e }));
  }
  if (!work.length) {
    if (collect) collect.push(...problems); else ed.toast(problems[0] ?? 'No image files found (PNG, JPG, WebP, SVG, GIF).');
    return 0;
  }
  if (!collect) ed.toast(`Importing ${work.length} image${work.length > 1 ? 's' : ''}…`);
  const slice = s.sliceCols * s.sliceRows > 1 ? { cols: s.sliceCols, rows: s.sliceRows } : undefined;
  const { added, failed } = await ed.assets.importEntries(work, {
    category, force, folder: s.folder, autoDetect: !force, blocksLight: s.blocksLight,
    tileSquares: s.tileSquares, gridSize: ed.doc.gridSize, onProgress: progress(ed, work.length), name: work.length === 1 ? s.name : undefined, slice,
  });
  if (added.length) {
    ed.dirty = true;
    ed.chooseAsset(added[added.length - 1]);
    assetPrefs.touch(added[added.length - 1].id);
    ed.emit('meta');
  }
  const label = usePack ? `${KIND_NAME[plan.kind]} pack${plan.name ? ` “${plan.name}”` : ''}` : '';
  const skipped = Object.entries(plan.skipped).map(([k, n]) => `${n} × ${k} skipped`);
  const detail = [...problems, ...plan.notes, ...skipped, ...failed.slice(0, 5)];
  if (collect) { collect.push(...detail); return added.length; }
  ed.toast(failed.length ? `Imported ${added.length}; ${failed.length} failed (${failed[0]})` : `Imported ${added.length} asset${added.length === 1 ? '' : 's'}${label ? ` from ${label}` : ''}`);
  if (detail.length) await uiStore.ask({ title: 'Import notes', message: detail.join('\n'), buttons: [{ id: 'ok', label: 'OK' }] });
  return added.length;
}

/** Saves every imported asset as a shareable .zip pack (re-importable with all settings). */
export async function exportPack(ed: Editor): Promise<void> {
  if (!ed.assets.custom().length) { ed.toast('Import some art first; there is nothing to pack.'); return; }
  const name = ed.doc.title || 'Asset Pack';
  const { blob, count } = await ed.assets.exportPack(name);
  const ok = await saveBinaryFile(blob, `${name.replace(/[^\w.-]+/g, '_')}_assets.zip`, 'Asset pack', 'zip');
  if (ok) ed.toast(`Exported ${count} asset${count === 1 ? '' : 's'}`);
}

/** Saves imported art as a Dungeondraft-style pack folder (zip) to feed Dungeondraft's pack exporter. */
export async function exportDungeondraft(ed: Editor): Promise<void> {
  if (!ed.assets.custom().length) { ed.toast('Import some art first; there is nothing to pack.'); return; }
  const name = ed.doc.title || 'Asset Pack';
  const { blob, count } = await ed.assets.exportDungeondraftPack(name, ed.doc.gridSize);
  const ok = await saveBinaryFile(blob, `${name.replace(/[^\w.-]+/g, '_')}_dungeondraft.zip`, 'Dungeondraft pack folder', 'zip');
  if (ok) ed.toast(`Exported ${count} asset${count === 1 ? '' : 's'} as a Dungeondraft pack folder`);
}

export const LOOSE = 'Loose files';
export const groupKey = (e: ImportEntry): string => e.group ?? e.path[0] ?? LOOSE;
export const groupsOf = (entries: ImportEntry[]): { key: string; entries: ImportEntry[] }[] => {
  const m = new Map<string, ImportEntry[]>();
  for (const e of entries) { const k = groupKey(e); if (!m.has(k)) m.set(k, []); m.get(k)!.push(e); }
  return [...m].map(([key, entries]) => ({ key, entries }));
};
const isArt = (e: ImportEntry) => /\.(png|jpe?g|webp|svg|gif|bmp|avif)$/i.test(e.file.name) || e.file.type.startsWith('image/');

/** What auto-detect would do with each image in a group, as counts per category. */
export function autoPreview(entries: ImportEntry[]): Partial<Record<AssetCategory, number>> {
  const out: Partial<Record<AssetCategory, number>> = {};
  for (const e of entries) if (isArt(e)) { const c = detectCategory(e.path, 'objects', e.path.length > 0).category; out[c] = (out[c] ?? 0) + 1; }
  return out;
}

/** Adds dropped/picked files to the import dialog's batch (archives are opened so their folders show up) and opens the dialog. */
export async function stageEntries(entries: ImportEntry[], category?: AssetCategory): Promise<void> {
  if (!entries.length) return;
  if (category && uiStore.dialog !== 'import') uiStore.patchImport({ category, folder: '', name: '' });
  uiStore.setReading(true);
  uiStore.open('import');
  try {
    const problems: string[] = [];
    const expanded = await expandZips(entries, problems);
    const have = new Set(uiStore.staged.map((e) => `${e.path.join('/')}/${e.file.name}/${e.file.size}`));
    const fresh = expanded.filter((e) => !have.has(`${e.path.join('/')}/${e.file.name}/${e.file.size}`));
    uiStore.setStaged([...uiStore.staged, ...fresh]);
    if (problems.length) await uiStore.ask({ title: 'Some files could not be read', message: problems.join('\n'), buttons: [{ id: 'ok', label: 'OK' }] });
  } finally { uiStore.setReading(false); }
}

/** Imports every non-skipped group in the batch, each with its own category, and reports once. */
export async function runStaged(ed: Editor): Promise<number> {
  const s = uiStore.importSettings;
  const groups = groupsOf(uiStore.staged).filter((g) => uiStore.groupCat[g.key] !== 'skip');
  const total = groups.reduce((n, g) => n + g.entries.length, 0);
  if (!total) return 0;
  ed.toast(`Importing ${total} file${total === 1 ? '' : 's'}…`);
  const notes: string[] = [];
  let added = 0;
  for (const g of groups) {
    const cat = uiStore.groupCat[g.key];
    added += await importEntries(ed, g.entries, { ...s, category: (cat && cat !== 'skip' ? cat : s.category), name: groups.length === 1 && g.entries.length === 1 ? s.name : '' }, notes);
  }
  ed.toast(`Imported ${added} asset${added === 1 ? '' : 's'} from ${groups.length} source${groups.length === 1 ? '' : 's'}`);
  if (notes.length) await uiStore.ask({ title: 'Import notes', message: notes.slice(0, 30).join('\n'), buttons: [{ id: 'ok', label: 'OK' }] });
  return added;
}

export interface SheetSprite { file: File; category: AssetCategory }

/** Imports sprites cut from a sheet; each keeps its own category, all go into one folder. */
export async function importSprites(ed: Editor, sprites: SheetSprite[], o: { folder: string; blocksLight: boolean; tileSquares: number }): Promise<number> {
  let added = 0, last: import('../assets/asset').Asset | null = null;
  const failed: string[] = [];
  for (const category of new Set(sprites.map((s) => s.category))) {
    const list = sprites.filter((s) => s.category === category);
    const res = await ed.assets.importEntries(list.map((s) => ({ file: s.file, path: [] })), {
      category, force: true, folder: o.folder, autoDetect: false, blocksLight: o.blocksLight, tileSquares: o.tileSquares,
      gridSize: ed.doc.gridSize, onProgress: progress(ed, list.length),
    });
    added += res.added.length; failed.push(...res.failed);
    if (res.added.length) last = res.added[res.added.length - 1];
  }
  if (last) { ed.dirty = true; ed.chooseAsset(last); assetPrefs.touch(last.id); ed.emit('meta'); }
  ed.toast(failed.length ? `Imported ${added}; ${failed.length} failed (${failed[0]})` : `Imported ${added} sprite${added === 1 ? '' : 's'}`);
  return added;
}
