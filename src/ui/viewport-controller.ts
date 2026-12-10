import { setMaskListener } from '../render/masks';
import { diag } from '../core/diag';
import type { Editor } from '../core/editor';
import { renderScene } from '../render/scene';
import { setLightingInteractive } from '../render/lighting';
import { layersOfLevel } from '../core/levels';
import { drawOverlay } from '../render/overlay';
import type { Pointer } from '../tools';
import { clamp } from '../core/geometry';
import { device } from './device';
import { mobile } from './mobile/store';

/**
 * Owns the <canvas>: sizing for HiDPI, on-demand repainting, and translating pointer/wheel/touch input
 * into tool calls and camera moves. Painting only happens when something changed (the original
 * redrew every frame forever, which pinned a CPU core while idle).
 */
const LOUPE_TOOLS = new Set(['box', 'ellipse', 'polygon', 'wall', 'wallbox', 'portal', 'stairs', 'stamp', 'light', 'label', 'ruler', 'fx']);

export class ViewportController {
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private panning: { sx: number; sy: number; camX: number; camY: number } | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { dist: number; cx: number; cy: number } | null = null;
  private toolActive = false;
  private kinds = new Map<number, string>();
  private multi: { t: number; max: number; x0: number; y0: number; x: number; y: number; moved: boolean } | null = null;
  private press: { id: number; x: number; y: number; timer: number } | null = null;
  private penAt = -1e9;
  private loupeEl: HTMLCanvasElement;
  private loupeAt: { x: number; y: number; sx: number; sy: number } | null = null;
  spaceDown = false;
  private ro: ResizeObserver;
  private cleanup: (() => void)[] = [];

  constructor(private ed: Editor, private canvas: HTMLCanvasElement, private host: HTMLElement) {
    this.ctx = canvas.getContext('2d')!;
    ed.invalidate = () => this.schedule();
    setMaskListener(() => this.schedule());
    this.loupeEl = document.createElement('canvas');
    this.loupeEl.className = 'loupe';
    this.loupeEl.hidden = true;
    host.appendChild(this.loupeEl);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();

    const on = <K extends keyof HTMLElementEventMap>(t: HTMLElement | Window | Document, ev: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(ev, fn as EventListener, opts);
      this.cleanup.push(() => t.removeEventListener(ev, fn as EventListener, opts));
    };
    on(canvas, 'pointerdown', this.onDown);
    on(canvas, 'pointermove', this.onMove);
    on(canvas, 'pointerup', this.onUp);
    on(canvas, 'pointercancel', this.onUp);
    on(canvas, 'dblclick', this.onDbl);
    on(canvas, 'wheel', this.onWheel, { passive: false });
    on(canvas, 'contextmenu', ((e: Event) => e.preventDefault()) as never);
    on(window, 'keydown', this.onKey);
    on(window, 'keyup', this.onKey);
    on(window, 'blur', (() => { this.spaceDown = false; }) as never);
    this.schedule();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.loupeEl.remove();
    if (this.press) clearTimeout(this.press.timer);
    this.cleanup.forEach((f) => f());
    this.ed.invalidate = () => {};
  }

