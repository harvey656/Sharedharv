import { useRef, useState } from 'preact/hooks';
import type { BlendMode, Layer, MapElement } from '../../core/types';
import { useEditor, useTopics } from '../hooks';
import { Select, Slider } from '../controls';
import { ChevronsDownUp, ChevronsUpDown, ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, Eye, EyeOff, Folder, FolderPlus, Lock, LockOpen, Plus, Trash2 } from '../icons';
import { typeLabel } from '../../core/elements';
import { allGroups, buildTree, groupProps, type TreeNode } from '../../core/groups';
import { uiStore } from '../ui-store';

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
  const removeGroup = async (path: string) => {
    const n = ed.groupLayers(path).reduce((c, l) => c + l.elements.length, 0);
    if (n) {
      const r = await uiStore.ask({ title: 'Delete group?', message: `Delete “${path.split('/').pop()}”, its layers and ${n} element${n > 1 ? 's' : ''}?`, buttons: [{ id: 'no', label: 'Cancel' }, { id: 'yes', label: 'Delete group', danger: true }] });
      if (r !== 'yes') return;
    }
    ed.deleteGroup(path);
  };
  const globals = layers.filter((l) => l.global);
  const active = ed.activeLayer;
  const toggleSet = (set: Set<string>, id: string, fn: (s: Set<string>) => void) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); fn(n); };

  const groupNames = allGroups(layers);
  const anyOpen = openLayers.size > 0 || groupNames.some((g) => !closedGroups.has(g));
  const toggleAll = () => {
    if (anyOpen) { setOpenLayers(new Set()); setClosedGroups(new Set(groupNames)); } else { setClosedGroups(new Set()); setOpenLayers(new Set(layers.map((l) => l.id))); }
  };

  const [gDrop, setGDrop] = useState<{ path: string; pos: 'before' | 'into' | 'after' } | null>(null);
  const dragGroup = useRef<string | null>(null);
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const clearDrag = () => { dragId.current = null; dragGroup.current = null; setDropTarget(null); setGDrop(null); };

  function renderGroup(n: Extract<TreeNode, { kind: 'group' }>, depth: number): preact.JSX.Element {
    const closed = closedGroups.has(n.path);
    const allVisible = n.layers.every((l) => l.visible), allLocked = n.layers.every((l) => l.locked);
    const selected = ed.activeGroup === n.path;
    const gd = gDrop?.path === n.path ? gDrop.pos : null;
    return (
      <div key={`g:${n.path}`}>
        <div
          class={`group-row ${selected ? 'active' : ''} ${gd ? `drop-${gd}` : ''}`} style={{ paddingLeft: `${depth * 12 + 4}px` }}
          draggable={renamingGroup !== n.path}
          onDragStart={(e) => { dragGroup.current = n.path; dragId.current = null; e.dataTransfer?.setData('text/plain', n.path); }}
          onDragOver={(e) => {
            if (!dragId.current && !dragGroup.current) return;
            e.preventDefault();
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
            setGDrop({ path: n.path, pos: y < 0.25 ? 'before' : y > 0.75 && closed ? 'after' : 'into' });
          }}
          onDragLeave={() => setGDrop(null)}
          onDrop={(e) => {
            e.preventDefault();
            const pos = gDrop?.pos ?? 'into';
            if (dragId.current) ed.moveItem({ layer: dragId.current }, { group: n.path, pos });
            else if (dragGroup.current) ed.moveItem({ group: dragGroup.current }, { group: n.path, pos });
            clearDrag();
          }}
          onDragEnd={clearDrag}
          onClick={() => { ed.activeGroup = n.path; ed.emit('selection', 'meta'); }}
        >
          <button class="tree-toggle chev" title={closed ? 'Expand' : 'Collapse'} onClick={(e) => { e.stopPropagation(); toggleSet(closedGroups, n.path, setClosedGroups); }} aria-expanded={!closed}>
            {closed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
          </button>
          <span class="group-label">
            <Folder size={13} />
            {renamingGroup === n.path ? (
              <input
                class="ps-input rename" autoFocus defaultValue={n.name}
                onClick={(e) => e.stopPropagation()}
                onBlur={(e) => { const v = (e.target as HTMLInputElement).value.trim(); if (v && v !== n.name) ed.renameGroup(n.path, v); setRenamingGroup(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenamingGroup(null); }}
              />
            ) : <span class="tree-name" onDblClick={(e) => { e.stopPropagation(); setRenamingGroup(n.path); }} title="Double-click to rename">{n.name}</span>}
            <span class="dim">{n.layers.length}</span>
          </span>
          <button class="icon-btn" title={allVisible ? 'Hide group' : 'Show group'} aria-label="Toggle group visibility" onClick={(e) => { e.stopPropagation(); ed.setGroupVisible(n.path, !allVisible); }}>
            {allVisible ? <Eye size={13} /> : <EyeOff size={13} class="muted" />}
          </button>
          <button class={`icon-btn solo ${ed.view.solo && 'group' in ed.view.solo && ed.view.solo.group === n.path ? 'on' : ''}`} title="Solo (show only this group)" aria-label="Solo group" onClick={(e) => { e.stopPropagation(); ed.toggleSolo({ group: n.path }); }}>S</button>
          <button class="icon-btn" title={allLocked ? 'Unlock group' : 'Lock group'} aria-label="Toggle group lock" onClick={(e) => { e.stopPropagation(); ed.setGroupLocked(n.path, !allLocked); }}>
            {allLocked ? <Lock size={13} /> : <LockOpen size={13} class="muted" />}
          </button>
        </div>
        {!closed && renderNodes(n.children, depth + 1)}
      </div>
    );
  }
  function renderNodes(nodes: TreeNode[], depth: number): preact.JSX.Element[] {
    return nodes.map((n) => (n.kind === 'group' ? renderGroup(n, depth) : renderLayer(n.layer, depth)));
  }
  const rows = renderNodes(buildTree(layers), 0);

  function renderLayer(layer: Layer, depth = 0) {
    const isActive = layer.id === ed.activeLayerId;
    const expanded = openLayers.has(layer.id);
    const dt = dropTarget?.id === layer.id ? dropTarget : null;
    const pinned = !!layer.global;
    return (
      <div class="layer-block" key={layer.id}>
        <div
          class={`layer-row ${isActive && !ed.activeGroup ? 'active' : ''} ${dt ? (dt.before ? 'drop-before' : 'drop-after') : ''}`}
          style={{ paddingLeft: `${depth * 12 + 4}px` }}
          draggable={!pinned && renaming !== layer.id}
          onDragStart={(e) => { dragId.current = layer.id; dragGroup.current = null; e.dataTransfer?.setData('text/plain', layer.id); }}
          onDragOver={(e) => {
            if (!dragId.current && !dragGroup.current) return;
            e.preventDefault();
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setDropTarget({ id: layer.id, before: e.clientY < r.top + r.height / 2 });
          }}
          onDragLeave={() => setDropTarget(null)}
          onDrop={(e) => { e.preventDefault(); const pos = dropTarget?.before === false ? 'after' : 'before'; if (dragId.current) ed.moveItem({ layer: dragId.current }, { layer: layer.id, pos }); else if (dragGroup.current) ed.moveItem({ group: dragGroup.current }, { layer: layer.id, pos }); clearDrag(); }}
          onDragEnd={clearDrag}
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
          {layer.mask && <span class="dim" title="Has a mask">▣</span>}
          {layer.clip && <span class="dim" title="Clipped to the layer below">↳</span>}
          <button class={`icon-btn solo ${ed.view.solo && 'layer' in ed.view.solo && ed.view.solo.layer === layer.id ? 'on' : ''}`} title="Solo (show only this layer)" aria-label="Solo layer" onClick={(e) => { e.stopPropagation(); ed.toggleSolo({ layer: layer.id }); }}>S</button>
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

  const mt = (ed.activeGroup || (active && !active.global)) ? ed.maskTarget() : null;
  const maskBar = mt && (
    <div class="layer-props mask-bar">
      <span class="ctl-label">Mask</span>
      {!mt.src ? (
        <>
          <button class="btn-mini" title="Add a mask that shows everything" onClick={() => ed.addMask(false)}>Add</button>
          <button class="btn-mini" title="Add a mask that hides everything" onClick={() => ed.addMask(true)}>Add hidden</button>
        </>
      ) : (
        <>
          <button class={`btn-mini ${ed.tool === 'mask' ? 'on' : ''}`} onClick={() => ed.setTool('mask')}>Paint</button>
          <button class="btn-mini" onClick={() => ed.invertMask()}>Invert</button>
          <button class="btn-mini" onClick={() => ed.deleteMask()}>Delete</button>
        </>
      )}
      {!ed.activeGroup && active && !active.global && <label class="ctl check" title="Only show where the layer below has content"><input type="checkbox" checked={!!active.clip} onChange={(e) => ed.setLayerClip(active.id, (e.target as HTMLInputElement).checked)} /><span>Clip to below</span></label>}
    </div>
  );
  const world = ed.doc.world;
  const globalRows = (
    <div class="global-layers" role="group" aria-label="Global layers">
      <div class="layer-section">Global</div>
      {globals.map((l) => renderLayer(l))}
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
          <button class="icon-btn" title="New group (inside the selected group)" aria-label="New group" onClick={() => ed.addGroup()}><FolderPlus size={14} /></button>
          <button class="icon-btn" title="Put the selected layer in a new group" aria-label="Group layer" disabled={!!ed.activeGroup || !active || !!active.global} onClick={() => ed.groupActiveLayer()}><Folder size={14} /></button>
          <button class="icon-btn" title="Duplicate layer" aria-label="Duplicate layer" disabled={!!ed.activeGroup || !active || !!active.global} onClick={() => active && ed.duplicateLayer(active.id)}><Copy size={13} /></button>
          <button class="icon-btn" title="Move layer up" aria-label="Move layer up" disabled={!ed.activeGroup && (!active || !!active.global)} onClick={() => (ed.activeGroup ? ed.moveGroup(ed.activeGroup, -1) : active && ed.moveLayer(active.id, -1))}><ArrowUp size={13} /></button>
          <button class="icon-btn" title="Move layer down" aria-label="Move layer down" disabled={!ed.activeGroup && (!active || !!active.global)} onClick={() => (ed.activeGroup ? ed.moveGroup(ed.activeGroup, 1) : active && ed.moveLayer(active.id, 1))}><ArrowDown size={13} /></button>
          <button class="icon-btn" title="Delete layer" aria-label="Delete layer" disabled={!ed.activeGroup && (!active || !!active.global)} onClick={() => (ed.activeGroup ? void removeGroup(ed.activeGroup) : active && ed.deleteLayer(active.id))}><Trash2 size={13} /></button>
        </span>
      </div>
      {maskBar}
      {ed.activeGroup && (
        <div class="layer-props">
          <Select label="Blend" value={groupProps(ed.doc, ed.activeGroup).blend ?? 'source-over'} options={BLENDS} onChange={(v) => ed.patchGroup(ed.activeGroup, { blend: v })} width={96} />
          <Slider label="Op" value={groupProps(ed.doc, ed.activeGroup).opacity ?? 100} min={0} max={100} format={(v) => `${v}%`} onLive={(v) => ed.patchGroup(ed.activeGroup, { opacity: v }, false)} onCommit={(v) => ed.patchGroup(ed.activeGroup, { opacity: v })} width={130} />
          <button class="btn-mini" title="Move its layers out and remove the group" onClick={() => ed.ungroup(ed.activeGroup)}>Ungroup</button>
        </div>
      )}
      {!ed.activeGroup && active && !active.global && (
        <div class="layer-props">
          <Select label="Blend" value={active.blendMode} options={BLENDS} onChange={(v) => ed.setLayerBlend(active.id, v)} width={96} />
          <Slider label="Op" value={active.opacity} min={0} max={100} format={(v) => `${v}%`} onLive={(v) => ed.patchLayer(active.id, { opacity: v }, false)} onCommit={(v) => ed.patchLayer(active.id, { opacity: v })} width={130} />
        </div>
      )}
      <div class="layer-list scroll" role="tree">{globalRows}{rows}</div>
    </section>
  );
}
