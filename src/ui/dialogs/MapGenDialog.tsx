import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useEditor } from '../hooks';
import { Check, NumField, Modal, Select } from '../controls';
import { uiStore } from '../ui-store';
import { createFromGen } from '../mapgen';
import { generateDungeon } from '../../core/gen/dungeon';
import { parseAny } from '../../core/gen/parsers';
import { traceImage } from '../../core/gen/trace';
import { rectsToMask, outlineWalls, type GenMap } from '../../core/gen/model';
import type { Pixels } from '../../core/sheet';

type Src = { kind: 'text'; text: string; name: string } | { kind: 'image'; px: Pixels; name: string };

async function readSource(f: File): Promise<Src> {
  if (/^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)) {
    const bmp = await createImageBitmap(f);
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(bmp, 0, 0); bmp.close();
    const d = g.getImageData(0, 0, c.width, c.height);
    return { kind: 'image', px: { w: d.width, h: d.height, data: d.data }, name: f.name.replace(/\.[^.]+$/, '') };
  }
  return { kind: 'text', text: await f.text(), name: f.name.replace(/\.[^.]+$/, '') };
}

function Preview({ map }: { map: GenMap | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const g = c.getContext('2d')!; g.clearRect(0, 0, c.width, c.height);
    if (!map) return;
    const k = Math.min(c.width / map.cols, c.height / map.rows);
    g.fillStyle = '#d8d2c0';
    for (const r of map.floors) g.fillRect(r.x * k, r.y * k, r.w * k, r.h * k);
    for (const p of map.polys) { g.fillStyle = p.kind === 'water' ? '#5b8fc9' : p.kind === 'road' ? '#b59d78' : p.kind === 'field' ? '#8fae6a' : '#a9744f'; g.beginPath(); p.points.forEach((q, i) => (i ? g.lineTo(q.x * k, q.y * k) : g.moveTo(q.x * k, q.y * k))); g.closePath(); g.fill(); }
    g.strokeStyle = '#222'; g.lineWidth = 1.2; g.beginPath();
    const segs = [...map.walls, ...(map.autoWalls && map.floors.length ? outlineWalls(rectsToMask(map.floors, map.cols, map.rows), map.cols, map.rows) : [])];
    for (const s of segs) { g.moveTo(s.a.x * k, s.a.y * k); g.lineTo(s.b.x * k, s.b.y * k); }
    for (const w of map.wallPaths) { w.points.forEach((q, i) => (i ? g.lineTo(q.x * k, q.y * k) : g.moveTo(q.x * k, q.y * k))); if (w.closed) g.closePath(); }
    g.stroke();
    g.fillStyle = '#e0801f'; for (const d of map.doors) g.fillRect(d.x * k - 2, d.y * k - 2, 4, 4);
    g.fillStyle = '#2b6cb0'; for (const s of map.stairs) g.fillRect(s.x * k - 3, s.y * k - 3, 6, 6);
    g.fillStyle = '#111'; g.font = '9px sans-serif'; for (const l of map.labels) g.fillText(l.text, l.x * k - 3, l.y * k + 3);
  }, [map]);
  return <canvas ref={ref} width={300} height={240} class="mapgen-preview" />;
}

