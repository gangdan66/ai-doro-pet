const { contextBridge, ipcRenderer, shell } = require('electron');

contextBridge.exposeInMainWorld('doroChat', {
  getSettings: () => ipcRenderer.invoke('ai:get-settings'),
  sendChat: (messages) => ipcRenderer.invoke('ai:chat', { messages }),
  saveSettings: (partial) => ipcRenderer.send('ai:save-settings', partial),
  openExternal: (url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
  },
});
