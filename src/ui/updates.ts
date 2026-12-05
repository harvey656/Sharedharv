import type { UpdateState } from '../io/platform';
import { uiStore } from './ui-store';

/** Shared, observable copy of the main process's update state (Electron only). */
class UpdateStore {
  state: UpdateState | null = null;
  private fns = new Set<() => void>();
  private promptedFor = '';
  subscribe = (fn: () => void) => { this.fns.add(fn); return () => { this.fns.delete(fn); }; };
  set(s: UpdateState) {
    const was = this.state?.status;
    this.state = s;
    this.fns.forEach((f) => f());
    // A background check that finds something opens the dialog once per version.
    if (s.status === 'available' && was !== 'available' && s.version !== this.promptedFor && !uiStore.dialog && !uiStore.confirm) {
      this.promptedFor = s.version;
      uiStore.open('update');
    }
  }
}
export const updateStore = new UpdateStore();

export function initUpdates(): void {
  const u = window.dsp?.updater;
  if (!u) return;
  u.onState((s) => updateStore.set(s));
  void u.get().then((s) => updateStore.set(s));
}
