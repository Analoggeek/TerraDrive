const { spawn, execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function safeRemoteName(id) {
  return `td${id.replaceAll('-', '').slice(0, 12)}`;
}

function isTransientNetworkFailure(value) {
  return /wsarecv|forcibly closed by (?:the )?remote host|connection reset|connection aborted|unexpected eof|read tcp|broken pipe|i.o timeout/i.test(String(value));
}

function isMacFuseDeviceBusy(value) {
  return /resource busy|error:\s*16/i.test(String(value)) && /macfuse|\/dev\/macfuse/i.test(String(value));
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function winFspInstallDirectories({ env = process.env, registryQuery = execFileSync } = {}) {
  const directories = [
    env.WINFSP_INSTALL_DIR,
    env['ProgramFiles(x86)'] ? path.win32.join(env['ProgramFiles(x86)'], 'WinFsp') : '',
    env.ProgramFiles ? path.win32.join(env.ProgramFiles, 'WinFsp') : '',
    'C:\\Program Files (x86)\\WinFsp',
    'C:\\Program Files\\WinFsp',
  ].filter(Boolean);

  for (const key of [
    'HKLM\\SOFTWARE\\WOW6432Node\\WinFsp\\Install',
    'HKLM\\SOFTWARE\\WinFsp\\Install',
  ]) {
    try {
      const output = registryQuery('reg.exe', ['query', key, '/v', 'InstallDir'], {
        encoding: 'utf8', windowsHide: true, timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'],
      });
      const match = String(output).match(/^\s*InstallDir\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/im);
      if (!match) continue;
      const installDir = match[1].replace(/%([^%]+)%/g, (variable, name) => env[name] ?? variable).trim();
      if (installDir) {
        directories.unshift(installDir);
        break;
      }
    } catch {
      // Registry discovery is best-effort; the environment and standard paths remain usable.
    }
  }
  return [...new Set(directories.map((directory) => directory.replace(/[\\/]+$/, '')))];
}

function isWinFspInstalled({ env = process.env, registryQuery = execFileSync, fileExists = fsSync.existsSync } = {}) {
  for (const directory of winFspInstallDirectories({ env, registryQuery })) {
    const binDirectory = path.win32.basename(directory).toLowerCase() === 'bin'
      ? directory
      : path.win32.join(directory, 'bin');
    if (fileExists(path.win32.join(binDirectory, 'winfsp-x64.dll'))) return true;
  }
  return false;
}

function decodeMountPath(value) {
  return value.replace(/\\(040|011|012|134)/g, (_match, octal) => String.fromCharCode(parseInt(octal, 8)));
}

function parseMountRecords(output) {
  return String(output).split(/\r?\n/).flatMap((line) => {
    const marker = line.lastIndexOf(' on ');
    const options = line.lastIndexOf(' (');
    if (marker < 0 || options <= marker + 4) return [];
    return [{
      source: line.slice(0, marker).trim(),
      mountPath: decodeMountPath(line.slice(marker + 4, options).trim()),
      options: line.slice(options + 2).replace(/\)\s*$/, '').trim(),
    }];
  });
}

async function inspectMacFuseMount(mountPath) {
  try {
    const { stdout } = await execFileAsync('/sbin/mount', [], { encoding: 'utf8', timeout: 5000 });
    const expected = path.resolve(mountPath);
    return parseMountRecords(stdout).find((record) => path.resolve(record.mountPath) === expected
      && (/macfuse/i.test(record.source) || /macfuse/i.test(record.options))) ?? null;
  } catch { return null; }
}

async function inspectMountTablePath(mountPath) {
  try {
    const { stdout } = await execFileAsync('/sbin/mount', [], { encoding: 'utf8', timeout: 5000 });
    const expected = path.resolve(mountPath);
    return parseMountRecords(stdout).some((record) => path.resolve(record.mountPath) === expected);
  } catch { return false; }
}

function parseMountedPaths(output, platform = process.platform) {
  if (platform === 'darwin') {
    return parseMountRecords(output).map((record) => record.mountPath);
  }
  if (platform === 'linux') {
    return String(output).split(/\r?\n/).flatMap((line) => {
      const fields = line.trim().split(/\s+/);
      return fields.length >= 5 ? [decodeMountPath(fields[4])] : [];
    });
  }
  return [];
}

async function inspectMountedPath(mountPath, platform = process.platform) {
  if (platform === 'darwin') return inspectMountTablePath(mountPath);
  if (platform === 'linux') {
    try {
      const mountInfo = await fs.readFile('/proc/self/mountinfo', 'utf8');
      const expected = path.resolve(mountPath);
      return parseMountedPaths(mountInfo, platform).some((candidate) => path.resolve(candidate) === expected);
    } catch { return false; }
  }
  if (platform === 'win32') {
    return fsSync.existsSync(`${mountPath.replace(/[\\/]+$/, '')}\\`);
  }
  return false;
}

async function inspectRcloneProcess(pid, binaryPath, mountPath, platform = process.platform) {
  if (!Number.isSafeInteger(pid) || pid < 2) return false;
  try {
    let command;
    if (platform === 'win32') {
      const script = `$p=Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}'; if ($p) { $p.CommandLine }`;
      ({ stdout: command } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 5000 }));
    } else {
      ({ stdout: command } = await execFileAsync('ps', ['-ww', '-p', String(pid), '-o', 'command='], { encoding: 'utf8', timeout: 5000 }));
    }
    const normalized = command.toLowerCase();
    return normalized.includes(path.basename(binaryPath).toLowerCase())
      && normalized.includes(String(mountPath).toLowerCase())
      && /\bmount\b/.test(normalized);
  } catch { return false; }
}

