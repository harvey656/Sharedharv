import { useEffect, useRef } from 'preact/hooks';
import { useDevice, useEditor, useTopics } from './hooks';
import { findElement } from '../core/elements';
import { fontStack, labelBox } from '../core/labels';
import { ViewportController } from './viewport-controller';
import { TouchOverlay } from './mobile/Touch';
import { device } from './device';

declare global { interface Window { __viewport?: ViewportController } }

/** Floating text box for typing a label in place. */
function LabelEditor() {
  const ed = useEditor();
  useTopics(ed, 'selection', 'view', 'doc');
  const ref = useRef<HTMLTextAreaElement>(null);
  const id = ed.editingLabel;
  const el = id ? findElement(ed.doc, id)?.el : null;
  useEffect(() => {
    ref.current?.focus(); ref.current?.select();
    // With the on-screen keyboard up, keep the label in the top part of the view.
    if (id && device.touch) setTimeout(() => {
      const e = findElement(ed.doc, id)?.el; if (!e || e.type !== 'label') return;
      const sy = ed.worldToScreen(e.x, e.y).y, lim = ed.viewport.h * 0.45;
      if (sy > lim) ed.panBy(0, lim - sy);
    }, 350);
  }, [id]);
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
  useDevice();
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const vc = new ViewportController(ed, canvas.current!, host.current!);
    window.__viewport = vc; // exposed for automated tests/screenshots
    return () => vc.destroy();
  }, [ed]);

  return (
    <div
      class="viewport checkerboard" ref={host}>
      <canvas ref={canvas} data-testid="battlemap" />
      <LabelEditor />
      {device.touch && <TouchOverlay />}
    </div>
  );
}
