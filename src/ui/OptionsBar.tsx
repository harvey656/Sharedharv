import type { BrushTip } from '../core/types';
import { LABEL_FONTS } from '../core/labels';
import { PORTAL_KINDS, PORTAL_STYLES, portalStyleFor } from '../core/portals';
import { useEditor, useTopics } from './hooks';
import { Check, ColorField, IconButton, Select, Slider } from './controls';
import { Spline, Waypoints, Minus, FlipHorizontal2, Magnet, Redo2, Undo2, Grid3x3, Lightbulb, ChevronsUp, ChevronsDown } from './icons';

const TIPS: { value: BrushTip; label: string }[] = [
  { value: 'soft', label: 'Soft Airbrush' }, { value: 'hard', label: 'Hard Round' }, { value: 'splatter', label: 'Organic Splatter' },
  { value: 'stipple', label: 'Rough Stipple' }, { value: 'chalk', label: 'Square Chalk' },
];

const HINTS: Record<string, string> = {
  select: 'Click to select · Shift-click for multiple · drag empty space to box-select · drag handles to resize/rotate · double-click a polygon edge to add a corner',
  box: 'Drag to paint a room floor (Shift = square)',
  polygon: 'Click corners · double-click, Enter, or click the first corner to finish · Backspace removes the last corner',
  terrain: 'Paint with the active tile texture — pick a Floor in the library',
  wall: 'Drag to draw a wall (Shift = 45° angles)',
  wallbox: 'Drag to draw a walled enclosure',
  stamp: 'Click to place the selected object · [ and ] rotate',
  light: 'Click to place a light · select it to drag its radius handle',
  eraser: 'Click or drag over elements to delete them',
  pan: 'Drag to pan the view',
};

