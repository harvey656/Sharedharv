import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { EmitterEl, FxBlend, FxCurve, FxLayer, FxParams, FxRecipe } from '../../core/types';
import type { AssetLibrary } from '../../assets/library';
import { areaOf, fxExtent, getFxScale, setFxScale } from '../../core/fx';
import { drawEmitter } from '../../render/fx';
import { Check, ColorField, NumField, Select, Slider } from '../controls';

/** The object being edited: a placed emitter or an asset's recipe. */
export type FxData = (FxRecipe | EmitterEl) & { assetId?: string; seed?: number };
export interface FxEditorProps {
  data: FxData;
  assets: AssetLibrary;
  /** Applies `fn` to the root object. `keys` names what changed (for override tracking); `commit` ends the gesture. */
  onEdit: (fn: (root: FxData) => void, keys: string[], commit: boolean) => void;
  /** Keys this effect overrides (placed effects only). */
  overridden?: Set<string>;
  onReset?: (key: string) => void;
  onResetAll?: () => void;
  extra?: ComponentChildren;
  /** Hide the main layer's sprite picker (an asset's own art). */
  fixedSprite?: boolean;
}

type NumKey = 'count' | 'radius' | 'length' | 'angle' | 'size0' | 'size1' | 'alpha' | 'fade' | 'turbulence' | 'lightRadius' | 'gravity' | 'wind' | 'swirl' | 'spin' | 'speedVar' | 'spread' | 'sizeVar' | 'alphaVar' | 'hueVar' | 'flicker' | 'pulse' | 'sway' | 'speed' | 'phase' | 'lightIntensity' | 'aw' | 'ah' | 'arot';
const DEF: Partial<Record<NumKey, number>> = { sizeVar: 0.3, alphaVar: 0.4, speed: 1, lightIntensity: 0.9, aw: 140, ah: 140, arot: 0 };
interface Spec { k: NumKey; label: string; min: number; max: number; step?: number; unit?: string; pct?: boolean }

const SECTIONS: { id: string; title: string; specs: Spec[] }[] = [
  { id: 'motion', title: 'Motion', specs: [
    { k: 'length', label: 'Travel', min: 0, max: 800, step: 5 }, { k: 'angle', label: 'Direction', min: -180, max: 180, unit: '°' },
    { k: 'spread', label: 'Spread', min: 0, max: 360, unit: '°' }, { k: 'speedVar', label: 'Speed var', min: 0, max: 1, step: 0.05, pct: true },
    { k: 'turbulence', label: 'Scatter', min: 0, max: 1, step: 0.05, pct: true }, { k: 'gravity', label: 'Gravity', min: -400, max: 400, step: 5 },
    { k: 'wind', label: 'Wind', min: -400, max: 400, step: 5 }, { k: 'swirl', label: 'Swirl', min: -3, max: 3, step: 0.1 },
    { k: 'spin', label: 'Spin', min: -4, max: 4, step: 0.1 }, { k: 'sway', label: 'Sway', min: 0, max: 90, unit: '°' } ] },
  { id: 'look', title: 'Look', specs: [
    { k: 'size0', label: 'Size', min: 1, max: 300 }, { k: 'size1', label: 'End size', min: 1, max: 300 }, { k: 'sizeVar', label: 'Size var', min: 0, max: 1, step: 0.05, pct: true },
    { k: 'alpha', label: 'Opacity', min: 0, max: 1, step: 0.02, pct: true }, { k: 'fade', label: 'Fade', min: 0, max: 4, step: 0.1 }, { k: 'alphaVar', label: 'Opac. var', min: 0, max: 1, step: 0.05, pct: true },
    { k: 'hueVar', label: 'Hue var', min: 0, max: 180, unit: '°' }, { k: 'flicker', label: 'Flicker', min: 0, max: 1, step: 0.05, pct: true } ] },
  { id: 'anim', title: 'Animation', specs: [
    { k: 'speed', label: 'Loops', min: 1, max: 6 }, { k: 'pulse', label: 'Pulse', min: 0, max: 1, step: 0.05, pct: true }, { k: 'phase', label: 'Still frame', min: 0, max: 1, step: 0.05, pct: true } ] },
];
const BLENDS: { value: FxBlend; label: string }[] = [{ value: 'normal', label: 'Normal' }, { value: 'screen', label: 'Screen' }, { value: 'lighter', label: 'Add' }, { value: 'multiply', label: 'Multiply' }, { value: 'overlay', label: 'Overlay' }];
const CURVES: { value: FxCurve; label: string }[] = [{ value: 'linear', label: 'Linear' }, { value: 'in', label: 'Grow' }, { value: 'out', label: 'Shrink' }, { value: 'bell', label: 'Bell' }];
const GEOM = new Set(['area', 'aw', 'ah', 'arot', 'radius']);

