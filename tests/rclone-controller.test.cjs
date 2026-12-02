const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSession, parseQuota, parseMountRecords, parseMountedPaths, winFspInstallDirectories, isWinFspInstalled } = require('../desktop/rclone-controller.cjs');

test('allocates the highest available Windows drive letters without replacing assigned letters', () => {
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const controller = new RcloneController({ store: {}, resourcesPath: '', appPath: '', platform: 'win32' });
  assert.equal(controller.defaultMountPath('', 'first', []), 'Z:');
  assert.equal(controller.defaultMountPath('', 'second', [{ mountPath: 'Z:' }]), 'Y:');
  assert.equal(controller.defaultMountPath('', 'third', [{ mountPath: 'Z:' }, { mountPath: 'Y:' }]), 'X:');
});

test('detects WinFsp in a custom install directory and registry-provided directory', () => {
  const customDll = 'D:\\Apps\\WinFsp\\bin\\winfsp-x64.dll';
  const customQuery = () => { throw new Error('registry unavailable'); };
  assert.equal(isWinFspInstalled({
    env: { WINFSP_INSTALL_DIR: 'D:\\Apps\\WinFsp' },
    registryQuery: customQuery,
    fileExists: (candidate) => candidate === customDll,
  }), true);

  let queried = 0;
  const registryInstall = 'E:\\Tools\\WinFsp';
  assert.equal(isWinFspInstalled({
    env: {},
    registryQuery: () => {
      queried += 1;
      return `    InstallDir    REG_SZ    E:\\Tools\\WinFsp${String.fromCharCode(13, 10)}`;
    },
    fileExists: (candidate) => candidate === `${registryInstall}\\bin\\winfsp-x64.dll`,
  }), true);
  assert.equal(queried, 1);
});

test('expands WinFsp registry environment paths and handles missing drivers safely', () => {
  const directories = winFspInstallDirectories({
    env: { 'ProgramFiles(x86)': 'C:\\Program Files (x86)' },
    registryQuery: (_exe, args) => {
      if (args[1].includes('WOW6432Node')) return `InstallDir REG_EXPAND_SZ %ProgramFiles(x86)%\\WinFsp${String.fromCharCode(13, 10)}`;
      throw new Error('not found');
    },
  });
  assert.equal(directories[0], 'C:\\Program Files (x86)\\WinFsp');
  assert.equal(isWinFspInstalled({ env: {}, registryQuery: () => { throw new Error('not found'); }, fileExists: () => false }), false);
});

test('accepts an NDUS value or extracts it from a browser cookie string', () => {
  assert.equal(normalizeSession('opaque-session-value'), 'opaque-session-value');
  assert.equal(normalizeSession('ndus=opaque-session-value'), 'opaque-session-value');
  assert.equal(normalizeSession('browserid=id; ndus=opaque-session-value; lang=en'), 'opaque-session-value');
});

test('rejects empty or config-injection session values', () => {
  assert.throws(() => normalizeSession(''));
  assert.throws(() => normalizeSession('token\n[another-remote]'));
  assert.throws(() => normalizeSession('token; arbitrary=config'));
});

test('parses macOS and Linux mount tables with escaped spaces', () => {
  const escapedSpace = `${String.fromCharCode(92)}040`;
  const macMount = `/dev/macfuse2 on /Users/me/Tera${escapedSpace}Drive (macfuse, nodev, nosuid)`;
  assert.deepEqual(parseMountedPaths(macMount, 'darwin'), ['/Users/me/Tera Drive']);
  assert.deepEqual(parseMountRecords(macMount), [{ source: '/dev/macfuse2', mountPath: '/Users/me/Tera Drive', options: 'macfuse, nodev, nosuid' }]);
  const linuxMount = `36 25 0:32 / /Users/me/Tera${escapedSpace}Drive rw,nosuid - fuse.rclone rclone rw`;
  assert.deepEqual(parseMountedPaths(linuxMount, 'linux'), ['/Users/me/Tera Drive']);
});

