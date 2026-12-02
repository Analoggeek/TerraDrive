const { app, BrowserWindow, Menu, Notification, Tray, nativeImage, dialog, ipcMain, shell, session } = require('electron');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const path = require('node:path');
const { AccountStore } = require('./account-store.cjs');
const { MountedFiles } = require('./file-service.cjs');
const { RcloneController } = require('./rclone-controller.cjs');
const { LOGIN_URL, isApprovedTeraboxUrl, isUsableNdusCookie, getApprovedNdusCookie } = require('./terabox-auth.cjs');

const devUrl = process.env.VITE_DEV_SERVER_URL;
let driveController;
let fileService;
let mainWindow;
let tray;
let preferencesPath;
let isQuitting = false;
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
else app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});
const defaultPreferences = { launchAtLogin: false, notifications: true, autoMountAccounts: true, autoReconnect: true, defaultMountLocation: '' };
const startInBackground = process.argv.includes('--background');

async function applyLoginBehavior(enabled) {
  if (process.platform !== 'linux') {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      args: enabled ? ['--background'] : [],
      openAsHidden: enabled,
    });
    return;
  }
  const autostartDirectory = path.join(app.getPath('home'), '.config', 'autostart');
  const autostartFile = path.join(autostartDirectory, 'terradrive.desktop');
  if (!enabled) {
    await fs.rm(autostartFile, { force: true });
    return;
  }
  await fs.mkdir(autostartDirectory, { recursive: true, mode: 0o700 });
  const executable = process.execPath.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%');
  const entry = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=TerraDrive',
    'Comment=Restore TerraDrive mounts in the signed-in user session',
    `Exec="${executable}" --background`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
  await fs.writeFile(autostartFile, entry, { mode: 0o600 });
  await fs.chmod(autostartFile, 0o600);
}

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
    autoMountAccounts: value?.autoMountAccounts !== false,
    autoReconnect: value?.autoReconnect !== false,
    defaultMountLocation: typeof value?.defaultMountLocation === 'string' ? value.defaultMountLocation : '',
  };
  await fs.mkdir(path.dirname(preferencesPath), { recursive: true });
  await fs.writeFile(preferencesPath, JSON.stringify(next, null, 2), { mode: 0o600 });
  if (process.platform !== 'win32') await fs.chmod(preferencesPath, 0o600);
  await applyLoginBehavior(next.launchAtLogin);
  if (driveController) {
    driveController.autoReconnect = next.autoReconnect;
    driveController.mountBasePath = next.defaultMountLocation;
  }
  return next;
}

function sendCommand(command) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:command', command);
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow({ show: true });
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

async function setTrayMenu() {
  if (!tray || !driveController) return;
  const accounts = await driveController.listAccounts().catch(() => []);
  const mounted = accounts.filter((account) => account.mounted).length;
  tray.setToolTip(`TerraDrive · ${mounted} drive${mounted === 1 ? '' : 's'} mounted`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open TerraDrive', click: showMainWindow },
    { label: `${mounted} drive${mounted === 1 ? '' : 's'} mounted`, enabled: false },
    { type: 'separator' },
    { label: 'Unmount all drives', enabled: mounted > 0, click: () => void unmountAllDrives(false) },
    { label: 'Quit TerraDrive · keep drives mounted', click: () => app.quit() },
    { label: 'Unmount all drives and quit', enabled: mounted > 0, click: () => void unmountAllDrives(true) },
  ]));
}

async function unmountAllDrives(quitAfter) {
  try {
    const accounts = await driveController.store.list();
    for (const account of accounts) await driveController.unmountAccount(account.id);
    await setTrayMenu();
    if (quitAfter) app.quit();
  } catch (error) {
    dialog.showErrorBox('TerraDrive could not unmount every drive', error instanceof Error ? error.message : 'Unmount failed.');
  }
}

