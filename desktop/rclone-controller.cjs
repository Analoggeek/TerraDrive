const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function safeRemoteName(id) {
  return `td${id.replaceAll('-', '').slice(0, 12)}`;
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
  constructor({ store, resourcesPath, appPath, platform = process.platform, arch = process.arch }) {
    this.store = store;
    this.resourcesPath = resourcesPath;
    this.appPath = appPath;
    this.platform = platform;
    this.arch = arch;
    this.mounts = new Map();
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
      for (const letter of ['T', 'U', 'V', 'W', 'X', 'Y', 'Z']) {
        const drive = `${letter}:`;
        if (!used.has(drive) && !fsSync.existsSync(`${drive}\\`)) return drive;
      }
      throw new Error('No free drive letters remain (T: to Z:). Unmount a drive or free a letter in Windows.');
    }
    const slug = email.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36) || 'account';
    return path.join(os.homedir(), 'TerraDrive', `${slug}-${id.slice(0, 6)}`);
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

  async addAccount({ email: inputEmail, sessionCookie }) {
    const email = typeof inputEmail === 'string' ? inputEmail.trim() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new Error('Enter the email address used for this TeraBox account.');
    }
    const accounts = await this.store.list();
    if (accounts.some((account) => account.email.toLowerCase() === email.toLowerCase())) {
      throw new Error('That email already has a drive. Remove it before reconnecting.');
    }
    const token = normalizeSession(sessionCookie);
    const id = randomUUID();
    const quota = await this.verifySession(id, token);
    const mountPath = this.defaultMountPath(email, id, accounts);
    const account = await this.store.add({ id, email, mountPath, quota, sessionCookie: token });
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

  async listAccounts() {
    const accounts = await this.store.list();
    return accounts.map((account) => ({ ...account, mounted: this.mounts.has(account.id) }));
  }

  async refreshQuota(accountId) {
    const sessionCookie = await this.store.getSession(accountId);
    const quota = await this.verifySession(accountId, sessionCookie);
    if (!quota) throw new Error('The TeraBox service did not return quota information.');
    return this.store.updateQuota(accountId, quota);
  }

  mountDriverStatus() {
    if (this.platform === 'darwin') return fsSync.existsSync('/Library/Filesystems/macfuse.fs');
    if (this.platform === 'win32') return fsSync.existsSync('C:\\Program Files (x86)\\WinFsp\\bin\\winfsp-x64.dll') || fsSync.existsSync('C:\\Program Files\\WinFsp\\bin\\winfsp-x64.dll');
    try { fsSync.accessSync('/dev/fuse', fsSync.constants.R_OK | fsSync.constants.W_OK); return true; } catch { return false; }
  }

  async mountAccount(accountId) {
    if (this.mounts.has(accountId)) return { mounted: true };
    const account = await this.store.get(accountId);
    if (!this.mountDriverStatus()) throw new Error(this.mountPrerequisiteMessage());
    const sessionCookie = await this.store.getSession(accountId);
    const binaryPath = this.getBinaryPath();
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
    if (this.platform === 'win32') args.push('--volname', `TeraBox - ${account.email}`);

    const child = spawn(binaryPath, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    const entry = { child, ready: false, directory: config.directory };
    this.mounts.set(accountId, entry);

    await new Promise((resolve, reject) => {
      let stderr = '';
      let settled = false;
      const finishReady = () => {
        if (settled) return;
        settled = true;
        entry.ready = true;
        resolve();
      };
      const fail = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(this.mountPrerequisiteMessage(stderr)));
      };
      const timer = setTimeout(() => {
        if (child.exitCode !== null) fail();
        else finishReady();
      }, 3500);
      child.stderr.on('data', (data) => {
        stderr = (stderr + data.toString()).slice(-8192);
        if (/mounting on/i.test(stderr)) finishReady();
      });
      child.once('error', () => {
        this.mounts.delete(accountId);
        this.cleanTemporaryConfig(config.directory);
        fail();
      });
      child.once('exit', () => {
        this.mounts.delete(accountId);
        this.cleanTemporaryConfig(config.directory);
        fail();
      });
    });

    await this.cleanTemporaryConfig(config.directory);
    return { mounted: true };
    } catch (error) {
      if (!this.mounts.has(accountId)) await this.cleanTemporaryConfig(config.directory);
      throw error;
    }
  }

  mountPrerequisiteMessage(output = '') {
    if (/401|unauthori[sz]ed|session.{0,20}(expired|invalid)|invalid.{0,20}(cookie|session)|login required/i.test(output)) {
      return 'TeraBox rejected this session. Reconnect the account with a current NDUS value from its browser session.';
    }
    if (/macfuse|osxfuse|fuse|extension|kernel|operation not permitted|permission denied/i.test(output)) {
      if (this.platform === 'darwin') return 'macFUSE is missing or has not been approved by macOS. Install it, allow the system software in Privacy & Security, restart if asked, then retry.';
      if (this.platform === 'win32') return 'WinFsp is missing or could not start. Install WinFsp, restart TerraDrive, then retry.';
      return 'FUSE 3 is missing or inaccessible. Install fuse3 and ensure this user can access /dev/fuse.';
    }
    if (this.platform === 'darwin') return 'The macOS mount failed. Check macFUSE approval, mount-folder permissions, and the current TeraBox session.';
    if (this.platform === 'win32') return 'The Windows mount failed. Check WinFsp, available drive letters, and the current TeraBox session.';
    return 'The Linux mount failed. Check FUSE 3, /dev/fuse permissions, and the current TeraBox session.';
  }

  async unmountAccount(accountId) {
    const entry = this.mounts.get(accountId);
    if (!entry) return { mounted: false };
    this.mounts.delete(accountId);
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        entry.child.kill('SIGKILL');
        resolve();
      }, 6000);
      entry.child.once('exit', () => { clearTimeout(timer); resolve(); });
      entry.child.kill('SIGTERM');
    });
    await this.cleanTemporaryConfig(entry.directory);
    return { mounted: false };
  }

  async removeAccount(accountId) {
    await this.unmountAccount(accountId);
    const account = await this.store.get(accountId);
    await this.store.remove(accountId);
    if (account.mountPath && this.platform !== 'win32') {
      // Keep the user's mount directory; rclone owns only its contents view.
    }
  }

  async restoreSavedMounts() {
    const accounts = await this.store.list();
    for (const account of accounts) {
      try { await this.mountAccount(account.id); } catch { /* Report as unmounted in the UI; never log tokens. */ }
    }
  }

  async stopAll() {
    for (const accountId of [...this.mounts.keys()]) {
      await this.unmountAccount(accountId).catch(() => undefined);
    }
  }
}

module.exports = { RcloneController, normalizeSession, parseQuota };
