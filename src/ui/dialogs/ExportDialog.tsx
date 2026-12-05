import { useState } from 'preact/hooks';
import { useEditor } from '../hooks';
import { Check, Modal, NumField, Select, Slider } from '../controls';
import { uiStore } from '../ui-store';
import { exportSize } from '../../io/export';
import { levelCount, levelName } from '../../core/levels';
import { saveBinaryFile } from '../../io/platform';
import { FORMAT_INFO, type ImageFormat } from '../../io/image';
import { PAPER, printGrid } from '../../io/pdf';
import {
  DEFAULT_EXPORT, buildExport, frameCount, groupsOf, packOutputs, passLabel, settingsProblem,
  type ExportKind, type ExportSettings,
} from '../../io/exporter';
import { safeName } from '../../io/export';

interface Preset { id: string; label: string; note: string; set: Partial<ExportSettings> }
const PRESETS: Preset[] = [
  { id: 'roll20', label: 'Roll20', note: '70 px / square image', set: { kind: 'image', ppi: 70, image: 'png', lighting: true } },
  { id: 'fg', label: 'Fantasy Grounds Unity', note: '100 px / square · .dd2vtt with walls & lights', set: { kind: 'uvtt', ppi: 100 } },
  { id: 'foundry', label: 'Foundry VTT scene', note: '100 px / square · scene .json + WebP', set: { kind: 'foundry', ppi: 100, image: 'webp', lighting: false } },
  { id: 'owlbear', label: 'Owlbear Rodeo', note: '150 px / square WebP image', set: { kind: 'image', ppi: 150, image: 'webp', quality: 0.9 } },
  { id: 'tts', label: 'Tabletop Simulator', note: '100 px / square image', set: { kind: 'image', ppi: 100, image: 'png' } },
  { id: 'uvtt', label: 'Universal VTT', note: '140 px / square · .dd2vtt', set: { kind: 'uvtt', ppi: 140 } },
  { id: 'print', label: 'Print at table size', note: 'Tiled PDF, 1 inch squares', set: { kind: 'pdf', grid: true, lighting: false, labels: true } },
  { id: 'gif', label: 'Looping GIF', note: 'Animated lights and effects', set: { kind: 'gif', ppi: 40, image: 'png' } },
  { id: 'bundle', label: 'Everything (ZIP)', note: 'Layers, VTT files and PDF in one archive', set: { kind: 'bundle', ppi: 100 } },
];

const KINDS: { value: ExportKind; label: string }[] = [
  { value: 'image', label: 'Image (PNG / WebP / JPEG)' },
  { value: 'gif', label: 'Looping animated GIF' },
  { value: 'webm', label: 'WebM video' },
  { value: 'pdf', label: 'Print PDF (tiled, true size)' },
  { value: 'uvtt', label: 'Universal VTT (.dd2vtt)' },
  { value: 'foundry', label: 'Foundry VTT scene' },
  { value: 'bundle', label: 'Bundle (ZIP of several outputs)' },
];

