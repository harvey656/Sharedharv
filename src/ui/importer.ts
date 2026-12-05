import type { Editor } from '../core/editor';
import { planImport, type PackKind } from '../core/packs';
import { readZip } from '../core/zip';
import type { ImportEntry } from '../assets/importing';
import { mimeFor } from '../assets/importing';
import { saveBinaryFile } from '../io/platform';
import type { ImportSettings } from './ui-store';
import { uiStore } from './ui-store';

const KIND_NAME: Record<string, string> = {
  dungeondraft: 'Dungeondraft', foundry: 'Foundry VTT', profantasy: 'ProFantasy', studio: 'Dungeon Studio', generic: 'folder',
};

/** Unpacks any .zip files into their contents so they import like dropped folders. */
async function expandZips(entries: ImportEntry[], problems: string[]): Promise<ImportEntry[]> {
  const out: ImportEntry[] = [];
  for (const e of entries) {
    if (!/\.zip$/i.test(e.file.name)) { out.push(e); continue; }
    try {
      for (const z of await readZip(e.file)) {
        const parts = z.path.split('/').filter(Boolean);
        const name = parts.pop()!;
        out.push({ file: new File([(await z.data()) as BlobPart], name, { type: mimeFor(name) }), path: [...e.path, ...parts] });
      }
    } catch (err) { problems.push(`${e.file.name}: ${err instanceof Error ? err.message : 'could not read'}`); }
  }
  return out;
}

/** Shared by the import dialog, the asset panel and drag-and-drop: images, folders, archives and known pack layouts. */
export async function importEntries(ed: Editor, input: ImportEntry[], s: ImportSettings): Promise<number> {
  ed.toast('Reading files…');
  const problems: string[] = [];
  const entries = await expandZips(input, problems);
  const kind: PackKind = s.pack;
  const plan = await planImport(
    entries.map((e) => ({ path: e.path, name: e.file.name })),
    (i) => entries[i].file.text(),
    kind, s.category,
  );
  const usePack = plan.kind !== 'generic';
  let work: ImportEntry[];
  if (usePack) work = plan.items.map((it) => ({ file: entries[it.index].file, path: [], hint: it.hint }));
  else {
    const keep = new Set(plan.items.map((it) => it.index));
    work = entries.filter((_, i) => keep.has(i)).map((e) => ({ ...e }));
  }
  if (!work.length) {
    ed.toast(problems[0] ?? 'No image files found (PNG, JPG, WebP, SVG, GIF).');
    return 0;
  }
  ed.toast(`Importing ${work.length} image${work.length > 1 ? 's' : ''}…`);
  const slice = s.sliceCols * s.sliceRows > 1 ? { cols: s.sliceCols, rows: s.sliceRows } : undefined;
  const { added, failed } = await ed.assets.importEntries(work, {
    category: s.category, folder: s.folder, autoDetect: s.autoDetect, blocksLight: s.blocksLight,
    tileSquares: s.tileSquares, gridSize: ed.doc.gridSize, name: work.length === 1 ? s.name : undefined, slice,
  });
  if (added.length) {
    ed.dirty = true;
    ed.chooseAsset(added[added.length - 1]);
    ed.emit('meta');
  }
  const label = usePack ? `${KIND_NAME[plan.kind]} pack${plan.name ? ` “${plan.name}”` : ''}` : '';
  ed.toast(failed.length ? `Imported ${added.length}; ${failed.length} failed (${failed[0]})` : `Imported ${added.length} asset${added.length === 1 ? '' : 's'}${label ? ` from ${label}` : ''}`);

  const skipped = Object.entries(plan.skipped).map(([k, n]) => `${n} × ${k} skipped`);
  const detail = [...problems, ...plan.notes, ...skipped, ...failed.slice(0, 5)];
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
