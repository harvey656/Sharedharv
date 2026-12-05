import { useEffect } from 'preact/hooks';
import type { Editor } from '../core/editor';
import { EditorContext, useUI } from './hooks';
import { MenuBar } from './MenuBar';
import { Toolbar } from './Toolbar';
import { LightingBar, OptionsBar } from './OptionsBar';
import { Viewport } from './Viewport';
import { DocTab, StatusBar } from './StatusBar';
import { Toast } from './Toast';
import { AssetPanel } from './panels/AssetPanel';
import { InspectorPanel } from './panels/InspectorPanel';
import { LayersPanel } from './panels/LayersPanel';
import { AboutDialog, ConfirmDialog, ImportDialog, NewMapDialog, SettingsDialog, ShortcutsDialog } from './dialogs/Dialogs';
import { ExportDialog } from './dialogs/ExportDialog';
import { UpdateDialog } from './dialogs/UpdateDialog';
import { initUpdates } from './updates';
import { installShortcuts } from './shortcuts';
import { guardUnsaved, openPath } from './actions';
import { clearAutosave, readAutosave, writeAutosave } from '../io/autosave';
import { openProjectText, serializeProject } from '../io/project';
import { isElectron } from '../io/platform';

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
    let timer = 0;
    const offDoc = ed.on(['doc', 'meta'], () => {
      document.title = `${ed.dirty ? '● ' : ''}${ed.doc.title} — Dungeon Studio Pro`;
      window.dsp?.setDirty(ed.dirty, ed.doc.title);
      clearTimeout(timer);
      if (!ed.dirty) return;
      timer = window.setTimeout(() => void writeAutosave({ text: serializeProject(ed), dirty: ed.dirty, fileName: ed.fileName, savedAt: Date.now() }), 1500);
    });

    const beforeUnload = (e: BeforeUnloadEvent) => { if (ed.dirty && !isElectron()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', beforeUnload);

    window.dsp?.onOpenPath((p) => void openPath(ed, p));
    window.dsp?.onBeforeClose(async () => { if (await guardUnsaved(ed, 'close')) window.dsp!.closeNow(); });

    return () => { off(); offDoc(); window.removeEventListener('beforeunload', beforeUnload); clearTimeout(timer); };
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
          <main class="center">
            <DocTab />
            <Viewport />
          </main>
          <aside class="right">
            <AssetPanel />
            <InspectorPanel />
            <LayersPanel />
          </aside>
        </div>
        <StatusBar />
        <Toast />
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
