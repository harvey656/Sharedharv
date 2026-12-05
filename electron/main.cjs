'use strict';
// Electron main process. The renderer is the same web app; this adds native dialogs, file association,
// and protection against closing with unsaved work. The renderer is sandboxed and talks to this file
// only through the narrow API in preload.cjs.
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const updates = require('./updater.cjs');

const DEV_URL = process.env.DSP_DEV_URL || '';
const PROJECT_FILTERS = [{ name: 'Dungeon Studio project', extensions: ['dps', 'json'] }];
const MAX_PROJECT_BYTES = 512 * 1024 * 1024;

/** @type {BrowserWindow | null} */
let win = null;
let dirty = false;
let forceClose = false;
const pendingPaths = [];
// Paths the renderer may write: only ones the user picked in a dialog or opened this session.
const allowed = new Set();

const isProjectPath = (p) => typeof p === 'string' && /\.(dps|json)$/i.test(p);

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 1000, minHeight: 640,
    backgroundColor: '#181818', title: 'Dungeon Studio Pro', show: false, autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    const here = DEV_URL || `file://${path.join(__dirname, '..', 'dist')}`;
    if (!url.startsWith(here)) e.preventDefault();
  });
  win.on('close', (e) => {
    if (dirty && !forceClose && win) { e.preventDefault(); win.webContents.send('dsp:before-close'); }
  });
  win.on('closed', () => { win = null; });
  if (DEV_URL) win.loadURL(DEV_URL); else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.webContents.on('did-finish-load', () => { while (pendingPaths.length) win.webContents.send('dsp:open-path', pendingPaths.shift()); });
}

function queueOpen(p) {
  if (!isProjectPath(p)) return;
  allowed.add(p);
  if (win && !win.webContents.isLoading()) { win.webContents.send('dsp:open-path', p); if (win.isMinimized()) win.restore(); win.focus(); }
  else pendingPaths.push(p);
}

async function readProject(p) {
  const st = await fs.stat(p);
  if (st.size > MAX_PROJECT_BYTES) throw new Error('File is too large to open.');
  allowed.add(p);
  return { path: p, name: path.basename(p), text: await fs.readFile(p, 'utf8') };
}

function installIpc() {
  ipcMain.handle('dsp:openProject', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Open project', properties: ['openFile'], filters: PROJECT_FILTERS });
    return r.canceled || !r.filePaths[0] ? null : readProject(r.filePaths[0]);
  });
  ipcMain.handle('dsp:readPath', async (_e, p) => (isProjectPath(p) && allowed.has(p) ? readProject(p) : null));
  ipcMain.handle('dsp:saveProject', async (_e, a) => {
    if (!a || typeof a.text !== 'string') return null;
    let target = typeof a.path === 'string' && allowed.has(a.path) && isProjectPath(a.path) ? a.path : null;
    if (!target) {
      const r = await dialog.showSaveDialog(win, { title: 'Save project', defaultPath: String(a.suggested || 'battlemap.dps'), filters: [{ name: 'Dungeon Studio project', extensions: ['dps'] }] });
      if (r.canceled || !r.filePath) return null;
      target = /\.[a-z0-9]+$/i.test(r.filePath) ? r.filePath : `${r.filePath}.dps`;
    }
    allowed.add(target);
    await fs.writeFile(`${target}.tmp`, a.text, 'utf8'); // write-then-rename so a crash can't truncate the project
    await fs.rename(`${target}.tmp`, target);
    return { path: target, name: path.basename(target) };
  });
  ipcMain.handle('dsp:saveBinary', async (_e, a) => {
    if (!a || !(a.data instanceof Uint8Array)) return false;
    const ext = String(a.ext || 'bin').replace(/[^a-z0-9]/gi, '');
    const r = await dialog.showSaveDialog(win, { title: 'Export', defaultPath: String(a.suggested || `export.${ext}`), filters: [{ name: String(a.label || ext), extensions: [ext] }] });
    if (r.canceled || !r.filePath) return false;
    await fs.writeFile(r.filePath, Buffer.from(a.data));
    return true;
  });
  ipcMain.on('dsp:setDirty', (_e, d, title) => {
    dirty = !!d;
    if (!win) return;
    win.setTitle(`${dirty ? '● ' : ''}${String(title || 'Untitled')} — Dungeon Studio Pro`);
    if (process.platform === 'darwin') win.setDocumentEdited(dirty);
  });
  ipcMain.on('dsp:closeNow', () => { forceClose = true; if (win) win.close(); });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', (_e, argv) => argv.filter(isProjectPath).forEach(queueOpen));
  app.on('open-file', (e, p) => { e.preventDefault(); queueOpen(p); }); // macOS
  app.whenReady().then(() => {
    if (process.platform === 'darwin') {
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
      ]));
    } else Menu.setApplicationMenu(null); // the app has its own menu bar
    installIpc();
    updates.setup({ getWindow: () => win, isDirty: () => dirty, allowQuit: () => { forceClose = true; } });
    process.argv.slice(1).filter(isProjectPath).forEach((p) => { allowed.add(path.resolve(p)); pendingPaths.push(path.resolve(p)); });
    createWindow();
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
