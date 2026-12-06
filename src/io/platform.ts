/**
 * File access behind one interface. In Electron it uses native dialogs through the preload bridge;
 * in a browser it uses the File System Access API when present and falls back to download/<input>.
 */

import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export interface OpenedFile { name: string; text: string; token: unknown }
export interface SavedFile { name: string; token: unknown }

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'none' | 'downloading' | 'ready' | 'error' | 'unavailable';
  current: string; version: string; notes: string; percent: number; error: string;
  canAuto: boolean; auto: boolean; releaseUrl: string; platform: string;
}
interface UpdaterBridge {
  get(): Promise<UpdateState>; check(): Promise<void>; download(): Promise<void>; install(discard?: boolean): Promise<boolean>;
  setAuto(on: boolean): Promise<void>; openPage(): Promise<void>; onState(cb: (s: UpdateState) => void): void;
}
interface DspBridge {
  updater?: UpdaterBridge;
  openProject(): Promise<{ path: string; name: string; text: string } | null>;
  readPath(path: string): Promise<{ path: string; name: string; text: string } | null>;
  saveProject(a: { text: string; path: string | null; suggested: string }): Promise<{ path: string; name: string } | null>;
  saveBinary(a: { data: Uint8Array; suggested: string; ext: string; label: string }): Promise<boolean>;
  setDirty(dirty: boolean, title: string): void;
  onOpenPath(cb: (path: string) => void): void;
  confirmDiscard(): Promise<'save' | 'discard' | 'cancel'>;
  onBeforeClose(cb: () => void): void;
  closeNow(): void;
}
declare global { interface Window { dsp?: DspBridge } }

type FsWindow = Window & {
  showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandleLike>;
  showOpenFilePicker?: (o: unknown) => Promise<FileSystemFileHandleLike[]>;
};
interface FileSystemFileHandleLike {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(d: BlobPart): Promise<void>; close(): Promise<void> }>;
}

const w = window as FsWindow;
const abort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

export const isElectron = () => !!window.dsp;
/** Running inside the Android/iOS app shell. */
export const isNative = () => !!window.Capacitor?.isNativePlatform?.();

const toBase64 = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] ?? '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

/** Hands a file to the system share sheet (Save to Files, Drive, messaging apps…). */
export async function shareFile(blob: Blob, name: string, title = name): Promise<boolean> {
  if (isNative()) {
    try {
      const { uri } = await Filesystem.writeFile({ path: name, data: await toBase64(blob), directory: Directory.Cache, recursive: true });
      await Share.share({ title, files: [uri], dialogTitle: title });
      return true;
    } catch (e) {
      if (/cancel/i.test(String(e))) return false;
      throw e;
    }
  }
  const f = new File([blob], name, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.canShare?.({ files: [f] })) {
    try { await nav.share({ files: [f], title }); return true; } catch (e) { if (abort(e)) return false; }
  }
  download(blob, name);
  return true;
}

function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function pickWithInput(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function openProjectFile(): Promise<OpenedFile | null> {
  if (window.dsp) {
    const r = await window.dsp.openProject();
    return r && { name: r.name, text: r.text, token: r.path };
  }
  if (w.showOpenFilePicker) {
    try {
      const [h] = await w.showOpenFilePicker({ types: [{ description: 'Dungeon Studio project', accept: { 'application/json': ['.dps', '.json'] } }] });
      return { name: h.name, text: await (await h.getFile()).text(), token: h };
    } catch (e) { if (abort(e)) return null; throw e; }
  }
  const f = await pickWithInput('.dps,.json,application/json');
  return f && { name: f.name, text: await f.text(), token: null };
}

export async function readProjectPath(path: string): Promise<OpenedFile | null> {
  const r = await window.dsp?.readPath(path);
  return r ? { name: r.name, text: r.text, token: r.path } : null;
}

/** `token` is whatever a previous open/save returned; passing it saves in place without asking. */
export async function saveProjectFile(text: string, suggested: string, token: unknown, forcePrompt: boolean): Promise<SavedFile | null> {
  const name = suggested.endsWith('.dps') ? suggested : `${suggested}.dps`;
  if (window.dsp) {
    const r = await window.dsp.saveProject({ text, path: forcePrompt ? null : (token as string | null), suggested: name });
    return r && { name: r.name, token: r.path };
  }
  if (w.showSaveFilePicker) {
    try {
      let h = !forcePrompt ? (token as FileSystemFileHandleLike | null) : null;
      if (!h || !h.createWritable) h = await w.showSaveFilePicker({ suggestedName: name, types: [{ description: 'Dungeon Studio project', accept: { 'application/json': ['.dps'] } }] });
      const wr = await h.createWritable();
      await wr.write(text);
      await wr.close();
      return { name: h.name, token: h };
    } catch (e) { if (abort(e)) return null; throw e; }
  }
  download(new Blob([text], { type: 'application/json' }), name);
  return { name, token: null };
}

export async function saveBinaryFile(blob: Blob, suggested: string, label: string, ext: string): Promise<boolean> {
  if (isNative() || (matchMedia('(pointer: coarse)').matches && !window.dsp && !w.showSaveFilePicker)) return shareFile(blob, suggested, label);
  if (window.dsp) return window.dsp.saveBinary({ data: new Uint8Array(await blob.arrayBuffer()), suggested, ext, label });
  if (w.showSaveFilePicker && blob.size < 400 * 1024 * 1024) {
    try {
      const h = await w.showSaveFilePicker({ suggestedName: suggested, types: [{ description: label, accept: { [blob.type || 'application/octet-stream']: [`.${ext}`] } }] });
      const wr = await h.createWritable();
      await wr.write(blob);
      await wr.close();
      return true;
    } catch (e) { if (abort(e)) return false; throw e; }
  }
  download(blob, suggested);
  return true;
}
