import { useEffect, useState } from 'preact/hooks';
import { useEditor } from '../hooks';
import { Check, Modal } from '../controls';
import { uiStore } from '../ui-store';
import { diag } from '../../core/diag';
import type { Editor } from '../../core/editor';
import { allElements } from '../../core/elements';
import { saveBinaryFile } from '../../io/platform';

const mem = () => {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  return m ? `${Math.round(m.usedJSHeapSize / 1048576)} / ${Math.round(m.jsHeapSizeLimit / 1048576)} MB` : 'n/a';
};
const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

function useTick(ms = 500) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((n) => n + 1), ms); const u = diag.subscribe(() => set((n) => n + 1)); return () => { clearInterval(t); u(); }; }, [ms]);
}

function docStats(ed: Editor) {
  const els = allElements(ed.doc);
  const by: Record<string, number> = {};
  for (const e of els) by[e.type] = (by[e.type] ?? 0) + 1;
  return { els: els.length, by, layers: ed.doc.layers.length };
}

export function report(ed: Editor): string {
  const d = ed.doc, st = docStats(ed), fs = diag.frameStats(), lib = ed.assets.stats();
  const L: string[] = [];
  L.push(`Dungeon Studio Pro diagnostics · ${new Date().toISOString()}`);
  L.push(`UA: ${navigator.userAgent}`);
  L.push(`Display: ${innerWidth}×${innerHeight} @${devicePixelRatio}x · cores ${navigator.hardwareConcurrency} · device memory ${(navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 'n/a'} GB · JS heap ${mem()}`);
  L.push(`Map: ${d.cols}×${d.rows} @${d.gridSize}px · ${st.els} elements (${Object.entries(st.by).map(([k, v]) => `${k} ${v}`).join(', ')}) · ${st.layers} layers · zoom ${f1(ed.view.zoom)}`);
  L.push(`Lighting: ${ed.view.showLighting ? 'on' : 'off'} · ${d.lighting.mode}/${d.lighting.quality} · sun ${d.sunlight.enabled ? 'on' : 'off'} · world ${d.world ? JSON.stringify(d.world) : 'default'}`);
  L.push(`Library: ${lib.assets} assets (${lib.custom} imported) · ${lib.images} decoded images ${f1(lib.imagePixels / 1e6)} Mpx · ${lib.patterns} patterns · ${lib.thumbs} thumbs · ${lib.loading} loading, ${lib.queued} queued`);
  L.push(`Frames (last ${fs.n}): avg ${f1(fs.avg)} ms · p95 ${f1(fs.p95)} · max ${f1(fs.max)} · slow(>50ms) ${diag.slowFrames} · long tasks ${diag.longTasks}`);
  L.push(`Last frame phases: ${Object.entries(diag.phases).map(([k, v]) => `${k} ${f1(v)}ms`).join(' · ') || '-'}`);
  if (diag.worst.length) L.push('Slowest elements, last frame:\n' + diag.worst.map((w) => `  ${f1(w.ms)} ms  ${w.label}`).join('\n'));
  const sp = diag.summary();
  if (sp.length) L.push('Timed operations:\n' + sp.map((s) => `  ${s.name.padEnd(26)} n=${String(s.n).padEnd(5)} avg ${f1(s.avg).padStart(7)} ms  max ${f1(s.max).padStart(7)} ms  total ${f1(s.total)} ms`).join('\n'));
  L.push('Log:\n' + diag.log.map((e) => `  ${(e.t / 1000).toFixed(2).padStart(8)}s [${e.cat}] ${e.msg}${e.ms !== undefined ? ` (${e.ms} ms)` : ''}`).join('\n'));
  return L.join('\n');
}

