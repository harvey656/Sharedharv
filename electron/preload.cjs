'use strict';
const { contextBridge, ipcRenderer } = require('electron');

let openCb = null;
const queued = [];
ipcRenderer.on('dsp:open-path', (_e, p) => { if (openCb) openCb(p); else queued.push(p); });

let closeCb = null;
ipcRenderer.on('dsp:before-close', () => { if (closeCb) closeCb(); });

contextBridge.exposeInMainWorld('dsp', {
  openProject: () => ipcRenderer.invoke('dsp:openProject'),
  readPath: (p) => ipcRenderer.invoke('dsp:readPath', p),
  saveProject: (a) => ipcRenderer.invoke('dsp:saveProject', a),
  saveBinary: (a) => ipcRenderer.invoke('dsp:saveBinary', a),
  setDirty: (dirty, title) => ipcRenderer.send('dsp:setDirty', !!dirty, String(title || '')),
  onOpenPath: (cb) => { openCb = cb; while (queued.length) cb(queued.shift()); },
  onBeforeClose: (cb) => { closeCb = cb; },
  closeNow: () => ipcRenderer.send('dsp:closeNow'),
});
