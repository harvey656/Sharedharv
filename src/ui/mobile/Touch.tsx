import { useEffect, useRef } from 'preact/hooks';
import { useEditor, useTopics } from '../hooks';
import { useStore } from './use-store';
import { mobile } from './store';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronsDown, ChevronsUp, Copy, Move, RotateCcw, RotateCw, SlidersHorizontalIcon, Trash2, X } from './icons';
import { findElement } from '../../core/elements';

/** Selection action bar that floats beside whatever is selected, plus the nudge/rotate pad and the long-press menu. */
export function TouchOverlay() {
  return <><ActionBar /><NudgePad /><ContextMenu /><MaskDock /><SoloChip /></>;
}

function rotateSel(ed: ReturnType<typeof useEditor>, deg: number) {
  ed.mutateSelected((el) => { if ('rotation' in el) (el as { rotation: number }).rotation = (((el as { rotation: number }).rotation ?? 0) + deg + 360) % 360; });
  ed.commit();
}

function ActionBar() {
  const ed = useEditor();
  useTopics(ed, 'selection', 'view', 'doc', 'tool');
  useStore(mobile);
  const ref = useRef<HTMLDivElement>(null);
  const b = ed.tool === 'select' && ed.selection.length ? ed.selectionBounds() : null;
  if (!b) return null;
  const a = ed.worldToScreen(b.x, b.y), z = ed.view.zoom, vw = ed.viewport.w, vh = ed.viewport.h;
  const w = 296, h = 44;
  let x = a.x + (b.w * z) / 2 - w / 2, y = a.y - h - 14;
  if (y < 6) y = Math.min(vh - h - 6, a.y + b.h * z + 14);
  x = Math.max(6, Math.min(vw - w - 6, x)); y = Math.max(6, Math.min(vh - h - 6, y));
  const hasRot = ed.selectedElements().some((e) => 'rotation' in e);
  const locked = ed.selection.every((id) => findElement(ed.doc, id)?.layer.locked);
  return (
    <div class="action-bar" ref={ref} style={{ left: `${x}px`, top: `${y}px` }} role="toolbar" aria-label="Selection">
      <button aria-label="Duplicate" onClick={() => ed.duplicateSelection()} disabled={locked}><Copy size={18} /></button>
      <button aria-label="Delete" onClick={() => ed.deleteSelection()} disabled={locked}><Trash2 size={18} /></button>
      <button aria-label="Rotate" onClick={() => rotateSel(ed, 15)} disabled={!hasRot || locked}><RotateCw size={18} /></button>
      <button aria-label="Bring to front" onClick={() => ed.reorderSelected('front')} disabled={locked}><ChevronsUp size={18} /></button>
      <button aria-label="Send to back" onClick={() => ed.reorderSelected('back')} disabled={locked}><ChevronsDown size={18} /></button>
      <button aria-label="Nudge" class={mobile.nudge ? 'on' : ''} onClick={() => mobile.setNudge(!mobile.nudge)}><Move size={18} /></button>
      <button aria-label="Properties" onClick={() => mobile.open('inspector')}><SlidersHorizontalIcon size={18} /></button>
    </div>
  );
}

function NudgePad() {
  const ed = useEditor();
  useTopics(ed, 'selection', 'tool');
  useStore(mobile);
  useEffect(() => { if (!ed.selection.length && mobile.nudge) mobile.setNudge(false); });
  if (!mobile.nudge || !ed.selection.length) return null;
  const s = ed.doc.gridSize / 2;
  const go = (dx: number, dy: number) => ed.nudge(dx * s, dy * s);
  return (
    <div class="nudge-pad" role="group" aria-label="Nudge and rotate">
      <button aria-label="Rotate left" onClick={() => rotateSel(ed, -15)}><RotateCcw size={18} /></button>
      <button aria-label="Up" onClick={() => go(0, -1)}><ArrowUp size={18} /></button>
      <button aria-label="Rotate right" onClick={() => rotateSel(ed, 15)}><RotateCw size={18} /></button>
      <button aria-label="Left" onClick={() => go(-1, 0)}><ArrowLeft size={18} /></button>
      <button aria-label="Close nudge pad" class="close" onClick={() => mobile.setNudge(false)}><X size={16} /></button>
      <button aria-label="Right" onClick={() => go(1, 0)}><ArrowRight size={18} /></button>
      <span />
      <button aria-label="Down" onClick={() => go(0, 1)}><ArrowDown size={18} /></button>
      <span />
    </div>
  );
}

