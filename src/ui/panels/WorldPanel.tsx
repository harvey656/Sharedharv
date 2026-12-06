import { useEditor, useTopics } from '../hooks';
import { Check, ColorField, Select, Slider } from '../controls';
import { TIME_PRESETS, LOOKS, WEATHER, applyLook, applyTimeOfDay, defaultWorld, timeLabel } from '../../core/world';
import type { World } from '../../core/types';

export function WorldPanel() {
  const ed = useEditor();
  useTopics(ed, 'doc', 'view');
  const d = ed.doc, sun = d.sunlight;
  const w: World = (d.world ??= defaultWorld());
  const live = () => ed.touch();
  const num = <K extends keyof World>(k: K, label: string, min: number, max: number, fmt: (v: number) => string = (v) => `${v}`) => (
    <Slider label={label} value={w[k] as number} min={min} max={max} format={fmt}
      onLive={(v) => { (w[k] as number) = v; live(); }} onCommit={(v) => { (w[k] as number) = v; ed.commit(); }} />
  );
  const lightNum = (label: string, get: () => number, put: (v: number) => void, min: number, max: number, fmt: (v: number) => string) => (
    <Slider label={label} value={get()} min={min} max={max} format={fmt} onLive={(v) => { put(v); live(); }} onCommit={(v) => { put(v); ed.commit(); }} />
  );
  return (
    <div class="world-panel">
      <section>
        <h4>Time of day <span class="dim">{timeLabel(w.time)}</span></h4>
        <Slider label="Hour" value={w.time} min={0} max={24} step={0.25} format={timeLabel}
          onLive={(v) => { applyTimeOfDay(d, v); live(); }} onCommit={(v) => { applyTimeOfDay(d, v); ed.commit(); }} />
        <div class="chips">
          {TIME_PRESETS.map((p) => <button class="btn-mini" onClick={() => { applyTimeOfDay(d, p.t); ed.commit(); }}>{p.label}</button>)}
        </div>
      </section>

      <section>
        <h4>Lighting</h4>
        <Check checked={ed.view.showLighting} onChange={(v) => { ed.view.showLighting = v; ed.emit('view'); }} label="2D shadows" />
        <ColorField label="Ambient" value={d.ambientColor} onLive={(v) => { d.ambientColor = v; live(); }} onCommit={(v) => { d.ambientColor = v; ed.commit(); }} />
        {lightNum('Darkness', () => Math.round(d.ambientDarkness * 100), (v) => { d.ambientDarkness = v / 100; }, 0, 95, (v) => `${v}%`)}
        <Select label="Mode" value={d.lighting.mode} options={[{ value: 'fast', label: 'Fast' }, { value: 'raytraced', label: 'Ray traced' }]}
          onChange={(v) => { d.lighting.mode = v as typeof d.lighting.mode; ed.commit(); }} />
        {d.lighting.mode === 'raytraced' && (<>
          <Select label="Quality" value={d.lighting.quality} options={[{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }, { value: 'ultra', label: 'Ultra' }]}
            onChange={(v) => { d.lighting.quality = v as typeof d.lighting.quality; ed.commit(); }} />
          {lightNum('Bounce', () => Math.round(d.lighting.bounce * 100), (v) => { d.lighting.bounce = v / 100; }, 0, 100, (v) => `${v}%`)}
        </>)}
        {lightNum('Glow', () => Math.round(d.lighting.glow * 100), (v) => { d.lighting.glow = v / 100; }, 0, 100, (v) => `${v}%`)}
        <Check checked={sun.enabled} onChange={(v) => { sun.enabled = v; ed.commit(); }} label="Sun" title="Outdoor directional sunlight and shadows" />
        {sun.enabled && (<>
          <ColorField label="Sun colour" value={sun.color} onLive={(v) => { sun.color = v; live(); }} onCommit={(v) => { sun.color = v; ed.commit(); }} />
          {lightNum('Azimuth', () => sun.angle, (v) => { sun.angle = v; }, 0, 359, (v) => `${v}°`)}
          {lightNum('Length', () => sun.shadowLength, (v) => { sun.shadowLength = v; }, 10, 300, (v) => `${v}px`)}
          {lightNum('Strength', () => Math.round(sun.intensity * 100), (v) => { sun.intensity = v / 100; }, 0, 100, (v) => `${v}%`)}
        </>)}
      </section>

      <section>
        <h4>Colour grade</h4>
        <div class="chips">
          {LOOKS.map((l) => <button class="btn-mini" onClick={() => { applyLook(w, l.id); ed.commit(); }}>{l.label}</button>)}
        </div>
        {num('brightness', 'Brightness', 20, 200, (v) => `${v}%`)}
        {num('contrast', 'Contrast', 20, 200, (v) => `${v}%`)}
        {num('saturation', 'Saturation', 0, 250, (v) => `${v}%`)}
        {num('hue', 'Hue', -180, 180, (v) => `${v}°`)}
        {num('temperature', 'Warmth', -100, 100)}
        {num('tint', 'Tint', -100, 100)}
        {num('sepia', 'Sepia', 0, 100, (v) => `${v}%`)}
        {num('gray', 'Greyscale', 0, 100, (v) => `${v}%`)}
        {num('vignette', 'Vignette', 0, 100, (v) => `${v}%`)}
        {num('grain', 'Grain', 0, 100, (v) => `${v}%`)}
      </section>

      <section>
        <h4>Weather</h4>
        <div class="chips">
          {WEATHER.map((p) => <button class="btn-mini" onClick={() => { Object.assign(w, p.set); ed.commit(); }}>{p.label}</button>)}
        </div>
        {num('haze', 'Haze', 0, 100, (v) => `${v}%`)}
        {w.haze > 0 && <ColorField label="Haze colour" value={w.hazeColor} onLive={(v) => { w.hazeColor = v; live(); }} onCommit={(v) => { w.hazeColor = v; ed.commit(); }} />}
        {num('rain', 'Rain', 0, 100, (v) => `${v}%`)}
        {num('snow', 'Snow', 0, 100, (v) => `${v}%`)}
      </section>
    </div>
  );
}
