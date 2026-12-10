import { useUI } from '../hooks';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { dockStore } from './dock-store';
import {
  PANEL_TITLES, clampFloats, floatPanels, moveFloat, place, resizeSplit, setActive, setSideWidth, hidePanel,
  type DropTarget, type Group, type Layout, type PanelId, type Side,
} from './model';
import { AssetPanel } from '../panels/AssetPanel';
import { InspectorPanel } from '../panels/InspectorPanel';
import { LayersPanel } from '../panels/LayersPanel';
import { WorldPanel } from '../panels/WorldPanel';
import { ExternalLink, PanelRight, X } from '../icons';

export const PANELS: Record<PanelId, () => ComponentChildren> = {
  assets: () => <AssetPanel />,
  inspector: () => <InspectorPanel />,
  layers: () => <LayersPanel />,
  world: () => <WorldPanel />,
};

export function useDock(): typeof dockStore {
  const [, set] = useState(0);
  useEffect(() => dockStore.subscribe(() => set((n) => n + 1)), []);
  return dockStore;
}

interface Resolved { drop: DropTarget; zone: { x: number; y: number; w: number; h: number } }
const rectOf = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

/** Hit-test the pointer against groups/sidebars; skip the group being dragged. */
function resolve(x: number, y: number, exclude: string | null): Resolved | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const g = el.closest<HTMLElement>('[data-group]');
    if (g) {
      if (g.dataset.group === exclude) continue;
      const r = rectOf(g);
      const inTabs = !!el.closest('[data-tabs]');
      if (g.dataset.float === '1' || inTabs) return { drop: { kind: 'group', groupId: g.dataset.group! }, zone: r };
      const side = g.dataset.side as Side, idx = Number(g.dataset.index), f = (y - r.y) / r.h;
      if (f < 0.25) return { drop: { kind: 'side', side, index: idx }, zone: { ...r, h: r.h * 0.25 } };
      if (f > 0.75) return { drop: { kind: 'side', side, index: idx + 1 }, zone: { ...r, y: r.y + r.h * 0.75, h: r.h * 0.25 } };
      return { drop: { kind: 'group', groupId: g.dataset.group! }, zone: r };
    }
    const s = el.closest<HTMLElement>('[data-side]');
    if (s) return { drop: { kind: 'side', side: s.dataset.side as Side, index: Number(s.dataset.count ?? 0) }, zone: rectOf(s) };
  }
  return null;
}

let justDragged = false;

/** Pointer-driven drag for a tab or a whole group; floats on release over empty space. */
function beginDrag(e: PointerEvent, panels: PanelId[], src: Group, srcFloat: boolean) {
  if (e.button !== 0) return;
  const sx = e.clientX, sy = e.clientY;
  const whole = panels.length === src.tabs.length;
  const start = srcFloat ? dockStore.layout.floats.find((f) => f.id === src.id) : undefined;
  let started = false, target: Resolved | null = null;
  const label = panels.map((p) => PANEL_TITLES[p]).join(' + ');
  const exclude = srcFloat && whole ? src.id : null;

  const move = (ev: PointerEvent) => {
    if (!started && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
    started = true;
    target = resolve(ev.clientX, ev.clientY, exclude);
    if (srcFloat && whole && start && !target) dockStore.set(moveFloat(dockStore.layout, src.id, start.x + ev.clientX - sx, start.y + ev.clientY - sy));
    dockStore.setDrag({ label, x: ev.clientX, y: ev.clientY, zone: target?.zone ?? null });
  };
  const end = (ev: PointerEvent) => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
    window.removeEventListener('keydown', key);
    if (!started) return;
    justDragged = true; setTimeout(() => { justDragged = false; }, 0);
    dockStore.setDrag(null);
    if (ev.type === 'pointercancel') return;
    if (target) dockStore.set(place(dockStore.layout, panels, target.drop));
    else if (!(srcFloat && whole)) dockStore.set(floatPanels(dockStore.layout, panels, Math.max(0, ev.clientX - 60), Math.max(0, ev.clientY - 14)));
  };
  const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { target = null; started = false; dockStore.setDrag(null); window.removeEventListener('pointermove', move); } };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  window.addEventListener('keydown', key);
}

