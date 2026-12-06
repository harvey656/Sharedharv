import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AssetCategory } from '../../core/types';
import type { Asset } from '../../assets/asset';
import { useEditor, useTopics } from '../hooks';
import { uiStore } from '../ui-store';
import { ChevronsDownUp, ChevronsUpDown, ChevronDown, ChevronRight, Folder, FolderOpen, FolderPlus, Search, Star, Trash2, Upload, X } from '../icons';
import { assetPrefs } from '../../assets/prefs';
import { allElements } from '../../core/elements';

const RECENT_PER_TYPE = 10;
const TABS: { id: AssetCategory; label: string }[] = [
  { id: 'tiles', label: 'Floors' }, { id: 'walls', label: 'Walls' }, { id: 'objects', label: 'Objects' }, { id: 'lights', label: 'Lights' },
  { id: 'fx', label: 'FX' }, { id: 'portals', label: 'Doors' }, { id: 'stairs', label: 'Stairs' },
];

const GAP = 5, FOLDER_H = 26;
type VRow =
  | { k: 'f'; key: string; n: Node; depth: number; y: number; h: number }
  | { k: 'c'; key: string; assets: Asset[]; depth: number; cols: number; ch: number; y: number; h: number };

interface Node { name: string; path: string; children: Map<string, Node>; assets: Asset[] }
const newNode = (name: string, path: string): Node => ({ name, path, children: new Map(), assets: [] });

function buildTree(assets: Asset[], empty: string[]): Node {
  const root = newNode('', '');
  const ensure = (path: string) => {
    let n = root, acc = '';
    for (const seg of path.split('/').filter(Boolean)) {
      acc = acc ? `${acc}/${seg}` : seg;
      if (!n.children.has(seg)) n.children.set(seg, newNode(seg, acc));
      n = n.children.get(seg)!;
    }
    return n;
  };
  for (const a of assets) ensure(a.folder || 'Ungrouped').assets.push(a);
  for (const p of empty) ensure(p);
  return root;
}
const countAssets = (n: Node): number => n.assets.length + [...n.children.values()].reduce((s, c) => s + countAssets(c), 0);

