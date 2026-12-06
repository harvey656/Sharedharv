/** Which layout to show: phone (compact, touch) or desktop/tablet (docked panels). Re-evaluated on resize and rotation. */
export type Form = 'phone' | 'desktop';

declare global { interface Window { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } } }

class Device {
  form: Form = 'desktop';
  touch = false;
  portrait = false;
  native = false;
  private fns = new Set<() => void>();
  private forced: Form | null = null;

  constructor() {
    try {
      const q = new URLSearchParams(location.search).get('ui');
      const s = localStorage.getItem('dsp.form');
      this.forced = q === 'phone' || q === 'desktop' ? q : s === 'phone' || s === 'desktop' ? s : null;
    } catch { /* ignore */ }
    this.native = !!window.Capacitor?.isNativePlatform?.();
    this.refresh();
    addEventListener('resize', () => this.refresh());
    addEventListener('orientationchange', () => setTimeout(() => this.refresh(), 150));
  }
  subscribe(fn: () => void) { this.fns.add(fn); return () => { this.fns.delete(fn); }; }
  force(f: Form | null) { this.forced = f; try { if (f) localStorage.setItem('dsp.form', f); else localStorage.removeItem('dsp.form'); } catch { /* ignore */ } this.refresh(); }
  refresh() {
    const w = innerWidth, h = innerHeight;
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.touch = coarse || navigator.maxTouchPoints > 0 && !matchMedia('(hover: hover)').matches;
    this.portrait = h >= w;
    const small = Math.min(w, h) < 600 || (coarse && w < 760);
    const form: Form = this.forced ?? (small ? 'phone' : 'desktop');
    const changed = form !== this.form;
    this.form = form;
    const root = document.documentElement;
    root.classList.toggle('form-phone', form === 'phone');
    root.classList.toggle('touch', this.touch);
    root.classList.toggle('portrait', this.portrait);
    if (changed || true) this.fns.forEach((f) => f());
  }
}
export const device = new Device();
