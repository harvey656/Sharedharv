import type { PanelId } from '../dock/model';

export type SheetId = PanelId | 'menu' | 'tools';
export interface ContextMenu { x: number; y: number; wx: number; wy: number }

/** UI-only state for the touch layout: which sheet is open, the long-press menu, the nudge pad. */
class MobileStore {
  sheet: SheetId | null = null;
  tall = false;
  menu: ContextMenu | null = null;
  nudge = false;
  private fns = new Set<() => void>();
  subscribe = (fn: () => void) => { this.fns.add(fn); return () => { this.fns.delete(fn); }; };
  private emit() { this.fns.forEach((f) => f()); }
  open(s: SheetId | null) { this.sheet = s; if (!s) this.tall = false; this.menu = null; this.emit(); }
  toggle(s: SheetId) { this.open(this.sheet === s ? null : s); }
  setTall(b: boolean) { this.tall = b; this.emit(); }
  openMenu(m: ContextMenu | null) { this.menu = m; this.emit(); }
  setNudge(b: boolean) { this.nudge = b; this.emit(); }
}
export const mobile = new MobileStore();
