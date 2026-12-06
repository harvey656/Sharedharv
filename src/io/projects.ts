import { kvDelete, kvGet, kvPut } from '../assets/store';
import type { Editor } from '../core/editor';
import { renderToCanvas } from './export';
import { serializeProjectFull } from './project';

/** The app's own project library (phones, tablets, installed PWA): projects live in IndexedDB with a thumbnail. */
export interface ProjectMeta { id: string; title: string; savedAt: number; thumb: string; size: number; cols: number; rows: number }

const INDEX = 'proj:index';
const body = (id: string) => `proj:${id}`;

export async function listProjects(): Promise<ProjectMeta[]> {
  const list = (await kvGet<ProjectMeta[]>(INDEX)) ?? [];
  return [...list].sort((a, b) => b.savedAt - a.savedAt);
}

function thumbOf(ed: Editor): string {
  try {
    const d = ed.doc, ppi = Math.max(10, Math.floor(280 / Math.max(d.cols, d.rows)));
    const c = renderToCanvas(d, ed.assets, { ppi, grid: false, lighting: true, labels: true });
    return c.toDataURL('image/jpeg', 0.7);
  } catch { return ''; }
}

/** Saves the open map into the library (updating its entry when it already has one). Returns the entry id. */
export async function saveToLibrary(ed: Editor, id: string | null): Promise<string> {
  const text = await serializeProjectFull(ed);
  const pid = id ?? `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const meta: ProjectMeta = { id: pid, title: ed.doc.title, savedAt: Date.now(), thumb: thumbOf(ed), size: text.length, cols: ed.doc.cols, rows: ed.doc.rows };
  await kvPut(body(pid), text);
  const rest = ((await kvGet<ProjectMeta[]>(INDEX)) ?? []).filter((m) => m.id !== pid);
  await kvPut(INDEX, [meta, ...rest]);
  return pid;
}

export const readFromLibrary = (id: string): Promise<string | null> => kvGet<string>(body(id));

export async function deleteFromLibrary(id: string): Promise<void> {
  await kvDelete(body(id));
  await kvPut(INDEX, ((await kvGet<ProjectMeta[]>(INDEX)) ?? []).filter((m) => m.id !== id));
}

export async function renameInLibrary(id: string, title: string): Promise<void> {
  const list = (await kvGet<ProjectMeta[]>(INDEX)) ?? [];
  await kvPut(INDEX, list.map((m) => (m.id === id ? { ...m, title } : m)));
}
