import { registerPlugin } from '@capacitor/core';

interface UpdaterPlugin {
  download(o: { url: string }): Promise<void>;
  install(): Promise<void>;
  addListener(ev: 'progress', cb: (e: { percent: number }) => void): Promise<{ remove: () => Promise<void> }>;
}
const Updater = registerPlugin<UpdaterPlugin>('AppUpdater');

export const APP_VERSION = __APP_VERSION__;
const API = 'https://api.github.com/repos/harvey656/Sharedharv/releases/latest';

export interface ApkRelease { version: string; notes: string; url: string; page: string }

const parts = (v: string) => v.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
export function isNewer(a: string, b: string): boolean {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d > 0; }
  return false;
}

/** The latest release if it is newer than this app and carries an APK; null when up to date. */
export async function checkApk(): Promise<ApkRelease | null> {
  const r = await fetch(API, { headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error(`Could not reach GitHub (${r.status}).`);
  const j = await r.json() as { tag_name: string; body?: string; html_url: string; assets?: { name: string; browser_download_url: string }[] };
  const apk = j.assets?.find((a) => a.name.endsWith('.apk'));
  if (!isNewer(j.tag_name, APP_VERSION)) return null;
  if (!apk) throw new Error('That release has no Android build yet. Try again in a few minutes.');
  return { version: j.tag_name.replace(/^v/, ''), notes: (j.body ?? '').slice(0, 1200), url: apk.browser_download_url, page: j.html_url };
}

export async function downloadApk(url: string, onPercent: (n: number) => void): Promise<void> {
  const h = await Updater.addListener('progress', (e) => onPercent(e.percent));
  try { await Updater.download({ url }); } finally { void h.remove(); }
}
export const installApk = () => Updater.install();
