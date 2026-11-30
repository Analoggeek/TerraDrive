const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('terraDesktop', {
  getAppInfo: () => ipcRenderer.invoke('app:info'),
});