test('distinguishes mount-driver failures from rejected sessions', () => {
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const makeController = (platform) => new RcloneController({ store: {}, resourcesPath: '', appPath: '', platform });
  assert.match(makeController('darwin').mountPrerequisiteMessage('macFUSE system extension was blocked'), /macFUSE.*Privacy & Security/i);
  assert.match(makeController('darwin').mountPrerequisiteMessage('DEBUG : Mounting on "/Users/me/TeraDrive"'), /macOS did not register a live filesystem/i);
  assert.match(makeController('win32').mountPrerequisiteMessage('Size of upload file more than allowed free plan limit (4GB)'), /single file larger than 4GB.*drive can remain mounted/i);
  assert.match(makeController('win32').mountPrerequisiteMessage('WinFsp driver unavailable'), /WinFsp/i);
  assert.match(makeController('win32').mountPrerequisiteMessage('ERROR: symlinks not supported without the --links flag'), /symbolic-link entries.*--links compatibility option/i);
  assert.match(makeController('win32').mountPrerequisiteMessage('wsarecv: An existing connection was forcibly closed by the remote host'), /TeraBox temporarily closed the network connection/i);
  assert.match(makeController('linux').mountPrerequisiteMessage('FUSE permission denied'), /FUSE 3/i);
  assert.match(makeController('darwin').mountPrerequisiteMessage('401 unauthorized'), /rejected this session/i);
  assert.match(makeController('darwin').mountPrerequisiteMessage('CRITICAL: failed to mount FUSE fs: cgofuse: cannot find FUSE'), /could not load macFUSE.*libfuse/i);
  assert.match(makeController('darwin').mountPrerequisiteMessage('mount_macfuse: /dev/macfuse2 Resource busy fuse error: 16'), /detaches an orphaned TerraDrive mount.*retries the mount automatically/i);
  assert.match(makeController('darwin').mountPrerequisiteMessage('Fatal error: unknown command "mount" for "rclone"'), /built without the operating system mount command/i);
  assert.match(makeController('win32').mountPrerequisiteMessage('Fatal error: unknown command "mount" for "rclone"'), /built without the operating system mount command/i);
  const detailed = makeController('darwin').mountPrerequisiteMessage('ERROR: macFUSE mount failed: ndus=secret-value cookie=secret-cookie');
  assert.match(detailed, /Privacy & Security/i);
  assert.doesNotMatch(detailed, /secret-value|secret-cookie/i);
});

test('retries a temporary TeraBox connection reset during mount startup', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { EventEmitter } = require('node:events');
  const { writeSync } = require('node:fs');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-network-retry-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-retry', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  let spawnCount = 0;
  let mountIsActive = false;
  let mountArgs;
  const controller = new RcloneController({
    store: { get: async () => account, getSession: async () => 'test-session' },
    resourcesPath: appPath,
    appPath,
    platform: 'win32',
    mountPointInspector: async () => mountIsActive,
    retryDelay: async () => undefined,
    spawnProcess: (_binary, args, options) => {
      mountArgs = args;
      spawnCount += 1;
      const child = new EventEmitter();
      child.pid = 1200 + spawnCount;
      child.exitCode = null;
      child.unref = () => undefined;
      child.kill = () => true;
      if (spawnCount === 1) {
        writeSync(options.stdio[2], 'CRITICAL: Failed to create file system for remote: read tcp: wsarecv: An existing connection was forcibly closed by the remote host\\n');
        setImmediate(() => { child.exitCode = 1; child.emit('exit', 1, null); });
      } else {
        writeSync(options.stdio[2], 'INFO : TeraBox: Mounting on local mount path\\n');
        setTimeout(() => { mountIsActive = true; }, 100);
      }
      return child;
    },
  });
  controller.mountDriverStatus = () => true;
  controller.getBinaryPath = () => '/fake/rclone.exe';
  controller.writeTemporaryConfig = async () => ({ directory: path.join(appPath, 'temporary'), configPath: 'fake.conf', remote: 'tdaccount' });
  controller.cleanTemporaryConfig = async () => undefined;
  const result = await controller.mountAccount(account.id);
  assert.equal(result.mounted, true);
  assert.equal(spawnCount, 2);
  assert.ok(mountArgs.includes('--links'), 'Windows mounts must enable rclone symlink compatibility');
});

