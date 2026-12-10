import type { PackKind } from '../core/packs';
import type { AssetCategory } from '../core/types';
import type { ImportEntry } from '../assets/importing';

export type DialogId = 'new' | 'import' | 'export' | 'settings' | 'shortcuts' | 'about' | 'update' | 'sheet' | 'diag' | 'mapgen' | 'library' | 'perf' | 'fxdefaults';

export interface ConfirmRequest {
  title: string;
  message: string;
  buttons: { id: string; label: string; primary?: boolean; danger?: boolean }[];
  resolve: (id: string) => void;
}

export interface ImportSettings {
  category: AssetCategory | 'auto'; folder: string; name: string; blocksLight: boolean; tileSquares: number;
  pack: PackKind; sliceCols: number; sliceRows: number;
}

/** Tiny observable for UI-only state (which dialog is open, last import settings). */
class UIStore {
  dialog: DialogId | null = null;
  confirm: ConfirmRequest | null = null;
  importSettings: ImportSettings = { category: 'tiles', folder: '', name: '', blocksLight: true, tileSquares: 2, pack: 'auto', sliceCols: 1, sliceRows: 1 };
  /** Files waiting in the import dialog, and per-group category overrides ('skip' leaves a group out). */
  staged: ImportEntry[] = [];
  groupCat: Record<string, AssetCategory | 'auto' | 'skip'> = {};
  reading = false;
  /** The image the sprite-sheet dialog is slicing. */
  sheetFile: File | null = null;
  /** The FX asset whose defaults are being edited. */
  fxAssetId: string | null = null;
  /** Side panels slid out of view (remembered between visits). */
  sideHidden: { left: boolean; right: boolean } = (() => { try { return { left: false, right: false, ...JSON.parse(localStorage.getItem('dsp.sideHidden') ?? '{}') }; } catch { return { left: false, right: false }; } })();
  toggleSide(side: 'left' | 'right') {
    this.sideHidden = { ...this.sideHidden, [side]: !this.sideHidden[side] };
    try { localStorage.setItem('dsp.sideHidden', JSON.stringify(this.sideHidden)); } catch { /* ignore */ }
    this.emit();
  }
  private fns = new Set<() => void>();

  subscribe = (fn: () => void) => { this.fns.add(fn); return () => { this.fns.delete(fn); }; };
  private emit() { this.fns.forEach((f) => f()); }

  setStaged(staged: ImportEntry[]) { this.staged = staged; this.emit(); }
  setGroupCat(group: string, c: AssetCategory | 'auto' | 'skip' | null) { const g = { ...this.groupCat }; if (c) g[group] = c; else delete g[group]; this.groupCat = g; this.emit(); }
  setReading(b: boolean) { this.reading = b; this.emit(); }
  clearStaged() { this.staged = []; this.groupCat = {}; this.emit(); }
  openSheet(f: File) { this.sheetFile = f; this.dialog = 'sheet'; this.emit(); }
  openFxDefaults(assetId: string) { this.fxAssetId = assetId; this.dialog = 'fxdefaults'; this.emit(); }
  open(id: DialogId) { this.dialog = id; this.emit(); }
  close() { this.dialog = null; this.emit(); }
  patchImport(p: Partial<ImportSettings>) { this.importSettings = { ...this.importSettings, ...p }; this.emit(); }

  ask(req: Omit<ConfirmRequest, 'resolve'>): Promise<string> {
    return new Promise((resolve) => {
      this.confirm = { ...req, resolve: (id) => { this.confirm = null; this.emit(); resolve(id); } };
      this.emit();
    });
  }
}
export const uiStore = new UIStore();
