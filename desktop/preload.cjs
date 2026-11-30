const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('terraDesktop', {
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  accounts: {
    list: () => ipcRenderer.invoke('accounts:list'),
    add: (payload) => ipcRenderer.invoke('accounts:add', payload),
    mount: (accountId) => ipcRenderer.invoke('accounts:mount', accountId),
    unmount: (accountId) => ipcRenderer.invoke('accounts:unmount', accountId),
    remove: (accountId) => ipcRenderer.invoke('accounts:remove', accountId),
  },
});
