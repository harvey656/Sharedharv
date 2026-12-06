import { useState } from 'preact/hooks';
import { useEditor, useTopics } from './hooks';
import { levelCount, levelName } from '../core/levels';
import { uiStore } from './ui-store';
import { allElements } from '../core/elements';
import { Maximize, ZoomIn, ZoomOut } from './icons';

export function DocTab() {
  const ed = useEditor();
  useTopics(ed, 'meta', 'doc');
  const d = ed.doc;
  return (
    <div class="doctab">
      <button class="doc-title" onClick={() => uiStore.open('settings')} title="Map settings">
        <span class="mono">{d.title}</span>{ed.dirty && <span class="dirty" title="Unsaved changes">●</span>}
        <span class="dim">({d.cols}×{d.rows} @ {d.gridSize}px)</span>
      </button>
      <LevelTabs />
    </div>
  );
}

export function LevelTabs() {
  const ed = useEditor();
  useTopics(ed, 'doc', 'meta');
  const [editing, setEditing] = useState<number | null>(null);
  const n = levelCount(ed.doc), cur = ed.levelIndex;
  return (
    <div class="level-tabs" role="tablist" aria-label="Levels">
      {n > 1 && Array.from({ length: n }, (_, i) => (
        editing === i ? (
          <input key={i} class="ps-input level-input" autoFocus defaultValue={levelName(ed.doc, i)} aria-label="Level name"
            onBlur={(e) => { ed.renameLevel(i, (e.target as HTMLInputElement).value); setEditing(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(null); e.stopPropagation(); }} />
        ) : (
          <button key={i} role="tab" aria-selected={i === cur} class={`level-tab ${i === cur ? 'active' : ''}`} data-level={i}
            onClick={() => ed.switchLevel(i)} onDblClick={() => setEditing(i)} title="Double-click to rename">{levelName(ed.doc, i)}</button>
        )
      ))}
      <button class="level-add" title="New level (copy with Shift)" aria-label="New level" onClick={(e) => ed.addLevel(e.shiftKey)}>+</button>
    </div>
  );
}

export function StatusBar() {
  const ed = useEditor();
  useTopics(ed, 'cursor', 'view', 'doc', 'meta', 'selection');
  const { x, y } = ed.cursor, g = ed.doc.gridSize;
  return (
    <footer class="statusbar">
      <span>Zoom <b class="mono">{Math.round(ed.view.zoom * 100)}%</b></span>
      <button class="icon-btn" title="Zoom out (−)" aria-label="Zoom out" onClick={() => ed.zoomAt(ed.viewport.w / 2, ed.viewport.h / 2, 0.8)}><ZoomOut size={13} /></button>
      <button class="icon-btn" title="Zoom in (+)" aria-label="Zoom in" onClick={() => ed.zoomAt(ed.viewport.w / 2, ed.viewport.h / 2, 1.25)}><ZoomIn size={13} /></button>
      <button class="icon-btn" title="Fit map on screen (0)" aria-label="Fit map" onClick={() => ed.fitToScreen()}><Maximize size={13} /></button>
      <span class="sep" />
      <span class="mono" data-testid="coords">X {Math.round(x)}, Y {Math.round(y)} · Sq {Math.floor(x / g)}, {Math.floor(y / g)}</span>
      <span class="sep" />
      <span>Elements <b class="mono">{allElements(ed.doc).length}</b></span>
      {ed.selection.length > 0 && <span>· Selected <b class="mono">{ed.selection.length}</b></span>}
      <span class="grow" />
      <span>{levelCount(ed.doc) > 1 && <>{levelName(ed.doc, ed.levelIndex)} · </>}Layer: <b>{ed.activeLayer?.name ?? '—'}</b></span>
    </footer>
  );
}