export function MapGenDialog() {
  const ed = useEditor();
  const [tab, setTab] = useState<'gen' | 'file'>('gen');
  const [kind, setKind] = useState<'rooms' | 'cave'>('rooms');
  const [cols, setCols] = useState(40), [rows, setRows] = useState(40), [rooms, setRooms] = useState(12), [seed, setSeed] = useState(() => Math.floor(Math.random() * 99999));
  const [src, setSrc] = useState<Src | null>(null);
  const [err, setErr] = useState('');
  const [gridPx, setGridPx] = useState(0), [invert, setInvert] = useState(false), [ups, setUps] = useState(0);
  const [floor, setFloor] = useState('tile_cobble'), [wall, setWall] = useState('wall_stone');
  const [labels, setLabels] = useState(true), [mode, setMode] = useState<'new' | 'add'>('new');
  const [busy, setBusy] = useState(false);
  const pick = useRef<HTMLInputElement>(null);

  const parsed = useMemo((): { map: GenMap; source: string } | null => {
    if (tab === 'gen') return { map: generateDungeon({ cols, rows, rooms, seed, kind, corridors: 0.25 }), source: kind === 'cave' ? 'Cave' : 'Dungeon' };
    if (!src) return null;
    if (src.kind === 'text') { const r = parseAny(src.text, { unitsPerSquare: ups || undefined }); return r ? { map: { ...r.map, title: r.map.title === 'Imported map' ? src.name : r.map.title }, source: r.source } : null; }
    const t = traceImage(src.px, { gridPx: gridPx || undefined, invert });
    return t ? { map: { ...t.map, title: src.name }, source: `Image · grid ${t.gridPx}px` } : null;
  }, [tab, kind, cols, rows, rooms, seed, src, gridPx, invert, ups]);

  useEffect(() => { if (tab === 'file' && src) setErr(parsed ? '' : src.kind === 'image' ? 'Could not find a grid in this picture. Enter the grid size in pixels.' : 'Not a recognised map file (Donjon, One Page Dungeon, City, Universal VTT, Foundry).'); }, [parsed, src, tab]);
  const load = async (f: File | undefined) => { if (!f) return; try { setSrc(await readSource(f)); setTab('file'); } catch { setErr('Could not read that file.'); } };
  const tiles = ed.assets.list('tiles').slice(0, 300), walls = ed.assets.list('walls').slice(0, 300);
  const map = parsed?.map ?? null;
  const go = async () => { if (!map) return; setBusy(true); try { await createFromGen(ed, map, { floor, wall, labels, mode }); uiStore.close(); } finally { setBusy(false); } };

  return (
    <Modal title="Generate / Import Map" width={720} onClose={() => uiStore.close()} footer={<>
      <span class="dim">{map ? `${parsed!.source} · ${map.cols}×${map.rows} cells · ${map.floors.length + map.polys.length} floors · ${map.doors.length} doors` : ''}</span>
      <span class="grow" />
      <button class="btn" onClick={() => uiStore.close()}>Cancel</button>
      <button class="btn primary" disabled={!map || busy} onClick={() => void go()}>{busy ? 'Creating…' : 'Create'}</button>
    </>}>
      <div class="mapgen">
        <div class="form-grid">
          <div class="row">
            <button class={`btn ${tab === 'gen' ? 'primary' : ''}`} onClick={() => setTab('gen')}>Generate</button>
            <button class={`btn ${tab === 'file' ? 'primary' : ''}`} onClick={() => setTab('file')}>Import file</button>
          </div>
          {tab === 'gen' ? (<>
            <Select label="Type" value={kind} options={[{ value: 'rooms', label: 'Rooms & corridors' }, { value: 'cave', label: 'Cave' }]} onChange={setKind} />
            <div class="row"><NumField label="Width" value={cols} min={16} max={120} onCommit={setCols} suffix="cells" /><NumField label="Height" value={rows} min={16} max={120} onCommit={setRows} suffix="cells" /></div>
            {kind === 'rooms' && <NumField label="Rooms" value={rooms} min={2} max={60} onCommit={setRooms} />}
            <div class="row"><NumField label="Seed" value={seed} min={0} max={999999} width={90} onCommit={setSeed} /><button class="btn" onClick={() => setSeed(Math.floor(Math.random() * 99999))}>Re-roll</button></div>
          </>) : (<>
            <div class="dropzone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); void load(e.dataTransfer?.files?.[0]); }}>
              <div>{src ? src.name : 'Drop a map file here'}</div>
              <div class="dim">.json (Donjon, One Page Dungeon, City, Foundry) · .dd2vtt / .uvtt · PNG/JPG picture</div>
              <button class="btn" onClick={() => pick.current?.click()}>Choose file…</button>
            </div>
            <input ref={pick} type="file" accept=".json,.dd2vtt,.uvtt,image/*" hidden onChange={(e) => { const i = e.target as HTMLInputElement; void load(i.files?.[0]); i.value = ''; }} />
            {src?.kind === 'image' && <div class="row"><NumField label="Grid" value={gridPx} min={0} max={400} onCommit={setGridPx} suffix="px (0 = auto)" /><Check checked={invert} onChange={setInvert} label="Swap floor / background" /></div>}
            {src?.kind === 'text' && <NumField label="City scale" value={ups} min={0} max={100} onCommit={setUps} suffix="units per square (0 = auto)" />}
            {err && <div class="dim warn">{err}</div>}
          </>)}
          <hr />
          <Select label="Floor" value={floor} options={tiles.map((a) => ({ value: a.id, label: a.name }))} onChange={setFloor} />
          <Select label="Walls" value={wall} options={walls.map((a) => ({ value: a.id, label: a.name }))} onChange={setWall} />
          <Check checked={labels} onChange={setLabels} label="Room numbers" />
          <Select label="Put it in" value={mode} options={[{ value: 'new', label: 'A new map' }, { value: 'add', label: 'The open map (new layers)' }]} onChange={setMode} />
        </div>
        <div><Preview map={map} />{map?.notes?.slice(0, 3).map((n) => <div class="dim">{n}</div>)}</div>
      </div>
    </Modal>
  );
}
