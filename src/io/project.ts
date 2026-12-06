import type { MapDoc } from '../core/types';
import { FORMAT_VERSION, normalizeDoc } from '../core/doc';
import type { Editor } from '../core/editor';
import type { SerializedAsset } from '../assets/asset';
import type { AssetCategory } from '../core/types';

export const PROJECT_EXT = 'dps';
export const FORMAT_ID = 'dungeon-studio-pro';

export interface ProjectFile {
  format: typeof FORMAT_ID;
  version: number;
  savedAt: string;
  doc: MapDoc;
  /** Imported art travels with the map so projects open identically anywhere. */
  assets: SerializedAsset[];
  emptyFolders: { category: AssetCategory; path: string }[];
}

import { stripActive } from '../core/levels';
/**
 * Project files carry only the imported art the map actually uses; the rest of the library lives in the app.
 * `withAssets: false` (autosave) leaves art out entirely.
 */
export function serializeProject(ed: Editor, withAssets = true): string {
  const doc = stripActive(ed.doc);
  let used: ((a: { id: string }) => boolean) | undefined;
  if (withAssets) { const text = JSON.stringify(doc); used = (a) => text.includes(a.id); }
  const file: ProjectFile = {
    format: FORMAT_ID, version: FORMAT_VERSION, savedAt: new Date().toISOString(),
    doc, assets: used ? ed.assets.serializeCustom(used) : [], emptyFolders: ed.assets.emptyFolders,
  };
  return JSON.stringify(file);
}

export interface ParsedProject { doc: MapDoc; assets?: SerializedAsset[]; emptyFolders?: ProjectFile['emptyFolders']; legacy: boolean }

/** Parses either a v2 project or a file saved by the original single-file app. Throws a readable error. */
export function parseProject(text: string): ParsedProject {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('This file is not valid JSON.'); }
  if (!raw || typeof raw !== 'object') throw new Error('This is not a Dungeon Studio project.');
  const r = raw as Record<string, unknown>;
  if (r.format === FORMAT_ID) {
    if (typeof r.version === 'number' && r.version > FORMAT_VERSION) throw new Error('This project was saved by a newer version of Dungeon Studio Pro.');
    return { doc: normalizeDoc(r.doc), assets: r.assets as SerializedAsset[] | undefined, emptyFolders: r.emptyFolders as ProjectFile['emptyFolders'], legacy: false };
  }
  if (Array.isArray(r.layers)) return { doc: normalizeDoc(r), legacy: true };
  throw new Error('This is not a Dungeon Studio project.');
}

/** Opens parsed project text into the editor. Returns warnings (e.g. skipped assets). */
export async function openProjectText(ed: Editor, text: string, name: string, token: unknown): Promise<string[]> {
  const parsed = parseProject(text);
  const warnings: string[] = [];
  if (!parsed.legacy) {
    const failed = await ed.assets.merge(parsed.assets, parsed.emptyFolders);
    if (failed.length) warnings.push(`${failed.length} imported asset(s) could not be loaded: ${failed.slice(0, 3).join(', ')}`);
  }
  ed.selection = [];
  ed.activeLayerId = parsed.doc.layers[0].id;
  ed.fileName = name;
  ed.fileToken = token;
  ed.setDoc(parsed.doc, { dirty: false, fit: true });
  return warnings;
}