export function OptionsBar() {
  const ed = useEditor();
  useTopics(ed, 'tool', 'view', 'history', 'selection');
  const o = ed.options, t = ed.tool;
  const set = ed.setOption.bind(ed);

  const wallish = t === 'box' || t === 'polygon' || t === 'ellipse';
  return (
    <div class="optionsbar" role="toolbar" aria-label="Tool options">
      <div class="opt-group">
        <IconButton title="Undo (Ctrl+Z)" onClick={() => ed.undo()} disabled={!ed.history.canUndo}><Undo2 size={15} /></IconButton>
        <IconButton title="Redo (Ctrl+Shift+Z)" onClick={() => ed.redo()} disabled={!ed.history.canRedo}><Redo2 size={15} /></IconButton>
      </div>
      <div class="opt-sep" />

      {t === 'terrain' && (
        <div class="opt-group">
          <Select label="Tip" value={o.brushTip} options={TIPS} onChange={(v) => set('brushTip', v)} width={130} />
          <Slider label="Size" value={o.brushSize} min={20} max={500} step={5} format={(v) => `${v}px`} onCommit={(v) => set('brushSize', v)} onLive={(v) => set('brushSize', v)} width={190} />
          <Slider label="Softness" value={Math.round(o.brushSoftness * 100)} min={0} max={100} format={(v) => `${v}%`} onCommit={(v) => set('brushSoftness', v / 100)} onLive={(v) => set('brushSoftness', v / 100)} width={170} />
        </div>
      )}
      {wallish && (
        <div class="opt-group">
          <Check checked={o.autoWall} onChange={(v) => set('autoWall', v)} label="Auto-wall floor" title="Add a wall around the floor you draw" />
          {o.autoWall && <Slider label="Wall" value={o.wallThickness} min={4} max={40} format={(v) => `${v}px`} onCommit={(v) => set('wallThickness', v)} onLive={(v) => set('wallThickness', v)} width={150} />}
        </div>
      )}
      {t === 'wall' && (
        <div class="opt-group">
          <IconButton title="Line" active={o.wallMode === 'line'} onClick={() => set('wallMode', 'line')}><Minus size={15} /></IconButton>
          <IconButton title="Chain (click points · Enter or double-click to finish · click first point to close)" active={o.wallMode === 'chain'} onClick={() => set('wallMode', 'chain')}><Waypoints size={15} /></IconButton>
          <IconButton title="Curve" active={o.wallMode === 'curve'} onClick={() => set('wallMode', 'curve')}><Spline size={15} /></IconButton>
        </div>
      )}
      {t === 'label' && (
        <div class="opt-group">
          <Slider label="Size" value={o.labelSize} min={10} max={120} step={2} format={(v) => `${v}px`} onCommit={(v) => set('labelSize', v)} onLive={(v) => set('labelSize', v)} width={150} />
          <ColorField value={o.labelColor} onLive={(v) => set('labelColor', v)} onCommit={(v) => set('labelColor', v)} />
          <Select label="Font" value={o.labelFont} options={LABEL_FONTS} onChange={(v) => set('labelFont', v)} width={120} />
        </div>
      )}
      {t === 'fx' && (
        <div class="opt-group">
          <Slider label="Scale" value={o.fxScale} min={0.25} max={3} step={0.25} format={(v) => `${v}×`} onCommit={(v) => set('fxScale', v)} onLive={(v) => set('fxScale', v)} width={140} />
          <Slider label="Density" value={o.fxDensity} min={0.25} max={3} step={0.25} format={(v) => `${v}×`} onCommit={(v) => set('fxDensity', v)} onLive={(v) => set('fxDensity', v)} width={140} />
        </div>
      )}
      {t === 'stairs' && (
        <div class="opt-group">
          <Select label="Direction" value={o.stairsDir} options={[{ value: 'up', label: 'Up' }, { value: 'down', label: 'Down' }]} onChange={(v) => set('stairsDir', v as 'up' | 'down')} width={90} />
          <Select label="Style" value={o.stairsStyle} options={[{ value: 'stone', label: 'Stone' }, { value: 'wood', label: 'Wood' }, { value: 'spiral', label: 'Spiral' }]} onChange={(v) => set('stairsStyle', v as typeof o.stairsStyle)} width={100} />
          {o.stairsAsset && ed.assets.get(o.stairsAsset) && <button class="btn-mini" title="Use the drawn stairs" onClick={() => set('stairsAsset', '')}>{ed.assets.get(o.stairsAsset)!.name} ✕</button>}
          <Slider label="Width" value={o.stairsWidth} min={1} max={6} step={0.5} format={(v) => `${v} sq`} onCommit={(v) => set('stairsWidth', v)} onLive={(v) => set('stairsWidth', v)} width={150} />
        </div>
      )}
      {t === 'portal' && (
        <div class="opt-group">
          <Select label="Type" value={o.portalKind} options={PORTAL_KINDS} onChange={(v) => { set('portalKind', v); set('portalStyle', portalStyleFor(v, o.portalStyle)); }} width={130} />
          {PORTAL_STYLES[o.portalKind] && <Select label="Style" value={portalStyleFor(o.portalKind, o.portalStyle)} options={PORTAL_STYLES[o.portalKind]!} onChange={(v) => set('portalStyle', v)} width={110} />}
          <Slider label="Width" value={o.portalWidth} min={0.5} max={4} step={0.5} format={(v) => `${v} sq`} onCommit={(v) => set('portalWidth', v)} onLive={(v) => set('portalWidth', v)} width={150} />
          {o.portalAsset && ed.assets.get(o.portalAsset) && <button class="btn-mini" title="Use the drawn door" onClick={() => set('portalAsset', '')}>{ed.assets.get(o.portalAsset)!.name} ✕</button>}
          <Check checked={o.portalOpen} onChange={(v) => set('portalOpen', v)} label="Open" />
          <IconButton title="Flip swing (F)" active={o.portalFlip} onClick={() => set('portalFlip', !o.portalFlip)}><FlipHorizontal2 size={15} /></IconButton>
        </div>
      )}
      {(t === 'wall' || t === 'wallbox') && (
        <div class="opt-group">
          <Slider label="Thickness" value={o.wallThickness} min={4} max={40} format={(v) => `${v}px`} onCommit={(v) => set('wallThickness', v)} onLive={(v) => set('wallThickness', v)} width={170} />
        </div>
      )}
      {(wallish && o.autoWall || t === 'wall' || t === 'wallbox' || t === 'stamp' || t === 'light') && (
        <div class="opt-group">
          <Slider label="Z-Height" value={o.defaultHeight} min={0} max={30} step={0.5} format={(v) => `${v} ft`} onCommit={(v) => set('defaultHeight', v)} onLive={(v) => set('defaultHeight', v)} width={170} />
        </div>
      )}
      {(t === 'wall' || t === 'wallbox' || t === 'stamp' || (wallish && o.autoWall)) && (
        <Check checked={o.castShadow} onChange={(v) => set('castShadow', v)} label="Cast shadows" title="Contact shadow and light/sun occlusion" />
      )}
      {t === 'stamp' && (
        <div class="opt-group">
          <Slider label="Rotation" value={o.stampRotation} min={0} max={345} step={15} format={(v) => `${v}°`} onCommit={(v) => set('stampRotation', v)} onLive={(v) => set('stampRotation', v)} width={170} />
        </div>
      )}
      {t === 'select' && (
        <div class="opt-group">
          <IconButton title="Bring to front (Ctrl+Shift+])" onClick={() => ed.reorderSelected('front')} disabled={!ed.selection.length}><ChevronsUp size={15} /></IconButton>
          <IconButton title="Send to back (Ctrl+Shift+[)" onClick={() => ed.reorderSelected('back')} disabled={!ed.selection.length}><ChevronsDown size={15} /></IconButton>
        </div>
      )}

      <div class="grow" title={HINTS[t]} />

      <div class="opt-group">
        <IconButton title="Snap to half-grid (hold Ctrl to bypass)" active={ed.view.snap} onClick={() => { ed.view.snap = !ed.view.snap; ed.emit('view'); }}><Magnet size={15} /></IconButton>
        <IconButton title="Toggle grid (G)" active={ed.view.showGrid} onClick={() => { ed.view.showGrid = !ed.view.showGrid; ed.emit('view'); }}><Grid3x3 size={15} /></IconButton>
        <IconButton title="Toggle dynamic lighting (Shift+L)" active={ed.view.showLighting} onClick={() => { ed.view.showLighting = !ed.view.showLighting; ed.emit('view'); }}><Lightbulb size={15} /></IconButton>
      </div>
    </div>
  );
}