test('remounts a Windows helper after unexpected post-mount exit, with a bounded retry budget', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { EventEmitter } = require('node:events');
  const { writeSync } = require('node:fs');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-windows-disconnect-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-windows-disconnect', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  let mountIsActive = false;
  let spawnCount = 0;
  const children = [];
  const controller = new RcloneController({
    store: { get: async () => account, getSession: async () => 'test-session' },
    resourcesPath: appPath,
    appPath,
    platform: 'win32',
    mountPointInspector: async () => mountIsActive,
    retryDelay: async () => undefined,
    mountStableMs: 15,
    spawnProcess: (_binary, _args, options) => {
      spawnCount += 1;
      const child = new EventEmitter();
      children.push(child);
      child.pid = 1600 + spawnCount;
      child.exitCode = null;
      child.unref = () => undefined;
      child.kill = () => true;
      writeSync(options.stdio[2], 'INFO : TeraBox: Mounting on local mount path\\n');
      setImmediate(() => { mountIsActive = true; });
      return child;
    },
  });
  controller.mountDriverStatus = () => true;
  controller.getBinaryPath = () => '/fake/rclone.exe';
  controller.writeTemporaryConfig = async () => ({ directory: path.join(appPath, 'temporary'), configPath: 'fake.conf', remote: 'tdaccount' });
  controller.cleanTemporaryConfig = async () => undefined;
  const waitForMountedAttempt = async (count) => {
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      if (spawnCount >= count && controller.isAccountMounted(account.id)) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`attempt ${count} did not become mounted`);
  };
  const first = await controller.mountAccount(account.id);
  assert.equal(first.mounted, true);
  for (let failedAttempt = 1; failedAttempt <= 3; failedAttempt += 1) {
    mountIsActive = false;
    const exitCode = failedAttempt === 1 ? 0 : 1;
    children[failedAttempt - 1].exitCode = exitCode;
    children[failedAttempt - 1].emit('exit', exitCode, null);
    if (failedAttempt < 3) await waitForMountedAttempt(failedAttempt + 1);
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(spawnCount, 3, 'two recovery attempts are allowed; repeated fast exits must not create an endless loop');
  assert.equal(controller.mountRecoveryAttempts.get(account.id), 2);
  assert.equal(controller.isAccountMounted(account.id), false);
});

test('keeps automatic post-mount recovery bounded until a manual retry or healthy period', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-recovery-budget-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-recovery-budget', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  const controller = new RcloneController({ store: { get: async () => account }, resourcesPath: appPath, appPath });
  controller.startMountWithRetry = async () => ({ mounted: true, mountPath: account.mountPath });
  controller.mountRecoveryAttempts.set(account.id, 1);
  await controller.mountAccount(account.id, { automaticRecovery: true });
  assert.equal(controller.mountRecoveryAttempts.get(account.id), 1, 'automatic success must not erase the retry budget');
  await controller.mountAccount(account.id);
  assert.equal(controller.mountRecoveryAttempts.has(account.id), false, 'a deliberate user retry starts a new recovery budget');
});

test('renames a mounted drive safely and remounts it with the chosen display name', async () => {
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  let mounted = true;
  let updatedName = '';
  const account = { id: 'account-renamed', email: 'same@example.com', displayName: 'same@example.com', mountPath: '/home/test/TerraDrive/same' };
  const controller = new RcloneController({
    store: {
      get: async () => account,
      updateDisplayName: async (_id, name) => { updatedName = name; return { ...account, displayName: name }; },
    },
    resourcesPath: '',
    appPath: '',
  });
  controller.isAccountMounted = () => mounted;
  controller.unmountAccount = async () => { mounted = false; return { mounted: false }; };
  controller.mountAccount = async () => { mounted = true; return { mounted: true, mountPath: account.mountPath }; };
  const result = await controller.setAccountDisplayName(account.id, 'Work Drive');
  assert.equal(updatedName, 'Work Drive');
  assert.equal(result.account.displayName, 'Work Drive');
  assert.equal(result.account.mounted, true, 'renaming should remount a drive that was already mounted');
  assert.equal(result.warning, null);
  await assert.rejects(controller.setAccountDisplayName(account.id, 'bad\nname'), /without control characters/i);
});

