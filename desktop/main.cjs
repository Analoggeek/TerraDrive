const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const { AccountStore } = require('./account-store.cjs');
const { RcloneController } = require('./rclone-controller.cjs');

const devUrl = process.env.VITE_DEV_SERVER_URL;
let driveController;
let quitting = false;

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#101613',
    title: 'TerraDrive',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    },
  });

  window.once('ready-to-show', () => window.show());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, target) => {
    const allowed = devUrl ? target.startsWith(devUrl) : target.startsWith('file://');
    if (!allowed) event.preventDefault();
  });

  if (devUrl) {
    window.loadURL(devUrl);
    if (process.env.TERRADRIVE_OPEN_DEVTOOLS === '1') window.webContents.openDevTools();
  } else {
    window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform }));
ipcMain.handle('accounts:list', async () => driveController.listAccounts());
ipcMain.handle('accounts:add', async (_event, payload) => driveController.addAccount(payload));
ipcMain.handle('accounts:mount', async (_event, accountId) => driveController.mountAccount(accountId));
ipcMain.handle('accounts:unmount', async (_event, accountId) => driveController.unmountAccount(accountId));
ipcMain.handle('accounts:remove', async (_event, accountId) => driveController.removeAccount(accountId));

app.whenReady().then(() => {
  app.setAppUserModelId('com.terradrive.desktop');
  const store = new AccountStore(app.getPath('userData'));
  driveController = new RcloneController({
    store,
    resourcesPath: process.resourcesPath,
    appPath: app.getPath('userData'),
  });
  createWindow();
  driveController.restoreSavedMounts().catch(() => undefined);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', (event) => {
  if (quitting || !driveController) return;
  event.preventDefault();
  quitting = true;
  driveController.stopAll().finally(() => app.quit());
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