/** Second strip: global lighting environment. */
export function LightingBar() {
  const ed = useEditor();
  useTopics(ed, 'doc', 'view');
  const d = ed.doc, sun = d.sunlight;
  const live = () => ed.touch();
  return (
    <div class="optionsbar lighting" role="toolbar" aria-label="Lighting">
      <Check checked={ed.view.showLighting} onChange={(v) => { ed.view.showLighting = v; ed.emit('view'); }} label="2D Shadows" />
      <ColorField label="Ambient" value={d.ambientColor} onLive={(v) => { d.ambientColor = v; live(); }} onCommit={(v) => { d.ambientColor = v; ed.commit(); }} />
      <Slider label="Darkness" value={Math.round(d.ambientDarkness * 100)} min={0} max={95} format={(v) => `${v}%`}
        onLive={(v) => { d.ambientDarkness = v / 100; live(); }} onCommit={(v) => { d.ambientDarkness = v / 100; ed.commit(); }} width={180} />
      <Select label="Mode" value={d.lighting.mode} options={[{ value: 'fast', label: 'Fast' }, { value: 'raytraced', label: 'Ray traced' }]}
        onChange={(v) => { d.lighting.mode = v as typeof d.lighting.mode; ed.commit(); }} width={120} />
      {d.lighting.mode === 'raytraced' && (
        <>
          <Select label="Quality" value={d.lighting.quality} options={[{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }, { value: 'ultra', label: 'Ultra' }]}
            onChange={(v) => { d.lighting.quality = v as typeof d.lighting.quality; ed.commit(); }} width={100} />
          <Slider label="Bounce" value={Math.round(d.lighting.bounce * 100)} min={0} max={100} format={(v) => `${v}%`}
            onLive={(v) => { d.lighting.bounce = v / 100; live(); }} onCommit={(v) => { d.lighting.bounce = v / 100; ed.commit(); }} width={120} />
        </>
      )}
      <Slider label="Glow" value={Math.round(d.lighting.glow * 100)} min={0} max={100} format={(v) => `${v}%`}
        onLive={(v) => { d.lighting.glow = v / 100; live(); }} onCommit={(v) => { d.lighting.glow = v / 100; ed.commit(); }} width={120} />
      <div class="opt-sep" />
      <Check checked={sun.enabled} onChange={(v) => { sun.enabled = v; ed.commit(); }} label="Sun" title="Outdoor directional sunlight and shadows" />
      {sun.enabled && (
        <>
          <ColorField value={sun.color} onLive={(v) => { sun.color = v; live(); }} onCommit={(v) => { sun.color = v; ed.commit(); }} />
          <Slider label="Azimuth" value={sun.angle} min={0} max={359} format={(v) => `${v}°`} onLive={(v) => { sun.angle = v; live(); }} onCommit={(v) => { sun.angle = v; ed.commit(); }} width={170} />
          <Slider label="Length" value={sun.shadowLength} min={10} max={300} format={(v) => `${v}px`} onLive={(v) => { sun.shadowLength = v; live(); }} onCommit={(v) => { sun.shadowLength = v; ed.commit(); }} width={170} />
          <Slider label="Strength" value={Math.round(sun.intensity * 100)} min={0} max={100} format={(v) => `${v}%`} onLive={(v) => { sun.intensity = v / 100; live(); }} onCommit={(v) => { sun.intensity = v / 100; ed.commit(); }} width={150} />
        </>
      )}
    </div>
  );
}
