import { useEffect, useState } from 'preact/hooks';
import type { AssetCategory, MapElement, ShadowShape, StairsStyle } from '../../core/types';
import { levelCount, levelName } from '../../core/levels';
import { addStairsCounterpart, findLinked, stairsTarget } from '../../core/stairs';
import { useEditor, useTopics } from '../hooks';
import { Check, ColorField, NumField, Select, Slider } from '../controls';
import { findElement, typeLabel } from '../../core/elements';
import { LABEL_FONTS } from '../../core/labels';
import { MaterialGroup } from './MaterialGroup';
import { hasMaterial } from '../../core/material';
import { PORTAL_DEFAULTS, PORTAL_KINDS, PORTAL_STYLES, STYLE_COLOR, portalStyleFor } from '../../core/portals';

const SHAPES: { value: ShadowShape; label: string }[] = [
  { value: 'auto', label: 'Auto (from asset)' }, { value: 'rect', label: 'Rotated Box' }, { value: 'circle', label: 'Circular / Pillar' }, { value: 'custom', label: 'Polygon / Alpha' },
];

function pos(el: MapElement) {
  switch (el.type) {
    case 'wall': return { x: el.x1, y: el.y1 };
    case 'polygon': case 'terrain': case 'wallpath': return { x: el.points[0].x, y: el.points[0].y };
    default: return { x: el.x, y: el.y };
  }
}
function setPos(el: MapElement, nx: number | null, ny: number | null) {
  const p = pos(el);
  const dx = nx === null ? 0 : nx - p.x, dy = ny === null ? 0 : ny - p.y;
  switch (el.type) {
    case 'wall': el.x1 += dx; el.x2 += dx; el.y1 += dy; el.y2 += dy; break;
    case 'polygon': case 'terrain': case 'wallpath': for (const pt of el.points) { pt.x += dx; pt.y += dy; } break;
    default: el.x += dx; el.y += dy;
  }
}