type Rec = Record<string, unknown>;
const jit = (v: number, k: number) => v * (1 + (Math.random() * 2 - 1) * k);

export function FxEditor({ data, assets, onEdit, overridden, onReset, onResetAll, extra, fixedSprite }: FxEditorProps) {
  const [tab, setTab] = useState(-1); // -1 = main layer
  const layers = data.layers ?? [];
  useEffect(() => { if (tab >= layers.length) setTab(layers.length - 1); }, [layers.length, tab]);
  const idx = Math.min(tab, layers.length - 1);
  const cur = (idx < 0 ? data : layers[idx]) as unknown as Rec & FxParams;
  const [open, setOpen] = useState<Record<string, boolean>>({ emit: true, motion: true, look: true });
  const tog = (id: string) => setOpen((o) => ({ ...o, [id]: !o[id] }));

  const keyOf = (k: string) => (idx >= 0 ? 'layers' : GEOM.has(k) && k !== 'radius' ? 'geom' : k);
  const isOv = (k: string) => !!overridden?.has(keyOf(k)) || (k === 'radius' && !!overridden?.has('geom'));
  const target = (root: FxData) => (idx < 0 ? root : (root.layers as FxLayer[])[idx]) as unknown as Rec;
  const set = (k: string, v: unknown, commit: boolean) => onEdit((r) => { const t = target(r); if (v === undefined) delete t[k]; else t[k] = v; }, [keyOf(k)], commit);
  const num = (k: NumKey): number => (cur[k] as number | undefined) ?? DEF[k] ?? 0;

  const dot = (k: string) => isOv(k) && onReset ? <button type="button" class="ov-dot" title="Reset to default" aria-label="Reset to default" onClick={() => onReset(keyOf(k))}>●</button> : null;
  const slider = (s: Spec) => {
    const m = s.pct ? 100 : 1;
    const to = (v: number) => Math.round((v / m) * 1000) / 1000;
    return (
      <div class="fx-row" key={s.k}>
        <Slider label={s.label} value={Math.round(num(s.k) * m * 100) / 100} min={s.min * m} max={s.max * m} step={(s.step ?? 1) * m}
          format={(v) => `${Math.round(v * 10) / 10}${s.pct ? '%' : s.unit ?? ''}`} onLive={(v) => set(s.k, to(v), false)} onCommit={(v) => set(s.k, to(v), true)} />
        {dot(s.k)}
      </div>
    );
  };

  const randomise = () => onEdit((r) => {
    const t = target(r) as Rec & FxParams;
    t.count = Math.max(1, Math.round(jit(t.count, 0.3))); t.length = Math.round(jit(t.length, 0.3));
    t.size0 = Math.max(1, Math.round(jit(t.size0, 0.3))); t.size1 = Math.max(1, Math.round(jit(t.size1, 0.3)));
    t.turbulence = Math.min(1, Math.max(0, jit(t.turbulence, 0.4)));
    t.speedVar = Math.random() * 0.6; t.spread = Math.round(Math.random() * 120); t.sway = Math.round(Math.random() * 30);
    t.swirl = Math.random() < 0.3 ? Math.round((Math.random() * 2 - 1) * 10) / 10 : 0; t.hueVar = t.tint ? Math.round(Math.random() * 40) : 0;
    t.flicker = Math.round(Math.random() * 6) / 10; t.gravity = Math.round(jit(t.gravity ?? 0, 0.5)) || Math.round((Math.random() - 0.5) * 120);
    if (r.seed !== undefined) r.seed = Math.floor(Math.random() * 1e9);
  }, [idx < 0 ? 'count' : 'layers', 'length', 'size0', 'size1', 'turbulence', 'speedVar', 'spread', 'sway', 'swirl', 'hueVar', 'flicker', 'gravity'], true);

  const addLayer = (copy: boolean) => onEdit((r) => {
    const base = (copy && idx >= 0 ? structuredClone(layers[idx]) : { ...(structuredClone(cur) as unknown as FxLayer) }) as FxLayer;
    for (const k of ['area', 'aw', 'ah', 'arot'] as const) delete (base as Rec)[k];
    if (!copy) { base.count = Math.max(4, Math.round(base.count / 2)); base.size0 = Math.max(2, Math.round(base.size0 / 2)); base.size1 = Math.max(2, Math.round(base.size1 / 2)); }
    base.assetId = base.assetId || (r.assetId ?? '');
    r.layers = [...(r.layers ?? []), base];
  }, ['layers'], true);
  const removeLayer = () => { if (idx < 0) return; onEdit((r) => { const l = [...(r.layers ?? [])]; l.splice(idx, 1); if (l.length) r.layers = l as FxLayer[]; else delete r.layers; }, ['layers'], true); setTab(idx - 1); };

  const sprite = idx < 0 ? data.assetId : (cur as unknown as FxLayer).assetId;
  const area = areaOf(data as unknown as Parameters<typeof areaOf>[0]);
  const sprites = assets.list('fx').map((a) => ({ value: a.id, label: a.name }));
  const stop = (id: string, title: string, body: ComponentChildren) => (
    <div class="fx-sect" key={id}>
      <button type="button" class="fx-sect-h" aria-expanded={!!open[id]} onClick={() => tog(id)}><span>{open[id] ? '▾' : '▸'}</span>{title}</button>
      {open[id] && <div class="fx-sect-b">{body}</div>}
    </div>
  );

  return (
    <div class="fx-editor">
      <Preview data={data} assets={assets} />
      <div class="row fx-bar">
        <button class="btn-mini" type="button" onClick={randomise} title="Randomise this layer" aria-label="Randomise">🎲 Vary</button>
        {data.seed !== undefined && <button class="btn-mini" type="button" onClick={() => onEdit((r) => { r.seed = Math.floor(Math.random() * 1e9); }, ['seed'], true)}>Reroll</button>}
        {overridden && overridden.size > 0 && onResetAll && <button class="btn-mini" type="button" onClick={onResetAll}>Reset all</button>}
        {extra}
      </div>
      <div class="fx-tabs" role="tablist">
        {[-1, ...layers.map((_, i) => i)].map((i) => (
          <button key={i} type="button" role="tab" aria-selected={idx === i} class={`fx-tab ${idx === i ? 'on' : ''}`} onClick={() => setTab(i)}>{i < 0 ? 'Main' : `L${i + 1}`}</button>
        ))}
        <button type="button" class="fx-tab" title="Add layer" aria-label="Add layer" onClick={() => { addLayer(false); setTab(layers.length); }}>+</button>
        {idx >= 0 && <button type="button" class="fx-tab" title="Duplicate layer" aria-label="Duplicate layer" onClick={() => { addLayer(true); setTab(layers.length); }}>⧉</button>}
        {idx >= 0 && <button type="button" class="fx-tab" title="Remove layer" aria-label="Remove layer" onClick={removeLayer}>✕</button>}
      </div>
      {stop('emit', 'Emission', (
        <>
          {sprites.length > 0 && (idx >= 0 || (!fixedSprite && data.assetId !== undefined)) && <Select label="Sprite" value={sprite ?? ''} width={150} options={sprites} onChange={(v) => set('assetId', v, true)} />}
          <div class="fx-row">
            <NumField label="Count" value={cur.count} min={0} width={64} onCommit={(v) => set('count', Math.round(v), true)} />
            {dot('count')}
          </div>
          {idx < 0 && (area === 'circle' || area === 'rect') && (
            <>
              <Select label="Area" value={area} width={110} options={[{ value: 'circle', label: 'Circle' }, { value: 'rect', label: 'Rectangle' }]}
                onChange={(v) => onEdit((r) => { const t = r as unknown as FxParams; t.area = v; if (v === 'rect' && t.aw === undefined) { t.aw = Math.max(20, t.radius * 2); t.ah = Math.max(20, t.radius * 2); } }, ['geom'], true)} />
              {area === 'circle'
                ? <div class="fx-row"><NumField label="Radius" value={Math.round(cur.radius)} min={0} width={64} onCommit={(v) => set('radius', v, true)} />{dot('radius')}</div>
                : <div class="row"><NumField label="W" value={Math.round(num('aw'))} min={1} width={56} onCommit={(v) => set('aw', v, true)} /><NumField label="H" value={Math.round(num('ah'))} min={1} width={56} onCommit={(v) => set('ah', v, true)} /><NumField label="Rot" value={Math.round(num('arot'))} width={50} suffix="°" onCommit={(v) => set('arot', v, true)} />{dot('aw')}</div>}
            </>
          )}
          {idx < 0 && (area === 'line' || area === 'poly') && <div class="fx-row"><NumField label="Width" value={Math.round(cur.radius)} min={0} width={64} onCommit={(v) => set('radius', v, true)} />{dot('radius')}</div>}
          {idx < 0 && area === 'line' && <Check checked={!!cur.beam} label="Beam" onChange={(v) => set('beam', v, true)} />}
          <div class="row">
            <Check checked={!!cur.burst} label="Burst" onChange={(v) => set('burst', v, true)} />
            <Check checked={!!cur.orient} label="Point along drift" onChange={(v) => set('orient', v, true)} />
          </div>
        </>
      ))}
      {SECTIONS.slice(0, 2).map((s) => stop(s.id, s.title, (
        <>
          {s.specs.map(slider)}
          {s.id === 'look' && (
            <>
              <div class="fx-row">
                <Check checked={!!cur.tint} label="Tint" onChange={(v) => set('tint', v, true)} />
                {cur.tint && <ColorField value={cur.colorA} onLive={(v) => set('colorA', v, false)} onCommit={(v) => set('colorA', v, true)} />}
                {cur.tint && <ColorField value={cur.colorM ?? cur.colorA} onLive={(v) => set('colorM', v, false)} onCommit={(v) => set('colorM', v, true)} />}
                {cur.tint && cur.colorM && <button type="button" class="btn-mini" title="Remove middle colour" onClick={() => set('colorM', undefined, true)}>✕</button>}
                {cur.tint && <ColorField value={cur.colorB} onLive={(v) => set('colorB', v, false)} onCommit={(v) => set('colorB', v, true)} />}
                {dot('tint')}
              </div>
              <Select label="Blend" value={(cur.blend ?? 'normal') as FxBlend} width={110} options={BLENDS} onChange={(v) => set('blend', v, true)} />
              <Select label="Size curve" value={(cur.sizeCurve ?? 'linear') as FxCurve} width={110} options={CURVES} onChange={(v) => set('sizeCurve', v === 'linear' ? undefined : v, true)} />
              <Select label="Fade curve" value={(cur.alphaCurve ?? 'linear') as FxCurve} width={110} options={CURVES} onChange={(v) => set('alphaCurve', v === 'linear' ? undefined : v, true)} />
            </>
          )}
        </>
      )))}
      {stop('light', 'Light', (
        <>
          <Check checked={!!cur.emissive} label="Glow (above lighting)" onChange={(v) => set('emissive', v, true)} />
          <div class="fx-row"><Slider label="Radius" value={Math.round(cur.lightRadius)} min={0} max={600} step={10} format={(v) => (v ? `${v}px` : 'off')} onLive={(v) => set('lightRadius', v, false)} onCommit={(v) => set('lightRadius', v, true)} />{dot('lightRadius')}</div>
          {cur.lightRadius > 0 && <ColorField label="Colour" value={cur.lightColor} onLive={(v) => set('lightColor', v, false)} onCommit={(v) => set('lightColor', v, true)} />}
          {cur.lightRadius > 0 && slider({ k: 'lightIntensity', label: 'Strength', min: 0, max: 1.5, step: 0.05, pct: true })}
        </>
      ))}
      {stop('anim', 'Animation', SECTIONS[2].specs.map(slider))}
    </div>
  );
}

/** Looping preview: the same renderer the map and the exports use. */
function Preview({ data, assets }: { data: FxData; assets: AssetLibrary }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    let raf = 0;
    const W = cv.width, H = cv.height;
    const frame = (t: number) => {
      const d = dataRef.current;
      const el = { id: 'preview', type: 'emitter', x: 0, y: 0, seed: 1234, assetId: d.assetId ?? '', ...d } as unknown as EmitterEl;
      const ext = Math.max(20, fxExtent(el)), k = Math.min(1.6, 70 / ext);
      const prev = getFxScale(); setFxScale(1);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#14141b'; ctx.fillRect(0, 0, W, H);
      const rad = ((d.angle ?? -90) * Math.PI) / 180, trav = Math.min(d.length ?? 0, 400) * k * 0.5;
      ctx.save(); ctx.translate(W / 2 - Math.cos(rad) * trav, H / 2 - Math.sin(rad) * trav); ctx.scale(k, k);
      try { drawEmitter(ctx, el, assets, (t / 3500) % 1, 'all'); } catch { /* sprite missing */ }
      ctx.restore(); setFxScale(prev);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [assets]);
  return <canvas ref={ref} class="fx-preview" width={240} height={130} aria-label="Effect preview" />;
}
