const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('terraDesktop', {
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  downloadUpdate: (url) => ipcRenderer.invoke('updates:download', url),
  openDownloadedUpdate: () => ipcRenderer.invoke('updates:open'),
  onUpdateProgress: (listener) => {
    const handler = (_event, progress) => listener(progress);
    ipcRenderer.on('updates:progress', handler);
    return () => ipcRenderer.removeListener('updates:progress', handler);
  },
  openSetup: (driver) => ipcRenderer.invoke('system:open-setup', driver),
  chooseMountLocation: () => ipcRenderer.invoke('system:choose-mount-location'),
  openMountFolder: (accountId) => ipcRenderer.invoke('files:reveal', accountId),
  onCommand: (listener) => {
    const handler = (_event, command) => listener(command);
    ipcRenderer.on('app:command', handler);
    return () => ipcRenderer.removeListener('app:command', handler);
  },
  preferences: {
    get: () => ipcRenderer.invoke('preferences:get'),
    save: (values) => ipcRenderer.invoke('preferences:save', values),
  },
  files: {
    list: (accountId, relativePath) => ipcRenderer.invoke('files:list', accountId, relativePath),
    upload: (accountId, relativePath) => ipcRenderer.invoke('files:upload', accountId, relativePath),
    download: (accountId, relativePath) => ipcRenderer.invoke('files:download', accountId, relativePath),
    createFolder: (accountId, relativePath, name) => ipcRenderer.invoke('files:create-folder', accountId, relativePath, name),
    rename: (accountId, relativePath, name) => ipcRenderer.invoke('files:rename', accountId, relativePath, name),
    move: (accountId, relativePath, destinationFolder) => ipcRenderer.invoke('files:move', accountId, relativePath, destinationFolder),
    copy: (accountId, relativePath, destinationFolder) => ipcRenderer.invoke('files:copy', accountId, relativePath, destinationFolder),
    remove: (accountId, relativePath) => ipcRenderer.invoke('files:remove', accountId, relativePath),
  },
  accounts: {
    list: () => ipcRenderer.invoke('accounts:list'),
    refreshQuota: (accountId) => ipcRenderer.invoke('accounts:refresh-quota', accountId),
    setDisplayName: (accountId, displayName) => ipcRenderer.invoke('accounts:set-display-name', accountId, displayName),
    add: (payload) => ipcRenderer.invoke('accounts:add', payload),
    linkTeraBox: () => ipcRenderer.invoke('accounts:link-terabox'),
    mount: (accountId) => ipcRenderer.invoke('accounts:mount', accountId),
    unmount: (accountId) => ipcRenderer.invoke('accounts:unmount', accountId),
    remove: (accountId) => ipcRenderer.invoke('accounts:remove', accountId),
  },
});