function normalizeSession(value) {
  if (typeof value !== 'string') throw new Error('Enter the TeraBox browser session ID.');
  const raw = value.trim();
  const match = raw.match(/(?:^|;\s*)ndus=([^;]+)/i);
  const token = (match ? match[1] : raw.replace(/^ndus=/i, '')).trim();
  if (!token || token.length > 16000 || /[\s\0;]/.test(token)) {
    throw new Error('Enter only the NDUS session value, or a browser cookie string containing ndus=...');
  }
  return token;
}

function parseQuota(text) {
  let total;
  let used;
  try {
    const value = JSON.parse(text);
    total = Number(value.total ?? value.Total ?? 0);
    used = Number(value.used ?? value.Used ?? 0);
  } catch {
    const parseHuman = (value) => {
      const match = value.match(/^\s*([\d,.]+)\s*(B|KiB|MiB|GiB|TiB|KB|MB|GB|TB)?\s*$/i);
      if (!match) return NaN;
      const amount = Number(match[1].replaceAll(',', ''));
      const unit = (match[2] || 'B').toUpperCase();
      const power = { B: 0, KB: 1, KIB: 1, MB: 2, MIB: 2, GB: 3, GIB: 3, TB: 4, TIB: 4 }[unit];
      return amount * 1024 ** power;
    };
    const totalLine = text.match(/^Total:\s*(.+)$/im);
    const usedLine = text.match(/^Used:\s*(.+)$/im);
    total = totalLine ? parseHuman(totalLine[1]) : NaN;
    used = usedLine ? parseHuman(usedLine[1]) : NaN;
  }
  return Number.isFinite(total) && Number.isFinite(used) && total > 0
    ? { totalBytes: total, usedBytes: used }
    : null;
}

class RcloneController {
  constructor({ store, resourcesPath, appPath, platform = process.platform, arch = process.arch, processInspector = inspectRcloneProcess, mountPointInspector = inspectMountedPath, macFuseMountInspector = inspectMacFuseMount, forceUnmountMountPoint = (mountPath) => execFileAsync('/sbin/umount', ['-f', mountPath], { encoding: 'utf8', timeout: 8000 }), terminateProcess = (pid) => process.kill(pid, 'SIGTERM'), spawnProcess = spawn, retryDelay = delay, mountStableMs = 900, autoReconnect = true, mountBasePath = '' }) {
    this.store = store;
    this.resourcesPath = resourcesPath;
    this.appPath = appPath;
    this.platform = platform;
    this.arch = arch;
    this.processInspector = processInspector;
    this.mountPointInspector = mountPointInspector;
    this.macFuseMountInspector = macFuseMountInspector;
    this.forceUnmountMountPoint = forceUnmountMountPoint;
    this.terminateProcess = terminateProcess;
    this.spawnProcess = spawnProcess;
    this.retryDelay = retryDelay;
    this.mountStableMs = mountStableMs;
    this.autoReconnect = autoReconnect;
    this.mountBasePath = mountBasePath;
    this.registryPath = path.join(appPath, 'mount-processes.v1.json');
    this.mounts = new Map();
    this.mountWarnings = new Map();
    this.mountRecoveryAttempts = new Map();
    this.mountRecoveryGeneration = new Map();
    this.mountPromises = new Map();
    this.unmountPromises = new Map();
    this.mountQueue = Promise.resolve();
  }

  async readProcessRegistry() {
    try {
      const value = JSON.parse(await fs.readFile(this.registryPath, 'utf8'));
      return Array.isArray(value.records) ? value.records.filter((record) => record && typeof record.accountId === 'string' && Number.isSafeInteger(record.pid) && record.pid > 1 && typeof record.mountPath === 'string') : [];
    } catch { return []; }
  }

