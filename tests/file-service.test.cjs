const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { MountedFiles } = require('../desktop/file-service.cjs');

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-files-test-'));
  const local = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-local-test-'));
  const store = { get: async () => ({ id: 'account-1', mountPath: root }) };
  const service = new MountedFiles({ store, isMounted: (id) => id === 'account-1' });
  return { root, local, service, cleanup: async () => { await fs.rm(root, { recursive: true, force: true }); await fs.rm(local, { recursive: true, force: true }); } };
}

test('lists live entries and supports safe folder, upload, download, rename, move, and delete operations', async () => {
  const f = await fixture();
  try {
    await fs.writeFile(path.join(f.root, 'readme.txt'), 'hello from drive');
    const rootItems = await f.service.list('account-1', '');
    assert.equal(rootItems.length, 1);
    assert.equal(rootItems[0].name, 'readme.txt');
    assert.equal(rootItems[0].kind, 'file');

    await f.service.createFolder('account-1', '', 'Folder A');
    await fs.writeFile(path.join(f.local, 'upload.txt'), 'upload data');
    const uploaded = await f.service.upload('account-1', 'Folder A', [path.join(f.local, 'upload.txt')]);
    assert.deepEqual(uploaded.names, ['upload.txt']);
    const copied = await f.service.copy('account-1', 'Folder A/upload.txt', '');
    assert.equal(copied.path, 'upload.txt');
    assert.equal(await fs.readFile(path.join(f.root, 'upload.txt'), 'utf8'), 'upload data');
    const duplicate = await f.service.copy('account-1', 'Folder A/upload.txt', 'Folder A');
    assert.equal(duplicate.path, 'Folder A/upload (copy).txt');
    await f.service.createFolder('account-1', '', 'Folder B');
    const copiedFolder = await f.service.copy('account-1', 'Folder A', 'Folder B');
    assert.equal(copiedFolder.path, 'Folder B/Folder A');
    assert.equal(await fs.readFile(path.join(f.root, 'Folder B', 'Folder A', 'upload.txt'), 'utf8'), 'upload data');

    const downloaded = path.join(f.local, 'download.txt');
    await f.service.download('account-1', 'Folder A/upload.txt', downloaded);
    assert.equal(await fs.readFile(downloaded, 'utf8'), 'upload data');

    await f.service.rename('account-1', 'Folder A/upload.txt', 'renamed.txt');
    await f.service.move('account-1', 'Folder A/renamed.txt', '');
    assert.equal(await fs.readFile(path.join(f.root, 'renamed.txt'), 'utf8'), 'upload data');
    await f.service.remove('account-1', 'renamed.txt');
    await assert.rejects(fs.access(path.join(f.root, 'renamed.txt')));
  } finally { await f.cleanup(); }
});

test('blocks oversize upload batches before any files reach the mounted drive', async () => {
  const f = await fixture();
  try {
    await fs.writeFile(path.join(f.local, 'small.txt'), 'safe');
    await fs.writeFile(path.join(f.local, 'boundary.bin'), '12345678');
    await fs.writeFile(path.join(f.local, 'large.bin'), '123456789');
    const guarded = new MountedFiles({ store: { get: async () => ({ id: 'account-1', mountPath: f.root }) }, isMounted: () => true, maxUploadBytes: 8 });
    await guarded.upload('account-1', '', [path.join(f.local, 'boundary.bin')]);
    assert.equal(await fs.readFile(path.join(f.root, 'boundary.bin'), 'utf8'), '12345678', 'a file exactly at the limit remains allowed');
    await assert.rejects(guarded.upload('account-1', '', [path.join(f.local, 'small.txt'), path.join(f.local, 'large.bin')]), /exceeds TerraDrive’s 4 GiB per-file safety limit.*blocked before sending/i);
    assert.deepEqual(await fs.readdir(f.root), ['boundary.bin'], 'preflight must reject the whole batch before writing any selected file');
    await fs.writeFile(path.join(f.root, 'oversized-existing.bin'), '123456789');
    await fs.mkdir(path.join(f.root, 'destination'));
    await assert.rejects(guarded.copy('account-1', 'oversized-existing.bin', 'destination'), /exceeds TerraDrive’s 4 GiB per-file safety limit.*blocked before writing/i);
    await assert.rejects(fs.access(path.join(f.root, 'destination', 'oversized-existing.bin')));
  } finally { await f.cleanup(); }
});

test('rejects path traversal, unmounted accounts, and symbolic-link escapes', async (t) => {
  const f = await fixture();
  try {
    await assert.rejects(f.service.list('account-1', '../outside'), /Invalid drive path/);
    await assert.rejects(f.service.list('other-account', ''), /Mount this account/);
    const outside = path.join(f.local, 'secret.txt');
    await fs.writeFile(outside, 'private');
    try { await fs.symlink(f.local, path.join(f.root, 'escape')); }
    catch (error) { if (error.code === 'EPERM' || error.code === 'EACCES') return t.skip('Symlinks unavailable on this runner.'); throw error; }
    await assert.rejects(f.service.resolve('account-1', 'escape/secret.txt'), /Symbolic links/);
  } finally { await f.cleanup(); }
});
