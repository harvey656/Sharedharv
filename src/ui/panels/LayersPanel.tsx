import { useRef, useState } from 'preact/hooks';
import type { BlendMode, Layer, MapElement } from '../../core/types';
import { useEditor, useTopics } from '../hooks';
import { Select, Slider } from '../controls';
import { ChevronsDownUp, ChevronsUpDown, ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, Eye, EyeOff, Folder, FolderPlus, Lock, LockOpen, Plus, Trash2 } from '../icons';
import { typeLabel } from '../../core/elements';

const BLENDS: { value: BlendMode; label: string }[] = [
  { value: 'source-over', label: 'Normal' }, { value: 'multiply', label: 'Multiply' }, { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' }, { value: 'lighten', label: 'Lighten' }, { value: 'darken', label: 'Darken' }, { value: 'soft-light', label: 'Soft light' },
];

function elementName(el: MapElement, i: number, ed: ReturnType<typeof useEditor>): string {
  if (el.name) return el.name;
  const asset = 'assetId' in el && el.assetId ? ed.assets.get(el.assetId)?.name : undefined;
  return `${asset ?? typeLabel(el)} ${i + 1}`;
}

export function LayersPanel() {
  const ed = useEditor();
  useTopics(ed, 'doc', 'selection', 'assets', 'view');
  const [openLayers, setOpenLayers] = useState<Set<string>>(new Set());
  const [closedGroups, setClosedGroups] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; before: boolean } | null>(null);
  const dragId = useRef<string | null>(null);

  const layers = ed.doc.layers;
  const globals = layers.filter((l) => l.global);
  const tree = layers.filter((l) => !l.global);
  const active = ed.activeLayer;
  const toggleSet = (set: Set<string>, id: string, fn: (s: Set<string>) => void) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); fn(n); };

  const groupNames = [...new Set(tree.map((l) => l.group).filter(Boolean))];
  const anyOpen = openLayers.size > 0 || groupNames.some((g) => !closedGroups.has(g));
  const toggleAll = () => {
    if (anyOpen) { setOpenLayers(new Set()); setClosedGroups(new Set(groupNames)); } else { setClosedGroups(new Set()); setOpenLayers(new Set(layers.map((l) => l.id))); }
  };

  const moveTo = (id: string, targetId: string, before: boolean) => {
    if (id === targetId || layers.find((l) => l.id === id)?.global || layers.find((l) => l.id === targetId)?.global) return;
    const from = layers.findIndex((l) => l.id === id);
    const [moved] = layers.splice(from, 1);
    let to = layers.findIndex((l) => l.id === targetId);
    if (!before) to++;
    moved.group = layers.find((l) => l.id === targetId)?.group ?? moved.group; // dropping next to a layer joins its group
    layers.splice(to, 0, moved);
    ed.commit();
  };

  const rows: preact.JSX.Element[] = [];
  let lastGroup: string | null = null;
  tree.forEach((layer) => {
    if (layer.group !== lastGroup) {
      lastGroup = layer.group;
      if (layer.group) {
        const g = layer.group;
        const members = layers.filter((l) => l.group === g);
        const allVisible = members.every((l) => l.visible);
        rows.push(
          <div class="group-row" key={`g:${g}:${rows.length}`}>
            <button class="tree-toggle" onClick={() => toggleSet(closedGroups, g, setClosedGroups)} aria-expanded={!closedGroups.has(g)}>
              {closedGroups.has(g) ? <ChevronRight size={12} /> : <ChevronDown size={12} />}<Folder size={13} /><span class="tree-name">{g}</span>
              <span class="dim">{members.length}</span>
            </button>
            <button class="icon-btn" title={allVisible ? 'Hide group' : 'Show group'} aria-label="Toggle group visibility" onClick={() => ed.setGroupVisible(g, !allVisible)}>
              {allVisible ? <Eye size={13} /> : <EyeOff size={13} />}
            </button>
          </div>,
        );
      }
    }
    if (layer.group && closedGroups.has(layer.group)) return;
    rows.push(renderLayer(layer));
  });

  function renderLayer(layer: Layer) {
    const isActive = layer.id === ed.activeLayerId;
    const expanded = openLayers.has(layer.id);
    const dt = dropTarget?.id === layer.id ? dropTarget : null;
    const pinned = !!layer.global;
    return (
      <div class="layer-block" key={layer.id}>
        <div
          class={`layer-row ${isActive ? 'active' : ''} ${dt ? (dt.before ? 'drop-before' : 'drop-after') : ''} ${layer.group ? 'grouped' : ''}`}
          draggable={!pinned && renaming !== layer.id}
          onDragStart={(e) => { dragId.current = layer.id; e.dataTransfer?.setData('text/plain', layer.id); }}
          onDragOver={(e) => {
            if (!dragId.current) return;
            e.preventDefault();
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setDropTarget({ id: layer.id, before: e.clientY < r.top + r.height / 2 });
          }}
          onDragLeave={() => setDropTarget(null)}
          onDrop={(e) => { e.preventDefault(); if (dragId.current && dropTarget) moveTo(dragId.current, layer.id, dropTarget.before); dragId.current = null; setDropTarget(null); }}
          onDragEnd={() => { dragId.current = null; setDropTarget(null); }}
          onClick={() => ed.setActiveLayer(layer.id)}
        >
          <button class="icon-btn" title={expanded ? 'Collapse' : 'Show elements'} aria-label="Toggle elements" onClick={(e) => { e.stopPropagation(); toggleSet(openLayers, layer.id, setOpenLayers); }}>
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          <button class="icon-btn" title={layer.visible ? 'Hide layer' : 'Show layer'} aria-label="Toggle layer visibility" onClick={(e) => { e.stopPropagation(); ed.patchLayer(layer.id, { visible: !layer.visible }); }}>
            {layer.visible ? <Eye size={13} /> : <EyeOff size={13} class="muted" />}
          </button>
          {renaming === layer.id ? (
            <input
              class="ps-input rename" autoFocus value={layer.name}
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => { const v = (e.target as HTMLInputElement).value.trim(); if (v) ed.patchLayer(layer.id, { name: v }); setRenaming(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
            />
          ) : (
            <span class={`layer-name ${layer.visible ? '' : 'muted'}`} onDblClick={() => { if (!pinned) setRenaming(layer.id); }} title={pinned ? undefined : 'Double-click to rename'}>{layer.name}</span>
          )}
          <span class="dim">{layer.elements.length}</span>
          <button class="icon-btn" title={layer.locked ? 'Unlock layer' : 'Lock layer'} aria-label="Toggle layer lock" onClick={(e) => { e.stopPropagation(); ed.patchLayer(layer.id, { locked: !layer.locked }); }}>
            {layer.locked ? <Lock size={13} /> : <LockOpen size={13} class="muted" />}
          </button>
        </div>
        {expanded && (
          <div class="elements">
            {layer.elements.length === 0 && <div class="empty small">Empty layer</div>}
            {[...layer.elements].reverse().map((el) => {
              const i = layer.elements.indexOf(el);
              return (
                <div
                  key={el.id} class={`el-row ${ed.selection.includes(el.id) ? 'selected' : ''}`}
                  onClick={(e) => { if (e.shiftKey) ed.toggleSelect(el.id); else ed.select([el.id]); }}
                >
                  <button class="icon-btn" title={el.hidden ? 'Show' : 'Hide'} aria-label="Toggle element visibility" onClick={(e) => { e.stopPropagation(); ed.setElementHidden(el.id, !el.hidden); }}>
                    {el.hidden ? <EyeOff size={12} class="muted" /> : <Eye size={12} />}
                  </button>
                  <span class={`el-name ${el.hidden ? 'muted' : ''}`}>{elementName(el, i, ed)}</span>
                  <span class="dim">{el.height > 0 ? `${el.height}ft` : ''}</span>
                  <button class="icon-btn" title="Move up in stack" aria-label="Move element up" onClick={(e) => { e.stopPropagation(); ed.moveElementInLayer(el.id, 1); }}><ArrowUp size={11} /></button>
                  <button class="icon-btn" title="Move down in stack" aria-label="Move element down" onClick={(e) => { e.stopPropagation(); ed.moveElementInLayer(el.id, -1); }}><ArrowDown size={11} /></button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const world = ed.doc.world;
  const globalRows = (
    <div class="global-layers" role="group" aria-label="Global layers">
      <div class="layer-section">Global</div>
      {globals.map(renderLayer)}
      <div class="layer-row global-row">
        <span class="icon-btn spacer" />
        <button class="icon-btn" title={ed.doc.worldOff ? 'Show World look' : 'Hide World look'} aria-label="Toggle World" onClick={() => { ed.doc.worldOff = !ed.doc.worldOff || undefined; ed.commit(); }}>
          {ed.doc.worldOff ? <EyeOff size={13} class="muted" /> : <Eye size={13} />}
        </button>
        <span class={`layer-name ${ed.doc.worldOff ? 'muted' : ''}`}>World</span>
        <span class="dim">{world ? 'on' : ''}</span>
      </div>
      <div class="layer-row global-row">
        <span class="icon-btn spacer" />
        <button class="icon-btn" title={ed.view.showGrid ? 'Hide grid' : 'Show grid'} aria-label="Toggle grid" onClick={() => { ed.view.showGrid = !ed.view.showGrid; ed.emit('view'); }}>
          {ed.view.showGrid ? <Eye size={13} /> : <EyeOff size={13} class="muted" />}
        </button>
        <span class={`layer-name ${ed.view.showGrid ? '' : 'muted'}`}>Grid</span>
      </div>
      <div class="layer-section">Layers</div>
    </div>
  );

  return (
    <section class="panel layers" aria-label="Layers">
      <div class="panel-header">
        <span>Layers &amp; Groups</span>
        <span class="panel-actions">
 <button class="icon-btn" title={anyOpen ? 'Collapse all' : 'Expand all'} aria-label={anyOpen ? 'Collapse all' : 'Expand all'} onClick={toggleAll}>{anyOpen ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}</button>
          <button class="icon-btn" title="New layer" aria-label="New layer" onClick={() => ed.addLayer()}><Plus size={14} /></button>
          <button class="icon-btn" title="New layer group" aria-label="New group" onClick={() => ed.addGroup()}><FolderPlus size={14} /></button>
          <button class="icon-btn" title="Duplicate layer" aria-label="Duplicate layer" disabled={!active || !!active.global} onClick={() => active && ed.duplicateLayer(active.id)}><Copy size={13} /></button>
          <button class="icon-btn" title="Move layer up" aria-label="Move layer up" disabled={!active || !!active.global} onClick={() => active && ed.moveLayer(active.id, -1)}><ArrowUp size={13} /></button>
          <button class="icon-btn" title="Move layer down" aria-label="Move layer down" disabled={!active || !!active.global} onClick={() => active && ed.moveLayer(active.id, 1)}><ArrowDown size={13} /></button>
          <button class="icon-btn" title="Delete layer" aria-label="Delete layer" disabled={!active || !!active.global} onClick={() => active && ed.deleteLayer(active.id)}><Trash2 size={13} /></button>
        </span>
      </div>
      {active && !active.global && (
        <div class="layer-props">
          <Select label="Blend" value={active.blendMode} options={BLENDS} onChange={(v) => ed.setLayerBlend(active.id, v)} width={96} />
          <Slider label="Op" value={active.opacity} min={0} max={100} format={(v) => `${v}%`} onLive={(v) => ed.patchLayer(active.id, { opacity: v }, false)} onCommit={(v) => ed.patchLayer(active.id, { opacity: v })} width={130} />
        </div>
      )}
      <div class="layer-list scroll" role="tree">{globalRows}{rows}</div>
    </section>
  );
}
