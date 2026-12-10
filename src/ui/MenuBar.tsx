import { useEffect, useRef, useState } from 'preact/hooks';
import type { Editor } from '../core/editor';
import { useEditor, useTopics } from './hooks';
import { deleteLevel, loadSample, newProject, openProject, saveProject, useLibrary } from './actions';
import { levelCount } from '../core/levels';
import { dockStore } from './dock/dock-store';
import { PANEL_IDS, PANEL_TITLES, hidePanel, isVisible, showPanel } from './dock/model';
import { uiStore } from './ui-store';
import { exportDungeondraft, exportPack } from './importer';

export interface Item { label: string; shortcut?: string; run?: () => void; enabled?: boolean; checked?: boolean; sep?: boolean }
export interface Menu { label: string; items: Item[] }

export function buildMenus(ed: Editor): Menu[] {
  const hasSel = ed.selection.length > 0;
  return [
    { label: 'File', items: [
      { label: 'New Map…', shortcut: 'Ctrl+N', run: () => void newProject(ed) },
      { label: useLibrary() ? 'My Projects…' : 'Open Project…', shortcut: 'Ctrl+O', run: () => void openProject(ed) },
      { label: 'Generate / Import Map…', run: () => uiStore.open('mapgen') },
      { label: 'Load Sample Tavern', run: () => void loadSample(ed) },
      { sep: true, label: '' },
      { label: 'Save', shortcut: 'Ctrl+S', run: () => void saveProject(ed, false) },
      { label: useLibrary() ? 'Share Project File…' : 'Save As…', shortcut: 'Ctrl+Shift+S', run: () => void saveProject(ed, true) },
      { sep: true, label: '' },
      { label: 'Import Art / Tiles…', shortcut: 'Ctrl+I', run: () => uiStore.open('import') },
      { label: 'Export Asset Pack…', run: () => void exportPack(ed) },
      { label: 'Export Dungeondraft Pack…', run: () => void exportDungeondraft(ed) },
      { label: 'Export Map…', shortcut: 'Ctrl+E', run: () => uiStore.open('export') },
      { sep: true, label: '' },
      { label: 'Map Settings…', run: () => uiStore.open('settings') },
    ] },
    { label: 'Edit', items: [
      { label: 'Undo', shortcut: 'Ctrl+Z', run: () => ed.undo(), enabled: ed.history.canUndo },
      { label: 'Redo', shortcut: 'Ctrl+Shift+Z', run: () => ed.redo(), enabled: ed.history.canRedo },
      { sep: true, label: '' },
      { label: 'Cut', shortcut: 'Ctrl+X', run: () => ed.cut(), enabled: hasSel },
      { label: 'Copy', shortcut: 'Ctrl+C', run: () => ed.copy(), enabled: hasSel },
      { label: 'Paste', shortcut: 'Ctrl+V', run: () => ed.paste(), enabled: ed.clipboard.length > 0 },
      { label: 'Duplicate', shortcut: 'Ctrl+D', run: () => ed.duplicateSelection(), enabled: hasSel },
      { label: 'Delete', shortcut: 'Del', run: () => ed.deleteSelection(), enabled: hasSel },
      { sep: true, label: '' },
      { label: 'Select All', shortcut: 'Ctrl+A', run: () => ed.selectAll() },
      { label: 'Bring Forward', shortcut: 'Ctrl+]', run: () => ed.reorderSelected('forward'), enabled: hasSel },
      { label: 'Send Backward', shortcut: 'Ctrl+[', run: () => ed.reorderSelected('backward'), enabled: hasSel },
    ] },
    { label: 'Layer', items: [
      { label: 'New Layer', run: () => ed.addLayer() },
      { label: 'New Layer Group', run: () => ed.addGroup() },
      { label: 'Duplicate Layer', run: () => ed.duplicateLayer(ed.activeLayerId) },
      { label: 'Delete Layer', run: () => ed.deleteLayer(ed.activeLayerId) },
      { sep: true, label: '' },
      { label: 'Move Layer Up', run: () => ed.moveLayer(ed.activeLayerId, -1) },
      { label: 'Move Layer Down', run: () => ed.moveLayer(ed.activeLayerId, 1) },
    ] },
    { label: 'Level', items: [
      { label: 'New Level', run: () => ed.addLevel(false) },
      { label: 'Duplicate Level', run: () => ed.addLevel(true) },
      { label: 'Delete Level', run: () => void deleteLevel(ed), enabled: levelCount(ed.doc) > 1 },
      { sep: true, label: '' },
      { label: 'Level Above', shortcut: 'PgUp', run: () => ed.switchLevel(ed.levelIndex + 1), enabled: ed.levelIndex < levelCount(ed.doc) - 1 },
      { label: 'Level Below', shortcut: 'PgDn', run: () => ed.switchLevel(ed.levelIndex - 1), enabled: ed.levelIndex > 0 },
    ] },
    { label: 'View', items: [
      { label: 'Show Level Below', checked: ed.view.showBelow, run: () => { ed.view.showBelow = !ed.view.showBelow; ed.emit('view'); } },
      { label: 'Tactical Grid', shortcut: 'G', checked: ed.view.showGrid, run: () => { ed.view.showGrid = !ed.view.showGrid; ed.emit('view'); } },
      { label: 'Dynamic Lighting & Shadows', shortcut: 'Shift+L', checked: ed.view.showLighting, run: () => { ed.view.showLighting = !ed.view.showLighting; ed.emit('view'); } },
      { label: 'Snap to Grid', checked: ed.view.snap, run: () => { ed.view.snap = !ed.view.snap; ed.emit('view'); } },
      { sep: true, label: '' },
      { label: 'Side Panels', shortcut: 'Tab', checked: !uiStore.sideHidden.right, run: () => uiStore.toggleSide('right') },
      { label: 'Performance…', run: () => uiStore.open('perf') },
      { sep: true, label: '' },
      { label: 'Fit Map on Screen', shortcut: '0', run: () => ed.fitToScreen() },
      { label: 'Actual Size (100%)', shortcut: '1', run: () => ed.setZoom(1) },
      { label: 'Zoom In', shortcut: '+', run: () => ed.zoomAt(ed.viewport.w / 2, ed.viewport.h / 2, 1.25) },
      { label: 'Zoom Out', shortcut: '−', run: () => ed.zoomAt(ed.viewport.w / 2, ed.viewport.h / 2, 0.8) },
      { sep: true, label: '' },
      ...PANEL_IDS.map((p) => ({ label: PANEL_TITLES[p], checked: isVisible(dockStore.layout, p), run: () => dockStore.set(isVisible(dockStore.layout, p) ? hidePanel(dockStore.layout, p) : showPanel(dockStore.layout, p)) })),
      { label: 'Reset Panel Layout', run: () => dockStore.reset() },
    ] },
    { label: 'Help', items: [
      { label: 'Keyboard Shortcuts', shortcut: 'F1', run: () => uiStore.open('shortcuts') },
      { label: 'Check for Updates…', run: () => uiStore.open('update') },
      { label: 'Diagnostics…', run: () => uiStore.open('diag') },
      { label: 'About Dungeon Studio Pro', run: () => uiStore.open('about') },
    ] },
  ];
}

