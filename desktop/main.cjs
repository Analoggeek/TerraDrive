const { app, BrowserWindow, Menu, Notification, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { AccountStore } = require('./account-store.cjs');
const { MountedFiles } = require('./file-service.cjs');
const { RcloneController } = require('./rclone-controller.cjs');

const devUrl = process.env.VITE_DEV_SERVER_URL;
let driveController;
let fileService;
let mainWindow;
let preferencesPath;
let quitting = false;
const defaultPreferences = { launchAtLogin: false, notifications: true };

async function readPreferences() {
  try {
    const value = JSON.parse(await fs.readFile(preferencesPath, 'utf8'));
    return { ...defaultPreferences, ...value };
  } catch { return { ...defaultPreferences }; }
}

async function writePreferences(value) {
  const next = {
    launchAtLogin: Boolean(value?.launchAtLogin),
    notifications: value?.notifications !== false,
  };
  await fs.mkdir(path.dirname(preferencesPath), { recursive: true });
  await fs.writeFile(preferencesPath, JSON.stringify(next, null, 2), { mode: 0o600 });
  if (process.platform !== 'win32') await fs.chmod(preferencesPath, 0o600);
  app.setLoginItemSettings({ openAtLogin: next.launchAtLogin });
  return next;
}

function sendCommand(command) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:command', command);
}

function installMenu() {
  const isMac = process.platform === 'darwin';
  const menu = Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' }] : [{ label: 'TerraDrive', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }] }]),
    { label: 'File', submenu: [
      { label: 'Connect account…', accelerator: 'CmdOrCtrl+Shift+A', click: () => sendCommand('connect') },
      { label: 'Upload files…', accelerator: 'CmdOrCtrl+U', click: () => sendCommand('upload') },
      { label: 'New folder…', accelerator: 'CmdOrCtrl+Shift+N', click: () => sendCommand('new-folder') },
      { type: 'separator' },
      { label: 'Refresh files', accelerator: 'CmdOrCtrl+R', click: () => sendCommand('refresh') },
    ] },
    { label: 'Navigate', submenu: [
      { label: 'Overview', accelerator: 'CmdOrCtrl+1', click: () => sendCommand('page:overview') },
      { label: 'My files', accelerator: 'CmdOrCtrl+2', click: () => sendCommand('page:files') },
      { label: 'Transfers', accelerator: 'CmdOrCtrl+3', click: () => sendCommand('page:transfers') },
      { label: 'Accounts & drives', accelerator: 'CmdOrCtrl+4', click: () => sendCommand('page:drives') },
      { label: 'Preferences', accelerator: 'CmdOrCtrl+5', click: () => sendCommand('page:settings') },
      { type: 'separator' },
      { label: 'Search files', accelerator: 'CmdOrCtrl+K', click: () => sendCommand('search') },
    ] },
    { role: 'windowMenu' },
    { label: 'Help', submenu: [
      { label: 'Set up macFUSE…', visible: process.platform === 'darwin', click: () => shell.openExternal('https://macfuse.github.io/') },
      { label: 'TerraDrive help', click: () => shell.openExternal('https://analoggeek.github.io/TerraDrive/') },
    ] },
  ]);
  Menu.setApplicationMenu(menu);
}

