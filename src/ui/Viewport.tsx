import { useEffect, useRef, useState } from 'preact/hooks';
import { useEditor, useTopics } from './hooks';
import { findElement } from '../core/elements';
import { fontStack, labelBox } from '../core/labels';
import { ViewportController } from './viewport-controller';
import { collectDropped } from '../assets/importing';
import { uiStore } from './ui-store';
import { importEntries } from './importer';

declare global { interface Window { __viewport?: ViewportController } }

/** Floating text box for typing a label in place. */
function LabelEditor() {
  const ed = useEditor();
  useTopics(ed, 'selection', 'view', 'doc');
  const ref = useRef<HTMLTextAreaElement>(null);
  const id = ed.editingLabel;
  const el = id ? findElement(ed.doc, id)?.el : null;
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, [id]);
  if (!id || !el || el.type !== 'label') return null;
  const z = ed.view.zoom, c = ed.worldToScreen(el.x, el.y), box = labelBox(el);
  const lines = el.text.split('\n').length;
  const done = () => {
    const cur = findElement(ed.doc, id)?.el;
    ed.editingLabel = null;
    if (cur?.type === 'label' && !cur.text.trim()) ed.deleteElements([id]); else ed.commit();
    ed.emit('selection');
  };
  return (
    <textarea
      ref={ref} class="label-edit" rows={lines} value={el.text} aria-label="Label text"
      style={{ left: `${c.x}px`, top: `${c.y}px`, width: `${Math.max(90, box.w * z + 24)}px`, fontSize: `${Math.max(10, el.size * z)}px`, fontFamily: fontStack(el.font), fontWeight: el.bold ? '700' : '500', color: el.color }}
      onInput={(e) => { el.text = (e.target as HTMLTextAreaElement).value; ed.touch(); }}
      onKeyDown={(e) => { e.stopPropagation(); if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }}
      onBlur={done}
    />
  );
}

export function Viewport() {
  const ed = useEditor();
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const vc = new ViewportController(ed, canvas.current!, host.current!);
    window.__viewport = vc; // exposed for automated tests/screenshots
    return () => vc.destroy();
  }, [ed]);

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!e.dataTransfer) return;
    const entries = await collectDropped(e.dataTransfer);
    if (entries.length) await importEntries(ed, entries, { ...uiStore.importSettings, category: ed.tool === 'wall' || ed.tool === 'wallbox' ? 'walls' : ed.tool === 'stamp' ? 'objects' : uiStore.importSettings.category });
  };

  return (
    <div
      class={`viewport checkerboard ${dragging ? 'dragging' : ''}`} ref={host}
      onDragOver={(e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={() => setDragging(false)} onDrop={onDrop}
    >
      <canvas ref={canvas} data-testid="battlemap" />
      <LabelEditor />
      {dragging && <div class="drop-hint">Drop images or folders to import them into the asset library</div>}
    </div>
  );
}
