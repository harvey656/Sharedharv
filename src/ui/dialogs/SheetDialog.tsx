import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AssetCategory } from '../../core/types';
import { useEditor, useUI } from '../hooks';
import { Check, Modal, NumField, Select } from '../controls';
import { uiStore } from '../ui-store';
import { importSprites } from '../importer';
import { prettify } from '../../assets/importing';
import {
  autoBackground, detectRects, filled, foregroundMask, gridRects, keyOut, splitRect, trimRect, unionRect,
  type GridSpec, type Pixels, type Rect,
} from '../../core/sheet';

const CATS: { value: AssetCategory; label: string }[] = [
  { value: 'objects', label: 'Objects' }, { value: 'tiles', label: 'Floors' }, { value: 'walls', label: 'Walls' }, { value: 'lights', label: 'Lights' },
  { value: 'fx', label: 'FX' }, { value: 'portals', label: 'Doors' }, { value: 'stairs', label: 'Stairs' },
];
interface Sprite { id: number; r: Rect; on: boolean; name: string; cat: '' | AssetCategory }
const hex = (c: [number, number, number]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
const unhex = (s: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as [number, number, number];
let nextId = 1;

export function SheetDialog() {
  const ed = useEditor();
  const file = useUI().sheetFile;
  const [px, setPx] = useState<Pixels | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const base = useMemo(() => prettify((file?.name ?? 'Sheet').replace(/\.[^/.]+$/, '')), [file]);

  // detection
  const [mode, setMode] = useState<'auto' | 'grid'>('auto');
  const [keyed, setKeyed] = useState(false);
  const [keyColor, setKeyColor] = useState<[number, number, number]>([255, 255, 255]);
  const [tol, setTol] = useState(24);
  const [gap, setGap] = useState(2);
  const [minSize, setMinSize] = useState(4);
  const [grid, setGrid] = useState<GridSpec>({ by: 'count', cols: 4, rows: 4, cw: 64, ch: 64, offX: 0, offY: 0, spX: 0, spY: 0 });
  const [skip, setSkip] = useState(0.5);
  // output
  const [cat, setCat] = useState<AssetCategory>(uiStore.importSettings.category === 'auto' ? 'objects' : uiStore.importSettings.category);
  const [folder, setFolder] = useState(base);
  const [pattern, setPattern] = useState('{sheet} {n}');
  const [start, setStart] = useState(1);
  const [trim, setTrim] = useState(cat !== 'tiles' && cat !== 'walls');
  const [pad, setPad] = useState(0);
  const [tileSquares, setTileSquares] = useState(uiStore.importSettings.tileSquares);
  const [blocks, setBlocks] = useState(uiStore.importSettings.blocksLight);
  // view + editing
  const [zoom, setZoom] = useState(1);
  const [pick, setPick] = useState(false);
  const [sprites, setSprites] = useState<Sprite[]>([]);
  const [sel, setSel] = useState<number[]>([]);
  const [splitN, setSplitN] = useState({ c: 2, r: 2 });
  const cv = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!file) return;
    let dead = false;
    (async () => {
      try {
        const bmp = await createImageBitmap(file);
        if (Math.max(bmp.width, bmp.height) > 12000) throw new Error('Sheet is larger than 12000 px');
        const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(bmp, 0, 0); bmp.close();
        const d = g.getImageData(0, 0, c.width, c.height);
        if (dead) return;
        setPx({ w: d.width, h: d.height, data: d.data });
        const bg = autoBackground({ w: d.width, h: d.height, data: d.data });
        if (bg) { setKeyColor(bg); setKeyed(true); }
        setZoom(Math.min(1, 640 / d.width));
      } catch (e) { if (!dead) setErr(e instanceof Error ? e.message : 'Could not read image'); }
    })();
    return () => { dead = true; };
  }, [file]);

  const work = useMemo(() => (px && keyed ? keyOut(px, keyColor, tol) : px), [px, keyed, keyColor, tol]);
  const mask = useMemo(() => (work ? foregroundMask(work, { mode: 'alpha', threshold: 8 }) : null), [work]);
  const full = useMemo(() => {
    if (!work) return null;
    const c = document.createElement('canvas'); c.width = work.w; c.height = work.h;
    c.getContext('2d')!.putImageData(new ImageData(work.data as Uint8ClampedArray<ArrayBuffer>, work.w, work.h), 0, 0);
    return c;
  }, [work]);

  // (re)detect whenever the detection settings change; manual edits last until then
  useEffect(() => {
    if (!work || !mask) return;
    const t = setTimeout(() => {
      const rects = mode === 'auto' ? detectRects(mask, work.w, work.h, { gap, minSize }) : gridRects(work.w, work.h, grid);
      setSprites(rects.map((r) => {
        const n = filled(mask, work.w, r);
        return { id: nextId++, r, on: n > 0 && (n * 100) / (r.w * r.h) >= skip, name: '', cat: '' };
      }));
      setSel([]);
    }, 120);
    return () => clearTimeout(t);
  }, [work, mask, mode, gap, minSize, grid, skip]);

  // preview
  useEffect(() => {
    const c = cv.current;
    if (!c || !full) return;
    const z = Math.min(zoom, 8192 / Math.max(full.width, full.height));
    c.width = Math.round(full.width * z); c.height = Math.round(full.height * z);
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = z < 1;
    g.drawImage(full, 0, 0, c.width, c.height);
    const on = new Set(sel);
    sprites.forEach((s, i) => {
      g.lineWidth = on.has(s.id) ? 2.5 : 1.25;
      g.strokeStyle = on.has(s.id) ? '#f59e0b' : s.on ? '#22c55e' : 'rgba(150,150,150,.7)';
      g.setLineDash(s.on ? [] : [4, 3]);
      g.strokeRect(s.r.x * z + 0.5, s.r.y * z + 0.5, s.r.w * z, s.r.h * z);
      if (z >= 0.4 && s.r.w * z > 22) { g.fillStyle = s.on ? '#22c55e' : '#999'; g.font = '11px sans-serif'; g.fillText(String(i + 1), s.r.x * z + 3, s.r.y * z + 12); }
    });
  }, [full, sprites, sel, zoom]);

  if (!file) return null;
  const close = () => uiStore.close();
  const patchSprite = (id: number, p: Partial<Sprite>) => setSprites((l) => l.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const zEff = full ? Math.min(zoom, 8192 / Math.max(full.width, full.height)) : zoom;

  const onClick = (e: MouseEvent) => {
    if (!px) return;
    const b = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    const x = Math.floor((e.clientX - b.left) / zEff), y = Math.floor((e.clientY - b.top) / zEff);
    if (pick) {
      const i = (y * px.w + x) * 4;
      setKeyColor([px.data[i], px.data[i + 1], px.data[i + 2]]); setKeyed(true); setPick(false);
      return;
    }
    const hit = sprites.filter((s) => x >= s.r.x && x < s.r.x + s.r.w && y >= s.r.y && y < s.r.y + s.r.h).sort((a, b2) => a.r.w * a.r.h - b2.r.w * b2.r.h)[0];
    if (!hit) { setSel([]); return; }
    setSel(e.ctrlKey || e.metaKey || e.shiftKey ? (sel.includes(hit.id) ? sel.filter((i) => i !== hit.id) : [...sel, hit.id]) : [hit.id]);
  };

  const chosen = sprites.filter((s) => sel.includes(s.id));
  const one = chosen.length === 1 ? chosen[0] : null;
  const included = sprites.filter((s) => s.on);
  const setRect = (id: number, p: Partial<Rect>) => px && setSprites((l) => l.map((s) => {
    if (s.id !== id) return s;
    const r = { ...s.r, ...p };
    r.x = Math.max(0, Math.min(px.w - 1, Math.round(r.x))); r.y = Math.max(0, Math.min(px.h - 1, Math.round(r.y)));
    r.w = Math.max(1, Math.min(px.w - r.x, Math.round(r.w))); r.h = Math.max(1, Math.min(px.h - r.y, Math.round(r.h)));
    return { ...s, r };
  }));
  const merge = () => {
    const first = sprites.findIndex((s) => sel.includes(s.id));
    const m: Sprite = { id: nextId++, r: unionRect(chosen.map((s) => s.r)), on: true, name: '', cat: '' };
    setSprites((l) => { const rest = l.filter((s) => !sel.includes(s.id)); rest.splice(first, 0, m); return rest; });
    setSel([m.id]);
  };
  const split = () => {
    if (!one || !mask || !px) return;
    const parts = splitRect(one.r, splitN.c, splitN.r).map((r): Sprite => ({ id: nextId++, r, on: filled(mask, px.w, r) > 0, name: '', cat: '' }));
    const at = sprites.indexOf(one);
    setSprites((l) => { const rest = l.filter((s) => s.id !== one.id); rest.splice(at, 0, ...parts); return rest; });
    setSel(parts.map((p) => p.id));
  };

  const run = async () => {
    if (!full || !mask || !px) return;
    setBusy(true);
    try {
      const out: { file: File; category: AssetCategory }[] = [];
      let n = start;
      for (const s of included) {
        const r = trim ? trimRect(mask, px.w, s.r, pad, px) : s.r;
        if (!r) continue;
        const c = document.createElement('canvas'); c.width = r.w; c.height = r.h;
        c.getContext('2d')!.drawImage(full, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
        const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
        if (!blob) continue;
        const name = (s.name.trim() || pattern.replace('{sheet}', base).replace('{n}', String(n))).replace(/[\\/:*?"<>|]/g, ' ');
        n++;
        out.push({ file: new File([blob], `${name}.png`, { type: 'image/png' }), category: s.cat || cat });
      }
      if (!out.length) { ed.toast('Nothing to import'); return; }
      await importSprites(ed, out, { folder: folder.trim() || base, blocksLight: blocks, tileSquares });
      close();
    } finally { setBusy(false); }
  };

  const g = (p: Partial<GridSpec>) => setGrid({ ...grid, ...p });
  const shown = sprites.slice(0, 300);
  return (
    <Modal title={`Sprite Sheet · ${file.name}`} width={1120} onClose={close} footer={<>
      <span class="dim">{px ? `${px.w}×${px.h}px · ` : ''}{included.length} of {sprites.length} sprites</span>
      <span class="grow" />
      <button class="btn" onClick={close}>Cancel</button>
      <button class="btn primary" disabled={!included.length || busy} onClick={() => void run()}>{busy ? 'Importing…' : `Import ${included.length}`}</button>
    </>}>
      {err ? <p>{err}</p> : (
        <div class="sheet-dlg">
          <div class="sheet-view">
            <div class="row">
              <button class="btn" onClick={() => setZoom((z) => Math.max(0.1, z / 1.5))}>−</button>
              <span class="dim">{Math.round(zEff * 100)}%</span>
              <button class="btn" onClick={() => setZoom((z) => Math.min(8, z * 1.5))}>+</button>
              <button class="btn" onClick={() => px && setZoom(Math.min(4, (box.current?.clientWidth ?? 640) / px.w))}>Fit</button>
              <button class="btn" onClick={() => setZoom(1)}>1:1</button>
            </div>
            <div class="sheet-scroll checkerboard" ref={box}>
              <canvas ref={cv} style={{ cursor: pick ? 'crosshair' : 'default' }} onClick={onClick} />
            </div>
          </div>
          <div class="sheet-side">
            <div class="form-grid">
              <div class="row">
                <button class={`btn ${mode === 'auto' ? 'primary' : ''}`} onClick={() => setMode('auto')}>Auto-detect</button>
                <button class={`btn ${mode === 'grid' ? 'primary' : ''}`} onClick={() => setMode('grid')}>Grid</button>
              </div>
              {mode === 'auto' ? (
                <div class="row">
                  <NumField label="Merge gap" value={gap} min={0} max={200} onCommit={setGap} suffix="px" />
                  <NumField label="Min size" value={minSize} min={1} max={500} onCommit={setMinSize} suffix="px" />
                </div>
              ) : (<>
                <Select label="Cells" value={grid.by} options={[{ value: 'count', label: 'By columns × rows' }, { value: 'size', label: 'By cell size' }]} onChange={(v) => g({ by: v })} />
                {grid.by === 'count' ? (
                  <div class="row"><NumField label="Cols" value={grid.cols} min={1} max={256} onCommit={(v) => g({ cols: Math.round(v) })} /><NumField label="Rows" value={grid.rows} min={1} max={256} onCommit={(v) => g({ rows: Math.round(v) })} /></div>
                ) : (
                  <div class="row"><NumField label="Cell W" value={grid.cw} min={1} max={4096} onCommit={(v) => g({ cw: v })} /><NumField label="Cell H" value={grid.ch} min={1} max={4096} onCommit={(v) => g({ ch: v })} /></div>
                )}
                <div class="row"><NumField label="Offset X" value={grid.offX} min={0} onCommit={(v) => g({ offX: v })} /><NumField label="Offset Y" value={grid.offY} min={0} onCommit={(v) => g({ offY: v })} /></div>
                <div class="row"><NumField label="Spacing X" value={grid.spX} min={0} onCommit={(v) => g({ spX: v })} /><NumField label="Spacing Y" value={grid.spY} min={0} onCommit={(v) => g({ spY: v })} /></div>
              </>)}
              <NumField label="Skip cells under" value={skip} min={0} max={100} step={0.5} onCommit={setSkip} suffix="% filled" />
              <div class="row">
                <Check checked={keyed} onChange={setKeyed} label="Remove background" />
                <input type="color" class="ps-input" value={hex(keyColor)} onInput={(e) => { setKeyColor(unhex((e.target as HTMLInputElement).value)); setKeyed(true); }} />
                <button class={`btn ${pick ? 'primary' : ''}`} onClick={() => setPick(!pick)}>Pick</button>
                <button class="btn" onClick={() => { const c = px && autoBackground(px); if (c) { setKeyColor(c); setKeyed(true); } else ed.toast('No flat background found'); }}>Auto</button>
              </div>
              {keyed && <NumField label="Tolerance" value={tol} min={0} max={128} onCommit={setTol} />}
              <hr />
              <Select label="Category" value={cat} options={CATS} onChange={(v) => { setCat(v); setTrim(v !== 'tiles' && v !== 'walls'); }} />
              {(cat === 'tiles' || cat === 'walls') && <NumField label="Texture covers" value={tileSquares} min={0.25} max={20} step={0.25} onCommit={setTileSquares} suffix="squares" />}
              {cat === 'objects' && <Check checked={blocks} onChange={setBlocks} label="Cast light & sun shadows" />}
              <label class="field"><span>Folder</span><input class="ps-input" value={folder} onInput={(e) => setFolder((e.target as HTMLInputElement).value)} /></label>
              <div class="row">
                <label class="field grow"><span>Name pattern</span><input class="ps-input" value={pattern} onInput={(e) => setPattern((e.target as HTMLInputElement).value)} title="{sheet} and {n}" /></label>
                <NumField label="Start" value={start} min={0} onCommit={(v) => setStart(Math.round(v))} />
              </div>
              <div class="row">
                <Check checked={trim} onChange={setTrim} label="Trim to content" />
                {trim && <NumField label="Padding" value={pad} min={0} max={64} onCommit={setPad} suffix="px" />}
              </div>
            </div>
            <div class="sheet-tools row">
              <button class="btn" onClick={() => setSprites((l) => l.map((s) => ({ ...s, on: true })))}>All</button>
              <button class="btn" onClick={() => setSprites((l) => l.map((s) => ({ ...s, on: false })))}>None</button>
              <button class="btn" disabled={chosen.length < 2} onClick={merge}>Merge</button>
              <button class="btn" disabled={!chosen.length} onClick={() => { setSprites((l) => l.filter((s) => !sel.includes(s.id))); setSel([]); }}>Delete</button>
            </div>
            {one && (
              <div class="form-grid">
                <div class="row">
                  <NumField label="X" value={one.r.x} onCommit={(v) => setRect(one.id, { x: v })} /><NumField label="Y" value={one.r.y} onCommit={(v) => setRect(one.id, { y: v })} />
                  <NumField label="W" value={one.r.w} onCommit={(v) => setRect(one.id, { w: v })} /><NumField label="H" value={one.r.h} onCommit={(v) => setRect(one.id, { h: v })} />
                </div>
                <div class="row">
                  <NumField label="Split" value={splitN.c} min={1} max={32} onCommit={(v) => setSplitN({ ...splitN, c: Math.round(v) })} suffix="×" />
                  <NumField value={splitN.r} min={1} max={32} onCommit={(v) => setSplitN({ ...splitN, r: Math.round(v) })} />
                  <button class="btn" onClick={split}>Split</button>
                </div>
              </div>
            )}
            <div class="sheet-list" role="list">
              {shown.map((s, i) => (
                <div key={s.id} role="listitem" class={`sheet-row ${sel.includes(s.id) ? 'sel' : ''} ${s.on ? '' : 'off'}`} onClick={(e) => setSel(e.ctrlKey || e.metaKey || e.shiftKey ? (sel.includes(s.id) ? sel.filter((q) => q !== s.id) : [...sel, s.id]) : [s.id])}>
                  <input type="checkbox" checked={s.on} aria-label={`Include ${i + 1}`} onClick={(e) => e.stopPropagation()} onChange={(e) => patchSprite(s.id, { on: (e.target as HTMLInputElement).checked })} />
                  <span class="dim">{i + 1}</span>
                  <input class="ps-input grow" placeholder={pattern.replace('{sheet}', base).replace('{n}', String(start + sprites.slice(0, i).filter((q) => q.on).length))} value={s.name}
                    onClick={(e) => { e.stopPropagation(); if (e.ctrlKey || e.metaKey || e.shiftKey) setSel(sel.includes(s.id) ? sel.filter((q) => q !== s.id) : [...sel, s.id]); else if (!sel.includes(s.id) || sel.length > 1) setSel([s.id]); }} onInput={(e) => patchSprite(s.id, { name: (e.target as HTMLInputElement).value })} />
                  <select class="ps-input" value={s.cat} aria-label="Category" onClick={(e) => e.stopPropagation()} onChange={(e) => patchSprite(s.id, { cat: (e.target as HTMLSelectElement).value as Sprite['cat'] })}>
                    <option value="">=</option>{CATS.map((c) => <option value={c.value}>{c.label}</option>)}
                  </select>
                  <span class="dim">{s.r.w}×{s.r.h}</span>
                </div>
              ))}
              {sprites.length > shown.length && <div class="dim">+{sprites.length - shown.length} more (not listed; all follow the toggles above)</div>}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
