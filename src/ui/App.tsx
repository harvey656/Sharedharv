import { useEffect } from 'preact/hooks';
import type { Editor } from '../core/editor';
import { EditorContext, useUI } from './hooks';
import { MenuBar } from './MenuBar';
import { Toolbar } from './Toolbar';
import { LightingBar, OptionsBar } from './OptionsBar';
import { Viewport } from './Viewport';
import { DocTab, StatusBar } from './StatusBar';
import { Toast } from './Toast';
import { DropOverlay } from './DropOverlay';
import { FloatLayer, Sidebar } from './dock/Dock';
import { AboutDialog, ConfirmDialog, ImportDialog, NewMapDialog, SettingsDialog, ShortcutsDialog } from './dialogs/Dialogs';
import { ExportDialog } from './dialogs/ExportDialog';
import { UpdateDialog } from './dialogs/UpdateDialog';
import { initUpdates } from './updates';
import { installShortcuts } from './shortcuts';
import { guardUnsaved, openPath } from './actions';
import { clearAutosave, loadLibrary, readAutosave, saveLibrary, writeAutosave } from '../io/autosave';
import { openProjectText, serializeProject } from '../io/project';
import { isElectron } from '../io/platform';
import type { AssetCategory } from '../core/types';

function useSession(ed: Editor) {
  useEffect(() => { initUpdates(); }, []);
  useEffect(() => {
    const off = installShortcuts(ed);

    // Recover unsaved work from the previous session.
    void (async () => {
      const rec = await readAutosave();
      if (!rec?.dirty) return;
      try {
        await openProjectText(ed, rec.text, rec.fileName ?? 'Recovered map.dps', null);
        ed.fileName = null;
        ed.dirty = true;
        ed.emit('meta');
        ed.toast('Recovered your unsaved work from the last session');
      } catch { void clearAutosave(); }
    })();

    // Debounced autosave while there are unsaved changes.
    let timer = 0, libTimer = 0, libReady = false;

    // The imported-art library persists across sessions and projects; it streams in without blocking the UI.
    void (async () => {
      const folders = await loadLibrary(async (batch) => { await ed.assets.merge(batch, undefined, true); await new Promise((r) => setTimeout(r, 0)); });
      await ed.assets.merge([], folders as { category: AssetCategory; path: string }[]);
      libReady = true;
    })();
    const offLib = ed.assets.subscribe(() => {
      if (!libReady) return;
      clearTimeout(libTimer);
      libTimer = window.setTimeout(() => void saveLibrary(ed.assets.serializeCustom(), ed.assets.emptyFolders), 1500);
    });
    const offDoc = ed.on(['doc', 'meta'], () => {
      document.title = `${ed.dirty ? '● ' : ''}${ed.doc.title} — Dungeon Studio Pro`;
      window.dsp?.setDirty(ed.dirty, ed.doc.title);
      clearTimeout(timer);
      if (!ed.dirty) return;
      timer = window.setTimeout(() => void (async () => {
        await writeAutosave({ text: serializeProject(ed, false), dirty: ed.dirty, fileName: ed.fileName, savedAt: Date.now() });
      })(), 1500);
    });

    const beforeUnload = (e: BeforeUnloadEvent) => { if (ed.dirty && !isElectron()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', beforeUnload);

    window.dsp?.onOpenPath((p) => void openPath(ed, p));
    window.dsp?.onBeforeClose(async () => { if (await guardUnsaved(ed, 'close')) window.dsp!.closeNow(); });

    return () => { off(); offDoc(); offLib(); clearTimeout(libTimer); window.removeEventListener('beforeunload', beforeUnload); clearTimeout(timer); };
  }, [ed]);
}

export function App({ editor }: { editor: Editor }) {
  useSession(editor);
  const ui = useUI();
  return (
    <EditorContext.Provider value={editor}>
      <div class="app">
        <MenuBar />
        <OptionsBar />
        <LightingBar />
        <div class="workspace">
          <Toolbar />
          <Sidebar side="left" />
          <main class="center">
            <DocTab />
            <Viewport />
          </main>
          <Sidebar side="right" />
        </div>
        <StatusBar />
        <FloatLayer />
        <Toast />
        <DropOverlay />
        {ui.dialog === 'new' && <NewMapDialog />}
        {ui.dialog === 'import' && <ImportDialog />}
        {ui.dialog === 'export' && <ExportDialog />}
        {ui.dialog === 'settings' && <SettingsDialog />}
        {ui.dialog === 'shortcuts' && <ShortcutsDialog />}
        {ui.dialog === 'about' && <AboutDialog />}
        {ui.dialog === 'update' && <UpdateDialog />}
        <ConfirmDialog />
      </div>
    </EditorContext.Provider>
  );
}
