const fs = require('node:fs/promises');
const path = require('node:path');

const MAX_UPLOAD_BYTES = 4 * 1024 ** 3;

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
  constructor({ store, isMounted, platform = process.platform, maxUploadBytes = MAX_UPLOAD_BYTES }) {
    this.store = store;
    this.isMounted = isMounted;
    this.platform = platform;
    this.maxUploadBytes = maxUploadBytes;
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
    if (!Array.isArray(localPaths) || localPaths.length === 0) return { names: [] };
    const planned = [];
    const names = new Set();
    for (const localPath of localPaths) {
      const source = await fs.lstat(localPath);
      if (!source.isFile()) throw new Error('Choose regular files to upload; folders and symbolic links are not supported here.');
      const name = cleanName(path.basename(localPath));
      if (names.has(name.toLowerCase())) throw new Error('The selection contains duplicate file names. Upload one copy at a time or rename the files first.');
      names.add(name.toLowerCase());
      if (source.size > this.maxUploadBytes) {
        throw new Error('This file exceeds TerraDrive’s 4 GiB per-file safety limit. The upload was blocked before sending; split the file into smaller parts and retry.');
      }
      const destination = path.join(target, name);
      await this.ensureMissing(destination);
      planned.push({ localPath, destination, name });
    }
    const added = [];
    for (const item of planned) {
      await this.ensureMissing(item.destination);
      await fs.copyFile(item.localPath, item.destination, fs.constants.COPYFILE_EXCL);
      added.push(item.name);
    }
    return { names: added };
  }

  async copy(accountId, relativePath, destinationFolder = '') {
    const source = await this.resolve(accountId, relativePath, { allowRoot: false });
    const destination = await this.resolve(accountId, destinationFolder);
    const sourceStats = await fs.lstat(source.target);
    const originalName = path.basename(source.target);
    if (destination.target === source.target || destination.target.startsWith(`${source.target}${path.sep}`)) {
      throw new Error('A folder cannot be copied into itself.');
    }
    await this.assertCopySize(source.target);
    const name = await this.uniqueCopyName(destination.target, originalName, sourceStats.isDirectory());
    const target = path.join(destination.target, name);
    await fs.cp(source.target, target, { recursive: true, errorOnExist: true, force: false });
    return { path: path.posix.join(...cleanRelativePath(destinationFolder), name) };
  }

  async uniqueCopyName(directory, originalName, isDirectory) {
    try { await fs.lstat(path.join(directory, originalName)); }
    catch (error) { if (error.code === 'ENOENT') return originalName; throw error; }
    const extension = isDirectory ? '' : path.extname(originalName);
    const stem = isDirectory ? originalName : originalName.slice(0, originalName.length - extension.length);
    for (let number = 1; number <= 999; number += 1) {
      const suffix = number === 1 ? ' (copy)' : ` (copy ${number})`;
      const candidate = `${stem}${suffix}${extension}`;
      try { await fs.lstat(path.join(directory, candidate)); }
      catch (error) { if (error.code === 'ENOENT') return candidate; throw error; }
    }
    throw new Error('Could not choose a free name for the copy.');
  }

  async assertCopySize(sourcePath) {
    const stats = await fs.lstat(sourcePath);
    if (stats.isSymbolicLink()) throw new Error('Symbolic links are not supported inside a TerraDrive mount.');
    if (stats.isFile()) {
      if (stats.size > this.maxUploadBytes) throw new Error('This file exceeds TerraDrive’s 4 GiB per-file safety limit. The copy was blocked before writing; split the file into smaller parts and retry.');
      return;
    }
    if (!stats.isDirectory()) throw new Error('This item cannot be copied.');
    for (const entry of await fs.readdir(sourcePath)) await this.assertCopySize(path.join(sourcePath, entry));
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

module.exports = { MountedFiles, cleanName, cleanRelativePath, MAX_UPLOAD_BYTES };