export function InspectorPanel() {
  const ed = useEditor();
  useTopics(ed, 'selection', 'doc', 'assets');
  const els = ed.selectedElements();
  const el = ed.primary;
  const many = els.length > 1;

  // `live` edits stream while dragging; `commit` ends the gesture with one undo step.
  const edit = (fn: (e: MapElement) => void, commit = true) => {
    ed.mutateSelected(fn);
    if (commit) ed.commit();
  };
  const layerOf = el ? findElement(ed.doc, el.id)?.layer : undefined;
  const asset = el && 'assetId' in el && el.assetId ? ed.assets.get(el.assetId) : null;

  return (
    <section class="panel inspector" aria-label="Properties inspector">
      <div class="panel-header">
        <span>Properties</span>
        <span class={`badge ${el ? 'on' : ''}`}>{many ? `${els.length} items` : el ? el.type.toUpperCase() : 'No selection'}</span>
      </div>
      {!el ? (
        null
      ) : (
        <div class="form scroll">
          <div class="form-title">
            <b>{many ? 'Multiple elements' : typeLabel(el)}</b>
            {!many && <span class="dim">{asset?.name ?? ('color' in el ? el.color : '')}</span>}
          </div>

          {!many && <AssetSlot el={el} />}
          {!many && (
            <div class="row">
              <NumField label="X" value={pos(el).x} onCommit={(v) => edit((e) => setPos(e, v, null))} width={70} />
              <NumField label="Y" value={pos(el).y} onCommit={(v) => edit((e) => setPos(e, null, v))} width={70} />
            </div>
          )}
          {!many && (el.type === 'box' || el.type === 'wallbox' || el.type === 'stamp') && (
            <div class="row">
              <NumField label="W" value={el.w} min={10} onCommit={(v) => edit((e) => { if ('w' in e) e.w = v; })} width={70} />
              <NumField label="H" value={el.h} min={10} onCommit={(v) => edit((e) => { if ('h' in e) e.h = v; })} width={70} />
            </div>
          )}
          {!many && el.type === 'stamp' && (
            <Slider label="Rotation" value={Math.round(el.rotation || 0)} min={0} max={359} format={(v) => `${v}°`}
              onLive={(v) => edit((e) => { if (e.type === 'stamp') e.rotation = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'stamp') e.rotation = v; })} />
          )}
          {!many && (el.type === 'wall' || el.type === 'wallbox' || el.type === 'wallpath') && (
            <Slider label="Thickness" value={el.thickness} min={4} max={60} format={(v) => `${v}px`}
              onLive={(v) => edit((e) => { if (e.type === 'wall' || e.type === 'wallbox' || e.type === 'wallpath') e.thickness = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'wall' || e.type === 'wallbox' || e.type === 'wallpath') e.thickness = v; })} />
          )}
          {!many && el.type === 'wallpath' && (
            <div class="row">
              <Check checked={el.smooth} onChange={(v) => edit((e) => { if (e.type === 'wallpath') e.smooth = v; })} label="Curved" />
              <Check checked={el.closed} onChange={(v) => edit((e) => { if (e.type === 'wallpath') e.closed = v && e.points.length >= 3; })} label="Closed" />
            </div>
          )}
          {!many && el.type === 'label' && (
            <>
              <textarea class="ps-input label-text" rows={2} value={el.text} aria-label="Text" id="label-text"
                onInput={(e) => edit((x) => { if (x.type === 'label') x.text = (e.target as HTMLTextAreaElement).value; }, false)}
                onBlur={() => ed.commit()} />
              <Slider label="Size" value={el.size} min={8} max={200} format={(v) => `${v}px`}
                onLive={(v) => edit((e) => { if (e.type === 'label') e.size = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'label') e.size = v; })} />
              <Slider label="Rotation" value={Math.round(el.rotation || 0)} min={0} max={359} format={(v) => `${v}°`}
                onLive={(v) => edit((e) => { if (e.type === 'label') e.rotation = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'label') e.rotation = v; })} />
              <Select label="Font" value={el.font} width={150} options={LABEL_FONTS} onChange={(v) => edit((e) => { if (e.type === 'label') e.font = v; })} />
              <div class="row">
                <ColorField label="Color" value={el.color} onLive={(v) => edit((e) => { if (e.type === 'label') e.color = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'label') e.color = v; })} />
                <Check checked={el.bold} onChange={(v) => edit((e) => { if (e.type === 'label') e.bold = v; })} label="Bold" />
              </div>
              <div class="row">
                <Check checked={!!el.outline} onChange={(v) => edit((e) => { if (e.type === 'label') e.outline = v ? '#000000' : ''; })} label="Outline" />
                {el.outline && <ColorField value={el.outline} onLive={(v) => edit((e) => { if (e.type === 'label') e.outline = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'label') e.outline = v; })} />}
              </div>
              <Check checked={el.aboveLight} onChange={(v) => edit((e) => { if (e.type === 'label') e.aboveLight = v; })} label="Above lighting" />
              <Check checked={el.gmOnly} onChange={(v) => edit((e) => { if (e.type === 'label') e.gmOnly = v; })} label="GM only (not exported)" />
            </>
          )}
          {!many && el.type === 'emitter' && (
            <>
              <div class="row">
                <NumField label="Count" value={el.count} min={0} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.count = Math.round(v); })} width={70} />
                <NumField label="Area" value={Math.round(el.radius)} min={0} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.radius = v; })} width={70} />
              </div>
              <div class="row">
                <NumField label="Length" value={Math.round(el.length)} min={0} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.length = v; })} width={70} />
                <NumField label="Angle" value={Math.round(el.angle)} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.angle = v; })} width={70} suffix="°" />
              </div>
              <div class="row">
                <NumField label="Size" value={Math.round(el.size0)} min={1} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.size0 = v; })} width={70} />
                <NumField label="End" value={Math.round(el.size1)} min={1} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.size1 = v; })} width={70} />
              </div>
              <Slider label="Opacity" value={Math.round(el.alpha * 100)} min={0} max={100} format={(v) => `${v}%`}
                onLive={(v) => edit((e) => { if (e.type === 'emitter') e.alpha = v / 100; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.alpha = v / 100; })} />
              <Slider label="Fade" value={Math.round(el.fade * 50)} min={0} max={200} format={(v) => `${v}%`}
                onLive={(v) => edit((e) => { if (e.type === 'emitter') e.fade = v / 50; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.fade = v / 50; })} />
              <Slider label="Scatter" value={Math.round(el.turbulence * 100)} min={0} max={100} format={(v) => `${v}%`}
                onLive={(v) => edit((e) => { if (e.type === 'emitter') e.turbulence = v / 100; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.turbulence = v / 100; })} />
              <div class="row">
                <Check checked={el.tint} onChange={(v) => edit((e) => { if (e.type === 'emitter') e.tint = v; })} label="Tint" />
                {el.tint && <ColorField value={el.colorA} onLive={(v) => edit((e) => { if (e.type === 'emitter') e.colorA = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.colorA = v; })} />}
                {el.tint && <ColorField value={el.colorB} onLive={(v) => edit((e) => { if (e.type === 'emitter') e.colorB = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.colorB = v; })} />}
              </div>
              <div class="row">
                <Check checked={el.emissive} onChange={(v) => edit((e) => { if (e.type === 'emitter') e.emissive = v; })} label="Glow (above lighting)" />
                <Check checked={el.blend === 'screen'} onChange={(v) => edit((e) => { if (e.type === 'emitter') e.blend = v ? 'screen' : 'normal'; })} label="Additive" />
              </div>
              <Check checked={el.orient} onChange={(v) => edit((e) => { if (e.type === 'emitter') e.orient = v; })} label="Point along drift" />
              <Slider label="Light" value={Math.round(el.lightRadius)} min={0} max={600} step={10} format={(v) => (v ? `${v}px` : 'off')}
                onLive={(v) => edit((e) => { if (e.type === 'emitter') e.lightRadius = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.lightRadius = v; })} />
              {el.lightRadius > 0 && <ColorField label="Light colour" value={el.lightColor} onLive={(v) => edit((e) => { if (e.type === 'emitter') e.lightColor = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'emitter') e.lightColor = v; })} />}
              <SavePreset onSave={(name) => void ed.assets.savePreset(el, name).then((a) => { if (a) { ed.selectedAsset.fx = a.id; ed.dirty = true; ed.emit('assets', 'meta'); ed.toast(`Saved “${a.name}” to FX`); } })} />
              <button class="btn-mini" onClick={() => edit((e) => { if (e.type === 'emitter') e.seed = Math.floor(Math.random() * 1e9); })}>Reroll pattern</button>
            </>
          )}
          {!many && el.type === 'stairs' && (
            <>
              {el.assetId && <div class="row"><span class="dim">{ed.assets.get(el.assetId)?.name ?? 'Missing art'}</span><button class="btn-mini" onClick={() => edit((e) => { if (e.type === 'stairs') e.assetId = undefined; })}>Use drawn</button></div>}
              <Select label="Direction" value={el.dir} width={150} options={[{ value: 'up', label: 'Up' }, { value: 'down', label: 'Down (below floor)' }]}
                onChange={(v) => edit((e) => { if (e.type === 'stairs') e.dir = v as 'up' | 'down'; })} />
              <Select label="Style" value={el.style} width={150} options={[{ value: 'stone', label: 'Stone' }, { value: 'wood', label: 'Wood' }, { value: 'spiral', label: 'Spiral' }]}
                onChange={(v) => edit((e) => { if (e.type === 'stairs') e.style = v as StairsStyle; })} />
              <div class="row">
                <NumField label="W" value={Math.round(el.w)} min={20} onCommit={(v) => edit((e) => { if (e.type === 'stairs') e.w = v; })} width={70} />
                <NumField label="L" value={Math.round(el.h)} min={20} onCommit={(v) => edit((e) => { if (e.type === 'stairs') { e.h = v; e.steps = Math.max(3, Math.round(v / 20)); } })} width={70} />
              </div>
              <div class="row">
                <NumField label="Steps" value={el.steps} min={2} onCommit={(v) => edit((e) => { if (e.type === 'stairs') e.steps = Math.round(v); })} width={70} />
                <NumField label="Rot" value={Math.round(el.rotation)} onCommit={(v) => edit((e) => { if (e.type === 'stairs') e.rotation = v; })} width={70} suffix="°" />
              </div>
              {levelCount(ed.doc) > 1 && (() => {
                const linked = findLinked(ed.doc, el), t = stairsTarget(ed.doc, el);
                if (linked) return <button class="btn-mini" onClick={() => { ed.switchLevel(linked.level); ed.select([linked.el.id]); }}>Go to {levelName(ed.doc, linked.level)}</button>;
                if (t === null) return null;
                return <button class="btn-mini" onClick={() => { if (addStairsCounterpart(ed.doc, el)) { ed.commit(); } }}>Add partner on {levelName(ed.doc, t)}</button>;
              })()}
            </>
          )}
          {!many && el.type === 'portal' && (
            <>
              {el.assetId && <div class="row"><span class="dim">{ed.assets.get(el.assetId)?.name ?? 'Missing art'}</span><button class="btn-mini" onClick={() => edit((e) => { if (e.type === 'portal') e.assetId = undefined; })}>Use drawn</button></div>}
              <Select label="Type" value={el.kind} width={150} options={PORTAL_KINDS}
                onChange={(v) => edit((e) => { if (e.type === 'portal') { const d = PORTAL_DEFAULTS[v]; e.kind = v; e.style = portalStyleFor(v, e.style); e.cutsWall = d.cutsWall; e.blocksLight = d.blocksLight; e.color = STYLE_COLOR[e.style]; } })} />
              {PORTAL_STYLES[el.kind] && <Select label="Style" value={el.style} width={150} options={PORTAL_STYLES[el.kind]!} onChange={(v) => edit((e) => { if (e.type === 'portal') { e.style = v; e.color = STYLE_COLOR[v]; } })} />}
              <div class="row">
                <NumField label="W" value={Math.round(el.w)} min={10} onCommit={(v) => edit((e) => { if (e.type === 'portal') e.w = v; })} width={70} />
                <NumField label="Rot" value={Math.round(el.rotation)} onCommit={(v) => edit((e) => { if (e.type === 'portal') e.rotation = v; })} width={70} suffix="°" />
              </div>
              <div class="row">
                <Check checked={el.open} onChange={(v) => edit((e) => { if (e.type === 'portal') e.open = v; })} label="Open" />
                <Check checked={el.flip} onChange={(v) => edit((e) => { if (e.type === 'portal') e.flip = v; })} label="Flip" />
              </div>
              <Check checked={el.cutsWall} onChange={(v) => edit((e) => { if (e.type === 'portal') e.cutsWall = v; })} label="Cuts wall" />
              <Check checked={el.blocksLight} onChange={(v) => edit((e) => { e.blocksLight = v; })} label="Blocks light when closed" />
              <ColorField label="Color" value={el.color} onLive={(v) => edit((e) => { if (e.type === 'portal') e.color = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'portal') e.color = v; })} />
            </>
          )}
          {(el.type === 'box' || el.type === 'polygon') && !many && (
            <>
              <Check checked={el.autoWall} onChange={(v) => edit((e) => { if (e.type === 'box' || e.type === 'polygon') { e.autoWall = v; if (v && e.height <= 0) e.height = 10; } })} label="Auto-wall around floor" />
              {el.autoWall && (
                <Slider label="Wall" value={el.wallThickness} min={4} max={60} format={(v) => `${v}px`}
                  onLive={(v) => edit((e) => { if (e.type === 'box' || e.type === 'polygon') e.wallThickness = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'box' || e.type === 'polygon') e.wallThickness = v; })} />
              )}
            </>
          )}
          {el.type === 'terrain' && !many && (
            <>
              <Slider label="Brush" value={el.brushSize} min={20} max={500} step={5} format={(v) => `${v}px`}
                onLive={(v) => edit((e) => { if (e.type === 'terrain') e.brushSize = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'terrain') e.brushSize = v; })} />
              <Slider label="Softness" value={Math.round(el.softness * 100)} min={0} max={100} format={(v) => `${v}%`}
                onLive={(v) => edit((e) => { if (e.type === 'terrain') e.softness = v / 100; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'terrain') e.softness = v / 100; })} />
            </>
          )}

          <Slider label="Opacity" value={Math.round(el.opacity)} min={0} max={100} format={(v) => `${v}%`}
            onLive={(v) => edit((e) => { e.opacity = v; }, false)} onCommit={(v) => edit((e) => { e.opacity = v; })} />
          {el.type !== 'label' && <Slider label="Elevation" value={el.height} min={0} max={30} step={0.5} format={(v) => `${v} ft`}
            onLive={(v) => edit((e) => { e.height = v; }, false)} onCommit={(v) => edit((e) => { e.height = v; })} />}

          {!many && hasMaterial(el) && <MaterialGroup el={el} edit={edit} />}

          {el.type === 'light' && !many && (
            <div class="group">
              <div class="group-title">Light</div>
              <ColorField label="Color" value={el.color} onLive={(v) => edit((e) => { if (e.type === 'light') e.color = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'light') e.color = v; })} />
              <Slider label="Radius" value={el.radius} min={40} max={1200} step={5} format={(v) => `${v}px`}
                onLive={(v) => edit((e) => { if (e.type === 'light') e.radius = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'light') e.radius = v; })} />
              <Slider label="Intensity" value={Math.round((el.intensity ?? 1) * 100)} min={0} max={200} format={(v) => `${v}%`}
                onLive={(v) => edit((e) => { if (e.type === 'light') e.intensity = v / 100; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'light') e.intensity = v / 100; })} />
              <Slider label="Source size" value={el.size ?? 10} min={0} max={60} format={(v) => `${v}px`}
                onLive={(v) => edit((e) => { if (e.type === 'light') e.size = v; }, false)} onCommit={(v) => edit((e) => { if (e.type === 'light') e.size = v; })} />
            </div>
          )}

          {el.type !== 'light' && el.type !== 'portal' && el.type !== 'stairs' && el.type !== 'emitter' && el.type !== 'label' && (
            <div class="group">
              <div class="group-title">Shadows &amp; Occlusion</div>
              <Check checked={el.dropShadow} onChange={(v) => edit((e) => { e.dropShadow = v; })} label="Contact shadow" />
              <Check checked={el.blocksLight} onChange={(v) => edit((e) => { e.blocksLight = v; })} label="Casts light & sun shadows" />
              <Slider label="Shadow blur" value={el.shadowBlur} min={0} max={60} format={(v) => `${v}px`}
                onLive={(v) => edit((e) => { e.shadowBlur = v; }, false)} onCommit={(v) => edit((e) => { e.shadowBlur = v; })} />
              {!many && el.type === 'stamp' && (
                <Select label="Shape" value={el.shadowShape} options={SHAPES} onChange={(v) => edit((e) => { if (e.type === 'stamp') e.shadowShape = v; })} />
              )}
            </div>
          )}

          <div class="group">
            <div class="group-title">Arrange</div>
            <Select
              label="Layer" value={layerOf?.id ?? ''} width={170}
              options={ed.doc.layers.map((l) => ({ value: l.id, label: l.name }))}
              onChange={(id) => ed.moveSelectionToLayer(id)}
            />
            <div class="row">
              <button class="btn-mini" onClick={() => ed.duplicateSelection()}>Duplicate</button>
              <button class="btn-mini danger" onClick={() => ed.deleteSelection()}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function SavePreset({ onSave }: { onSave: (name: string) => void }) {
  const [name, setName] = useState('');
  return (
    <form class="row" onSubmit={(e) => { e.preventDefault(); onSave(name); setName(''); }}>
      <input class="ps-input" placeholder="Preset name" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} aria-label="Preset name" />
      <button class="btn-mini" type="submit">Save preset</button>
    </form>
  );
}

