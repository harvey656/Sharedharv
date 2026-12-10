import type { Editor } from '../core/editor';
import type { ToolId } from '../core/types';
import { loadSample, newProject, openProject, saveProject } from './actions';
import { uiStore } from './ui-store';

export const TOOL_KEYS: Record<string, ToolId> = {
  v: 'select', b: 'box', p: 'polygon', t: 'terrain', w: 'wall', r: 'wallbox', d: 'portal', c: 'ellipse', m: 'ruler', o: 'stamp', s: 'stairs', x: 'fx', l: 'light', a: 'label', e: 'eraser', h: 'pan', k: 'mask',
};

export const SHORTCUT_TABLE: { group: string; rows: [string, string][] }[] = [
  { group: 'Tools', rows: [['V', 'Select / Move'], ['B', 'Room Box'], ['P', 'Polygon Room'], ['T', 'Terrain Brush'], ['W', 'Wall'], ['R', 'Wall Box'], ['D', 'Door / Window'], ['C', 'Ellipse Room'], ['M', 'Measure'], ['S', 'Stairs'], ['X', 'Effects'], ['O', 'Object Stamp'], ['L', 'Light'], ['A', 'Label'], ['E', 'Eraser'], ['H', 'Pan']] },
  { group: 'Edit', rows: [['Ctrl+Z', 'Undo'], ['Ctrl+Shift+Z / Ctrl+Y', 'Redo'], ['Ctrl+C / X / V', 'Copy / Cut / Paste'], ['Ctrl+D', 'Duplicate'], ['F', 'Flip door swing (portal tool)'], ['Del / Backspace', 'Delete selection'], ['Ctrl+A', 'Select all'], ['Arrow keys', 'Nudge (Shift = one square)'], ['[ / ]', 'Rotate stamp by 15°'], ['Ctrl+[ / ]', 'Send backward / bring forward']] },
  { group: 'View', rows: [['Mouse wheel', 'Zoom at cursor'], ['Space+drag / Middle / Alt+drag', 'Pan'], ['Shift+wheel', 'Pan sideways'], ['0', 'Fit map to screen'], ['1', 'Zoom to 100%'], ['+ / −', 'Zoom in / out'], ['G', 'Toggle grid'], ['PgUp / PgDn', 'Level above / below'], ['Shift+L', 'Toggle dynamic lighting']] },
  { group: 'File', rows: [['Ctrl+N', 'New map'], ['Ctrl+O', 'Open project'], ['Ctrl+S', 'Save'], ['Ctrl+Shift+S', 'Save as'], ['Ctrl+I', 'Import art'], ['Ctrl+E', 'Export']] },
  { group: 'While drawing', rows: [['Shift', 'Constrain (square box, 45° wall, aspect ratio, 15° rotation)'], ['Ctrl / Cmd', 'Bypass grid snapping'], ['Enter / double-click', 'Finish polygon'], ['Esc', 'Cancel']] },
];

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) || el.isContentEditable);
};

export function installShortcuts(ed: Editor): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (isTyping(e.target)) return;
    if (uiStore.dialog || uiStore.confirm) { if (e.key === 'Escape' && !uiStore.confirm) uiStore.close(); return; }
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (k === 'tab' && !mod && !e.altKey && !e.shiftKey) { e.preventDefault(); uiStore.toggleSide('right'); return; }

    if (!mod && !e.altKey && ed.tools[ed.tool].key?.(ed, e)) { e.preventDefault(); return; }

    if (mod) {
      const handled = (fn: () => void) => { e.preventDefault(); fn(); };
      switch (k) {
        case 'z': return handled(() => (e.shiftKey ? ed.redo() : ed.undo()));
        case 'y': return handled(() => ed.redo());
        case 'c': return handled(() => ed.copy());
        case 'x': return handled(() => ed.cut());
        case 'v': return handled(() => ed.paste());
        case 'd': return handled(() => ed.duplicateSelection());
        case 'a': return handled(() => ed.selectAll());
        case 's': return handled(() => void saveProject(ed, e.shiftKey));
        case 'o': return handled(() => void openProject(ed));
        case 'n': return handled(() => void newProject(ed));
        case 'i': return handled(() => uiStore.open('import'));
        case 'e': return handled(() => uiStore.open('export'));
        case ']': return handled(() => ed.reorderSelected(e.shiftKey ? 'front' : 'forward'));
        case '[': return handled(() => ed.reorderSelected(e.shiftKey ? 'back' : 'backward'));
      }
      return;
    }
    if (e.altKey) return;

    if (TOOL_KEYS[k] && !(k === 'l' && e.shiftKey)) { ed.setTool(TOOL_KEYS[k]); return; }
    switch (k) {
      case 'l': ed.view.showLighting = !ed.view.showLighting; ed.emit('view'); break; // Shift+L
      case 'g': ed.view.showGrid = !ed.view.showGrid; ed.emit('view'); break;
      case '0': ed.fitToScreen(); break;
      case '1': ed.setZoom(1); break;
      case '=': case '+': ed.zoomAt(ed.viewport.w / 2, ed.viewport.h / 2, 1.25); break;
      case '-': case '_': ed.zoomAt(ed.viewport.w / 2, ed.viewport.h / 2, 0.8); break;
      case 'delete': case 'backspace': if (ed.selection.length) { e.preventDefault(); ed.deleteSelection(); } break;
      case '[': case ']': {
        const d = k === ']' ? 15 : -15;
        ed.options.stampRotation = (ed.options.stampRotation + d + 360) % 360;
        ed.mutateSelected((el) => { if (el.type === 'stamp' || el.type === 'stairs') el.rotation = ((el.rotation || 0) + d + 360) % 360; });
        if (ed.selectedElements().some((el) => el.type === 'stamp' || el.type === 'stairs')) ed.commit();
        ed.emit('tool');
        break;
      }
      case 'pageup': e.preventDefault(); ed.switchLevel(ed.levelIndex + 1); break;
      case 'pagedown': e.preventDefault(); ed.switchLevel(ed.levelIndex - 1); break;
      case 'escape': ed.tools[ed.tool].cancel?.(ed); ed.clearSelection(); break;
      case 'f1': e.preventDefault(); uiStore.open('shortcuts'); break;
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

export { loadSample };
