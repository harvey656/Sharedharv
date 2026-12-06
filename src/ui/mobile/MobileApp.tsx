import { useEffect, useRef, useState } from 'preact/hooks';
import { useEditor, useTopics } from '../hooks';
import { useStore } from './use-store';
import { mobile, type SheetId } from './store';
import { TOOLS } from '../Toolbar';
import { OptionsBar } from '../OptionsBar';
import { Viewport } from '../Viewport';
import { LevelTabs } from '../StatusBar';
import { PANELS } from '../dock/Dock';
import { PANEL_TITLES, PANEL_IDS } from '../dock/model';
import { buildMenus } from '../MenuBar';
import { levelCount } from '../../core/levels';
import { BoxSelect, ChevronDown, ChevronUp, Maximize, Menu, Redo2, Undo2, X, LayersIcon } from '../icons';

function TopBar() {
  const ed = useEditor();
  useTopics(ed, 'history', 'meta', 'doc');
  useStore(mobile);
  return (
    <header class="m-top">
      <button class="m-btn" aria-label="Menu" onClick={() => mobile.toggle('menu')}><Menu size={22} /></button>
      <button class="m-title" onClick={() => mobile.open(null)} aria-label="Map title"><span>{ed.doc.title}</span>{ed.dirty && <i class="dirty">●</i>}</button>
      <button class="m-btn" aria-label="Undo" disabled={!ed.history.canUndo} onClick={() => ed.undo()}><Undo2 size={21} /></button>
      <button class="m-btn" aria-label="Redo" disabled={!ed.history.canRedo} onClick={() => ed.redo()}><Redo2 size={21} /></button>
      <button class={`m-btn ${mobile.sheet && mobile.sheet !== 'menu' && mobile.sheet !== 'tools' ? 'on' : ''}`} aria-label="Panels" onClick={() => mobile.toggle(mobile.sheet && PANEL_IDS.includes(mobile.sheet as never) ? mobile.sheet : 'assets')}><LayersIcon size={21} /></button>
    </header>
  );
}

function Options() {
  const ed = useEditor();
  useTopics(ed, 'tool', 'selection', 'view');
  return (
    <div class="m-options">
      {ed.tool === 'select' && (
        <button class={`m-chip ${ed.multiSelect ? 'on' : ''}`} aria-pressed={ed.multiSelect} onClick={() => { ed.multiSelect = !ed.multiSelect; ed.emit('selection'); }}><BoxSelect size={16} /> Multi</button>
      )}
      <OptionsBar />
      <button class="m-chip" aria-label="Fit map" onClick={() => ed.fitToScreen()}><Maximize size={16} /></button>
    </div>
  );
}

function ToolBar() {
  const ed = useEditor();
  useTopics(ed, 'tool');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector('.active')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [ed.tool]);
  return (
    <nav class="m-tools" ref={ref} aria-label="Tools">
      {TOOLS.map(({ id, label, Icon }) => (
        <button key={id} class={`m-tool ${ed.tool === id ? 'active' : ''}`} aria-label={label} aria-pressed={ed.tool === id} data-tool={id} onClick={() => ed.setTool(id)}>
          <Icon size={22} />
        </button>
      ))}
    </nav>
  );
}

function MenuSheet() {
  const ed = useEditor();
  useTopics(ed, 'history', 'view', 'selection', 'doc');
  const [open, setOpen] = useState<string | null>(null);
  const menus = buildMenus(ed).filter((m) => m.label !== 'Layer' || true);
  return (
    <div class="m-menu">
      {menus.map((m) => (
        <section key={m.label}>
          <button class="m-menu-head" aria-expanded={open === m.label} onClick={() => setOpen(open === m.label ? null : m.label)}>{m.label}<ChevronDown size={18} class={open === m.label ? 'flip' : ''} /></button>
          {open === m.label && m.items.map((it, j) => it.sep ? <hr key={j} /> : (
            <button key={it.label} class="m-menu-item" disabled={it.enabled === false} onClick={() => { mobile.open(null); it.run?.(); }}>
              <span class="chk">{it.checked ? '✓' : ''}</span>{it.label}
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}

function Sheet() {
  const ed = useEditor();
  useStore(mobile);
  const s = mobile.sheet;
  const drag = useRef<{ y: number; tall: boolean } | null>(null);
  useEffect(() => { if (s && s !== 'menu') ed.emit('view'); }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;
  const isPanel = (PANEL_IDS as string[]).includes(s);
  return (
    <div class={`m-sheet ${mobile.tall ? 'tall' : ''}`} role="dialog" aria-label={isPanel ? PANEL_TITLES[s as keyof typeof PANEL_TITLES] : 'Menu'}>
      <div class="m-grab"
        onPointerDown={(e) => { drag.current = { y: e.clientY, tall: mobile.tall }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { const d = drag.current; if (!d) return; const dy = e.clientY - d.y; if (dy < -40 && !mobile.tall) { mobile.setTall(true); d.y = e.clientY; } else if (dy > 60) { if (mobile.tall) mobile.setTall(false); else mobile.open(null); drag.current = null; } }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
      ><i /></div>
      <div class="m-sheet-head">
        {isPanel ? (
          <div class="m-tabs" role="tablist">
            {PANEL_IDS.map((p) => <button key={p} role="tab" aria-selected={s === p} class={s === p ? 'active' : ''} onClick={() => mobile.open(p)}>{PANEL_TITLES[p]}</button>)}
          </div>
        ) : <b>Menu</b>}
        <button class="m-btn" aria-label={mobile.tall ? 'Shrink' : 'Expand'} onClick={() => mobile.setTall(!mobile.tall)}>{mobile.tall ? <ChevronDown size={20} /> : <ChevronUp size={20} />}</button>
        <button class="m-btn" aria-label="Close" onClick={() => mobile.open(null)}><X size={20} /></button>
      </div>
      <div class="m-sheet-body dock-pane">{isPanel ? PANELS[s as keyof typeof PANELS]() : <MenuSheet />}</div>
    </div>
  );
}

export function MobileShell() {
  const ed = useEditor();
  useTopics(ed, 'doc');
  // Selecting something reveals its properties only on request; tapping empty map or switching tools never hides the sheet unexpectedly.
  return (
    <div class="m-app">
      <TopBar />
      {levelCount(ed.doc) > 1 && <div class="m-levels"><LevelTabs /></div>}
      <div class="m-mid">
        <div class="m-body">
          <main class="m-main"><Viewport /></main>
          <Sheet />
        </div>
        <Options />
        <ToolBar />
      </div>
    </div>
  );
}
export type { SheetId };