const SLOT_CATEGORY: Partial<Record<MapElement['type'], AssetCategory>> = { box: 'tiles', polygon: 'tiles', terrain: 'tiles', wall: 'walls', wallbox: 'walls', stamp: 'objects', emitter: 'fx', portal: 'portals', stairs: 'stairs' };

/** The element's art: click to swap it for another of the same type. */
function AssetSlot({ el }: { el: MapElement }) {
  const ed = useEditor();
  const cat = SLOT_CATEGORY[el.type];
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  useEffect(() => { setOpen(false); setQ(''); }, [el.id]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!(e.target as Element).closest('.asset-slot')) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('pointerdown', away); window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', esc, true); };
  }, [open]);
  if (!cat) return null;
  const cur = 'assetId' in el && el.assetId ? ed.assets.get(el.assetId) : null;
  const thumb = cur ? ed.assets.thumb(cur) : '';
  const ql = q.trim().toLowerCase();
  const list = ed.assets.list(cat).filter((a) => !ql || a.name.toLowerCase().includes(ql) || a.folder.toLowerCase().includes(ql)).slice(0, 150);
  return (
    <div class="asset-slot">
      <button class="slot-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Replace asset" title="Click to replace">
        {thumb ? <img src={thumb} alt="" /> : <span class="thumb-ph" />}
        <span class="slot-name">{cur?.name ?? (cat === 'stairs' || cat === 'portals' || cat === 'walls' ? 'Drawn' : 'No art')}</span>
        <span class="dim">Replace</span>
      </button>
      {open && (
        <div class="slot-pop" role="dialog" aria-label="Choose asset">
          <input class="ps-input" placeholder="Search" value={q} autoFocus onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
          <div class="slot-grid">
            {list.map((a) => (
              <button key={a.id} class={`slot-item ${cur?.id === a.id ? 'on' : ''}`} title={a.name} data-asset={a.id}
                onClick={() => { ed.applyAssetToSelection(a); setOpen(false); }}>
                {ed.assets.thumb(a) ? <img src={ed.assets.thumb(a)} alt="" /> : <span class="thumb-ph" />}
                <span>{a.name}</span>
              </button>
            ))}
            {!list.length && <span class="dim">Nothing found.</span>}
          </div>
        </div>
      )}
    </div>
  );
}
