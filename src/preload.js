const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('doro', {
  getConfig: () => ipcRenderer.invoke('pet:get-config'),
  savePartial: (partial) => ipcRenderer.send('pet:save-config-partial', partial),
  setIgnoreMouse: (ignore) => ipcRenderer.send('pet:set-ignore-mouse', ignore),
  pickImage: () => ipcRenderer.invoke('pet:pick-image'),
  onConfig: (fn) => {
    ipcRenderer.on('pet:config', (_e, cfg) => fn(cfg));
  },
  onScale: (fn) => {
    ipcRenderer.on('pet:scale', (_e, scale) => fn(scale));
  },
  onBubble: (fn) => {
    ipcRenderer.on('pet:bubble', (_e, payload) => fn(payload));
  },
});