  private resize() {
    const r = this.host.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(r.width)), h = Math.max(1, Math.floor(r.height));
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ed.setViewport(w, h);
    this.schedule();
  }

  schedule() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); });
  }

  /** Public for tests and screenshots. */
  paint() {
    const { ed, ctx } = this;
    const f0 = diag.on ? performance.now() : 0;
    if (diag.on) diag.beginFrame();
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr * ed.view.zoom, 0, 0, dpr * ed.view.zoom, dpr * ed.view.camX, dpr * ed.view.camY);
    renderScene(ctx, ed.doc, ed.assets, {
      showGrid: ed.view.showGrid, showLighting: ed.view.showLighting, backdrop: true, preview: ed.preview, pass: ed.soloPass(),
      underlay: ed.view.showBelow && ed.levelIndex > 0 ? layersOfLevel(ed.doc, ed.levelIndex - 1) : null,
    });
    const o0 = diag.on ? performance.now() : 0;
    drawOverlay(ctx, ed, ed.view.zoom);
    if (diag.on) { diag.phase('overlay', performance.now() - o0); diag.endFrame(performance.now() - f0); }
    this.drawLoupe();
    this.canvas.style.cursor = this.panning ? 'grabbing' : this.spaceDown ? 'grab' : ed.tools[ed.tool].cursor(ed);
  }

  // ------------------------------------------------------------ input
  private pointerFrom(e: PointerEvent): Pointer {
    const rect = this.canvas.getBoundingClientRect();
    const screen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const raw = this.ed.screenToWorld(screen.x, screen.y);
    const free = e.ctrlKey || e.metaKey;
    const smart = ['box', 'wallbox', 'ellipse', 'wall', 'polygon', 'stamp', 'stairs', 'fx', 'light', 'ruler'].includes(this.ed.tool);
    if (free || !smart) this.ed.setGuides(null);
    return {
      screen, raw, world: free ? raw : smart ? this.ed.snapSmart(raw) : this.ed.snapPoint(raw),
      shift: e.shiftKey, pen: e.pointerType === 'pen', ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, free, button: e.button, pressure: e.pressure || 0.5,
    };
  }

  private onDown = (e: PointerEvent) => {
    // Palm rejection: while a stylus is in use, resting-hand touches are ignored.
    if (e.pointerType === 'pen') this.penAt = performance.now();
    else if (e.pointerType === 'touch' && performance.now() - this.penAt < 1200 && this.pointers.size === 0) return;
    this.ed.snapReach = e.pointerType === 'mouse' ? 8 : 18;
    setLightingInteractive(true);
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.kinds.set(e.pointerId, e.pointerType);
    this.cancelPress();

    // Multi-finger taps/swipes: 3 fingers undo, 4 fingers redo.
    if (this.pointers.size >= 3 && e.pointerType === 'touch') {
      if (this.toolActive) { this.ed.tools[this.ed.tool].cancel?.(this.ed); this.toolActive = false; }
      this.pinch = null; this.panning = null; this.hideLoupe();
      const c = this.centroid();
      if (!this.multi) this.multi = { t: performance.now(), max: this.pointers.size, x0: c.x, y0: c.y, x: c.x, y: c.y, moved: false };
      else this.multi.max = Math.max(this.multi.max, this.pointers.size);
      return;
    }

    if (this.pointers.size === 2) { // second finger: cancel the tool, start pinch
      if (this.toolActive) { this.ed.tools[this.ed.tool].cancel?.(this.ed); this.toolActive = false; }
      this.beginPinch();
      return;
    }
    const wantsPan = e.button === 1 || (e.button === 0 && (e.altKey || this.spaceDown || this.ed.tool === 'pan'));
    if (wantsPan) {
      const rect = this.canvas.getBoundingClientRect();
      this.panning = { sx: e.clientX - rect.left, sy: e.clientY - rect.top, camX: this.ed.view.camX, camY: this.ed.view.camY };
      e.preventDefault();
      return;
    }
    if (e.button !== 0 && e.button !== 2) return;
    const p = this.pointerFrom(e);
    this.ed.cursor = p.raw;
    this.toolActive = true;
    this.ed.tools[this.ed.tool].down(this.ed, p);
    if (e.pointerType === 'touch') {
      this.loupeAt = null;
      if (device.form === 'phone' || device.touch) {
        const id = e.pointerId, x = e.clientX, y = e.clientY;
        this.press = { id, x, y, timer: window.setTimeout(() => this.longPress(p, x, y), 520) };
      }
    }
    this.schedule();
  };

  private centroid() {
    const pts = [...this.pointers.values()];
    return { x: pts.reduce((a, q) => a + q.x, 0) / pts.length, y: pts.reduce((a, q) => a + q.y, 0) / pts.length };
  }
  private cancelPress() { if (this.press) { clearTimeout(this.press.timer); this.press = null; } }
  private longPress(p: Pointer, x: number, y: number) {
    this.press = null;
    const t = this.ed.tool;
    if (t !== 'select' && t !== 'pan') return;
    if (this.toolActive) { this.ed.tools[t].cancel?.(this.ed); this.toolActive = false; }
    try { navigator.vibrate?.(12); } catch { /* ignore */ }
    mobile.openMenu({ x, y, wx: p.raw.x, wy: p.raw.y });
  }

  private hideLoupe() { this.loupeAt = null; this.loupeEl.hidden = true; }
  /** Magnifier above the finger while placing points, with the snapped target marked. */
  private drawLoupe() {
    const L = this.loupeAt;
    if (!L) { this.loupeEl.hidden = true; return; }
    const size = 112, zoom = 2.2, dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = this.loupeEl;
    if (c.width !== size * dpr) { c.width = c.height = size * dpr; c.style.width = c.style.height = `${size}px`; }
    const host = this.host.getBoundingClientRect();
    const g = c.getContext('2d')!;
    const src = size / zoom, cw = this.canvas.width / (window.devicePixelRatio || 1);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    g.save();
    g.beginPath(); g.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#222'; g.fillRect(0, 0, size, size);
    const k = this.canvas.width / cw;
    g.drawImage(this.canvas, (L.sx - src / 2) * k, (L.sy - src / 2) * k, src * k, src * k, 0, 0, size, size);
    const sn = this.ed.worldToScreen(this.ed.cursorSnap.x, this.ed.cursorSnap.y);
    const mx = size / 2 + (sn.x - L.sx) * zoom, my = size / 2 + (sn.y - L.sy) * zoom;
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.shadowColor = '#000'; g.shadowBlur = 2;
    g.beginPath(); g.moveTo(mx - 9, my); g.lineTo(mx + 9, my); g.moveTo(mx, my - 9); g.lineTo(mx, my + 9); g.stroke();
    g.restore();
    g.strokeStyle = '#e8c872'; g.lineWidth = 2; g.beginPath(); g.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2); g.stroke();
    const left = clamp(L.sx - size / 2, 4, host.width - size - 4);
    const above = L.sy - size - 56 >= 4;
    c.style.left = `${left}px`;
    c.style.top = `${above ? L.sy - size - 56 : Math.min(host.height - size - 4, L.sy + 70)}px`;
    c.hidden = false;
  }

  private onMove = (e: PointerEvent) => {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.press && e.pointerId === this.press.id && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > 10) this.cancelPress();
    if (this.multi) {
      const c = this.centroid(); this.multi.x = c.x; this.multi.y = c.y;
      if (Math.hypot(c.x - this.multi.x0, c.y - this.multi.y0) > 14) this.multi.moved = true;
      return;
    }
    if (this.pointers.size >= 2) { this.updatePinch(); return; }

    const rect = this.canvas.getBoundingClientRect();
    if (this.panning) {
      this.ed.view.camX = this.panning.camX + (e.clientX - rect.left - this.panning.sx);
      this.ed.view.camY = this.panning.camY + (e.clientY - rect.top - this.panning.sy);
      this.ed.emit('view');
      return;
    }
    const tool = this.ed.tools[this.ed.tool];
    const samples = this.toolActive ? (e.getCoalescedEvents?.() ?? []) : [];
    const list = samples.length ? samples : [e];
    let p = this.pointerFrom(e);
    for (const s of list) { p = this.pointerFrom(s); tool.move(this.ed, p); }
    this.ed.cursor = p.raw;
    this.ed.cursorSnap = p.world;
    if (this.toolActive && e.pointerType === 'touch' && LOUPE_TOOLS.has(this.ed.tool)) {
      const r = this.canvas.getBoundingClientRect();
      this.loupeAt = { x: e.clientX, y: e.clientY, sx: e.clientX - r.left, sy: e.clientY - r.top };
      this.schedule();
    }
    this.ed.emit('cursor');
    if (tool.overlay) this.schedule();
    this.canvas.style.cursor = this.spaceDown ? 'grab' : tool.cursor(this.ed);
  };

  private onUp = (e: PointerEvent) => {
    if (this.pointers.size <= 1) { setLightingInteractive(false); this.schedule(); }
    this.cancelPress();
    this.pointers.delete(e.pointerId);
    this.kinds.delete(e.pointerId);
    if (this.multi) {
      if (this.pointers.size === 0) this.finishMulti();
      if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
      return;
    }
    this.hideLoupe();
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (this.pinch) { if (this.pointers.size < 2) this.pinch = null; return; }
    if (this.panning) { this.panning = null; this.schedule(); return; }
    if (!this.toolActive) return;
    this.toolActive = false;
    this.ed.tools[this.ed.tool].up(this.ed, this.pointerFrom(e));
    if (this.ed.tool === 'select') this.ed.setGuides(null);
    this.schedule();
  };

  private finishMulti() {
    const m = this.multi!; this.multi = null;
    const dx = m.x - m.x0, ed = this.ed;
    const quick = performance.now() - m.t < 420;
    if (m.moved && Math.abs(dx) > 60 && m.max >= 3) { if (dx < 0) ed.undo(); else ed.redo(); }
    else if (!m.moved && quick) { if (m.max >= 4) ed.redo(); else ed.undo(); }
    else return;
    ed.toast(m.max >= 4 || dx > 0 && m.moved ? 'Redo' : 'Undo');
  }

  private onDbl = (e: MouseEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    const raw = this.ed.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const free = e.ctrlKey || e.metaKey;
    this.ed.tools[this.ed.tool].dblclick?.(this.ed, {
      screen: { x: e.clientX - rect.left, y: e.clientY - rect.top }, raw, world: free ? raw : this.ed.snapPoint(raw),
      shift: e.shiftKey, ctrl: free, alt: e.altKey, free, button: 0, pressure: 0.5,
    });
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    if (e.shiftKey && !e.ctrlKey) { this.ed.panBy(-(e.deltaX || e.deltaY), 0); return; }
    const k = e.deltaMode === 1 ? 33 : 1; // lines -> px
    const factor = Math.exp(clamp(-e.deltaY * k * (e.ctrlKey ? 0.01 : 0.0015), -0.5, 0.5));
    this.ed.zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
  };

  private onKey = (e: KeyboardEvent) => {
    if (e.code !== 'Space') return;
    const t = e.target as HTMLElement | null;
    if (t && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(t.tagName)) return;
    this.spaceDown = e.type === 'keydown';
    if (e.type === 'keydown') e.preventDefault();
    this.schedule();
  };

  // ------------------------------------------------------------ touch pinch
  private pinchState() {
    const [a, b] = [...this.pointers.values()];
    const rect = this.canvas.getBoundingClientRect();
    return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2 - rect.left, cy: (a.y + b.y) / 2 - rect.top };
  }
  private beginPinch() { this.pinch = this.pinchState(); }
  private updatePinch() {
    if (!this.pinch) return;
    const cur = this.pinchState();
    this.ed.panBy(cur.cx - this.pinch.cx, cur.cy - this.pinch.cy);
    this.ed.zoomAt(cur.cx, cur.cy, cur.dist / this.pinch.dist);
    this.pinch = cur;
  }
}