export function DiagnosticsDialog() {
  const ed = useEditor();
  useTick();
  const [filter, setFilter] = useState('');
  const fs = diag.frameStats(), lib = ed.assets.stats(), st = docStats(ed);
  const rows = diag.log.filter((e) => !filter || `${e.cat} ${e.msg}`.toLowerCase().includes(filter.toLowerCase())).slice(-200).reverse();
  const stat = (k: string, v: string, warn = false) => <div class={`diag-stat ${warn ? 'warn' : ''}`}><span>{k}</span><b>{v}</b></div>;
  return (
    <Modal title="Diagnostics" width={820} onClose={() => uiStore.close()} footer={<>
      <button class="btn" onClick={() => diag.clear()}>Clear</button>
      <button class="btn" onClick={() => { void navigator.clipboard?.writeText(report(ed)).then(() => ed.toast('Report copied')); }}>Copy report</button>
      <button class="btn" onClick={() => void saveBinaryFile(new Blob([report(ed)], { type: 'text/plain' }), 'dungeon-studio-diagnostics.txt', 'Text', 'txt')}>Save report…</button>
      <span class="grow" />
      <button class="btn primary" onClick={() => uiStore.close()}>Close</button>
    </>}>
      <div class="form-grid">
        <div class="row">
          <Check checked={diag.on} onChange={(v) => diag.set(v)} label="Record diagnostics" />
          <Check checked={diag.hud} onChange={(v) => diag.setHud(v)} label="Show overlay" />
        </div>
        {!diag.on ? <div class="dim">Off. Turn on, reproduce the slowdown, then copy or save the report.</div> : (<>
          <div class="diag-grid">
            {stat('Frame avg', `${f1(fs.avg)} ms`, fs.avg > 33)}
            {stat('Frame p95', `${f1(fs.p95)} ms`, fs.p95 > 50)}
            {stat('Slowest', `${f1(fs.max)} ms`, fs.max > 100)}
            {stat('Slow frames', String(diag.slowFrames), diag.slowFrames > 0)}
            {stat('Long tasks', String(diag.longTasks), diag.longTasks > 0)}
            {stat('JS heap', mem())}
            {stat('Elements', String(st.els))}
            {stat('Images', `${lib.images} · ${f1(lib.imagePixels / 1e6)} Mpx`)}
            {stat('Loading', `${lib.loading} / ${lib.queued} queued`, lib.queued > 20)}
            {stat('Assets', `${lib.assets} (${lib.custom} imported)`)}
          </div>
          <div class="diag-grid">
            {Object.entries(diag.phases).map(([k, v]) => stat(k, `${f1(v)} ms`, v > 20))}
          </div>
          {diag.worst.length > 0 && (
            <div><div class="dim">Slowest elements in the last frame (GPU work can show up on the next element drawn)</div>
              {diag.worst.map((w) => <div class="diag-row"><span>{w.label}</span><b>{f1(w.ms)} ms</b></div>)}</div>
          )}
          {diag.summary().length > 0 && (
            <div><div class="dim">Timed operations</div>
              {diag.summary().slice(0, 10).map((s) => <div class="diag-row"><span>{s.name} <span class="dim">×{s.n}</span></span><b>avg {f1(s.avg)} · max {f1(s.max)} ms</b></div>)}</div>
          )}
          <label class="field"><span>Log</span><input class="ps-input" placeholder="filter (e.g. slow, asset, error)" value={filter} onInput={(e) => setFilter((e.target as HTMLInputElement).value)} /></label>
          <div class="diag-log">
            {rows.map((e) => <div class={`diag-line ${e.cat}`}><span class="dim">{(e.t / 1000).toFixed(1)}s</span> <b>{e.cat}</b> {e.msg}{e.ms !== undefined && <i> {e.ms} ms</i>}</div>)}
            {!rows.length && <div class="dim">Nothing logged yet.</div>}
          </div>
        </>)}
      </div>
    </Modal>
  );
}

/** Small always-on-top readout while diagnostics is on. */
export function DiagHud() {
  const ed = useEditor();
  useTick(400);
  if (!diag.on || !diag.hud) return null;
  const fs = diag.frameStats();
  return (
    <div class="diag-hud" onClick={() => uiStore.open('diag')} title="Open diagnostics">
      <div><b class={fs.avg > 33 ? 'warn' : ''}>{f1(fs.avg)} ms</b> avg · max {f1(fs.max)}</div>
      <div>{Object.entries(diag.phases).map(([k, v]) => `${k} ${f1(v)}`).join(' · ')}</div>
      <div>{docStats(ed).els} els · heap {mem()} · long {diag.longTasks}</div>
    </div>
  );
}
