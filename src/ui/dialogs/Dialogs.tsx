import { useRef, useState } from 'preact/hooks';
import type { AssetCategory } from '../../core/types';
import { useEditor, useUI } from '../hooks';
import { Check, ColorField, Modal, NumField, Select, Slider } from '../controls';
import { uiStore } from '../ui-store';
import { SHORTCUT_TABLE } from '../shortcuts';
import { collectDropped } from '../../assets/importing';
import { autoPreview, exportDungeondraft, exportPack, groupKey, groupsOf, runStaged, stageEntries } from '../importer';
import { X } from '../icons';
import { allElements } from '../../core/elements';
import { fxRawCount } from '../../core/fx';
import { perf } from '../../core/perf';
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
  const fills = [{ value: 'none', label: 'Empty (transparent)' }, ...ed.assets.list('tiles').slice(0, 300).map((a) => ({ value: a.id, label: a.name }))];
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
const CAT_LABEL: Record<AssetCategory, string> = { tiles: 'Floors', walls: 'Walls', objects: 'Objects', lights: 'Lights', fx: 'FX', portals: 'Doors', stairs: 'Stairs' };
const CATS: AssetCategory[] = ['tiles', 'walls', 'objects', 'lights', 'fx', 'portals', 'stairs'];

export function ImportDialog() {
  const ed = useEditor();
  const ui = useUI();
  const s = ui.importSettings;
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const dir = useRef<HTMLInputElement>(null);
  const sheet = useRef<HTMLInputElement>(null);

  const groups = groupsOf(ui.staged);
  const active = groups.filter((g) => ui.groupCat[g.key] !== 'skip');
  const count = active.reduce((n, g) => n + g.entries.length, 0);

  const addList = (list: File[], folder: boolean) => void stageEntries(list.map((file) => {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    return { file, path: folder && rel ? rel.split('/').slice(0, -1) : [] };
  }));
  const fromInput = (folder: boolean) => (e: Event) => {
    const input = e.target as HTMLInputElement;
    const list = Array.from(input.files ?? []);
    input.value = '';
    addList(list, folder);
  };
  const go = async () => {
    setBusy(true);
    try { if (await runStaged(ed)) { uiStore.clearStaged(); uiStore.close(); } } finally { setBusy(false); }
  };
  const close = () => { uiStore.clearStaged(); uiStore.close(); };

  const catOpts: { value: AssetCategory | 'auto'; label: string }[] = [{ value: 'auto', label: 'Auto-detect from folder names' }, ...CATS.map((c) => ({ value: c, label: CAT_LABEL[c] }))];
  const effective = (key: string) => ui.groupCat[key] ?? s.category;
  return (
    <Modal title="Import Art" width={620} onClose={close} footer={<>
      <button class="btn" onClick={() => void exportPack(ed)}>Export asset pack…</button>
      <button class="btn" onClick={() => void exportDungeondraft(ed)}>Dungeondraft pack…</button>
      <span class="grow" />
      {ui.staged.length > 0 && <button class="btn" onClick={() => uiStore.clearStaged()}>Clear</button>}
      <button class="btn" onClick={close}>Close</button>
      <button class="btn primary" disabled={!count || busy || ui.reading} onClick={() => void go()}>{busy ? 'Importing…' : count ? `Import ${count} file${count === 1 ? '' : 's'}` : 'Import'}</button>
    </>}>
      <div class="form-grid">
        <div
          class={`dropzone ${over ? 'over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={async (e) => { e.preventDefault(); e.stopPropagation(); setOver(false); if (e.dataTransfer) void stageEntries(await collectDropped(e.dataTransfer)); }}
        >
          <div>{ui.reading ? 'Reading…' : 'Drop files, folders or .zip packs here; add as many as you like'}</div>
          <div class="row center">
            <button class="btn" onClick={() => files.current?.click()}>Add files…</button>
            <button class="btn" onClick={() => dir.current?.click()}>Add folder…</button>
            <button class="btn" onClick={() => sheet.current?.click()}>Sprite sheet…</button>
          </div>
        </div>
        <input ref={sheet} type="file" accept="image/*" hidden onChange={(e) => { const i = e.target as HTMLInputElement; const f = i.files?.[0]; i.value = ''; if (f) uiStore.openSheet(f); }} />
        <input ref={files} type="file" accept="image/*,.zip,.json" multiple hidden onChange={fromInput(false)} />
        <input ref={(el) => { dir.current = el; el?.setAttribute('webkitdirectory', ''); }} type="file" hidden onChange={fromInput(true)} />

        {groups.length > 0 && (
          <div class="stage-list" role="list">
            {groups.map((g) => {
              const eff = effective(g.key);
              const skip = ui.groupCat[g.key] === 'skip';
              const prev = eff === 'auto' && !skip ? Object.entries(autoPreview(g.entries)).map(([c, n]) => `${CAT_LABEL[c as AssetCategory]} ${n}`).join(' · ') : '';
              return (
                <div class={`stage-row ${skip ? 'skipped' : ''}`} key={g.key} role="listitem">
                  <div class="grow">
                    <div class="stage-name" title={g.key}>{g.key}</div>
                    <div class="dim">{g.entries.length} file{g.entries.length === 1 ? '' : 's'}{prev ? ` · ${prev}` : ''}</div>
                  </div>
                  <select class="ps-input" aria-label={`Category for ${g.key}`} value={ui.groupCat[g.key] ?? 'default'}
                    onChange={(e) => { const v = (e.target as HTMLSelectElement).value; uiStore.setGroupCat(g.key, v === 'default' ? null : (v as AssetCategory | 'auto' | 'skip')); }}>
                    <option value="default">Same as default</option>
                    {catOpts.map((o) => <option value={o.value}>{o.label}</option>)}
                    <option value="skip">Skip</option>
                  </select>
                  {g.entries.length === 1 && /\.(png|webp|jpe?g|gif|bmp|avif)$/i.test(g.entries[0].file.name) && (
                    <button class="btn" title="Slice as a sprite sheet" onClick={() => { const f = g.entries[0].file; uiStore.setStaged(ui.staged.filter((e) => groupKey(e) !== g.key)); uiStore.openSheet(f); }}>Sheet</button>
                  )}
                  <button class="icon-btn" title="Remove" aria-label={`Remove ${g.key}`} onClick={() => uiStore.setStaged(ui.staged.filter((e) => groupKey(e) !== g.key))}><X size={13} /></button>
                </div>
              );
            })}
          </div>
        )}

        <Select label="Default category" value={s.category} options={catOpts} onChange={(v) => uiStore.patchImport({ category: v })} />
        {(s.category === 'tiles' || s.category === 'walls') && (
          <NumField label="Texture covers" value={s.tileSquares} min={0.25} max={20} step={0.25} onCommit={(v) => uiStore.patchImport({ tileSquares: v })} suffix="squares per repeat" />
        )}
        {s.category === 'objects' && <Check checked={s.blocksLight} onChange={(v) => uiStore.patchImport({ blocksLight: v })} label="Imported objects cast light & sun shadows" />}
        <details class="more">
          <summary>More options</summary>
          <div class="form-grid">
            <Select label="Pack type" value={s.pack} options={PACK_KINDS} onChange={(v) => uiStore.patchImport({ pack: v })} />
            <label class="field"><span>Target folder</span><input class="ps-input" placeholder="e.g. My Pack/Dungeon" value={s.folder} onInput={(e) => uiStore.patchImport({ folder: (e.target as HTMLInputElement).value })} /></label>
            <label class="field"><span>Asset name (single file)</span><input class="ps-input" placeholder="optional" value={s.name} onInput={(e) => uiStore.patchImport({ name: (e.target as HTMLInputElement).value })} /></label>
          </div>
        </details>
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
  const [fxPct, setFxPct] = useState(Math.round((d.fxScale ?? 1) * 100));
  const fxTotal = allElements(d).reduce((n, e) => n + (e.type === 'emitter' ? fxRawCount(e) : 0), 0);
  const autoFx = () => setFxPct(fxTotal <= perf.caps.fxParticles ? 100 : Math.max(2, Math.floor((perf.caps.fxParticles / fxTotal) * 100)));
  const apply = () => {
    d.fxScale = fxPct >= 100 ? undefined : fxPct / 100;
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
        <div class="row">
          <Slider label="Effects density" value={fxPct} min={2} max={100} format={(v) => `${v}%`} onLive={setFxPct} onCommit={setFxPct} width={240} />
          <button class="btn-mini" onClick={autoFx}>Auto-scale</button>
          <span class="dim mono">{Math.round(fxTotal * fxPct / 100).toLocaleString()} particles</span>
        </div>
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
