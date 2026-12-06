import { useEffect, useMemo, useState } from 'preact/hooks';
import type { AssetCategory } from '../../core/types';
import type { Asset } from '../../assets/asset';
import { useEditor, useTopics } from '../hooks';
import { uiStore } from '../ui-store';
import { ChevronDown, ChevronRight, Folder, FolderOpen, FolderPlus, Search, Star, Trash2, Upload, X } from '../icons';
import { assetPrefs } from '../../assets/prefs';
import { allElements } from '../../core/elements';

const RECENT_PER_TYPE = 10;
const TABS: { id: AssetCategory; label: string }[] = [
  { id: 'tiles', label: 'Floors' }, { id: 'walls', label: 'Walls' }, { id: 'objects', label: 'Objects' }, { id: 'lights', label: 'Lights' },
  { id: 'fx', label: 'FX' }, { id: 'portals', label: 'Doors' }, { id: 'stairs', label: 'Stairs' },
];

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

  // Follow the active tool: picking the wall tool shows wall assets, etc.
  useEffect(() => ed.on('tool', () => {
    const map: Partial<Record<string, AssetCategory>> = { box: 'tiles', polygon: 'tiles', terrain: 'tiles', wall: 'walls', wallbox: 'walls', stamp: 'objects', light: 'lights', fx: 'fx', portal: 'portals', stairs: 'stairs' };
    const c = map[ed.tool];
    if (c) setTab(c); // stays on the Recent tab if that is where you are
  }), [ed]);

  const q = query.trim().toLowerCase();
  const assets = ed.assets.list(tab).filter((a) => !q || a.name.toLowerCase().includes(q) || a.folder.toLowerCase().includes(q));
  const empty = ed.assets.emptyFolders.filter((f) => f.category === tab && !q).map((f) => f.path);
  const tree = useMemo(() => buildTree(assets, empty), [assets.length, empty.join('|'), tab, q, ed.assets.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = ed.assets.get(ed.selectedAsset[tab]);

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
  const renderCard = (a: Asset) => (
    <div key={a.id} class={`asset-card ${ed.selectedAsset[a.category] === a.id ? 'selected' : ''}`}>
      <button class="asset-btn" title={a.name} onClick={() => pick(a)} data-asset={a.id}>
        <img src={a.thumbUrl} alt="" draggable={false} class={a.category === 'lights' ? 'light-thumb' : ''} />
        <span class="asset-name">{a.name}</span>
      </button>
      <button class={`asset-fav ${assetPrefs.isFav(a.id) ? 'on' : ''}`} title="Favourite" aria-label={`Favourite ${a.name}`} aria-pressed={assetPrefs.isFav(a.id)} onClick={() => assetPrefs.toggleFav(a.id)}><Star size={11} /></button>
      {!a.builtin && <button class="asset-del" title="Delete" aria-label={`Delete ${a.name}`} onClick={() => void removeAsset(a)}><X size={11} /></button>}
    </div>
  );

  const all = ed.assets.list(tab);
  const byId = new Map(all.map((a) => [a.id, a]));
  const favs = assetPrefs.favs.map((id) => byId.get(id)).filter((a): a is Asset => !!a && (!q || a.name.toLowerCase().includes(q)));
  const quick = favs.slice(0, 12);

  // Recent tab: the newest few of each type, newest first.
  const allById = new Map(TABS.flatMap((t) => ed.assets.list(t.id)).map((a) => [a.id, a]));
  const recentByType = TABS.map((t) => ({ ...t, assets: assetPrefs.recent.map((id) => allById.get(id)).filter((a): a is Asset => !!a && a.category === t.id && (!q || a.name.toLowerCase().includes(q))).slice(0, RECENT_PER_TYPE) })).filter((g) => g.assets.length);

  const renderNode = (n: Node, depth: number) => {
    const key = `${tab}::${n.path}`;
    const isOpen = !collapsed.has(key);
    return (
      <div class="tree-node" key={key}>
        <div class="tree-row" style={{ paddingLeft: `${6 + depth * 12}px` }}>
          <button class="tree-toggle" onClick={() => toggle(key)} aria-expanded={isOpen}>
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
        {isOpen && (
          <div class="tree-children">
            {[...n.children.values()].sort((a, b) => a.name.localeCompare(b.name)).map((c) => renderNode(c, depth + 1))}
            {n.assets.length > 0 && (
              <div class="asset-grid" style={{ paddingLeft: `${8 + depth * 12}px` }}>
                {n.assets.map(renderCard)}
              </div>
            )}
          </div>
        )}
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
      <div class="tree scroll">
        {quick.length > 0 && <div class="asset-grid strip" aria-label="Favourites and recent">{quick.map(renderCard)}</div>}
        {tree.children.size === 0 && <div class="empty">{tab === 'portals' || tab === 'stairs' ? 'Import art to use instead of the drawn version' : '—'}</div>}
        {[...tree.children.values()].sort((a, b) => a.name.localeCompare(b.name)).map((n) => renderNode(n, 0))}
      </div>
      )}
      <div class="active-asset">
        {active ? <img src={active.thumbUrl} alt="" /> : <div class="ph" />}
        <div class="grow aa-name">{active?.name ?? '—'}</div>
        <button class="btn-mini" disabled={!active || !ed.selection.length} onClick={() => { if (active) { ed.applyAssetToSelection(active); assetPrefs.touch(active.id); } }} title="Apply to selection">Apply</button>
      </div>
    </section>
  );
}
