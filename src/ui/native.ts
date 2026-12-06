import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { Editor } from '../core/editor';
import { isNative } from '../io/platform';
import { writeAutosave } from '../io/autosave';
import { serializeProject } from '../io/project';
import { uiStore } from './ui-store';
import { mobile } from './mobile/store';
import { guardUnsaved } from './actions';
import { checkApk } from '../io/apk-update';

/** Android shell wiring: back button, flushing work when the app is backgrounded, status bar. */
export function initNative(ed: Editor): () => void {
  if (!isNative()) return () => {};
  const subs: Promise<{ remove: () => Promise<void> }>[] = [];
  void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
  void StatusBar.setBackgroundColor({ color: '#1e1e1e' }).catch(() => {});

  subs.push(CapApp.addListener('backButton', () => {
    if (uiStore.confirm) { uiStore.confirm.resolve('cancel'); return; }
    if (uiStore.dialog) { uiStore.close(); return; }
    if (mobile.menu) { mobile.openMenu(null); return; }
    if (mobile.sheet) { mobile.open(null); return; }
    if (ed.editingLabel) { ed.editingLabel = null; ed.emit('selection'); return; }
    if (ed.selection.length) { ed.clearSelection(); return; }
    void guardUnsaved(ed, 'leave').then((ok) => { if (ok) void CapApp.exitApp(); });
  }));
  // One quiet check shortly after launch; the dialog opens only when a newer APK exists.
  const t = window.setTimeout(() => { void checkApk().then((r) => { if (r && !uiStore.dialog && !uiStore.confirm) uiStore.open('update'); }).catch(() => {}); }, 4000);
  const flush = () => { if (ed.dirty) void writeAutosave({ text: serializeProject(ed), dirty: true, fileName: ed.fileName, savedAt: Date.now() }); };
  subs.push(CapApp.addListener('pause', flush));
  const vis = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', vis);
  return () => { clearTimeout(t); document.removeEventListener('visibilitychange', vis); subs.forEach((p) => void p.then((h) => h.remove())); };
}
