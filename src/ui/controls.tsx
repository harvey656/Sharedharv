import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

/** onLive fires while dragging/typing (no undo step); onCommit fires once when the edit finishes. */
interface Live<T> { value: T; onLive?: (v: T) => void; onCommit: (v: T) => void }

export function Slider({ value, min, max, step = 1, onLive, onCommit, format, label, width }: Live<number> & {
  min: number; max: number; step?: number; format?: (v: number) => string; label?: string; width?: number;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <label class="ctl slider" style={width ? { width: `${width}px` } : undefined}>
      {label && <span class="ctl-label">{label}</span>}
      <input
        type="range" min={min} max={max} step={step} value={v}
        onInput={(e) => { const n = parseFloat((e.target as HTMLInputElement).value); setV(n); onLive?.(n); }}
        onChange={(e) => onCommit(parseFloat((e.target as HTMLInputElement).value))}
      />
      <span class="ctl-val mono">{format ? format(v) : v}</span>
    </label>
  );
}

export function NumField({ value, onLive, onCommit, min, max, step = 1, label, width = 64, suffix }: Live<number> & {
  min?: number; max?: number; step?: number; label?: string; width?: number; suffix?: string;
}) {
  const [text, setText] = useState(String(round(value)));
  useEffect(() => setText(String(round(value))), [value]);
  const parse = (s: string) => {
    let n = parseFloat(s);
    if (!Number.isFinite(n)) return null;
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    return n;
  };
  const bump = (d: number) => { const n = parse(String(round((parseFloat(text) || 0) + d * step))); if (n !== null) { setText(String(round(n))); onLive?.(n); onCommit(n); } };
  return (
    <label class="ctl num">
      {label && <span class="ctl-label">{label}</span>}
      <button type="button" class="num-step" tabIndex={-1} aria-label="Decrease" onClick={(e) => { e.preventDefault(); bump(-1); }}>−</button>
      <input
        class="ps-input mono" type="number" inputMode={step % 1 ? 'decimal' : 'numeric'} style={{ width: `${width}px` }} value={text} min={min} max={max} step={step}
        onInput={(e) => { const s = (e.target as HTMLInputElement).value; setText(s); const n = parse(s); if (n !== null) onLive?.(n); }}
        onChange={(e) => { const n = parse((e.target as HTMLInputElement).value); if (n === null) setText(String(round(value))); else onCommit(n); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
      <button type="button" class="num-step" tabIndex={-1} aria-label="Increase" onClick={(e) => { e.preventDefault(); bump(1); }}>+</button>
      {suffix && <span class="ctl-suffix">{suffix}</span>}
    </label>
  );
}
const round = (n: number) => Math.round(n * 100) / 100;

export function Check({ checked, onChange, label, title }: { checked: boolean; onChange: (v: boolean) => void; label: ComponentChildren; title?: string }) {
  return (
    <label class="ctl check" title={title}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Select<T extends string>({ value, options, onChange, label, width }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label?: string; width?: number;
}) {
  return (
    <label class="ctl select">
      {label && <span class="ctl-label">{label}</span>}
      <select class="ps-input" value={value} style={width ? { width: `${width}px` } : undefined} onChange={(e) => onChange((e.target as HTMLSelectElement).value as T)}>
        {options.map((o) => <option value={o.value} key={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function ColorField({ value, onLive, onCommit, label }: Live<string> & { label?: string }) {
  return (
    <label class="ctl color">
      {label && <span class="ctl-label">{label}</span>}
      <input
        type="color" value={value}
        onInput={(e) => onLive?.((e.target as HTMLInputElement).value)}
        onChange={(e) => onCommit((e.target as HTMLInputElement).value)}
      />
    </label>
  );
}

export function IconButton({ title, onClick, active, disabled, children, class: cls }: {
  title: string; onClick: () => void; active?: boolean; disabled?: boolean; children: ComponentChildren; class?: string;
}) {
  return (
    <button type="button" class={`icon-btn ${active ? 'active' : ''} ${cls ?? ''}`} title={title} aria-label={title} aria-pressed={active} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

export function Modal({ title, onClose, children, footer, width = 520 }: {
  title: string; onClose: () => void; children: ComponentChildren; footer?: ComponentChildren; width?: number;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div class="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="modal" role="dialog" aria-modal="true" aria-label={title} style={{ width: `${width}px` }}>
        <header class="modal-head"><h2>{title}</h2><button class="icon-btn" aria-label="Close" onClick={onClose}>✕</button></header>
        <div class="modal-body">{children}</div>
        {footer && <footer class="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}
