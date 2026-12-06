'use strict';
const { contextBridge, ipcRenderer } = require('electron');

let openCb = null;
const queued = [];
ipcRenderer.on('dsp:open-path', (_e, p) => { if (openCb) openCb(p); else queued.push(p); });

let closeCb = null;
ipcRenderer.on('dsp:before-close', () => { if (closeCb) closeCb(); });

let updateCb = null;
ipcRenderer.on('dsp:update-state', (_e, s) => { if (updateCb) updateCb(s); });

contextBridge.exposeInMainWorld('dsp', {
  updater: {
    get: () => ipcRenderer.invoke('dsp:update:get'),
    check: () => ipcRenderer.invoke('dsp:update:check'),
    download: () => ipcRenderer.invoke('dsp:update:download'),
    install: (discard) => ipcRenderer.invoke('dsp:update:install', !!discard),
    setAuto: (on) => ipcRenderer.invoke('dsp:update:setAuto', !!on),
    openPage: () => ipcRenderer.invoke('dsp:update:openPage'),
    onState: (cb) => { updateCb = cb; },
  },
  openProject: () => ipcRenderer.invoke('dsp:openProject'),
  readPath: (p) => ipcRenderer.invoke('dsp:readPath', p),
  saveProject: (a) => ipcRenderer.invoke('dsp:saveProject', a),
  saveBinary: (a) => ipcRenderer.invoke('dsp:saveBinary', a),
  setDirty: (dirty, title) => ipcRenderer.send('dsp:setDirty', !!dirty, String(title || '')),
  onOpenPath: (cb) => { openCb = cb; while (queued.length) cb(queued.shift()); },
  onBeforeClose: (cb) => { closeCb = cb; },
  closeNow: () => ipcRenderer.send('dsp:closeNow'),
});
