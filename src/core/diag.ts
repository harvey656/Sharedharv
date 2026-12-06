// Diagnostics: timing spans, counters and an event log. Does nothing (one boolean check) until switched on in Help ▸ Diagnostics.
export interface LogEntry { t: number; cat: string; msg: string; ms?: number }

const KEY = 'dsp.diag';
const MAX_LOG = 600;

class Diag {
  on = false;
  hud = false;
  log: LogEntry[] = [];
  private t0 = performance.now();
  private fns = new Set<() => void>();
  /** Per-phase milliseconds for the latest painted frame, and the slowest elements in it. */
  phases: Record<string, number> = {};
  worst: { label: string; ms: number }[] = [];
  private frames: number[] = [];
  private elTimes = new Map<string, number>();
  longTasks = 0;
  slowFrames = 0;
  private spans = new Map<string, { n: number; total: number; max: number }>();

  constructor() {
    try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}'); this.on = !!s.on; this.hud = !!s.hud; } catch { /* default off */ }
    if (this.on) this.attach();
  }
  subscribe(fn: () => void): () => void { this.fns.add(fn); return () => this.fns.delete(fn); }
  private emit() { this.fns.forEach((f) => f()); }
  private save() { try { localStorage.setItem(KEY, JSON.stringify({ on: this.on, hud: this.hud })); } catch { /* ignore */ } }

  set(on: boolean) { this.on = on; if (on) { this.attach(); this.add('diag', 'diagnostics on'); } this.save(); this.emit(); }
  setHud(v: boolean) { this.hud = v; this.save(); this.emit(); }

  private attached = false;
  private attach() {
    if (this.attached) return;
    this.attached = true;
    addEventListener('error', (e) => this.add('error', `${e.message} (${e.filename?.split('/').pop() ?? ''}:${e.lineno})`));
    addEventListener('unhandledrejection', (e) => this.add('error', `unhandled rejection: ${String((e.reason as Error)?.message ?? e.reason)}`));
    try {
      new PerformanceObserver((list) => {
        for (const en of list.getEntries()) { this.longTasks++; if (this.on) this.add('longtask', 'main thread blocked', en.duration); }
      }).observe({ entryTypes: ['longtask'] });
    } catch { /* not supported */ }
  }

  add(cat: string, msg: string, ms?: number) {
    if (!this.on) return;
    this.log.push({ t: performance.now() - this.t0, cat, msg, ms: ms === undefined ? undefined : Math.round(ms * 10) / 10 });
    if (this.log.length > MAX_LOG) this.log.splice(0, this.log.length - MAX_LOG);
  }
  clear() { this.log = []; this.spans.clear(); this.longTasks = 0; this.slowFrames = 0; this.frames = []; this.emit(); }

  /** Times `fn`; entries slower than `warn` ms are logged, everything is totalled in the span table. */
  time<T>(name: string, fn: () => T, warn = 16, detail?: () => string): T {
    if (!this.on) return fn();
    const s = performance.now();
    try { return fn(); } finally { this.record(name, performance.now() - s, warn, detail); }
  }
  async timeAsync<T>(name: string, fn: () => Promise<T>, warn = 50, detail?: () => string): Promise<T> {
    if (!this.on) return fn();
    const s = performance.now();
    try { return await fn(); } finally { this.record(name, performance.now() - s, warn, detail); }
  }
  private record(name: string, ms: number, warn: number, detail?: () => string) {
    const sp = this.spans.get(name) ?? { n: 0, total: 0, max: 0 };
    sp.n++; sp.total += ms; sp.max = Math.max(sp.max, ms); this.spans.set(name, sp);
    if (ms >= warn) this.add('slow', `${name}${detail ? ' · ' + detail() : ''}`, ms);
  }
  summary(): { name: string; n: number; avg: number; max: number; total: number }[] {
    return [...this.spans].map(([name, s]) => ({ name, n: s.n, avg: s.total / s.n, max: s.max, total: s.total })).sort((a, b) => b.total - a.total);
  }

  // ---- frames
  beginFrame() { this.phases = {}; this.elTimes.clear(); }
  phase(name: string, ms: number) { this.phases[name] = (this.phases[name] ?? 0) + ms; }
  /** Called around each element's draw during a frame. */
  element(label: string, ms: number) { this.elTimes.set(label, (this.elTimes.get(label) ?? 0) + ms); }
  endFrame(total: number) {
    this.frames.push(total); if (this.frames.length > 120) this.frames.shift();
    this.worst = [...this.elTimes].map(([label, ms]) => ({ label, ms })).sort((a, b) => b.ms - a.ms).slice(0, 8);
    if (total > 50) { this.slowFrames++; this.add('frame', `slow frame · ${Object.entries(this.phases).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}${this.worst[0] ? ` · worst: ${this.worst[0].label} ${this.worst[0].ms.toFixed(1)}ms` : ''}`, total); }
  }
  frameStats(): { avg: number; max: number; p95: number; n: number } {
    const f = [...this.frames].sort((a, b) => a - b);
    if (!f.length) return { avg: 0, max: 0, p95: 0, n: 0 };
    return { avg: f.reduce((a, b) => a + b, 0) / f.length, max: f[f.length - 1], p95: f[Math.floor(f.length * 0.95)], n: f.length };
  }
}

export const diag = new Diag();