function GroupView({ group, side, index, floating }: { group: Group; side?: Side; index?: number; floating?: boolean }) {
  const l = dockStore.layout;
  return (
    <section
      class={`dock-group ${floating ? 'in-float' : ''}`} data-group={group.id} data-float={floating ? '1' : '0'}
      data-side={side} data-index={index} style={floating ? undefined : { flex: `${group.weight} 1 0` }}
    >
      <div class="dock-tabs" data-tabs role="tablist"
        onPointerDown={(e) => { if (!(e.target as Element).closest('button')) beginDrag(e, group.tabs, group, !!floating); }}>
        {group.tabs.map((p) => (
          <button
            key={p} role="tab" aria-selected={group.active === p} class={`dock-tab ${group.active === p ? 'active' : ''}`}
            title="Drag to move or combine"
            onPointerDown={(e) => beginDrag(e, [p], group, !!floating)}
            onClick={() => { if (!justDragged) dockStore.set(setActive(l, p)); }}
            onDblClick={() => dockStore.set(group.tabs.length === 1 && floating ? place(l, [p], { kind: 'side', side: 'right', index: l.right.length }) : floatPanels(l, [p], 120, 120))}
          >{PANEL_TITLES[p]}</button>
        ))}
        <span class="grow" />
        <button class="icon-btn" title={floating ? 'Dock to sidebar' : 'Pop out'} aria-label={floating ? 'Dock to sidebar' : 'Pop out'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => dockStore.set(floating ? place(l, group.tabs, { kind: 'side', side: 'right', index: l.right.length }) : floatPanels(l, [group.active], 120, 120))}>
          {floating ? <PanelRight size={13} /> : <ExternalLink size={12} />}
        </button>
        <button class="icon-btn" title="Hide panel" aria-label="Hide panel" onPointerDown={(e) => e.stopPropagation()}
          onClick={() => dockStore.set(hidePanel(l, group.active))}><X size={13} /></button>
      </div>
      <div class="dock-body">
        {group.tabs.map((p) => <div key={p} class="dock-pane" hidden={group.active !== p}>{PANELS[p]()}</div>)}
      </div>
    </section>
  );
}

/** Drag a splitter / edge; `onMove` gets the pixel delta since the drag began. */
function dragPx(e: PointerEvent, onMove: (dx: number, dy: number) => void) {
  e.preventDefault();
  const sx = e.clientX, sy = e.clientY;
  const move = (ev: PointerEvent) => onMove(ev.clientX - sx, ev.clientY - sy);
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.classList.remove('resizing'); };
  document.body.classList.add('resizing');
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
}

export function Sidebar({ side }: { side: Side }) {
  const dock = useDock();
  const ui = useUI();
  const l = dock.layout;
  const groups = l[side];
  const col = useRef<HTMLDivElement>(null);
  if (!groups.length) {
    // Only offer an empty strip while something is being dragged.
    return dock.drag ? <div class={`dock-edge ${side}`} data-side={side} data-count={0}>Drop here</div> : null;
  }
  const width = side === 'left' ? l.leftW : l.rightW;
  const hidden = ui.sideHidden[side] && !dock.drag;
  return (
    <aside class={`sidebar ${side} ${hidden ? 'collapsed' : ''}`} style={{ width: hidden ? '0px' : `${width}px` }} data-side={side} data-count={groups.length}>
      <button class={`side-handle ${side}`} aria-label={hidden ? 'Show panels' : 'Hide panels'} title={hidden ? 'Show panels' : 'Hide panels'} aria-expanded={!hidden} onClick={() => ui.toggleSide(side)}>
        {(side === 'right') !== hidden ? '›' : '‹'}
      </button>
      <div class={`side-grip ${side}`} role="separator" aria-orientation="vertical" aria-label="Resize sidebar"
        onPointerDown={(e) => { const w0 = width; dragPx(e, (dx) => dockStore.set(setSideWidth(dockStore.layout, side, w0 + (side === 'left' ? dx : -dx)))); }} />
      <div class="side-clip">
      <div class="side-col" ref={col} style={{ width: `${width}px` }}>
        {groups.map((g, i) => (
          <>
            <GroupView key={g.id} group={g} side={side} index={i} />
            {i < groups.length - 1 && (
              <div class="split-grip" role="separator" aria-orientation="horizontal" aria-label="Resize panels"
                onPointerDown={(e) => {
                  const base: Layout = dockStore.layout, total = base[side].reduce((s, x) => s + x.weight, 0);
                  const perPx = total / Math.max(1, col.current?.clientHeight ?? 1);
                  dragPx(e, (_dx, dy) => dockStore.set(resizeSplit(base, side, i, dy * perPx)));
                }} />
            )}
          </>
        ))}
      </div>
      </div>
    </aside>
  );
}

export function FloatLayer() {
  const dock = useDock();
  useEffect(() => {
    const fit = () => dockStore.set(clampFloats(dockStore.layout, window.innerWidth, window.innerHeight));
    window.addEventListener('resize', fit); fit();
    return () => window.removeEventListener('resize', fit);
  }, []);
  const d = dock.drag;
  return (
    <>
      {dock.layout.floats.map((f) => (
        <div key={f.id} class="float-win" style={{ left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` }}>
          <GroupView group={f} floating />
          <div class="float-grip" aria-label="Resize window"
            onPointerDown={(e) => { const w0 = f.w, h0 = f.h; dragPx(e, (dx, dy) => dockStore.set(moveFloat(dockStore.layout, f.id, f.x, f.y, w0 + dx, h0 + dy))); }} />
        </div>
      ))}
      {d?.zone && <div class="dock-zone" style={{ left: `${d.zone.x}px`, top: `${d.zone.y}px`, width: `${d.zone.w}px`, height: `${d.zone.h}px` }} />}
      {d && <div class="dock-ghost" style={{ left: `${d.x + 12}px`, top: `${d.y + 12}px` }}>{d.label}</div>}
    </>
  );
}
