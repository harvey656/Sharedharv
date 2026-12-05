import { defaultLayout, normalizeLayout, type Layout } from './model';

const KEY = 'dsp.layout.v1';

/** Observable holder for the panel layout, persisted per user. */
class DockStore {
  layout: Layout;
  /** Live drag feedback: ghost label + highlighted drop rectangle (viewport pixels). */
  drag: { label: string; x: number; y: number; zone: { x: number; y: number; w: number; h: number } | null } | null = null;
  private fns = new Set<() => void>();

  constructor() {
    let raw: unknown = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { /* ignore */ }
    this.layout = raw ? normalizeLayout(raw) : defaultLayout();
  }
  subscribe = (fn: () => void) => { this.fns.add(fn); return () => { this.fns.delete(fn); }; };
  private emit() { this.fns.forEach((f) => f()); }

  set(l: Layout) {
    if (l === this.layout) return;
    this.layout = l;
    try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* storage full or disabled */ }
    this.emit();
  }
  reset() { this.set(defaultLayout()); }
  setDrag(d: DockStore['drag']) { this.drag = d; this.emit(); }
}
export const dockStore = new DockStore();
