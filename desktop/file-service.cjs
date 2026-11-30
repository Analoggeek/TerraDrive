const fs = require('node:fs/promises');
const path = require('node:path');

function cleanRelativePath(value) {
  if (value == null || value === '') return [];
  if (typeof value !== 'string' || value.includes('\0') || path.isAbsolute(value)) {
    throw new Error('Invalid drive path.');
  }
  const parts = value.replaceAll('\\', '/').split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) throw new Error('Invalid drive path.');
  return parts;
}

function cleanName(value) {
  if (typeof value !== 'string') throw new Error('Enter a file or folder name.');
  const name = value.trim();
  if (!name || name === '.' || name === '..' || /[\\/\0]/.test(name) || (process.platform === 'win32' && /[<>:"|?*]/.test(name))) {
    throw new Error('That file or folder name is not allowed.');
  }
  return name;
}

class MountedFiles {
  constructor({ store, isMounted, platform = process.platform }) {
    this.store = store;
    this.isMounted = isMounted;
    this.platform = platform;
  }

  async accountRoot(accountId) {
    if (typeof accountId !== 'string' || !this.isMounted(accountId)) {
      throw new Error('Mount this account before browsing its files.');
    }
    const account = await this.store.get(accountId);
    return path.resolve(account.mountPath);
  }

  async resolve(accountId, relativePath = '', { allowRoot = true } = {}) {
    const root = await this.accountRoot(accountId);
    const parts = cleanRelativePath(relativePath);
    if (!allowRoot && parts.length === 0) throw new Error('Choose a file or folder first.');
    const target = path.resolve(root, ...parts);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) throw new Error('Path must stay inside this drive.');

    let cursor = root;
    for (const part of parts) {
      cursor = path.join(cursor, part);
      try {
        const stats = await fs.lstat(cursor);
        if (stats.isSymbolicLink()) throw new Error('Symbolic links are not supported inside a TerraDrive mount.');
      } catch (error) {
        if (error.code === 'ENOENT') break;
        throw error;
      }
    }
    return { root, target, parts };
  }

  async list(accountId, relativePath = '') {
    const { target, parts } = await this.resolve(accountId, relativePath);
    const entries = await fs.readdir(target, { withFileTypes: true });
    const result = [];
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const stats = await fs.stat(path.join(target, entry.name));
      const isFolder = entry.isDirectory();
      result.push({
        name: entry.name,
        path: [...parts, entry.name].join('/'),
        kind: isFolder ? 'folder' : 'file',
        sizeBytes: isFolder ? 0 : stats.size,
        modifiedAt: stats.mtime.toISOString(),
      });
    }
    return result.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1));
  }

  async createFolder(accountId, parentPath, inputName) {
    const name = cleanName(inputName);
    const { target } = await this.resolve(accountId, parentPath);
    await fs.mkdir(path.join(target, name));
    return { name };
  }

  async rename(accountId, relativePath, inputName) {
    const name = cleanName(inputName);
    const { target, root, parts } = await this.resolve(accountId, relativePath, { allowRoot: false });
    const destination = path.join(path.dirname(target), name);
    if (!destination.startsWith(`${root}${path.sep}`)) throw new Error('Path must stay inside this drive.');
    await this.ensureMissing(destination);
    await fs.rename(target, destination);
    return { path: [...parts.slice(0, -1), name].join('/') };
  }

  async move(accountId, relativePath, destinationFolder = '') {
    const source = await this.resolve(accountId, relativePath, { allowRoot: false });
    const destination = await this.resolve(accountId, destinationFolder);
    if (source.target === destination.target || destination.target.startsWith(`${source.target}${path.sep}`)) {
      throw new Error('A folder cannot be moved into itself.');
    }
    const target = path.join(destination.target, path.basename(source.target));
    await this.ensureMissing(target);
    await fs.rename(source.target, target);
    return { path: path.posix.join(...cleanRelativePath(destinationFolder), path.basename(target)) };
  }

  async remove(accountId, relativePath) {
    const { target } = await this.resolve(accountId, relativePath, { allowRoot: false });
    const stats = await fs.lstat(target);
    await fs.rm(target, { recursive: stats.isDirectory(), force: false });
  }

  async upload(accountId, relativePath, localPaths) {
    const { target } = await this.resolve(accountId, relativePath);
    const added = [];
    for (const localPath of localPaths) {
      const name = cleanName(path.basename(localPath));
      const destination = path.join(target, name);
      await this.ensureMissing(destination);
      await fs.copyFile(localPath, destination, fs.constants.COPYFILE_EXCL);
      added.push(name);
    }
    return { names: added };
  }

  async download(accountId, relativePath, destinationPath) {
    const { target } = await this.resolve(accountId, relativePath, { allowRoot: false });
    const stats = await fs.stat(target);
    if (!stats.isFile()) throw new Error('Choose a file to download.');
    await fs.copyFile(target, destinationPath);
    return { name: path.basename(target), sizeBytes: stats.size };
  }

  async ensureMissing(target) {
    try {
      await fs.lstat(target);
      throw new Error('A file or folder with that name already exists.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

module.exports = { MountedFiles, cleanName, cleanRelativePath };
