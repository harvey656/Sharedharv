import { useRef, useState } from 'preact/hooks';
import type { AssetCategory } from '../../core/types';
import { useEditor, useUI } from '../hooks';
import { Check, ColorField, Modal, NumField, Select } from '../controls';
import { uiStore } from '../ui-store';
import { SHORTCUT_TABLE } from '../shortcuts';
import { collectDropped, type ImportEntry } from '../../assets/importing';
import { importEntries, exportPack, exportDungeondraft } from '../importer';
import { PACK_KINDS } from '../../core/packs';
import { MAX_SQUARES, MIN_SQUARES } from '../../core/doc';

// ------------------------------------------------------------------ New map
export function NewMapDialog() {
  const ed = useEditor();
  const [title, setTitle] = useState('Untitled Battlemap');
  const [cols, setCols] = useState(24);
  const [rows, setRows] = useState(16);
  const [grid, setGrid] = useState(70);
  const [fill, setFill] = useState('tile_cobble');
  const fills = [{ value: 'none', label: 'Empty (transparent)' }, ...ed.assets.list('tiles').map((a) => ({ value: a.id, label: a.name }))];
  const create = () => {
    ed.newDocument({ title, cols, rows, gridSize: grid, baseFill: fill === 'none' ? null : fill });
    uiStore.close();
    ed.toast(`Created ${cols}×${rows} battlemap`);
  };
  return (
    <Modal title="New Battlemap" onClose={() => uiStore.close()} footer={<><button class="btn" onClick={() => uiStore.close()}>Cancel</button><button class="btn primary" onClick={create}>Create Map</button></>}>
      <form class="form-grid" onSubmit={(e) => { e.preventDefault(); create(); }}>
        <label class="field"><span>Map title</span><input class="ps-input" value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} autoFocus /></label>
        <div class="row">
          <NumField label="Width (squares)" value={cols} min={MIN_SQUARES} max={MAX_SQUARES} onCommit={setCols} onLive={setCols} />
          <NumField label="Height (squares)" value={rows} min={MIN_SQUARES} max={MAX_SQUARES} onCommit={setRows} onLive={setRows} />
        </div>
        <NumField label="Pixels per square" value={grid} min={20} max={300} onCommit={setGrid} onLive={setGrid} suffix="px (70 = Roll20 standard)" />
        <Select label="Base floor" value={fill} options={fills} onChange={setFill} />
        <div class="dim">Output: {cols * grid} × {rows * grid} px at 1:1</div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ Import
export function ImportDialog() {
  const ed = useEditor();
  const ui = useUI();
  const s = ui.importSettings;
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const dir = useRef<HTMLInputElement>(null);

  const run = async (entries: ImportEntry[]) => {
    if (!entries.length) { ed.toast('No image files found (PNG, JPG, WebP, SVG, GIF).'); return; }
    setBusy(true);
    try { if (await importEntries(ed, entries, s)) uiStore.close(); } finally { setBusy(false); }
  };
  const fromInput = (folder: boolean) => (e: Event) => {
    const input = e.target as HTMLInputElement;
    const list = Array.from(input.files ?? []);
    input.value = '';
    void run(list.map((file) => {
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
      return { file, path: folder && rel ? rel.split('/').slice(0, -1) : [] };
    }));
  };
  const cats: { value: AssetCategory; label: string }[] = [
    { value: 'tiles', label: 'Seamless floor / terrain tile' }, { value: 'walls', label: 'Wall texture tile' },
    { value: 'objects', label: 'Placeable object / token stamp' }, { value: 'lights', label: 'Light gobo / aura' },
    { value: 'fx', label: 'Particle sprite (smoke, fire, dust…)' }, { value: 'portals', label: 'Door / window art' }, { value: 'stairs', label: 'Stairs art' },
  ];
  return (
    <Modal title="Import Custom Art" width={560} onClose={() => uiStore.close()} footer={<><button class="btn" onClick={() => void exportPack(ed)}>Export asset pack…</button><button class="btn" onClick={() => void exportDungeondraft(ed)}>Dungeondraft pack…</button><button class="btn" onClick={() => uiStore.close()}>Close</button></>}>
      <div class="form-grid">
        <p class="dim">Import images or a whole folder. Folders become a collapsible tree in the library; folders named “Floors”, “Walls”, “Objects”, “Lights”, “FX”, “Doors” or “Stairs” are sorted automatically. Imported art is saved inside your project file.</p>
        <Select label="Default category" value={s.category} options={cats} onChange={(v) => uiStore.patchImport({ category: v })} />
        <Check checked={s.autoDetect} onChange={(v) => uiStore.patchImport({ autoDetect: v })} label="Auto-sort subfolders by name (Floors/, Walls/, Objects/…)" />
        {(s.category === 'tiles' || s.category === 'walls') && (
          <NumField label="Texture covers" value={s.tileSquares} min={0.25} max={20} step={0.25} onCommit={(v) => uiStore.patchImport({ tileSquares: v })} suffix="squares per repeat" />
        )}
        {s.category === 'objects' && <Check checked={s.blocksLight} onChange={(v) => uiStore.patchImport({ blocksLight: v })} label="Imported objects cast light & sun shadows" />}
        <Select label="Pack type" value={s.pack} options={PACK_KINDS} onChange={(v) => uiStore.patchImport({ pack: v })} />
        <div class="row">
          <NumField label="Slice sheet" value={s.sliceCols} min={1} max={32} onCommit={(v) => uiStore.patchImport({ sliceCols: Math.round(v) })} suffix="cols" />
          <NumField value={s.sliceRows} min={1} max={32} onCommit={(v) => uiStore.patchImport({ sliceRows: Math.round(v) })} suffix="rows" />
        </div>
        <label class="field"><span>Target folder</span><input class="ps-input" placeholder="e.g. My Pack/Dungeon" value={s.folder} onInput={(e) => uiStore.patchImport({ folder: (e.target as HTMLInputElement).value })} /></label>
        <label class="field"><span>Asset name (single file)</span><input class="ps-input" placeholder="optional" value={s.name} onInput={(e) => uiStore.patchImport({ name: (e.target as HTMLInputElement).value })} /></label>

        <div
          class={`dropzone ${over ? 'over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={async (e) => { e.preventDefault(); setOver(false); if (e.dataTransfer) await run(await collectDropped(e.dataTransfer)); }}
        >
          <div>{busy ? 'Importing…' : 'Drop files or folders here'}</div>
          <div class="row center">
            <button class="btn" disabled={busy} onClick={() => files.current?.click()}>Choose files or .zip…</button>
            <button class="btn" disabled={busy} onClick={() => dir.current?.click()}>Choose a folder…</button>
          </div>
        </div>
        <input ref={files} type="file" accept="image/*,.zip,.json" multiple hidden onChange={fromInput(false)} />
        <input ref={dir} type="file" hidden onChange={fromInput(true)} {...({ webkitdirectory: '', directory: '' } as object)} />
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ Map settings
export function SettingsDialog() {
  const ed = useEditor();
  const d = ed.doc;
  const [title, setTitle] = useState(d.title);
  const [cols, setCols] = useState(d.cols);
  const [rows, setRows] = useState(d.rows);
  const [color, setColor] = useState(d.gridColor);
  const [opacity, setOpacity] = useState(Math.round(d.gridOpacity * 100));
  const apply = () => {
    d.title = title.trim() || d.title;
    d.gridColor = color; d.gridOpacity = opacity / 100;
    ed.resizeMap(cols, rows);
    uiStore.close();
  };
  return (
    <Modal title="Map Settings" onClose={() => uiStore.close()} footer={<><button class="btn" onClick={() => uiStore.close()}>Cancel</button><button class="btn primary" onClick={apply}>Apply</button></>}>
      <div class="form-grid">
        <label class="field"><span>Title</span><input class="ps-input" value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} /></label>
        <div class="row">
          <NumField label="Width (squares)" value={cols} min={MIN_SQUARES} max={MAX_SQUARES} onLive={setCols} onCommit={setCols} />
          <NumField label="Height (squares)" value={rows} min={MIN_SQUARES} max={MAX_SQUARES} onLive={setRows} onCommit={setRows} />
        </div>
        <div class="dim">Resizing changes the canvas only; existing elements keep their positions.</div>
        <div class="row"><ColorField label="Grid color" value={color} onLive={setColor} onCommit={setColor} />
          <NumField label="Grid opacity" value={opacity} min={0} max={100} onLive={setOpacity} onCommit={setOpacity} suffix="%" /></div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ Help
export function ShortcutsDialog() {
  return (
    <Modal title="Keyboard Shortcuts" width={640} onClose={() => uiStore.close()} footer={<button class="btn primary" onClick={() => uiStore.close()}>Done</button>}>
      <div class="shortcuts">
        {SHORTCUT_TABLE.map((g) => (
          <div key={g.group}>
            <h3>{g.group}</h3>
            <table><tbody>{g.rows.map(([k, d]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{d}</td></tr>)}</tbody></table>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function AboutDialog() {
  return (
    <Modal title="About Dungeon Studio Pro" onClose={() => uiStore.close()} footer={<button class="btn primary" onClick={() => uiStore.close()}>Close</button>}>
      <p><b>Dungeon Studio Pro</b> — a layered battlemap designer with terrain painting, object stamps, dynamic 2D lighting with height-aware shadows, and one-click export to virtual tabletops.</p>
      <p class="dim">Projects save as <code>.dps</code> files and embed any art you import. Everything runs locally; nothing is uploaded.</p>
    </Modal>
  );
}

export function ConfirmDialog() {
  const ui = useUI();
  const c = ui.confirm;
  if (!c) return null;
  return (
    <Modal title={c.title} width={440} onClose={() => c.resolve('cancel')} footer={
      <>{c.buttons.map((b) => <button key={b.id} class={`btn ${b.primary ? 'primary' : ''} ${b.danger ? 'danger' : ''}`} onClick={() => c.resolve(b.id)}>{b.label}</button>)}</>
    }>
      <p>{c.message}</p>
    </Modal>
  );
}
