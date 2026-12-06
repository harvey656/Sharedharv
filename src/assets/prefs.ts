/** Per-user asset favourites and recents, persisted outside the project file. */
const KEY = 'dsp.assetPrefs';
const MAX_RECENT = 120; // kept per user; the Recent tab shows the newest 10 of each type

interface Prefs { favs: string[]; recent: string[] }
let state: Prefs = { favs: [], recent: [] };
try { const raw = localStorage.getItem(KEY); if (raw) state = { favs: [], recent: [], ...JSON.parse(raw) }; } catch { /* storage unavailable */ }

const fns = new Set<() => void>();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } fns.forEach((f) => f()); };

export const assetPrefs = {
  subscribe(fn: () => void) { fns.add(fn); return () => { fns.delete(fn); }; },
  get favs() { return state.favs; },
  get recent() { return state.recent; },
  isFav: (id: string) => state.favs.includes(id),
  toggleFav(id: string) { state = { ...state, favs: state.favs.includes(id) ? state.favs.filter((f) => f !== id) : [...state.favs, id] }; save(); },
  touch(id: string) {
    if (state.recent[0] === id) return;
    state = { ...state, recent: [id, ...state.recent.filter((r) => r !== id)].slice(0, MAX_RECENT) }; save();
  },
};