export function AssetPanel() {
  const ed = useEditor();
  useTopics(ed, 'assets', 'tool');
  const [tab, setTab] = useState<AssetCategory>('tiles');
  const [recentView, setRecentView] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [, setPrefsTick] = useState(0);
  useEffect(() => assetPrefs.subscribe(() => setPrefsTick((n) => n + 1)), []);
  useEffect(() => ed.assets.onThumbs(() => setPrefsTick((n) => n + 1)), [ed]); // previews arrive after the cards are laid out

  // Follow the active tool: picking the wall tool shows wall assets, etc.
  useEffect(() => ed.on('tool', () => {
    const map: Partial<Record<string, AssetCategory>> = { box: 'tiles', polygon: 'tiles', terrain: 'tiles', wall: 'walls', wallbox: 'walls', stamp: 'objects', light: 'lights', fx: 'fx', portal: 'portals', stairs: 'stairs' };
    const c = map[ed.tool];
    if (c) setTab(c); // stays on the Recent tab if that is where you are
  }), [ed]);

  const q = query.trim().toLowerCase();
  const empty = ed.assets.emptyFolders.filter((f) => f.category === tab && !q).map((f) => f.path);
  const tree = useMemo(() => {
    const assets = ed.assets.list(tab).filter((a) => !q || a.name.toLowerCase().includes(q) || a.folder.toLowerCase().includes(q));
    return buildTree(assets, empty);
  }, [ed.assets.revision, empty.join('|'), tab, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = ed.assets.get(ed.selectedAsset[tab]);

  const allKeys = useMemo(() => {
    const keys: string[] = [];
    const walk = (n: Node) => { keys.push(`${tab}::${n.path}`); n.children.forEach(walk); };
    walk(tree);
    return keys;
  }, [tree, tab]);
  const anyOpen = allKeys.some((k) => !collapsed.has(k));
  const toggleAll = () => setCollapsed(anyOpen ? new Set(allKeys) : new Set());
  const toggle = (key: string) => setCollapsed((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  const importInto = (folder: string) => { uiStore.patchImport({ category: tab, folder, name: '' }); uiStore.open('import'); };

  const removeAsset = async (a: Asset) => {
    const used = allElements(ed.doc).filter((e) => ('assetId' in e && e.assetId === a.id) || ('wallAssetId' in e && e.wallAssetId === a.id)).length;
    if (used) {
      const r = await uiStore.ask({ title: 'Delete asset?', message: `“${a.name}” is used by ${used} element${used > 1 ? 's' : ''} in this map. They will show as placeholders.`, buttons: [{ id: 'no', label: 'Cancel' }, { id: 'yes', label: 'Delete asset', danger: true }] });
      if (r !== 'yes') return;
    }
    ed.assets.remove(a.id);
    ed.dirty = true; ed.emit('meta');
  };

  const removeFolder = async (n: Node) => {
    const r = await uiStore.ask({ title: 'Delete folder?', message: `Delete “${n.name}” and every imported asset inside it?`, buttons: [{ id: 'no', label: 'Cancel' }, { id: 'yes', label: 'Delete folder', danger: true }] });
    if (r === 'yes') { ed.assets.removeFolder(tab, n.path); ed.dirty = true; ed.emit('meta'); }
  };

  const hasCustom = (n: Node): boolean => n.assets.some((a) => !a.builtin) || ed.assets.emptyFolders.some((f) => f.category === tab && (f.path === n.path || f.path.startsWith(n.path + '/'))) || [...n.children.values()].some(hasCustom);

  const pick = (a: Asset) => { ed.chooseAsset(a); assetPrefs.touch(a.id); };
  // Double-click replaces the selected element's art when it is the same type; the first click of the pair has already switched tools, so go back.
  const replaceSelected = (a: Asset) => {
    if (!ed.selection.length || !ed.canApplyAsset(a)) return;
    ed.setTool('select');
    ed.applyAssetToSelection(a); assetPrefs.touch(a.id);
  };
  const renderCard = (a: Asset) => (
    <div key={a.id} class={`asset-card ${ed.selectedAsset[a.category] === a.id ? 'selected' : ''}`}>
      <button class="asset-btn" title={a.name} onClick={() => pick(a)} onDblClick={() => replaceSelected(a)} data-asset={a.id}>
        {(() => { const t = ed.assets.thumb(a); return t ? <img src={t} alt="" draggable={false} decoding="async" class={a.category === 'lights' ? 'light-thumb' : ''} /> : <span class="thumb-ph" />; })()}
        <span class="asset-name">{a.name}</span>
      </button>
      <button class={`asset-fav ${assetPrefs.isFav(a.id) ? 'on' : ''}`} title="Favourite" aria-label={`Favourite ${a.name}`} aria-pressed={assetPrefs.isFav(a.id)} onClick={() => assetPrefs.toggleFav(a.id)}><Star size={11} /></button>
      {!a.builtin && <button class="asset-del" title="Delete" aria-label={`Delete ${a.name}`} onClick={() => void removeAsset(a)}><X size={11} /></button>}
    </div>
  );

  const favs = assetPrefs.favs.map((id) => ed.assets.get(id)).filter((a): a is Asset => !!a && a.category === tab && (!q || a.name.toLowerCase().includes(q)));
  const quick = favs.slice(0, 12);

  // Recent tab: the newest few of each type, newest first.
  const recentAssets = assetPrefs.recent.map((id) => ed.assets.get(id)).filter((a): a is Asset => !!a && (!q || a.name.toLowerCase().includes(q)));
  const recentByType = TABS.map((t) => ({ ...t, assets: recentAssets.filter((a) => a.category === t.id).slice(0, RECENT_PER_TYPE) })).filter((g) => g.assets.length);

  // Virtualised tree: only rows near the viewport are rendered, so thousands of assets stay fast.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ w: 290, h: 400, top: 0 });
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView((v) => (v.w === el.clientWidth && v.h === el.clientHeight ? v : { ...v, w: el.clientWidth, h: el.clientHeight })));
    ro.observe(el);
    return () => ro.disconnect();
  }, [recentView]);

  // A new search or tab starts at the top (the old scroll position may not exist any more).
  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = 0; setView((v) => (v.top === 0 ? v : { ...v, top: 0 })); }, [q, tab, recentView]);

  const layout = useMemo(() => {
    const out: VRow[] = [];
    let y = 0;
    const cols = Math.max(2, Math.min(8, Math.floor(view.w / 96)));
    const walk = (n: Node, depth: number) => {
      const key = `${tab}::${n.path}`;
      out.push({ k: 'f', key, n, depth, y, h: FOLDER_H }); y += FOLDER_H;
      if (collapsed.has(key)) return;
      for (const c of [...n.children.values()].sort((a, b) => a.name.localeCompare(b.name))) walk(c, depth + 1);
      if (!n.assets.length) return;
      const cell = (view.w - (8 + depth * 12) - 8 - GAP * (cols - 1)) / cols;
      const ch = Math.max(48, Math.round(cell + 27));
      for (let i = 0; i < n.assets.length; i += cols) { out.push({ k: 'c', key: `${key}#${i}`, assets: n.assets.slice(i, i + cols), depth, cols, ch, y, h: ch + GAP }); y += ch + GAP; }
    };
    for (const n of [...tree.children.values()].sort((a, b) => a.name.localeCompare(b.name))) walk(n, 0);
    return { rows: out, total: y };
  }, [tree, collapsed, view.w, tab]);

  const vlistTop = scrollRef.current?.querySelector<HTMLElement>('.vlist')?.offsetTop ?? 0;
  const visible = (() => {
    const lo = view.top - vlistTop - 240, hi = view.top - vlistTop + view.h + 240;
    const rows = layout.rows;
    let a = 0, b = rows.length;
    while (a < b) { const m = (a + b) >> 1; if (rows[m].y + rows[m].h < lo) a = m + 1; else b = m; }
    const out: VRow[] = [];
    for (let i = a; i < rows.length && rows[i].y <= hi; i++) out.push(rows[i]);
    return out;
  })();

  const renderRow = (r: VRow) => {
    if (r.k === 'c') {
      return (
        <div key={r.key} class="asset-grid vrow" style={{ top: `${r.y}px`, height: `${r.h}px`, paddingLeft: `${8 + r.depth * 12}px`, gridTemplateColumns: `repeat(${r.cols}, 1fr)`, '--ch': `${r.ch}px` }}>
          {r.assets.map(renderCard)}
        </div>
      );
    }
    const n = r.n, isOpen = !collapsed.has(r.key);
    return (
      <div key={r.key} class="tree-row vrow" style={{ top: `${r.y}px`, height: `${r.h}px`, paddingLeft: `${6 + r.depth * 12}px` }}>
        <button class="tree-toggle" onClick={() => toggle(r.key)} aria-expanded={isOpen}>
          {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {isOpen ? <FolderOpen size={13} /> : <Folder size={13} />}
          <span class="tree-name">{n.name}</span>
          <span class="dim">{countAssets(n)}</span>
        </button>
        <span class="tree-actions">
          <button class="icon-btn" title="Import into this folder" aria-label="Import into folder" onClick={() => importInto(n.path)}><Upload size={12} /></button>
          {hasCustom(n) && <button class="icon-btn" title="Delete folder" aria-label="Delete folder" onClick={() => void removeFolder(n)}><Trash2 size={12} /></button>}
        </span>
      </div>
    );
  };

  return (
    <section class={`panel assets ${over ? 'dropping' : ''}`} aria-label="Asset library" data-import-cat={tab}
      onDragOver={(e) => { if (e.dataTransfer?.types.includes('Files')) setOver(true); }} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}
    >
      <div class="panel-header">
        <span>Assets</span>
        <span class="panel-actions">
          {!recentView && <button class="icon-btn" title={anyOpen ? 'Collapse all folders' : 'Expand all folders'} aria-label={anyOpen ? 'Collapse all' : 'Expand all'} onClick={toggleAll}>{anyOpen ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}</button>}
          <button class="icon-btn" title="New folder" aria-label="New folder" onClick={() => setNewFolder('')}><FolderPlus size={14} /></button>
          <button class="btn-mini" onClick={() => importInto('')}><Upload size={12} /> Import</button>
        </span>
      </div>
      <div class="tabs" role="tablist">
        <button role="tab" aria-selected={recentView} class={`tab ${recentView ? 'active' : ''}`} onClick={() => setRecentView(true)}>Recent</button>
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={!recentView && tab === t.id} class={`tab ${!recentView && tab === t.id ? 'active' : ''}`} onClick={() => { setTab(t.id); setRecentView(false); }}>{t.label}</button>
        ))}
      </div>
      <div class="search"><Search size={12} /><input class="ps-input" placeholder="Search" value={query} onInput={(e) => setQuery((e.target as HTMLInputElement).value)} aria-label="Search assets" /></div>
      {newFolder !== null && (
        <form class="new-folder" onSubmit={(e) => { e.preventDefault(); const n = newFolder.trim().replace(/\//g, '-'); if (n) ed.assets.addFolder(tab, n); setNewFolder(null); }}>
          <input class="ps-input" autoFocus placeholder="Folder name" value={newFolder} onInput={(e) => setNewFolder((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Escape') setNewFolder(null); }} />
          <button class="btn-mini" type="submit">Create</button>
        </form>
      )}
      {recentView ? (
        <div class="tree scroll" aria-label="Recently used">
          {recentByType.length === 0 && <div class="empty">Nothing used yet</div>}
          {recentByType.map((g) => (
            <div key={g.id}>
              <div class="recent-head">{g.label}</div>
              <div class="asset-grid recent">{g.assets.map(renderCard)}</div>
            </div>
          ))}
        </div>
      ) : (
      <div class="tree scroll" ref={scrollRef} onScroll={(e) => { const t = (e.currentTarget as HTMLElement).scrollTop; setView((v) => (v.top === t ? v : { ...v, top: t })); }}>
        {quick.length > 0 && <div class="asset-grid strip" aria-label="Favourites">{quick.map(renderCard)}</div>}
        {tree.children.size === 0 && <div class="empty">{tab === 'portals' || tab === 'stairs' ? 'Import art to use instead of the drawn version' : '—'}</div>}
        <div class="vlist" style={{ height: `${layout.total}px` }}>{visible.map(renderRow)}</div>
      </div>
      )}
      <div class="active-asset">
        {active && ed.assets.thumb(active) ? <img src={ed.assets.thumb(active)} alt="" /> : <div class="ph" />}
        <div class="grow aa-name">{active?.name ?? '—'}</div>
        <button class="btn-mini" disabled={!active || !ed.selection.length} onClick={() => { if (active) { ed.applyAssetToSelection(active); assetPrefs.touch(active.id); } }} title="Apply to selection">Apply</button>
        {tab === 'fx' && active?.category === 'fx' && <button class="btn-mini" onClick={() => uiStore.openFxDefaults(active.id)} title="Edit this effect's defaults">Defaults</button>}
      </div>
    </section>
  );
}
