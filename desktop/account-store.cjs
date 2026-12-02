const fs = require('node:fs/promises');
const path = require('node:path');
const { safeStorage } = require('electron');

function cleanDisplayName(value, fallback = '') {
  if (typeof value !== 'string') value = fallback;
  const name = value.trim();
  if (!name || name.length > 64 || [...name].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
    throw new Error('Drive name must be 1–64 characters without control characters.');
  }
  return name;
}

class AccountStore {
  constructor(userDataPath) {
    this.filePath = path.join(userDataPath, 'drive-accounts.v1.json');
  }

  assertEncryptedStorage() {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Secure credential storage is unavailable on this device.');
    }
    const backend = safeStorage.getSelectedStorageBackend?.();
    if (backend === 'basic_text') {
      throw new Error('The system keyring is unavailable. Set up a desktop keyring before saving a session.');
    }
  }

  async readAll() {
    try {
      const text = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(text);
      return Array.isArray(parsed.accounts) ? parsed.accounts : [];
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw new Error('Saved drive profiles could not be read.');
    }
  }

  async writeAll(accounts) {
    const directory = path.dirname(this.filePath);
    await fs.mkdir(directory, { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify({ version: 1, accounts }), { mode: 0o600 });
    await fs.rename(tempPath, this.filePath);
    if (process.platform !== 'win32') await fs.chmod(this.filePath, 0o600);
  }

  async list() {
    const accounts = await this.readAll();
    return accounts.map(({ encryptedSession, ...safe }) => ({
      provider: 'terabox',
      authenticationType: 'manual-session',
      connectionStatus: 'connected',
      mountEnabled: true,
      ...safe,
    }));
  }

  async get(accountId) {
    const accounts = await this.readAll();
    const account = accounts.find((item) => item.id === accountId);
    if (!account) throw new Error('Drive account not found.');
    return account;
  }

  async getSession(accountId) {
    this.assertEncryptedStorage();
    const account = await this.get(accountId);
    try {
      return safeStorage.decryptString(Buffer.from(account.encryptedSession, 'base64'));
    } catch {
      throw new Error('This saved session could not be unlocked. Reconnect the account.');
    }
  }

  async add({ id, email = '', displayName, mountPath, quota, sessionCookie, authenticationType = 'manual-session' }) {
    this.assertEncryptedStorage();
    const accounts = await this.readAll();
    const normalizedEmail = typeof email === 'string' ? email.trim() : '';
    if (normalizedEmail && accounts.some((item) => item.email && item.email.toLowerCase() === normalizedEmail.toLowerCase())) {
      throw new Error('That email already has a saved drive. Remove it before reconnecting.');
    }
    if (typeof sessionCookie !== 'string' || !sessionCookie) throw new Error('A verified TeraBox credential is required.');
    const encryptedSession = safeStorage.encryptString(sessionCookie).toString('base64');
    const record = {
      id,
      email: normalizedEmail,
      displayName: cleanDisplayName(displayName, normalizedEmail.slice(0, 64) || 'TeraBox account'),
      provider: 'terabox',
      authenticationType,
      connectionStatus: 'connected',
      mountEnabled: true,
      mountPath,
      quota,
      encryptedSession,
      createdAt: new Date().toISOString(),
      lastVerifiedAt: new Date().toISOString(),
    };
    await this.writeAll([...accounts, record]);
    const { encryptedSession: _secret, ...safe } = record;
    return safe;
  }

  async updateMountPath(accountId, mountPath) {
    const accounts = await this.readAll();
    const index = accounts.findIndex((item) => item.id === accountId);
    if (index < 0) throw new Error('Drive account not found.');
    if (accounts.some((item, itemIndex) => itemIndex !== index && path.resolve(item.mountPath) === path.resolve(mountPath))) {
      throw new Error('That mount folder is already assigned to another account.');
    }
    accounts[index] = { ...accounts[index], mountPath };
    await this.writeAll(accounts);
    const { encryptedSession: _secret, ...safe } = accounts[index];
    return safe;
  }

  async updateQuota(accountId, quota) {
    const accounts = await this.readAll();
    const index = accounts.findIndex((item) => item.id === accountId);
    if (index < 0) throw new Error('Drive account not found.');
    accounts[index] = { ...accounts[index], quota, quotaUpdatedAt: new Date().toISOString() };
    await this.writeAll(accounts);
    const { encryptedSession: _secret, ...safe } = accounts[index];
    return safe;
  }

  async updateDisplayName(accountId, displayName) {
    const name = cleanDisplayName(displayName);
    const accounts = await this.readAll();
    const index = accounts.findIndex((item) => item.id === accountId);
    if (index < 0) throw new Error('Drive account not found.');
    accounts[index] = { ...accounts[index], displayName: name };
    await this.writeAll(accounts);
    const { encryptedSession: _secret, ...safe } = accounts[index];
    return safe;
  }

  async remove(accountId) {
    const accounts = await this.readAll();
    const next = accounts.filter((item) => item.id !== accountId);
    if (next.length === accounts.length) throw new Error('Drive account not found.');
    await this.writeAll(next);
  }
}

module.exports = { AccountStore, cleanDisplayName };