  async readMountLog(logPath, maxBytes = 16384) {
    let handle;
    try {
      handle = await fs.open(logPath, 'r');
      const { size } = await handle.stat();
      const length = Math.min(size, maxBytes);
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, Math.max(0, size - length));
      return buffer.toString('utf8');
    } catch { return ''; }
    finally { await handle?.close().catch(() => undefined); }
  }

  async writeProcessRegistry(records) {
    await fs.mkdir(path.dirname(this.registryPath), { recursive: true });
    const tempPath = `${this.registryPath}.${process.pid}.${randomUUID()}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify({ version: 1, records }), { mode: 0o600 });
    if (this.platform !== 'win32') await fs.chmod(tempPath, 0o600);
    await fs.rename(tempPath, this.registryPath);
    if (this.platform !== 'win32') await fs.chmod(this.registryPath, 0o600);
  }

  async saveMountProcess(accountId, pid, mountPath) {
    const records = (await this.readProcessRegistry()).filter((record) => record.accountId !== accountId);
    records.push({ accountId, pid, mountPath });
    await this.writeProcessRegistry(records);
  }

  async forgetMountProcess(accountId, pid) {
    const records = await this.readProcessRegistry();
    const remaining = records.filter((record) => record.accountId !== accountId || (pid && record.pid !== pid));
    await this.writeProcessRegistry(remaining);
  }

  getBinaryPath() {
    const goPlatform = this.platform === 'win32' ? 'windows' : this.platform;
    const goArch = this.arch === 'x64' ? 'x64' : this.arch;
    const filename = this.platform === 'win32' ? 'rclone.exe' : 'rclone';
    const packaged = path.join(this.resourcesPath, 'rclone', `${goPlatform}-${goArch}`, filename);
    const development = path.join(__dirname, '..', 'native', 'bin', `${goPlatform}-${goArch}`, filename);
    const binaryPath = fsSync.existsSync(packaged) ? packaged : development;
    if (!fsSync.existsSync(binaryPath)) {
      throw new Error('The TeraBox drive helper is missing. Rebuild the native helper for this platform.');
    }
    return binaryPath;
  }

  defaultMountPath(email, id, accounts) {
    if (this.platform === 'win32') {
      const used = new Set(accounts.map((account) => account.mountPath.toUpperCase()));
      for (const letter of 'ZYXWVUTSRQPONMLKJIHGFED') {
        const drive = `${letter}:`;
        if (!used.has(drive) && !fsSync.existsSync(`${drive}\\`)) return drive;
      }
      throw new Error('No free drive letters remain (T: to Z:). Unmount a drive or free a letter in Windows.');
    }
    const slug = (email || 'account').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36) || 'account';
    const basePath = this.mountBasePath ? path.resolve(this.mountBasePath) : path.join(os.homedir(), 'TerraDrive');
    return path.join(basePath, `${slug}-${id.slice(0, 12)}`);
  }

  async writeTemporaryConfig(accountId, sessionCookie) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-rclone-'));
    const configPath = path.join(directory, 'rclone.conf');
    const remote = safeRemoteName(accountId);
    const contents = `[${remote}]\ntype = terabox\ncookie = ${sessionCookie}\ndomain = https://www.terabox.com\n`;
    await fs.writeFile(configPath, contents, { mode: 0o600, flag: 'wx' });
    if (this.platform !== 'win32') await fs.chmod(configPath, 0o600);
    return { directory, configPath, remote };
  }

  async cleanTemporaryConfig(directory) {
    await fs.rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }

  run(binaryPath, args, timeoutMs = 45000) {
    return new Promise((resolve, reject) => {
      const child = spawn(binaryPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('TeraBox did not respond in time. Check your internet connection and try again.'));
      }, timeoutMs);
      child.stdout.on('data', (data) => { stdout = (stdout + data.toString()).slice(-1024 * 1024); });
      child.stderr.on('data', (data) => { stderr = (stderr + data.toString()).slice(-1024 * 1024); });
      child.once('error', () => {
        clearTimeout(timer);
        reject(new Error('The TeraBox helper could not start on this device.'));
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve({ stdout, stderr });
        else reject(new Error('TeraBox could not verify this session. Check that the NDUS value is current and belongs to the selected account.'));
      });
    });
  }

  async verifySession(accountId, token) {
    const binaryPath = this.getBinaryPath();
    const config = await this.writeTemporaryConfig(accountId, token);
    try {
      const { stdout } = await this.run(binaryPath, ['--config', config.configPath, 'about', `${config.remote}:`]);
      return parseQuota(stdout);
    } finally {
      await this.cleanTemporaryConfig(config.directory);
    }
  }

  async addAccount({ email: inputEmail = '', displayName, sessionCookie, accountId, authenticationType = 'manual-session' }) {
    const email = typeof inputEmail === 'string' ? inputEmail.trim() : '';
    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)) {
      throw new Error('Enter a valid email address or leave it blank when TeraBox does not provide one.');
    }
    const accounts = await this.store.list();
    if (email && accounts.some((account) => account.email && account.email.toLowerCase() === email.toLowerCase())) {
      throw new Error('That email already has a drive. Remove it before reconnecting.');
    }
    const token = normalizeSession(sessionCookie);
    for (const existing of accounts) {
      try {
        if (await this.store.getSession(existing.id) === token) throw new Error('This TeraBox account is already connected.');
      } catch (error) {
        if (error.message === 'This TeraBox account is already connected.') throw error;
      }
    }
    const id = accountId || randomUUID();
    if (accounts.some((account) => account.id === id)) throw new Error('This account is already connected.');
    const quota = await this.verifySession(id, token);
    const mountPath = this.defaultMountPath(email, id, accounts);
    const account = await this.store.add({ id, email, displayName, mountPath, quota, sessionCookie: token, authenticationType });
    let mounted = false;
    let warning = null;
    try {
      await this.mountAccount(id);
      mounted = true;
    } catch (error) {
      warning = error.message;
    }
    return { account: { ...account, mounted }, warning };
  }

  async setAccountDisplayName(accountId, inputName) {
    const displayName = typeof inputName === 'string' ? inputName.trim() : '';
    if (!displayName || displayName.length > 64 || [...displayName].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
      throw new Error('Drive name must be 1–64 characters without control characters.');
    }
    const wasMounted = this.isAccountMounted(accountId);
    if (wasMounted) await this.unmountAccount(accountId);
    let account;
    try {
      account = await this.store.updateDisplayName(accountId, displayName);
    } catch (error) {
      if (wasMounted) await this.mountAccount(accountId).catch(() => undefined);
      throw error;
    }
    let mounted = false;
    let warning = null;
    if (wasMounted) {
      try { await this.mountAccount(accountId); mounted = true; }
      catch (error) { warning = error instanceof Error ? error.message : 'The drive name was saved, but the drive could not be remounted.'; }
    }
    return { account: { ...account, mounted }, warning };
  }

  isAccountMounted(accountId) {
    const entry = this.mounts.get(accountId);
    return Boolean(entry && (entry.ready || entry.persistent));
  }

  async listAccounts() {
    const accounts = await this.store.list();
    for (const account of accounts) {
      if (!this.isAccountMounted(account.id)) continue;
      const logPath = path.join(this.appPath, 'logs', `mount-${account.id}.log`);
      const output = await this.readMountLog(logPath);
      if (/size of upload file more than allowed free plan limit\s*\(4gb\)/i.test(output)) {
        this.mountWarnings.set(account.id, this.mountPrerequisiteMessage(output));
      }
    }
    return accounts.map((account) => ({
      ...account,
      mounted: this.isAccountMounted(account.id),
      ...(this.mountWarnings.has(account.id) ? { mountWarning: this.mountWarnings.get(account.id) } : {}),
    }));
  }

  async refreshQuota(accountId) {
    const sessionCookie = await this.store.getSession(accountId);
    const quota = await this.verifySession(accountId, sessionCookie);
    if (!quota) throw new Error('The TeraBox service did not return quota information.');
    return this.store.updateQuota(accountId, quota);
  }

  macFuseLibraryPath() {
    if (this.platform !== 'darwin') return null;
    const candidates = [
      '/usr/local/lib/libfuse.2.dylib',
      '/usr/local/lib/libfuse.dylib',
      '/usr/local/lib/libosxfuse.2.dylib',
      '/usr/local/lib/libfuse-t.dylib',
      '/opt/homebrew/lib/libfuse.2.dylib',
      '/opt/homebrew/lib/libfuse.dylib',
      '/opt/homebrew/lib/libosxfuse.2.dylib',
      '/opt/homebrew/lib/libfuse-t.dylib',
      '/opt/homebrew/opt/macfuse/lib/libfuse.2.dylib',
      '/Library/Frameworks/macFUSE.framework/Versions/Current/Libraries/libfuse.2.dylib',
      '/Library/Frameworks/macFUSE.framework/Versions/A/Libraries/libfuse.2.dylib',
      '/Library/Filesystems/macfuse.fs/Contents/Resources/lib/libfuse.2.dylib',
    ];
    return candidates.find((candidate) => fsSync.existsSync(candidate)) ?? null;
  }

  mountDriverStatus() {
    if (this.platform === 'darwin') {
      const filesystemBundle = ['/Library/Filesystems/macfuse.fs', '/Library/Filesystems/macFUSE.fs']
        .some((candidate) => fsSync.existsSync(candidate));
      return filesystemBundle && Boolean(this.macFuseLibraryPath());
    }
    if (this.platform === 'win32') return isWinFspInstalled();
    try { fsSync.accessSync('/dev/fuse', fsSync.constants.R_OK | fsSync.constants.W_OK); return true; } catch { return false; }
  }

  async prepareMountPath(account) {
    if (this.platform === 'win32') return account;
    const currentPath = path.resolve(account.mountPath);
    await fs.mkdir(currentPath, { recursive: true });
    if ((await fs.readdir(currentPath)).length === 0) return account;

    const accounts = await this.store.list();
    const claimedPaths = new Set(accounts.filter((item) => item.id !== account.id).map((item) => path.resolve(item.mountPath)));
    const baseName = `${path.basename(currentPath)}-drive`;
    for (let index = 1; index <= 100; index += 1) {
      const candidate = path.join(path.dirname(currentPath), index === 1 ? baseName : `${baseName}-${index}`);
      if (claimedPaths.has(path.resolve(candidate))) continue;
      await fs.mkdir(candidate, { recursive: true });
      if ((await fs.readdir(candidate)).length !== 0) continue;
      const updated = await this.store.updateMountPath(account.id, candidate);
      return { ...account, ...updated, mountPath: candidate };
    }
    throw new Error('The saved mount folder contains local files and no empty alternative could be created. Move or rename that folder, then retry.');
  }

  async hasTrackedMountProcess(mountPath) {
    const expected = path.resolve(mountPath);
    if ([...this.mounts.values()].some((entry) => entry.mountPath && path.resolve(entry.mountPath) === expected && (entry.ready || entry.persistent))) return true;
    const binaryPath = (() => { try { return this.getBinaryPath(); } catch { return null; } })();
    if (!binaryPath) return false;
    const records = await this.readProcessRegistry();
    for (const record of records) {
      if (path.resolve(record.mountPath) !== expected) continue;
      if (await this.processInspector(record.pid, binaryPath, mountPath, this.platform)) return true;
    }
    return false;
  }

  async releaseMacFuseMount(mountPath, { allowTrackedProcess = false } = {}) {
    if (this.platform !== 'darwin') return false;
    const record = await this.macFuseMountInspector(mountPath).catch(() => null);
    if (!record) return false;
    if (!allowTrackedProcess && await this.hasTrackedMountProcess(mountPath)) return false;
    await this.forceUnmountMountPoint(mountPath).catch(() => undefined);
    for (let check = 0; check < 50; check += 1) {
      const [stillMounted, stillMacFuse] = await Promise.all([
        this.mountPointInspector(mountPath, this.platform).catch(() => false),
        this.macFuseMountInspector(mountPath).catch(() => null),
      ]);
      if (!stillMounted && !stillMacFuse) return true;
      await this.retryDelay(100);
    }
    return false;
  }

  mountAccount(accountId, { automaticRecovery = false } = {}) {
    const unmounting = this.unmountPromises.get(accountId);
    if (unmounting) return unmounting.then(() => this.mountAccount(accountId, { automaticRecovery }));
    if (this.isAccountMounted(accountId)) {
      return this.store.get(accountId).then((account) => ({ mounted: true, mountPath: account.mountPath }));
    }
    const pending = this.mountPromises.get(accountId);
    if (pending) return pending;
    const task = this.mountQueue.catch(() => undefined).then(() => this.startMountWithRetry(accountId));
    this.mountQueue = task.then(() => undefined, () => undefined);
    const tracked = task.then((result) => {
      this.mountWarnings.delete(accountId);
      if (!automaticRecovery) this.mountRecoveryAttempts.delete(accountId);
      this.mountRecoveryGeneration.set(accountId, (this.mountRecoveryGeneration.get(accountId) ?? 0) + 1);
      return result;
    }, (error) => {
      this.mountWarnings.set(accountId, error instanceof Error ? error.message : 'The drive could not be mounted.');
      throw error;
    }).finally(() => {
      if (this.mountPromises.get(accountId) === tracked) this.mountPromises.delete(accountId);
    });
    this.mountPromises.set(accountId, tracked);
    return tracked;
  }

  async startMountWithRetry(accountId) {
    let networkRetries = 0;
    let busyRetries = 0;
    while (true) {
      try {
        return await this.startMountAccount(accountId);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (isTransientNetworkFailure(message) && networkRetries < 1) {
          networkRetries += 1;
          await this.retryDelay(1200);
          continue;
        }
        if (this.platform === 'darwin' && isMacFuseDeviceBusy(message) && busyRetries < 2) {
          busyRetries += 1;
          const account = await this.store.get(accountId).catch(() => null);
          if (account?.mountPath) await this.releaseMacFuseMount(account.mountPath);
          await this.retryDelay(800 * busyRetries);
          continue;
        }
        throw error;
      }
    }
  }

  schedulePostMountRecovery(accountId) {
    if (!this.autoReconnect) return;
    const attempt = this.mountRecoveryAttempts.get(accountId) ?? 0;
    if (attempt >= 2) return;
    this.mountRecoveryAttempts.set(accountId, attempt + 1);
    const generation = (this.mountRecoveryGeneration.get(accountId) ?? 0) + 1;
    this.mountRecoveryGeneration.set(accountId, generation);
    void (async () => {
      await this.retryDelay(1500 * (attempt + 1));
      if (this.mountRecoveryGeneration.get(accountId) !== generation
        || this.isAccountMounted(accountId)
        || this.mountPromises.has(accountId)
        || this.unmountPromises.has(accountId)) return;
      try {
        await this.mountAccount(accountId, { automaticRecovery: true });
      } catch (error) {
        if (isTransientNetworkFailure(error instanceof Error ? error.message : error)) this.schedulePostMountRecovery(accountId);
      }
    })();
  }

  async startMountAccount(accountId) {
    if (this.isAccountMounted(accountId)) {
      const active = await this.store.get(accountId);
      return { mounted: true, mountPath: active.mountPath };
    }
    let account = await this.store.get(accountId);
    if (!this.mountDriverStatus()) throw new Error(this.mountPrerequisiteMessage());
    if (await this.mountPointInspector(account.mountPath, this.platform)) {
      const recoveredStaleMacFuse = this.platform === 'darwin'
        && await this.releaseMacFuseMount(account.mountPath);
      if (!recoveredStaleMacFuse) {
        throw new Error('A filesystem is already mounted at this location. Unmount or eject it in Finder before retrying TerraDrive.');
      }
    }
    const sessionCookie = await this.store.getSession(accountId);
    const binaryPath = this.getBinaryPath();
    account = await this.prepareMountPath(account);
    const config = await this.writeTemporaryConfig(accountId, sessionCookie);
    try {
      if (this.platform !== 'win32') {
        await fs.mkdir(account.mountPath, { recursive: true });
        if ((await fs.readdir(account.mountPath)).length > 0) {
          throw new Error('Mount folder is not empty. Move local files out of it before mounting.');
        }
      }
      const cacheDir = path.join(this.appPath, 'cache', accountId);
      await fs.mkdir(cacheDir, { recursive: true });
    const args = [
      '--config', config.configPath,
      'mount', `${config.remote}:`, account.mountPath,
      '--vfs-cache-mode', 'writes',
      '--vfs-cache-max-size', '20G',
      '--vfs-cache-max-age', '24h',
      '--cache-dir', cacheDir,
      '--log-level', 'INFO',
    ];
    if (this.platform === 'win32') args.push('--links');
    if (this.platform === 'win32' || this.platform === 'darwin') args.push('--volname', `TerraDrive - ${account.displayName || account.email}`);

    const logPath = path.join(this.appPath, 'logs', `mount-${accountId}.log`);
    await fs.mkdir(path.dirname(logPath), { recursive: true, mode: 0o700 });
    if (this.platform !== 'win32') await fs.chmod(path.dirname(logPath), 0o700);
    let logDescriptor;
    let child;
    try {
      logDescriptor = fsSync.openSync(logPath, 'w', 0o600);
      if (this.platform !== 'win32') fsSync.chmodSync(logPath, 0o600);
      const env = this.platform === 'darwin' && this.macFuseLibraryPath()
        ? { ...process.env, CGOFUSE_LIBFUSE_PATH: this.macFuseLibraryPath() }
        : process.env;
      child = this.spawnProcess(binaryPath, args, { detached: true, windowsHide: true, stdio: ['ignore', 'ignore', logDescriptor], env });
    } finally {
      if (logDescriptor !== undefined) fsSync.closeSync(logDescriptor);
    }
    child.unref();
    const entry = { child, pid: child.pid, ready: false, directory: config.directory, mountPath: account.mountPath, logPath };
    this.mounts.set(accountId, entry);
    await this.saveMountProcess(accountId, child.pid, account.mountPath);

    await new Promise((resolve, reject) => {
      let settled = false;
      let pollTimer;
      let stabilityTimer;
      let checking = false;
      const deadline = Date.now() + 30000;
      const clearTimers = () => { clearTimeout(pollTimer); clearTimeout(stabilityTimer); };
      const finishReady = () => {
        if (settled) return;
        settled = true;
        clearTimers();
        entry.ready = true;
        entry.readyAt = Date.now();
        resolve();
      };
      const fail = (output) => {
        if (settled) return;
        settled = true;
        clearTimers();
        reject(new Error(this.mountPrerequisiteMessage(output)));
      };
      const checkLog = async () => {
        if (settled || checking) return;
        checking = true;
        try {
          const output = await this.readMountLog(logPath);
          if (child.exitCode !== null) { fail(output); return; }
          if (/fatal error:|failed to mount FUSE fs|mount failed:/i.test(output)) { fail(output); return; }
          if (/mounting on/i.test(output)) {
            const actuallyMounted = await this.mountPointInspector(account.mountPath, this.platform).catch(() => false);
            if (actuallyMounted && !stabilityTimer) {
              stabilityTimer = setTimeout(async () => {
                stabilityTimer = null;
                const finalOutput = await this.readMountLog(logPath);
                const stillMounted = await this.mountPointInspector(account.mountPath, this.platform).catch(() => false);
                if (child.exitCode !== null) fail(finalOutput);
                else if (stillMounted) finishReady();
                else void checkLog();
              }, this.mountStableMs);
            } else if (!actuallyMounted && stabilityTimer) {
              clearTimeout(stabilityTimer);
              stabilityTimer = null;
            }
          }
          if (Date.now() >= deadline) { fail(output); return; }
        } finally {
          checking = false;
          if (!settled) pollTimer = setTimeout(checkLog, 500);
        }
      };
      child.once('error', async () => fail(await this.readMountLog(logPath)));
      child.once('exit', async () => {
        const output = await this.readMountLog(logPath);
        let recoverUnexpectedExit = false;
        if (this.mounts.get(accountId) === entry) {
          this.mounts.delete(accountId);
          if (entry.ready) {
            if (entry.readyAt && Date.now() - entry.readyAt >= 120000) this.mountRecoveryAttempts.delete(accountId);
            this.mountWarnings.set(accountId, this.mountPrerequisiteMessage(output));
            recoverUnexpectedExit = isTransientNetworkFailure(output) || this.platform === 'win32';
          }
        }
        await this.forgetMountProcess(accountId, child.pid).catch(() => undefined);
        await this.cleanTemporaryConfig(config.directory);
        if (recoverUnexpectedExit) this.schedulePostMountRecovery(accountId);
        fail(output);
      });
      void checkLog();
    });

    await this.cleanTemporaryConfig(config.directory);
    return { mounted: true, mountPath: account.mountPath };
    } catch (error) {
      const entry = this.mounts.get(accountId);
      if (entry && !entry.ready) {
        this.mounts.delete(accountId);
        entry.child.kill('SIGTERM');
        await this.forgetMountProcess(accountId, entry.pid).catch(() => undefined);
      }
      if (!this.mounts.has(accountId)) await this.cleanTemporaryConfig(config.directory);
      throw error;
    }
  }

  mountPrerequisiteMessage(output = '') {
    const text = String(output);
    const detail = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(-3).join(' ')
      .replace(/\b(ndus|cookie|session(?:cookie)?|authorization|set-cookie)\s*[=:]\s*[^\s,;]+/gi, '$1=[redacted]')
      .replace(/https?:\/\/[^\s]+/gi, '[service URL]')
      .replace(/--config\s+[^\s]+/gi, '--config [hidden]')
      .slice(-280);
    const detailSuffix = detail ? ` Details: ${detail}` : '';
    if (/size of upload file more than allowed free plan limit\s*\(4gb\)/i.test(text)) {
      return `TeraBox free accounts reject a single file larger than 4GB. This is an upload-plan limit, not a WinFsp/macFUSE mount failure; the drive can remain mounted, but this file will not upload unless you split it into smaller files or use a plan that allows larger uploads.${detailSuffix}`;
    }
    if (this.platform === 'win32' && /symlinks not supported without the --links flag/i.test(text)) {
      return `The TeraBox drive contains symbolic-link entries, but this Windows mount was started without rclone’s --links compatibility option. Update TerraDrive and retry the mount.${detailSuffix}`;
    }
    if (isTransientNetworkFailure(text)) {
      return `TeraBox temporarily closed the network connection during drive startup. TerraDrive retries this kind of failure automatically; if it continues, check the internet connection or retry when TeraBox is reachable.${detailSuffix}`;
    }
    if (!text && this.platform === 'darwin') {
      if (!fsSync.existsSync('/Library/Filesystems/macfuse.fs')) {
        return 'macFUSE is not installed. Install it from the official macFUSE site and approve its system software in macOS when prompted.';
      }
      if (!this.macFuseLibraryPath()) {
        return 'macFUSE’s system extension is present, but its libfuse runtime library is missing. Reinstall the official macFUSE package, complete any macOS approval prompt, and restart TerraDrive.';
      }
    }
    if (/401|unauthori[sz]ed|session.{0,20}(expired|invalid)|invalid.{0,20}(cookie|session)|login required/i.test(text)) {
      return 'TeraBox rejected this session. Reconnect the account with a current NDUS value from its browser session.';
    }
    if (/unknown command.{0,40}mount|mount.{0,40}unknown command/i.test(text)) {
      return `This rclone helper was built without the operating system mount command. Install the latest TerraDrive build and try again.${detailSuffix}`;
    }
    if (this.platform === 'darwin' && /mounting on/i.test(text) && !/fatal error:|failed to mount|operation not permitted|permission denied/i.test(text)) {
      return `rclone began mount initialization, but macOS did not register a live filesystem at the mount path. macFUSE was detected, so reinstall is not the next step; check macOS approval, any stale mount at that path, and the actual mount error details.${detailSuffix}`;
    }
    if (this.platform === 'darwin' && /cgofuse:\s*cannot find FUSE/i.test(text)) {
      return `TerraDrive could not load macFUSE's user-space libfuse library. The macFUSE system extension may be present, but its runtime library is missing, incompatible, or not loadable. Reinstall the latest official macFUSE package, finish any macOS approval prompt, restart if requested, then restart TerraDrive and retry.${detailSuffix}`;
    }
    if (this.platform === 'darwin' && isMacFuseDeviceBusy(text)) {
      return `macFUSE temporarily reported its device as busy. TerraDrive now checks for and detaches an orphaned TerraDrive mount at this exact path, then retries the mount automatically. If all retries fail, use Eject in Finder once and retry; reinstalling macFUSE is not needed.${detailSuffix}`;
    }
    if (/device or resource busy|already mounted|mountpoint.{0,40}(not empty|busy)|mount path.{0,30}(busy|not empty)/i.test(text)) {
      return `The mount location is already in use. Unmount the old drive or choose an empty mount folder, then retry.${detailSuffix}`;
    }
    if (/macfuse|osxfuse|fuse|extension|kernel|operation not permitted|permission denied|mount helper.*not available/i.test(text)) {
      if (this.platform === 'darwin') return `macFUSE could not complete the mount. Check the macOS Privacy & Security approval, restart if prompted, and retry.${detailSuffix}`;
      if (this.platform === 'win32') return `WinFsp could not complete the mount. Install/repair WinFsp, restart TerraDrive, and retry.${detailSuffix}`;
      return `FUSE 3 could not complete the mount. Check fuse3 and /dev/fuse permissions.${detailSuffix}`;
    }
    if (/unknown option|invalid argument|unsupported/i.test(text)) {
      return `The installed filesystem driver rejected a mount option. Update the system driver and TerraDrive, then retry.${detailSuffix}`;
    }
    if (this.platform === 'darwin') return `The macOS mount helper exited before a stable mount was confirmed. Check macFUSE approval, mount-folder permissions, and the current TeraBox session.${detailSuffix}`;
    if (this.platform === 'win32') return `The Windows mount helper exited before a stable mount was confirmed. Check WinFsp, available drive letters, and the current TeraBox session.${detailSuffix}`;
    return `The Linux mount helper exited before a stable mount was confirmed. Check FUSE 3, /dev/fuse permissions, and the current TeraBox session.${detailSuffix}`;
  }

  unmountAccount(accountId) {
    this.mountRecoveryGeneration.set(accountId, (this.mountRecoveryGeneration.get(accountId) ?? 0) + 1);
    this.mountRecoveryAttempts.delete(accountId);
    const existing = this.unmountPromises.get(accountId);
    if (existing) return existing;
    const task = (async () => {
      const mounting = this.mountPromises.get(accountId);
      if (mounting) await mounting.catch(() => undefined);
      return this.stopMountAccount(accountId);
    })();
    const tracked = task.finally(() => {
      if (this.unmountPromises.get(accountId) === tracked) this.unmountPromises.delete(accountId);
    });
    this.unmountPromises.set(accountId, tracked);
    return tracked;
  }

  async stopMountAccount(accountId) {
    const entry = this.mounts.get(accountId);
    if (!entry) {
      await this.forgetMountProcess(accountId).catch(() => undefined);
      if (this.platform === 'darwin') {
        const account = await this.store.get(accountId).catch(() => null);
        if (account?.mountPath && await this.mountPointInspector(account.mountPath, this.platform)) {
          const released = await this.releaseMacFuseMount(account.mountPath);
          if (!released) throw new Error('macFUSE still has this drive mounted. TerraDrive could not release its stale mount; please try Eject in Finder, then retry.');
        }
      }
      return { mounted: false };
    }
    this.mounts.delete(accountId);
    const pid = entry.pid ?? entry.child?.pid;
    if (entry.child) {
      await new Promise((resolve) => {
        let settled = false;
        const finish = () => { if (settled) return; settled = true; clearTimeout(timer); resolve(); };
        const timer = setTimeout(() => {
          try { entry.child.kill('SIGKILL'); } catch { /* Already stopped. */ }
          finish();
        }, 6000);
        entry.child.once('exit', finish);
        try { entry.child.kill('SIGTERM'); } catch { finish(); }
      });
    } else if (pid && await this.processInspector(pid, this.getBinaryPath(), entry.mountPath, this.platform)) {
      try { this.terminateProcess(pid); } catch { /* Process may have exited between inspection and signal. */ }
      const deadline = Date.now() + 6000;
      while (Date.now() < deadline && await this.processInspector(pid, this.getBinaryPath(), entry.mountPath, this.platform)) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    await this.forgetMountProcess(accountId, pid).catch(() => undefined);
    if (entry.directory) await this.cleanTemporaryConfig(entry.directory);
    if (this.platform === 'darwin' && entry.mountPath
      && await this.mountPointInspector(entry.mountPath, this.platform)
      && !await this.releaseMacFuseMount(entry.mountPath, { allowTrackedProcess: true })) {
      throw new Error('macFUSE did not release this drive after unmount. TerraDrive tried to detach the stale mount; eject it in Finder before mounting again.');
    }
    return { mounted: false };
  }

  async removeAccount(accountId) {
    await this.unmountAccount(accountId);
    const account = await this.store.get(accountId);
    this.mountWarnings.delete(accountId);
    await this.store.remove(accountId);
    if (account.mountPath && this.platform !== 'win32') {
      // Keep the user's mount directory; rclone owns only its contents view.
    }
  }

  async restoreSavedMounts({ mountMissing = true } = {}) {
    const accounts = await this.store.list();
    const registry = await this.readProcessRegistry();
    let binaryPath = null;
    try { binaryPath = this.getBinaryPath(); } catch { /* Standard mount flow will report the missing helper. */ }
    for (const account of accounts) {
      const saved = registry.find((record) => record.accountId === account.id && record.mountPath === account.mountPath);
      if (!saved || !binaryPath) continue;
      const processIsOurs = await this.processInspector(saved.pid, binaryPath, account.mountPath, this.platform);
      const mountIsLive = processIsOurs && await this.mountPointInspector(account.mountPath, this.platform);
      if (mountIsLive) {
        this.mounts.set(account.id, { child: null, pid: saved.pid, ready: true, persistent: true, directory: null, mountPath: account.mountPath });
      } else {
        if (processIsOurs) {
          try { this.terminateProcess(saved.pid); } catch { /* Process may have exited already. */ }
          const deadline = Date.now() + 5000;
          while (Date.now() < deadline && await this.processInspector(saved.pid, binaryPath, account.mountPath, this.platform)) {
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
        }
        await this.forgetMountProcess(account.id, saved.pid).catch(() => undefined);
      }
    }
    if (!mountMissing) return;
    for (const account of accounts) {
      if (this.isAccountMounted(account.id) || account.mountEnabled === false) continue;
      try { await this.mountAccount(account.id); } catch { /* Report as unmounted in the UI; never log tokens. */ }
    }
  }
}

module.exports = { RcloneController, normalizeSession, parseQuota, parseMountRecords, parseMountedPaths, inspectMountedPath, winFspInstallDirectories, isWinFspInstalled };