function createWindow() {
  mainWindow = new BrowserWindow({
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

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, target) => {
    const allowed = devUrl ? target.startsWith(devUrl) : target.startsWith('file://');
    if (!allowed) event.preventDefault();
  });

  if (devUrl) {
    mainWindow.loadURL(devUrl);
    if (process.env.TERRADRIVE_OPEN_DEVTOOLS === '1') mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'app.html'));
  }
}

ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  platform: process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : 'Linux',
  mountDriver: process.platform === 'darwin' ? 'macFUSE' : process.platform === 'win32' ? 'WinFsp' : 'FUSE 3',
  driverInstalled: driveController.mountDriverStatus(),
}));
ipcMain.handle('system:open-setup', (_event, driver) => {
  const url = driver === 'macFUSE' ? 'https://macfuse.github.io/'
    : driver === 'WinFsp' ? 'https://winfsp.dev/'
      : 'https://github.com/libfuse/libfuse';
  return shell.openExternal(url);
});
ipcMain.handle('accounts:list', async () => driveController.listAccounts());
ipcMain.handle('accounts:refresh-quota', async (_event, accountId) => driveController.refreshQuota(accountId));
ipcMain.handle('accounts:add', async (_event, payload) => driveController.addAccount(payload));
ipcMain.handle('accounts:mount', async (_event, accountId) => driveController.mountAccount(accountId));
ipcMain.handle('accounts:unmount', async (_event, accountId) => driveController.unmountAccount(accountId));
ipcMain.handle('accounts:remove', async (_event, accountId) => driveController.removeAccount(accountId));
ipcMain.handle('preferences:get', async () => ({ ...defaultPreferences, ...await readPreferences() }));
ipcMain.handle('preferences:save', async (_event, value) => writePreferences(value));
ipcMain.handle('files:list', (_event, accountId, relativePath) => fileService.list(accountId, relativePath));
ipcMain.handle('files:create-folder', (_event, accountId, relativePath, name) => fileService.createFolder(accountId, relativePath, name));
ipcMain.handle('files:rename', (_event, accountId, relativePath, name) => fileService.rename(accountId, relativePath, name));
ipcMain.handle('files:move', (_event, accountId, relativePath, destination) => fileService.move(accountId, relativePath, destination));
ipcMain.handle('files:remove', (_event, accountId, relativePath) => fileService.remove(accountId, relativePath));
ipcMain.handle('files:reveal', async (_event, accountId) => {
  const account = await driveController.store.get(accountId);
  const error = await shell.openPath(account.mountPath);
  if (error) throw new Error(error);
});
ipcMain.handle('files:upload', async (_event, accountId, relativePath) => {
  if (!mainWindow) throw new Error('The TerraDrive window is not available.');
  const selection = await dialog.showOpenDialog(mainWindow, { properties: ['openFile', 'multiSelections'] });
  if (selection.canceled || selection.filePaths.length === 0) return { cancelled: true };
  const result = await fileService.upload(accountId, relativePath, selection.filePaths);
  const prefs = await readPreferences();
  if (prefs.notifications && Notification.isSupported()) new Notification({ title: 'Upload complete', body: `${result.names.length} file${result.names.length === 1 ? '' : 's'} saved to TeraBox.` }).show();
  return { cancelled: false, ...result };
});
ipcMain.handle('files:download', async (_event, accountId, relativePath) => {
  if (!mainWindow) throw new Error('The TerraDrive window is not available.');
  const baseName = String(relativePath).replaceAll('\\', '/').split('/').pop() || 'download';
  const selection = await dialog.showSaveDialog(mainWindow, { defaultPath: baseName });
  if (selection.canceled || !selection.filePath) return { cancelled: true };
  const result = await fileService.download(accountId, relativePath, selection.filePath);
  const prefs = await readPreferences();
  if (prefs.notifications && Notification.isSupported()) new Notification({ title: 'Download complete', body: `${result.name} is ready on this device.` }).show();
  return { cancelled: false, ...result };
});

app.whenReady().then(async () => {
  app.setAppUserModelId('com.terradrive.desktop');
  const userData = app.getPath('userData');
  preferencesPath = path.join(userData, 'preferences.json');
  const store = new AccountStore(userData);
  driveController = new RcloneController({ store, resourcesPath: process.resourcesPath, appPath: userData });
  fileService = new MountedFiles({ store, isMounted: (accountId) => driveController.mounts.has(accountId) });
  installMenu();
  createWindow();
  const preferences = await readPreferences();
  app.setLoginItemSettings({ openAtLogin: preferences.launchAtLogin });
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
