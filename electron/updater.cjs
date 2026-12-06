'use strict';
// Auto-update, backed by GitHub Releases (electron-updater reads the latest.yml uploaded with each release).
// The renderer drives the UI; this file owns the state machine and is the only code that touches the updater.
const { app, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const RELEASES_URL = 'https://github.com/harvey656/Sharedharv/releases/latest';
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * Where can an update be installed in place? Windows installs (not the portable .exe) and Linux AppImages.
 * Everything else (portable, .deb, unsigned macOS builds) is told about the new version and sent to the download page.
 */
function capabilities(env, platform) {
  if (platform === 'win32') return !env.PORTABLE_EXECUTABLE_DIR;
  if (platform === 'linux') return !!env.APPIMAGE;
  return false;
}

/** electron-updater hands back release notes as HTML, a string or a per-version array. */
function plainNotes(notes) {
  const raw = Array.isArray(notes) ? notes.map((n) => `${n.version ? `${n.version}\n` : ''}${n.note || ''}`).join('\n\n') : String(notes || '');
  return raw
    .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/h\d>/gi, '\n').replace(/<li>/gi, '• ').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000);
}

/** Is `a` a newer semantic version than `b`? (Used only as a sanity check; electron-updater decides.) */
function isNewer(a, b) {
  const p = (v) => String(v).replace(/^v/, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}

function setup({ getWindow, isDirty, allowQuit }) {
  const settingsFile = path.join(app.getPath('userData'), 'settings.json');
  const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch { return {}; } };
  const writeSettings = (s) => { try { fs.writeFileSync(settingsFile, JSON.stringify(s)); } catch { /* read-only profile: keep defaults */ } };

  // Test hook: an unpackaged run may point at a local feed. Ignored in packaged builds.
  const testFeed = !app.isPackaged ? process.env.DSP_TEST_UPDATE_URL || '' : '';
  const canAuto = capabilities(process.env, process.platform);
  /** @type {import('electron-updater').AppUpdater | null} */
  let updater = null;

  const state = {
    status: 'idle', // idle | checking | available | none | downloading | ready | error | unavailable
    current: app.getVersion(), version: '', notes: '', percent: 0, error: '',
    canAuto, auto: readSettings().autoCheck !== false, releaseUrl: RELEASES_URL, platform: process.platform,
  };
  const push = (patch) => {
    Object.assign(state, patch);
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('dsp:update-state', { ...state });
  };

  const ensure = () => {
    if (updater) return updater;
    ({ autoUpdater: updater } = require('electron-updater'));
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = canAuto;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.logger = null;
    if (testFeed) { updater.forceDevUpdateConfig = true; updater.setFeedURL({ provider: 'generic', url: testFeed }); }
    updater.on('checking-for-update', () => push({ status: 'checking', error: '' }));
    updater.on('update-available', (info) => {
      if (!isNewer(info.version, state.current)) { push({ status: 'none' }); return; }
      push({ status: 'available', version: info.version, notes: plainNotes(info.releaseNotes), percent: 0 });
    });
    updater.on('update-not-available', () => push({ status: 'none' }));
    updater.on('download-progress', (p) => push({ status: 'downloading', percent: Math.round(p.percent || 0) }));
    updater.on('update-downloaded', (info) => push({ status: 'ready', version: info.version, percent: 100 }));
    updater.on('error', (err) => push({ status: 'error', error: friendly(err) }));
    return updater;
  };

  const friendly = (err) => {
    const m = String((err && err.message) || err || 'Unknown error');
    if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|EAI_AGAIN|net::ERR/i.test(m)) return 'Could not reach GitHub. Check your internet connection.';
    if (/404|Cannot find latest|No published versions/i.test(m)) return 'No published release was found yet.';
    if (/sha512|checksum/i.test(m)) return 'The downloaded update failed its integrity check, so it was discarded. Try again.';
    return m.split('\n')[0].slice(0, 200);
  };

  async function check(manual) {
    if (!app.isPackaged && !testFeed) { if (manual) push({ status: 'unavailable' }); return; }
    if (['checking', 'downloading', 'ready'].includes(state.status)) return;
    try { await ensure().checkForUpdates(); }
    catch (err) { if (manual || state.status === 'checking') push({ status: 'error', error: friendly(err) }); else push({ status: 'idle' }); }
  }

  ipcMain.handle('dsp:update:get', () => ({ ...state }));
  ipcMain.handle('dsp:update:check', () => check(true));
  ipcMain.handle('dsp:update:download', async () => {
    if (state.status !== 'available') return;
    if (!canAuto) { shell.openExternal(RELEASES_URL); return; }
    push({ status: 'downloading', percent: 0 });
    try { await ensure().downloadUpdate(); } catch (err) { push({ status: 'error', error: friendly(err) }); }
  });
  ipcMain.handle('dsp:update:install', (_e, discard) => {
    if (state.status !== 'ready') return false;
    if (isDirty() && !discard) return false; // the renderer asks first; discard=true means the user chose to skip saving
    allowQuit();
    setImmediate(() => ensure().quitAndInstall(false, true));
    return true;
  });
  ipcMain.handle('dsp:update:setAuto', (_e, on) => { writeSettings({ ...readSettings(), autoCheck: !!on }); push({ auto: !!on }); });
  ipcMain.handle('dsp:update:openPage', () => shell.openExternal(RELEASES_URL));

  if (app.isPackaged || testFeed) {
    setTimeout(() => { if (state.auto) void check(false); }, 8000);
    setInterval(() => { if (state.auto) void check(false); }, CHECK_EVERY_MS).unref();
  }
  return { check, state };
}

module.exports = { setup, capabilities, plainNotes, isNewer };