function installTray() {
  if (tray) return;
  const iconPath = path.join(app.getAppPath(), 'assets', 'icons', 'terradrive.png');
  const image = nativeImage.createFromPath(iconPath);
  if (image.isEmpty()) return;
  const trayImage = image.resize({ width: 20, height: 20 });
  if (process.platform === 'darwin') trayImage.setTemplateImage(true);
  try {
    tray = new Tray(trayImage);
    tray.on('click', showMainWindow);
    tray.on('double-click', showMainWindow);
    void setTrayMenu();
  } catch { tray = null; }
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

function createWindow({ show = !startInBackground } = {}) {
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

  mainWindow.once('ready-to-show', () => { if (show) mainWindow.show(); });
  mainWindow.on('close', (event) => {
    if (isQuitting || !tray) return;
    event.preventDefault();
    mainWindow.hide();
  });
  mainWindow.on('closed', () => { mainWindow = null; });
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
ipcMain.handle('system:choose-mount-location', async (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('This mount-location request is not authorized.');
  if (process.platform === 'win32') throw new Error('Windows mounts use an available drive letter, not a folder location.');
  if (!mainWindow) throw new Error('The TerraDrive window is not available.');
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
  if (result.canceled || !result.filePaths[0]) return null;
  const preferences = await readPreferences();
  const next = await writePreferences({ ...preferences, defaultMountLocation: result.filePaths[0] });
  return next.defaultMountLocation;
});
ipcMain.handle('system:open-setup', (_event, driver) => {
  const url = driver === 'macFUSE' ? 'https://macfuse.github.io/'
    : driver === 'WinFsp' ? 'https://winfsp.dev/'
      : 'https://github.com/libfuse/libfuse';
  return shell.openExternal(url);
});
async function linkTeraboxWithWebSession() {
  if (!mainWindow || mainWindow.isDestroyed()) throw new Error('Open TerraDrive before linking an account.');
  const consent = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: 'Link TeraBox using a web session?',
    message: 'Official OAuth and QR authorization are not configured in this TerraDrive build.',
    detail: 'Continue only if you consent to TerraDrive reading the specific NDUS authentication cookie from this isolated TeraBox login window. TerraDrive never reads passwords or OTPs and validates the cookie with its existing TeraBox provider before saving it encrypted. This compatibility method is unofficial and may stop working if TeraBox changes or disallows it.',
    buttons: ['Continue to TeraBox', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (consent.response !== 0) throw new Error('Login cancelled.');

  const accountId = randomUUID();
  const partition = `persist:terradrive-terabox-account-${accountId}`;
  const authSession = session.fromPartition(partition);
  const loginWindow = new BrowserWindow({
    width: 980,
    height: 760,
    minWidth: 720,
    minHeight: 560,
    title: 'Connect Your TeraBox Account',
    parent: mainWindow,
    show: false,
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      devTools: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  loginWindow.once('ready-to-show', () => loginWindow.show());
  loginWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const restrictNavigation = (event, target) => { if (!isApprovedTeraboxUrl(target)) event.preventDefault(); };
  loginWindow.webContents.on('will-navigate', restrictNavigation);
  loginWindow.webContents.on('will-redirect', restrictNavigation);
  loginWindow.webContents.on('will-frame-navigate', (event, details) => { if (!isApprovedTeraboxUrl(details.url)) event.preventDefault(); });

  return new Promise((resolve, reject) => {
    let settled = false;
    let validating = false;
    const cleanup = async () => {
      clearTimeout(timer);
      authSession.cookies.removeListener('changed', onCookieChanged);
      try { await authSession.clearStorageData(); } catch { /* The isolated partition is disposable after this login attempt. */ }
      if (!loginWindow.isDestroyed()) loginWindow.close();
    };
    const finish = async (error, value) => {
      if (settled) return;
      settled = true;
      await cleanup();
      if (error) reject(error);
      else resolve(value);
    };
    const onCookieChanged = (_event, cookie, _cause, removed) => {
      if (removed || validating || !isUsableNdusCookie(cookie)) return;
      validating = true;
      void (async () => {
        try {
          // Cookie-change events can fire more than once while the provider
          // rotates session cookies. Re-read the active jar and validate the
          // current approved NDUS cookie, not a stale event payload.
          const cookies = await authSession.cookies.get({ name: 'ndus', url: LOGIN_URL });
          const approvedCookie = getApprovedNdusCookie(cookies);
          if (!approvedCookie) {
            validating = false;
            return;
          }
          const result = await driveController.addAccount({
            accountId,
            authenticationType: 'terabox-web-session-cookie',
            displayName: 'TeraBox account',
            sessionCookie: approvedCookie.value,
          });
          if (process.platform === 'darwin' && result.account.mounted) {
            const finderError = await shell.openPath(result.account.mountPath);
            if (finderError) result.warning = [result.warning, `Drive mounted, but Finder could not open it automatically: ${finderError}.`].filter(Boolean).join(' ');
          }
          await finish(null, result);
        } catch (error) {
          validating = false;
          if (!loginWindow.isDestroyed()) {
            await dialog.showMessageBox(loginWindow, {
              type: 'error',
              title: 'TeraBox authentication was not validated',
              message: error instanceof Error && /already connected/i.test(error.message)
                ? 'This TeraBox account is already connected.'
                : 'TeraBox did not accept this browser session. Sign in again or use a supported authorization method.',
              detail: 'No account is marked connected unless the existing TeraBox provider validates the credential. The session remains local and is stored encrypted only after validation.',
              buttons: ['OK'],
              noLink: true,
            });
          }
        }
      })();
    };
    authSession.cookies.on('changed', onCookieChanged);
    const timer = setTimeout(() => { void finish(new Error('TeraBox login timed out. Check your network and try again.')); }, 8 * 60 * 1000);
    loginWindow.on('close', (event) => {
      if (validating && !settled) { event.preventDefault(); return; }
      if (!settled) void finish(new Error('Login cancelled.'));
    });
    loginWindow.once('closed', () => { if (!settled) void finish(new Error('Login cancelled.')); });
    loginWindow.loadURL(LOGIN_URL).catch((error) => { void finish(new Error(`Could not open TeraBox login: ${error.message}`)); });
  });
}

ipcMain.handle('accounts:link-terabox', async (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('This account-link request is not authorized.');
  try {
    const result = await linkTeraboxWithWebSession();
    await setTrayMenu();
    return result;
  } finally { await setTrayMenu(); }
});
ipcMain.handle('accounts:list', async () => driveController.listAccounts());
ipcMain.handle('accounts:refresh-quota', async (_event, accountId) => driveController.refreshQuota(accountId));
ipcMain.handle('accounts:set-display-name', async (_event, accountId, displayName) => {
  try {
    const result = await driveController.setAccountDisplayName(accountId, displayName);
    if (process.platform === 'darwin' && result.account.mounted) await shell.openPath(result.account.mountPath);
    return result;
  } finally { await setTrayMenu(); }
});
ipcMain.handle('accounts:add', async (_event, payload) => {
  const result = await driveController.addAccount({ email: payload?.email, sessionCookie: payload?.sessionCookie, displayName: payload?.displayName });
  if (process.platform === 'darwin' && result.account.mounted) {
    const finderError = await shell.openPath(result.account.mountPath);
    if (finderError) result.warning = [result.warning, `Drive mounted, but Finder could not open it automatically: ${finderError}. Use Show in Finder in Accounts & drives.`].filter(Boolean).join(' ');
  }
  return result;
});
ipcMain.handle('accounts:mount', async (_event, accountId) => {
  try {
    const result = await driveController.mountAccount(accountId);
    if (process.platform === 'darwin' && result.mounted) {
      const finderError = await shell.openPath(result.mountPath);
      if (finderError) return { ...result, finderWarning: `Drive mounted, but Finder could not open it automatically: ${finderError}. Use Show in Finder in Accounts & drives.` };
    }
    return result;
  } finally { await setTrayMenu(); }
});
ipcMain.handle('accounts:unmount', async (_event, accountId) => {
  try { return await driveController.unmountAccount(accountId); }
  finally { await setTrayMenu(); }
});
ipcMain.handle('accounts:remove', async (_event, accountId) => {
  try { return await driveController.removeAccount(accountId); }
  finally { await setTrayMenu(); }
});
ipcMain.handle('preferences:get', async () => ({ ...defaultPreferences, ...await readPreferences() }));
ipcMain.handle('preferences:save', async (_event, value) => writePreferences(value));
ipcMain.handle('files:list', (_event, accountId, relativePath) => fileService.list(accountId, relativePath));
ipcMain.handle('files:create-folder', (_event, accountId, relativePath, name) => fileService.createFolder(accountId, relativePath, name));
ipcMain.handle('files:rename', (_event, accountId, relativePath, name) => fileService.rename(accountId, relativePath, name));
ipcMain.handle('files:move', (_event, accountId, relativePath, destination) => fileService.move(accountId, relativePath, destination));
ipcMain.handle('files:copy', (_event, accountId, relativePath, destination) => fileService.copy(accountId, relativePath, destination));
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
  installTray();
  const preferences = await readPreferences();
  driveController.autoReconnect = preferences.autoReconnect;
  driveController.mountBasePath = preferences.defaultMountLocation;
  createWindow({ show: !startInBackground });
  await applyLoginBehavior(preferences.launchAtLogin);
  driveController.restoreSavedMounts({ mountMissing: preferences.autoMountAccounts }).catch(() => undefined).finally(() => void setTrayMenu());
  app.on('activate', () => showMainWindow());
});

app.on('before-quit', () => {
  isQuitting = true;
  tray?.destroy();
  tray = null;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !tray) app.quit();
});
