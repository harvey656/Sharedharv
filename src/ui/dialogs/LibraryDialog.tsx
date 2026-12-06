import { useEffect, useState } from 'preact/hooks';
import { useEditor } from '../hooks';
import { Modal } from '../controls';
import { uiStore } from '../ui-store';
import { deleteFromLibrary, listProjects, readFromLibrary, type ProjectMeta } from '../../io/projects';
import { openProject, newProject, loadSample } from '../actions';
import { openProjectFile } from '../../io/platform';
import { Trash2 } from '../icons';

const when = (t: number) => { const d = new Date(t); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };

/** The app's own project library: recent maps with thumbnails. */
export function LibraryDialog() {
  const ed = useEditor();
  const [list, setList] = useState<ProjectMeta[] | null>(null);
  const refresh = () => void listProjects().then(setList);
  useEffect(refresh, []);
  const close = () => uiStore.close();

  const open = async (m: ProjectMeta) => {
    const text = await readFromLibrary(m.id);
    if (!text) { ed.toast('That project is missing.'); refresh(); return; }
    close();
    await openProject(ed, { name: m.title, text, token: { lib: m.id } });
  };
  const del = async (m: ProjectMeta) => {
    const r = await uiStore.ask({ title: 'Delete project?', message: `“${m.title}” will be removed from this device.`, buttons: [{ id: 'no', label: 'Cancel' }, { id: 'yes', label: 'Delete', danger: true }] });
    if (r === 'yes') { await deleteFromLibrary(m.id); refresh(); }
  };
  const fromFile = async () => {
    const f = await openProjectFile();
    if (!f) return;
    close();
    await openProject(ed, f);
  };
  return (
    <Modal title="My Projects" onClose={close} width={640} footer={<>
      <button class="btn" onClick={() => { close(); void loadSample(ed); }}>Sample</button>
      <button class="btn" onClick={() => void fromFile()}>Open file…</button>
      <button class="btn primary" onClick={() => { close(); void newProject(ed); }}>New map</button>
    </>}>
      {list && !list.length && <p class="dim lib-empty">No saved maps yet.</p>}
      <div class="lib-grid">
        {(list ?? []).map((m) => (
          <div class="lib-card" key={m.id}>
            <button class="lib-open" onClick={() => void open(m)} aria-label={`Open ${m.title}`}>
              <div class="lib-thumb checkerboard">{m.thumb && <img src={m.thumb} alt="" />}</div>
              <b>{m.title}</b>
              <small class="dim">{m.cols}×{m.rows} · {when(m.savedAt)}</small>
            </button>
            <button class="icon-btn lib-del" aria-label={`Delete ${m.title}`} onClick={() => void del(m)}><Trash2 size={16} /></button>
          </div>
        ))}
      </div>
    </Modal>
  );
}