test('detaches an orphaned macFUSE mount at the account path before mounting again', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { EventEmitter } = require('node:events');
  const { writeSync } = require('node:fs');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-stale-macfuse-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-stale-macfuse', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  let mountIsActive = true;
  let forceUnmountCount = 0;
  let spawnCount = 0;
  const controller = new RcloneController({
    store: { get: async () => account, getSession: async () => 'test-session' },
    resourcesPath: appPath,
    appPath,
    platform: 'darwin',
    mountPointInspector: async () => mountIsActive,
    macFuseMountInspector: async () => mountIsActive ? { source: '/dev/macfuse1', mountPath: account.mountPath, options: 'macfuse' } : null,
    forceUnmountMountPoint: async (mountPath) => {
      assert.equal(mountPath, account.mountPath);
      forceUnmountCount += 1;
      mountIsActive = false;
    },
    retryDelay: async () => undefined,
    spawnProcess: (_binary, _args, options) => {
      spawnCount += 1;
      const child = new EventEmitter();
      child.pid = 1400;
      child.exitCode = null;
      child.unref = () => undefined;
      child.kill = () => true;
      writeSync(options.stdio[2], 'INFO : TeraBox: Mounting on local mount path\\n');
      setTimeout(() => { mountIsActive = true; }, 100);
      return child;
    },
  });
  controller.mountDriverStatus = () => true;
  controller.getBinaryPath = () => '/fake/rclone';
  controller.writeTemporaryConfig = async () => ({ directory: path.join(appPath, 'temporary'), configPath: 'fake.conf', remote: 'tdaccount' });
  controller.cleanTemporaryConfig = async () => undefined;
  const result = await controller.mountAccount(account.id);
  assert.equal(result.mounted, true);
  assert.equal(forceUnmountCount, 1);
  assert.equal(spawnCount, 1);
});

test('explicit unmount releases a stale macFUSE mount even when its helper is no longer tracked', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-stale-unmount-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-stale-unmount', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  let mountIsActive = true;
  let forceUnmountCount = 0;
  const controller = new RcloneController({
    store: { get: async () => account }, resourcesPath: appPath, appPath, platform: 'darwin',
    mountPointInspector: async () => mountIsActive,
    macFuseMountInspector: async () => mountIsActive ? { source: '/dev/macfuse1', mountPath: account.mountPath, options: 'macfuse' } : null,
    forceUnmountMountPoint: async () => { forceUnmountCount += 1; mountIsActive = false; },
    retryDelay: async () => undefined,
  });
  const result = await controller.unmountAccount(account.id);
  assert.deepEqual(result, { mounted: false });
  assert.equal(forceUnmountCount, 1);
  assert.equal(mountIsActive, false);
});

test('retries a transient macFUSE busy device rather than making the user restart the Mac', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { EventEmitter } = require('node:events');
  const { writeSync } = require('node:fs');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-macfuse-retry-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-busy-retry', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  let spawnCount = 0;
  let mountIsActive = false;
  const controller = new RcloneController({
    store: { get: async () => account, getSession: async () => 'test-session' },
    resourcesPath: appPath,
    appPath,
    platform: 'darwin',
    mountPointInspector: async () => mountIsActive,
    macFuseMountInspector: async () => null,
    retryDelay: async () => undefined,
    spawnProcess: (_binary, _args, options) => {
      spawnCount += 1;
      const child = new EventEmitter();
      child.pid = 1500 + spawnCount;
      child.exitCode = null;
      child.unref = () => undefined;
      child.kill = () => true;
      if (spawnCount < 3) {
        writeSync(options.stdio[2], 'CRITICAL: mount_macfuse: /dev/macfuse1: Resource busy (error: 16)\\n');
        setImmediate(() => { child.exitCode = 1; child.emit('exit', 1, null); });
      } else {
        writeSync(options.stdio[2], 'INFO : TeraBox: Mounting on local mount path\\n');
        setTimeout(() => { mountIsActive = true; }, 100);
      }
      return child;
    },
  });
  controller.mountDriverStatus = () => true;
  controller.getBinaryPath = () => '/fake/rclone';
  controller.writeTemporaryConfig = async () => ({ directory: path.join(appPath, 'temporary'), configPath: 'fake.conf', remote: 'tdaccount' });
  controller.cleanTemporaryConfig = async () => undefined;
  const result = await controller.mountAccount(account.id);
  assert.equal(result.mounted, true);
  assert.equal(spawnCount, 3);
});

test('refuses to start a second helper when the OS already has a mount at the target path', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-existing-mount-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-live', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  let spawnCount = 0;
  const controller = new RcloneController({
    store: { get: async () => account, getSession: async () => 'test-session' },
    resourcesPath: appPath,
    appPath,
    platform: 'darwin',
    mountPointInspector: async () => true,
    spawnProcess: () => { spawnCount += 1; throw new Error('must not spawn over an active mount'); },
  });
  controller.mountDriverStatus = () => true;
  await assert.rejects(controller.mountAccount(account.id), /already mounted at this location/i);
  assert.equal(spawnCount, 0);
});

