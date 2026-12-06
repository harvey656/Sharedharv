import { useEffect } from 'preact/hooks';
import type { Editor } from '../core/editor';
import { EditorContext, useDevice, useUI } from './hooks';
import { MobileShell } from './mobile/MobileApp';
import { LibraryDialog } from './dialogs/LibraryDialog';
import { PerfDialog } from './dialogs/PerfDialog';
import { FxDefaultsDialog } from './dialogs/FxDefaultsDialog';
import { initNative } from './native';
import { MenuBar } from './MenuBar';
import { Toolbar } from './Toolbar';
import { OptionsBar } from './OptionsBar';
import { Viewport } from './Viewport';
import { DocTab, StatusBar } from './StatusBar';
import { Toast } from './Toast';
import { DropOverlay } from './DropOverlay';
import { FloatLayer, Sidebar } from './dock/Dock';
import { MapGenDialog } from './dialogs/MapGenDialog';
import { diag } from '../core/diag';
import { DiagnosticsDialog, DiagHud } from './dialogs/DiagnosticsDialog';
import { SheetDialog } from './dialogs/SheetDialog';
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
    const offNative = initNative(ed);
    const reveal = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && document.documentElement.classList.contains('touch')) setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 320);
    };
    document.addEventListener('focusin', reveal);

    // The imported-art library persists across sessions and projects; only its details load at launch.
    // Recovery waits for it so the recovered map finds its art.
    void (async () => {
      await ed.assets.loadStored();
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
      timer = window.setTimeout(() => void diag.timeAsync('autosave', async () => { const text = diag.time('serialize map', () => serializeProject(ed), 20); await writeAutosave({ text, dirty: ed.dirty, fileName: ed.fileName, savedAt: Date.now() }); }, 100), 1500);
    });

    const beforeUnload = (e: BeforeUnloadEvent) => { if (ed.dirty && !isElectron()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', beforeUnload);

    window.dsp?.onOpenPath((p) => void openPath(ed, p));
    window.dsp?.onBeforeClose(async () => { if (await guardUnsaved(ed, 'close')) window.dsp!.closeNow(); });

    return () => { off(); offNative(); document.removeEventListener('focusin', reveal); offDoc(); window.removeEventListener('beforeunload', beforeUnload); clearTimeout(timer); };
  }, [ed]);
}

export function App({ editor }: { editor: Editor }) {
  useSession(editor);
  const ui = useUI();
  const dev = useDevice();
  return (
    <EditorContext.Provider value={editor}>
      <div class={`app ${dev.form === 'phone' ? 'phone' : ''}`}>
        {dev.form === 'phone' ? <MobileShell /> : (
          <>
            <MenuBar />
            <OptionsBar />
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
          </>
        )}
        <Toast />
        <DropOverlay />
        <DiagHud />
        {ui.dialog === 'library' && <LibraryDialog />}
        {ui.dialog === 'perf' && <PerfDialog />}
        {ui.dialog === 'fxdefaults' && <FxDefaultsDialog />}
        {ui.dialog === 'new' && <NewMapDialog />}
        {ui.dialog === 'import' && <ImportDialog />}
        {ui.dialog === 'mapgen' && <MapGenDialog />}
        {ui.dialog === 'diag' && <DiagnosticsDialog />}
        {ui.dialog === 'sheet' && <SheetDialog />}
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