export function MenuBar() {
  const ed = useEditor();
  useTopics(ed, 'history', 'view', 'selection');
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (open === null) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', away); window.removeEventListener('keydown', esc); };
  }, [open]);

  const menus = buildMenus(ed);
  return (
    <header class="menubar" ref={ref}>
      <div class="brand"><svg class="emblem" viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path d="M16 2 28 7v9c0 7-5 12-12 14C9 28 4 23 4 16V7z" fill="#2a1d12" stroke="#d9a441" stroke-width="1.6"/><path d="M16 8l6 4v8l-6 4-6-4v-8z" fill="none" stroke="#d9a441" stroke-width="1.3"/><path d="M16 8v16M10 12l12 8M22 12 10 20" stroke="#d9a441" stroke-width=".8" opacity=".7"/></svg><span class="brand-name">Dungeon Studio <b>Pro</b></span></div>
      {menus.map((m, i) => (
        <div class="menu" key={m.label}>
          <button
            class={`menu-btn ${open === i ? 'open' : ''}`} role="menuitem" aria-haspopup="true" aria-expanded={open === i}
            onClick={() => setOpen(open === i ? null : i)} onMouseEnter={() => open !== null && setOpen(i)}
          >{m.label}</button>
          {open === i && (
            <div class="menu-pop" role="menu">
              {m.items.map((it, j) => it.sep ? <div class="menu-sep" key={j} /> : (
                <button
                  key={it.label} role="menuitem" class="menu-item" disabled={it.enabled === false}
                  onClick={() => { setOpen(null); it.run?.(); }}
                >
                  <span class="check">{it.checked ? '✓' : ''}</span>
                  <span class="grow">{it.label}</span>
                  <span class="kbd">{it.shortcut}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </header>
  );
}