test('surfaces automatic mount failures in the saved-account state', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-startup-warning-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-warning', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  const controller = new RcloneController({
    store: { list: async () => [account], get: async () => account },
    resourcesPath: appPath,
    appPath,
    platform: 'darwin',
  });
  controller.getBinaryPath = () => '/fake/rclone';
  controller.mountDriverStatus = () => false;
  await controller.restoreSavedMounts();
  const [listed] = await controller.listAccounts();
  assert.equal(listed.mounted, false);
  assert.match(listed.mountWarning, /macFUSE is not installed/i);
});

test('surfaces the 4GB free-plan rejection as an upload warning without marking the drive unmounted', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-upload-limit-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-upload-limit', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  const logDir = path.join(appPath, 'logs');
  await fs.mkdir(logDir, { recursive: true });
  await fs.writeFile(path.join(logDir, `mount-${account.id}.log`), 'ERROR : upload: Size of upload file more than allowed free plan limit (4GB)\\n');
  const controller = new RcloneController({
    store: { list: async () => [account] }, resourcesPath: appPath, appPath, platform: 'win32',
  });
  controller.mounts.set(account.id, { ready: true });
  const [listed] = await controller.listAccounts();
  assert.equal(listed.mounted, true);
  assert.match(listed.mountWarning, /free accounts reject a single file larger than 4GB/i);
  assert.match(listed.mountWarning, /not a WinFsp\/macFUSE mount failure/i);
});

test('reattaches to the saved detached mount process instead of trying to mount twice', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-process-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-123', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  await fs.writeFile(path.join(appPath, 'mount-processes.v1.json'), JSON.stringify({ version: 1, records: [{ accountId: account.id, pid: 456, mountPath: account.mountPath }] }));
  const controller = new RcloneController({
    store: { list: async () => [account] },
    resourcesPath: appPath,
    appPath,
    processInspector: async (pid, binaryPath, mountPath) => pid === 456 && binaryPath === '/fake/rclone' && mountPath === account.mountPath,
    mountPointInspector: async () => true,
  });
  controller.getBinaryPath = () => '/fake/rclone';
  await controller.restoreSavedMounts();
  assert.deepEqual(await controller.listAccounts(), [{ ...account, mounted: true }]);
  assert.equal(controller.mounts.get(account.id).child, null);
  assert.equal(controller.mounts.get(account.id).persistent, true);
});

test('moves a mount to a clean sibling when its saved folder contains local files', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { EventEmitter } = require('node:events');
  const { writeSync } = require('node:fs');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-nonempty-mount-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const originalPath = path.join(appPath, 'TerraDrive', 'account-drive');
  await fs.mkdir(originalPath, { recursive: true });
  await fs.writeFile(path.join(originalPath, 'keep-me.txt'), 'user data');
  const account = { id: 'account-local', email: 'test@example.com', mountPath: originalPath };
  let mountIsActive = false;
  const store = {
    account,
    get: async () => store.account,
    list: async () => [store.account],
    getSession: async () => 'test-session',
    updateMountPath: async (_id, mountPath) => { store.account = { ...store.account, mountPath }; return store.account; },
  };
  const controller = new RcloneController({
    store, resourcesPath: appPath, appPath,
    mountPointInspector: async () => mountIsActive,
    spawnProcess: (_binary, _args, options) => {
      const child = new EventEmitter(); child.pid = 790; child.exitCode = null;
      child.unref = () => undefined; child.kill = () => true;
      writeSync(options.stdio[2], 'INFO : TeraBox: Mounting on local mount path\\n');
      setTimeout(() => { mountIsActive = true; }, 150);
      return child;
    },
  });
  controller.mountDriverStatus = () => true;
  controller.getBinaryPath = () => '/fake/rclone';
  controller.writeTemporaryConfig = async () => ({ directory: path.join(appPath, 'temporary'), configPath: 'fake.conf', remote: 'tdaccount' });
  controller.cleanTemporaryConfig = async () => undefined;
  const result = await controller.mountAccount(account.id);
  assert.equal(result.mounted, true);
  assert.equal(result.mountPath, `${originalPath}-drive`);
  assert.equal(store.account.mountPath, result.mountPath);
  assert.equal(await fs.readFile(path.join(originalPath, 'keep-me.txt'), 'utf8'), 'user data');
  assert.deepEqual(await fs.readdir(result.mountPath), []);
});