export function ExportDialog() {
  const ed = useEditor();
  const [s, setS] = useState<ExportSettings>({ ...DEFAULT_EXPORT, level: ed.levelIndex });
  const [preset, setPreset] = useState('roll20');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const patch = (p: Partial<ExportSettings>) => { setS((o) => ({ ...o, ...p })); setPreset('custom'); };
  const pick = (pr: Preset) => { setPreset(pr.id); setS((o) => ({ ...o, ...pr.set })); };

  const doc = ed.doc;
  const problem = settingsProblem(doc, s);
  const { w, h } = exportSize(doc, s.ppi);
  const multiLevel = levelCount(doc) > 1;
  const groups = groupsOf(doc);
  const passList = ['full', 'base', 'lightmap', 'effects', 'labels', 'grid', ...groups.map((g) => `group:${g}`)];
  const lossy = FORMAT_INFO[s.image].lossy;
  const isImg = s.kind === 'image' || s.kind === 'bundle';
  const anim = s.kind === 'gif' || s.kind === 'webm';
  const lay = printGrid(doc.cols, doc.rows, s);

  const togglePass = (p: string) => patch({ passes: s.passes.includes(p) ? s.passes.filter((x) => x !== p) : [...s.passes, p] });

  const go = async () => {
    setError(null); setBusy('Starting…');
    await new Promise((r) => setTimeout(r, 30));
    try {
      const levels = s.level < 0 ? Array.from({ length: levelCount(doc) }, (_, i) => i) : [s.level];
      const files = await buildExport(doc, ed.assets, s, levels, setBusy);
      const out = await packOutputs(files, `${safeName(doc.title)}_export`);
      setBusy('Saving…');
      if (await saveBinaryFile(out.blob, out.name, out.label, out.ext)) {
        ed.toast(files.length > 1 ? `Exported ${files.length} files` : `Exported ${out.label}`);
        uiStore.close();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(null); }
  };

  const summary = problem ?? (
    s.kind === 'pdf' ? `${lay.pagesX * lay.pagesY} page${lay.pagesX * lay.pagesY === 1 ? '' : 's'} (${lay.pagesX} × ${lay.pagesY}) of ${PAPER[s.paper].label}, ${lay.sqW} × ${lay.sqH} squares per page`
    : anim ? `${frameCount(s)} frames at ${s.fps} fps · ${w} × ${h} px · loops every ${(frameCount(s) / s.fps).toFixed(1)} s`
    : `Output: ${w} × ${h} px (${doc.cols} × ${doc.rows} squares @ ${s.ppi} px)`
  );

  return (
    <Modal title="Export Map" width={680} onClose={() => uiStore.close()} footer={
      <>
        <button class="btn" onClick={() => uiStore.close()}>Cancel</button>
        <button class="btn primary" disabled={!!problem || !!busy} onClick={() => void go()}>{busy ?? 'Export'}</button>
      </>
    }>
      <div class="form-grid">
        <div class="presets three">
          {PRESETS.map((p) => (
            <button key={p.id} class={`preset ${preset === p.id ? 'active' : ''}`} onClick={() => pick(p)}>
              <b>{p.label}</b><span class="dim">{p.note}</span>
            </button>
          ))}
        </div>

        <div class="row">
          <Select label="Format" value={s.kind} options={KINDS} onChange={(v) => patch({ kind: v })} width={230} />
          {multiLevel && <Select label="Level" value={String(s.level)} options={[...Array.from({ length: levelCount(doc) }, (_, i) => ({ value: String(i), label: levelName(doc, i) })), { value: '-1', label: 'All levels' }]} onChange={(v) => patch({ level: Number(v) })} width={150} />}
        </div>

        {s.kind !== 'pdf' && <NumField label="Pixels per square" value={s.ppi} min={10} max={400} onLive={(v) => patch({ ppi: v })} onCommit={(v) => patch({ ppi: v })} />}

        {(isImg || s.kind === 'foundry') && (
          <div class="row">
            <Select label="Image" value={s.image} options={(Object.keys(FORMAT_INFO) as ImageFormat[]).map((k) => ({ value: k, label: FORMAT_INFO[k].label }))} onChange={(v) => patch({ image: v })} width={100} />
            {lossy && <Slider label="Quality" value={Math.round(s.quality * 100)} min={50} max={100} format={(v) => `${v}%`} onLive={(v) => patch({ quality: v / 100 })} onCommit={(v) => patch({ quality: v / 100 })} width={140} />}
            <NumField label="Max size" value={s.maxMB} min={0} max={500} step={1} onCommit={(v) => patch({ maxMB: v })} suffix="MB (0 = none)" />
          </div>
        )}

        {isImg && (
          <fieldset class="passes">
            <legend>Layers to export</legend>
            {passList.map((p) => <Check key={p} checked={s.passes.includes(p)} onChange={() => togglePass(p)} label={passLabel(p)} />)}
            {s.kind === 'image' && s.passes.length > 1 && <div class="dim">Several layers are saved together in one ZIP.</div>}
          </fieldset>
        )}

        {anim && (
          <div class="row">
            <Select label="Frame rate" value={String(s.fps)} options={[{ value: '10', label: '10 fps' }, { value: '20', label: '20 fps' }, { value: '25', label: '25 fps' }]} onChange={(v) => patch({ fps: Number(v) })} width={90} />
            <NumField label="Loop length" value={s.seconds} min={1} max={10} onCommit={(v) => patch({ seconds: Math.round(v) })} suffix="s" />
            <Slider label="Flicker" value={Math.round(s.flicker * 100)} min={0} max={40} format={(v) => `${v}%`} onLive={(v) => patch({ flicker: v / 100 })} onCommit={(v) => patch({ flicker: v / 100 })} width={120} />
          </div>
        )}

        {s.kind === 'pdf' && (
          <>
            <div class="row">
              <Select label="Paper" value={s.paper} options={Object.entries(PAPER).map(([k, v]) => ({ value: k, label: v.label }))} onChange={(v) => patch({ paper: v })} width={130} />
              <Check checked={s.landscape} onChange={(v) => patch({ landscape: v })} label="Landscape" />
            </div>
            <div class="row">
              <NumField label="Square size" value={s.ips} min={0.25} max={4} step={0.25} onCommit={(v) => patch({ ips: v })} suffix="in" />
              <NumField label="Margin" value={s.margin} min={0} max={2} step={0.25} onCommit={(v) => patch({ margin: v })} suffix="in" />
              <NumField label="Print quality" value={s.dpi} min={72} max={300} step={25} onCommit={(v) => patch({ dpi: v })} suffix="dpi" />
            </div>
          </>
        )}

        {s.kind === 'foundry' && (
          <label class="field"><span>Image path in Foundry</span><input class="ps-input" placeholder={`maps/${safeName(doc.title)}.${FORMAT_INFO[s.image === 'png' ? 'webp' : s.image].ext}`} value={s.foundryPath} onInput={(e) => patch({ foundryPath: (e.target as HTMLInputElement).value })} /></label>
        )}

        {s.kind === 'bundle' && (
          <div class="row">
            <Check checked={s.bundleUvtt} onChange={(v) => patch({ bundleUvtt: v })} label="Universal VTT" />
            <Check checked={s.bundleFoundry} onChange={(v) => patch({ bundleFoundry: v })} label="Foundry scene" />
            <Check checked={s.bundlePdf} onChange={(v) => patch({ bundlePdf: v })} label="Print PDF" />
          </div>
        )}

        <div class="row">
          <Check checked={s.grid} onChange={(v) => patch({ grid: v })} label="Grid lines" />
          <Check checked={s.lighting} onChange={(v) => patch({ lighting: v })} label="Bake lighting" />
          <Check checked={s.labels} onChange={(v) => patch({ labels: v })} label="Labels" />
        </div>

        <div class={`summary ${problem ? 'bad' : ''}`}>{summary}</div>
        {error && <div class="summary bad">{error}</div>}
        {s.kind === 'foundry' && <div class="dim">Upload the image to the path above, then use Import Data on a new scene. Untick “Bake lighting” to let Foundry light the scene itself.</div>}
      </div>
    </Modal>
  );
}
