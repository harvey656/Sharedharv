import type { Editor } from '../core/editor';
import { clearAutosave } from '../io/autosave';
import { openProjectText, serializeProjectFull } from '../io/project';
import { openProjectFile, readProjectPath, saveProjectFile } from '../io/platform';
import { safeName } from '../io/export';
import { uiStore } from './ui-store';
import { levelHasContent, levelName } from '../core/levels';

/** Ask what to do with unsaved work. Resolves true if it is safe to continue. */
export async function guardUnsaved(ed: Editor, verb = 'continue'): Promise<boolean> {
  if (!ed.dirty) return true;
  const choice = await uiStore.ask({
    title: 'Unsaved changes',
    message: `“${ed.doc.title}” has changes that haven’t been saved. Save them before you ${verb}?`,
    buttons: [
      { id: 'cancel', label: 'Cancel' },
      { id: 'discard', label: 'Discard changes', danger: true },
      { id: 'save', label: 'Save', primary: true },
    ],
  });
  if (choice === 'cancel') return false;
  if (choice === 'save') return saveProject(ed, false);
  return true;
}

export async function saveProject(ed: Editor, saveAs: boolean): Promise<boolean> {
  try {
    const res = await saveProjectFile(await serializeProjectFull(ed), safeName(ed.doc.title), ed.fileToken, saveAs || !ed.fileName);
    if (!res) return false;
    ed.fileName = res.name; ed.fileToken = res.token;
    ed.dirty = false;
    ed.emit('meta');
    void clearAutosave();
    ed.toast(`Saved ${res.name}`);
    return true;
  } catch (err) {
    ed.toast(`Could not save: ${err instanceof Error ? err.message : err}`);
    return false;
  }
}

export async function openProject(ed: Editor, preloaded?: { name: string; text: string; token: unknown } | null): Promise<void> {
  if (!(await guardUnsaved(ed, 'open another project'))) return;
  try {
    const f = preloaded ?? (await openProjectFile());
    if (!f) return;
    const warnings = await openProjectText(ed, f.text, f.name, f.token);
    ed.toast(warnings[0] ?? `Opened ${f.name}`);
  } catch (err) {
    ed.toast(err instanceof Error ? err.message : 'Could not open that file.');
  }
}

export async function openPath(ed: Editor, path: string): Promise<void> {
  const f = await readProjectPath(path);
  if (f) await openProject(ed, f);
}

export async function newProject(ed: Editor): Promise<void> {
  if (await guardUnsaved(ed, 'create a new map')) uiStore.open('new');
}

export async function loadSample(ed: Editor): Promise<void> {
  if (!(await guardUnsaved(ed, 'load the sample map'))) return;
  ed.loadDemo();
  ed.toast('Loaded the sample tavern map');
}

export async function deleteLevel(ed: Editor): Promise<void> {
  const i = ed.levelIndex;
  if (levelHasContent(ed.doc, i)) {
    const r = await uiStore.ask({
      title: 'Delete level?', message: `“${levelName(ed.doc, i)}” and everything on it will be removed. You can undo this.`,
      buttons: [{ id: 'no', label: 'Cancel' }, { id: 'yes', label: 'Delete level', danger: true }],
    });
    if (r !== 'yes') return;
  }
  ed.deleteLevel(i);
}