test('starts a detached mount so app exit does not own its lifetime, and explicit unmount stops it', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { EventEmitter } = require('node:events');
  const { writeSync } = require('node:fs');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-detached-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-456', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  let child;
  let spawnOptions;
  let spawnCount = 0;
  let mountIsActive = false;
  const controller = new RcloneController({
    store: { get: async () => account, list: async () => [account], getSession: async () => 'never-store-this-session' },
    resourcesPath: appPath,
    appPath,
    mountPointInspector: async () => mountIsActive,
    spawnProcess: (_binary, _args, options) => {
      spawnCount += 1;
      spawnOptions = options;
      child = new EventEmitter();
      child.pid = 789;
      child.exitCode = null;
      child.unref = () => { child.unreferenced = true; };
      child.kill = (signal) => { child.exitCode = 0; setImmediate(() => child.emit('exit', 0, signal)); return true; };
      writeSync(options.stdio[2], 'INFO : TeraBox: Mounting on local mount path\\n');
      setTimeout(() => { mountIsActive = true; }, 150);
      return child;
    },
  });
  controller.mountDriverStatus = () => true;
  controller.getBinaryPath = () => '/fake/rclone';
  controller.writeTemporaryConfig = async () => ({ directory: path.join(appPath, 'temporary'), configPath: 'fake.conf', remote: 'tdaccount' });
  controller.cleanTemporaryConfig = async () => undefined;
  const firstMount = controller.mountAccount(account.id);
  const secondMount = controller.mountAccount(account.id);
  assert.equal(firstMount, secondMount, 'parallel mount requests should share one in-flight operation');
  assert.equal((await controller.listAccounts())[0].mounted, false, 'do not report mounted before FUSE confirms readiness');
  assert.deepEqual(await Promise.all([firstMount, secondMount]), [
    { mounted: true, mountPath: account.mountPath },
    { mounted: true, mountPath: account.mountPath },
  ]);
  assert.equal(spawnCount, 1, 'only one rclone mount process should be started');
  assert.equal(spawnOptions.detached, true);
  assert.equal(spawnOptions.stdio[0], 'ignore');
  assert.equal(spawnOptions.stdio[1], 'ignore');
  assert.equal(Number.isInteger(spawnOptions.stdio[2]), true);
  assert.equal(child.unreferenced, true);
  const registryText = await fs.readFile(path.join(appPath, 'mount-processes.v1.json'), 'utf8');
  assert.equal(registryText.includes('never-store-this-session'), false);
  assert.match(registryText, /account-456/);
  await controller.unmountAccount(account.id);
  assert.deepEqual(await controller.readProcessRegistry(), []);
});

test('sets a useful macOS volume name so the mounted drive is recognizable in Finder', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { EventEmitter } = require('node:events');
  const { writeSync } = require('node:fs');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-finder-volume-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-finder-volume', email: 'finder@example.com', displayName: 'Work Cloud', mountPath: path.join(appPath, 'drive') };
  let mountIsActive = false;
  let mountArgs;
  const controller = new RcloneController({
    store: { get: async () => account, getSession: async () => 'test-session' },
    resourcesPath: appPath,
    appPath,
    platform: 'darwin',
    mountPointInspector: async () => mountIsActive,
    retryDelay: async () => undefined,
    mountStableMs: 15,
    spawnProcess: (_binary, args, options) => {
      mountArgs = args;
      const child = new EventEmitter();
      child.pid = 1801;
      child.exitCode = null;
      child.unref = () => undefined;
      child.kill = () => true;
      writeSync(options.stdio[2], 'INFO : TeraBox: Mounting on local mount path\\n');
      setImmediate(() => { mountIsActive = true; });
      return child;
    },
  });
  controller.mountDriverStatus = () => true;
  controller.getBinaryPath = () => '/fake/rclone';
  controller.writeTemporaryConfig = async () => ({ directory: path.join(appPath, 'temporary'), configPath: 'fake.conf', remote: 'tdaccount' });
  controller.cleanTemporaryConfig = async () => undefined;
  const result = await controller.mountAccount(account.id);
  assert.equal(result.mounted, true);
  const volumeNameIndex = mountArgs.indexOf('--volname');
  assert.notEqual(volumeNameIndex, -1, 'rclone should receive a Finder volume label');
  assert.equal(mountArgs[volumeNameIndex + 1], 'TerraDrive - Work Cloud');
});