function ContextMenu() {
  const ed = useEditor();
  useStore(mobile);
  const m = mobile.menu;
  useEffect(() => {
    if (!m) return;
    const close = () => mobile.openMenu(null);
    const t = setTimeout(() => window.addEventListener('pointerdown', close, { once: true }), 250);
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', close); };
  }, [m]);
  if (!m) return null;
  const vw = ed.viewport.w, vh = ed.viewport.h;
  const x = Math.max(6, Math.min(vw - 190, m.x - (document.querySelector('.viewport')?.getBoundingClientRect().left ?? 0))), y = Math.max(6, Math.min(vh - 230, m.y - (document.querySelector('.viewport')?.getBoundingClientRect().top ?? 0)));
  const at = { x: m.wx, y: m.wy };
  const run = (f: () => void) => (e: Event) => { e.stopPropagation(); mobile.openMenu(null); f(); };
  const sel = ed.selectedAsset.objects;
  return (
    <div class="ctx-menu" style={{ left: `${x}px`, top: `${y}px` }} role="menu" onPointerDown={(e) => e.stopPropagation()}>
      <button role="menuitem" disabled={!ed.clipboard.length} onClick={run(() => ed.pasteAt(at))}>Paste here</button>
      <button role="menuitem" disabled={!sel} onClick={run(() => { const w = ed.snapPoint(at); ed.setTool('stamp'); ed.tools.stamp.down(ed, { screen: m, raw: at, world: w, shift: false, ctrl: false, alt: false, free: false, button: 0, pressure: 0.5 }); })}>Add object here</button>
      <button role="menuitem" onClick={run(() => ed.selectAll())}>Select all</button>
      <button role="menuitem" onClick={run(() => { ed.multiSelect = true; ed.emit('selection'); })}>Multi-select on</button>
      <button role="menuitem" onClick={run(() => ed.fitToScreen())}>Fit map</button>
    </div>
  );
}

/** Mask painting controls that stay on the map while the Mask brush is active, so the Layers sheet can stay closed. */
function MaskDock() {
  const ed = useEditor();
  useTopics(ed, 'tool', 'selection', 'doc', 'meta');
  if (ed.tool !== 'mask') return null;
  const t = ed.maskTarget();
  const mode = ed.options.maskMode;
  return (
    <div class="mask-dock" role="toolbar" aria-label="Mask">
      <span class="mask-name">{t ? t.name : 'Pick a layer'}</span>
      {t && !t.src && <><button onClick={() => ed.addMask(false)}>Add mask</button><button onClick={() => ed.addMask(true)}>Add hidden</button></>}
      {t?.src && (
        <>
          <button class={mode === 'hide' ? 'on' : ''} aria-pressed={mode === 'hide'} onClick={() => ed.setOption('maskMode', 'hide')}>Hide</button>
          <button class={mode === 'reveal' ? 'on' : ''} aria-pressed={mode === 'reveal'} onClick={() => ed.setOption('maskMode', 'reveal')}>Reveal</button>
          <button onClick={() => ed.invertMask()}>Invert</button>
          <button aria-label="Delete mask" onClick={() => ed.deleteMask()}><Trash2 size={16} /></button>
        </>
      )}
      <button class="done" onClick={() => ed.setTool('select')}>Done</button>
    </div>
  );
}

/** Reminder (and exit) while a layer or group is soloed. */
function SoloChip() {
  const ed = useEditor();
  useTopics(ed, 'view', 'doc');
  if (!ed.soloPass()) return null;
  return <button class="solo-chip" onClick={() => { ed.view.solo = undefined; ed.emit('view'); }}>Solo <X size={14} /></button>;
}
