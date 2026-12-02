const { app, BrowserWindow, Menu, Notification, dialog, ipcMain, shell, session } = require('electron');
const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { captureTeraBoxLogin } = require('./terabox-login.cjs');
const { AccountStore } = require('./account-store.cjs');
const { MountedFiles } = require('./file-service.cjs');
const { RcloneController } = require('./rclone-controller.cjs');

const devUrl = process.env.VITE_DEV_SERVER_URL;
let driveController;
let fileService;
let mainWindow;
let preferencesPath;
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
else app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});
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

let completedUpdatePath = null;
let updateDownloadBusy = false;
ipcMain.handle('updates:download', async (_event, inputUrl) => {
  if (updateDownloadBusy) throw new Error('An update download is already in progress.');
  let source;
  try { source = new URL(inputUrl); } catch { throw new Error('Invalid update download URL.'); }
  if (source.protocol !== 'https:' || source.hostname !== 'github.com' || !source.pathname.startsWith('/Analoggeek/TerraDrive/releases/download/')) {
    throw new Error('Only official TerraDrive GitHub release downloads are allowed.');
  }
  const extension = path.extname(source.pathname).toLowerCase();
  const allowedExtension = process.platform === 'win32' ? '.exe' : process.platform === 'darwin' ? '.dmg' : '.appimage';
  if (extension !== allowedExtension) throw new Error('The update package does not match this operating system.');
  const filename = path.basename(decodeURIComponent(source.pathname));
  if (!/^TerraDrive[-A-Za-z0-9.]+\.(exe|dmg|appimage)$/i.test(filename)) throw new Error('Unexpected update filename.');
  updateDownloadBusy = true;
  const destinationDirectory = path.join(app.getPath('downloads'), 'TerraDrive Updates');
  const destination = path.join(destinationDirectory, filename);
  try {
    await fs.mkdir(destinationDirectory, { recursive: true });
    const response = await fetch(source, { headers: { 'User-Agent': `TerraDrive/${app.getVersion()}` } });
    const finalUrl = new URL(response.url);
    if (!response.ok || !response.body || !['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'].includes(finalUrl.hostname)) {
      throw new Error(`Update download failed (HTTP ${response.status}).`);
    }
    const total = Number(response.headers.get('content-length')) || 0;
    let received = 0;
    const progress = new Transform({ transform(chunk, _encoding, callback) {
      received += chunk.length;
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('updates:progress', { received, total });
      callback(null, chunk);
    } });
    await pipeline(Readable.fromWeb(response.body), progress, createWriteStream(destination, { flags: 'w', mode: 0o600 }));
    await fs.chmod(destination, process.platform === 'linux' ? 0o700 : 0o600);
    completedUpdatePath = destination;
    await fs.writeFile(path.join(app.getPath('userData'), 'completed-update.json'), JSON.stringify({ path: destination }), { mode: 0o600 });
    if (Notification.isSupported()) {
      const notification = new Notification({ title: 'TerraDrive update downloaded', body: 'The installer is ready. Open it and approve the operating system install prompt.' });
      notification.on('click', () => { if (completedUpdatePath) void shell.openPath(completedUpdatePath); });
      notification.show();
    }
    return { ready: true };
  } catch (error) {
    await fs.rm(destination, { force: true }).catch(() => undefined);
    throw error;
  } finally { updateDownloadBusy = false; }
});
ipcMain.handle('updates:open', async () => {
  if (!completedUpdatePath) throw new Error('Download an update before opening the installer.');
  const message = await shell.openPath(completedUpdatePath);
  if (message) throw new Error(`Could not open installer: ${message}`);
});
ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  arch: process.arch,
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
ipcMain.handle('accounts:login-terabox', async (_event, payload) => {
  const email = typeof payload?.email === 'string' ? payload.email.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error('Enter the email address for this TeraBox account first.');
  }
  const authSession = session.fromPartition(`terradrive-terabox-auth-${randomUUID()}`, { cache: false });
  try {
    const ndus = await captureTeraBoxLogin({ BrowserWindow, authSession, parentWindow: mainWindow });
    return await driveController.addAccount({ email, sessionCookie: ndus });
  } finally {
    await authSession.clearStorageData().catch(() => undefined);
  }
});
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

if (hasSingleInstanceLock) app.whenReady().then(async () => {
  app.setAppUserModelId('com.terradrive.desktop');
  const userData = app.getPath('userData');
  preferencesPath = path.join(userData, 'preferences.json');
  try {
    const marker = JSON.parse(await fs.readFile(path.join(userData, 'completed-update.json'), 'utf8'));
    const downloadsRoot = path.resolve(app.getPath('downloads'), 'TerraDrive Updates');
    const updatePath = typeof marker.path === 'string' ? path.resolve(marker.path) : '';
    if (updatePath && path.dirname(updatePath) === downloadsRoot && /^TerraDrive[-A-Za-z0-9.]+\.(exe|dmg|appimage)$/i.test(path.basename(updatePath))) {
      await fs.access(updatePath);
      completedUpdatePath = updatePath;
    }
  } catch { completedUpdatePath = null; }
  const store = new AccountStore(userData);
  driveController = new RcloneController({ store, resourcesPath: process.resourcesPath, appPath: userData });
  fileService = new MountedFiles({ store, isMounted: (accountId) => driveController.isAccountMounted(accountId) });
  installMenu();
  createWindow();
  const preferences = await readPreferences();
  app.setLoginItemSettings({ openAtLogin: preferences.launchAtLogin });
  driveController.restoreSavedMounts().catch(() => undefined);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
