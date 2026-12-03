'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('leo', {
  pointer: (msg) => ipcRenderer.send('leo:pointer', msg),
  onFrame: (cb) => { ipcRenderer.removeAllListeners('leo:frame'); ipcRenderer.on('leo:frame', (_e, m) => cb(m)); },
  onHeart: (cb) => { ipcRenderer.removeAllListeners('leo:heart'); ipcRenderer.on('leo:heart', (_e, m) => cb(m)); }
});