test('reports captured macOS driver failure instead of leaving a brief false mount', async (t) => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const { EventEmitter } = require('node:events');
  const { writeSync } = require('node:fs');
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'terradrive-mount-error-test-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  const account = { id: 'account-789', email: 'test@example.com', mountPath: path.join(appPath, 'drive') };
  const controller = new RcloneController({
    store: { get: async () => account, getSession: async () => 'test-session' },
    resourcesPath: appPath,
    appPath,
    platform: 'darwin',
    spawnProcess: (_binary, _args, options) => {
      const child = new EventEmitter();
      child.pid = 999;
      child.exitCode = null;
      child.unref = () => undefined;
      child.kill = () => true;
      writeSync(options.stdio[2], 'DEBUG : Mounting on local mount path\\nERROR : mount_osxfuse: operation not permitted\\n');
      setImmediate(() => { child.exitCode = 1; child.emit('exit', 1, null); });
      return child;
    },
  });
  controller.mountDriverStatus = () => true;
  controller.getBinaryPath = () => '/fake/rclone';
  controller.writeTemporaryConfig = async () => ({ directory: path.join(appPath, 'temporary'), configPath: 'fake.conf', remote: 'tdaccount' });
  controller.cleanTemporaryConfig = async () => undefined;
  await assert.rejects(controller.mountAccount(account.id), /macFUSE.*Privacy & Security.*operation not permitted/i);
  assert.equal(controller.mounts.has(account.id), false);
  assert.deepEqual(await controller.readProcessRegistry(), []);
});

test('parses JSON quota and rclone human-readable quota output', () => {
  assert.deepEqual(parseQuota('{"total":1099511627776,"used":2684354560}'), {
    totalBytes: 1099511627776,
    usedBytes: 2684354560,
  });
  assert.deepEqual(parseQuota('Total: 1 TiB\nUsed: 2.5 GiB\nFree: 1021.5 GiB'), {
    totalBytes: 1099511627776,
    usedBytes: 2684354560,
  });
  assert.equal(parseQuota('quota unavailable'), null);
});

test('respects disabled auto-mount and auto-reconnect preferences', async () => {
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  let mountCount = 0;
  const controller = new RcloneController({
    store: { list: async () => [{ id: 'saved', mountPath: '/mnt/saved', mountEnabled: true }] },
    resourcesPath: '',
    appPath: '',
    autoReconnect: false,
  });
  controller.mountAccount = async () => { mountCount += 1; };
  controller.processInspector = async () => false;
  controller.mountPointInspector = async () => false;
  controller.getBinaryPath = () => '/fake/rclone';
  await controller.restoreSavedMounts({ mountMissing: false });
  controller.schedulePostMountRecovery('saved');
  assert.equal(mountCount, 0);
  assert.equal(controller.mountRecoveryAttempts.has('saved'), false);
});

test('adds verified web-session accounts without inventing an email and rejects duplicate credentials', async () => {
  const { RcloneController } = require('../desktop/rclone-controller.cjs');
  const records = [];
  const secrets = new Map();
  const store = {
    list: async () => records.map(({ sessionCookie: _secret, ...account }) => account),
    getSession: async (id) => secrets.get(id),
    add: async (record) => {
      const { sessionCookie, ...account } = record;
      secrets.set(account.id, sessionCookie);
      records.push({ ...account, sessionCookie });
      return account;
    },
  };
  const controller = new RcloneController({ store, resourcesPath: '', appPath: '' });
  controller.verifySession = async () => ({ totalBytes: 100, usedBytes: 20 });
  controller.defaultMountPath = (_email, id) => `/mount/${id}`;
  controller.mountAccount = async () => ({ mounted: true });

  const first = await controller.addAccount({ accountId: 'acct-one', displayName: 'Personal Cloud', sessionCookie: 'private-session', authenticationType: 'terabox-web-session-cookie' });
  assert.equal(first.account.email, '');
  assert.equal(first.account.id, 'acct-one');
  assert.equal(first.account.authenticationType, 'terabox-web-session-cookie');
  assert.equal(first.account.quota.totalBytes, 100);
  await assert.rejects(controller.addAccount({ accountId: 'acct-two', sessionCookie: 'private-session' }), /already connected/i);
  const second = await controller.addAccount({ accountId: 'acct-two', sessionCookie: 'another-private-session' });
  assert.equal(second.account.id, 'acct-two');
  assert.equal(records.length, 2);
});
