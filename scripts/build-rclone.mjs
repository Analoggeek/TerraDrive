import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = path.join(root, '.build', 'rclone-src');
const backendOverlay = path.join(root, 'native', 'rclone', 'overlay');
const version = 'v1.75.0';

function run(command, args, options = {}) {
  execFileSync(command, args, { stdio: 'inherit', ...options });
}

if (process.platform !== 'darwin') {
  throw new Error('TerraDrive native helper builds are supported on macOS only.');
}

if (!existsSync(path.join(work, '.git'))) {
  mkdirSync(path.dirname(work), { recursive: true });
  run('git', ['clone', '--depth', '1', '--branch', version, 'https://github.com/rclone/rclone.git', work]);
} else {
  run('git', ['-C', work, 'fetch', '--depth', '1', 'origin', version]);
  run('git', ['-C', work, 'checkout', '--force', 'FETCH_HEAD']);
  run('git', ['-C', work, 'clean', '-qfd']);
}

for (const entry of readdirSync(backendOverlay)) {
  cpSync(path.join(backendOverlay, entry), path.join(work, entry), { recursive: true, force: true });
}

const licenseDir = path.join(root, 'native', 'bin', 'licenses');
mkdirSync(licenseDir, { recursive: true });
cpSync(path.join(work, 'COPYING'), path.join(licenseDir, 'RCLONE-LICENSE.txt'));

// cgofuse expects macFUSE headers at standard system paths. Fetch pinned headers
// for the build only; the runtime macFUSE driver remains a separate install.
const macfuseHeadersPath = path.join(root, '.build', 'macfuse-library-headers');
const macfuseLibraryCommit = '7a6cdd2b6e11071a706f4295aa931c65223ba953';
if (!existsSync(path.join(macfuseHeadersPath, '.git'))) {
  mkdirSync(macfuseHeadersPath, { recursive: true });
  run('git', ['init', macfuseHeadersPath]);
  run('git', ['-C', macfuseHeadersPath, 'remote', 'add', 'origin', 'https://github.com/macfuse/library.git']);
}
run('git', ['-C', macfuseHeadersPath, 'fetch', '--depth', '1', 'origin', macfuseLibraryCommit]);
run('git', ['-C', macfuseHeadersPath, 'checkout', '--force', 'FETCH_HEAD']);
const macFuseIncludePath = path.join(macfuseHeadersPath, 'include');
if (!existsSync(path.join(macFuseIncludePath, 'fuse.h'))) throw new Error('Pinned macFUSE FUSE headers were not found.');

const targets = [
  { goos: 'darwin', goarch: 'arm64', cgo: true, tags: ['cmount'] },
  { goos: 'darwin', goarch: 'amd64', cgo: true, tags: ['cmount'] },
];

for (const target of targets) {
  const folder = `darwin-${target.goarch === 'amd64' ? 'x64' : target.goarch}`;
  const outDir = path.join(root, 'native', 'bin', folder);
  const output = path.join(outDir, 'rclone');
  mkdirSync(outDir, { recursive: true });
  console.log(`Building TeraBox-enabled rclone ${version} for ${folder}`);
  const buildEnv = {
    ...process.env,
    GOOS: target.goos,
    GOARCH: target.goarch,
    CGO_ENABLED: '1',
    CGO_CFLAGS: [process.env.CGO_CFLAGS, `-I${macFuseIncludePath}`].filter(Boolean).join(' '),
  };
  const buildArgs = ['build', '-trimpath', '-buildvcs=false', '-tags', target.tags.join(','), '-o', output, '.'];
  run('go', buildArgs, { cwd: work, env: buildEnv });

  if (target.goarch === (process.arch === 'x64' ? 'amd64' : process.arch)) {
    run(output, ['mount', '--help']);
    console.log(`Verified that ${folder} rclone includes its mount command.`);
  }
}

console.log('TeraBox-enabled macOS rclone binaries are ready under native/bin/.');
