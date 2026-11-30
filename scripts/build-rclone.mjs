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

const androidBuild = process.argv.includes('--android');
// cgofuse expects macFUSE headers in standard system paths. Fetch headers for the build only;
// the runtime macFUSE driver remains a separate user-installed macOS component.
const macfuseHeadersPath = path.join(root, '.build', 'macfuse-library-headers');
const macfuseLibraryCommit = '7a6cdd2b6e11071a706f4295aa931c65223ba953';

function ensureMacfuseHeaders() {
  if (!existsSync(path.join(macfuseHeadersPath, '.git'))) {
    mkdirSync(macfuseHeadersPath, { recursive: true });
    run('git', ['init', macfuseHeadersPath]);
    run('git', ['-C', macfuseHeadersPath, 'remote', 'add', 'origin', 'https://github.com/macfuse/library.git']);
  }
  run('git', ['-C', macfuseHeadersPath, 'fetch', '--depth', '1', 'origin', macfuseLibraryCommit]);
  run('git', ['-C', macfuseHeadersPath, 'checkout', '--force', 'FETCH_HEAD']);
  const includePath = path.join(macfuseHeadersPath, 'include');
  if (!existsSync(path.join(includePath, 'fuse.h'))) throw new Error('Pinned macFUSE FUSE headers were not found.');
  return includePath;
}

const macFuseIncludePath = process.platform === 'darwin' && !androidBuild ? ensureMacfuseHeaders() : null;
const targets = androidBuild
  ? [
      { goos: 'android', goarch: 'arm64', outputDir: path.join(root, 'android', 'app', 'src', 'main', 'jniLibs', 'arm64-v8a'), filename: 'libterradrive_rclone.so' },
      {
        goos: 'android',
        goarch: 'amd64',
        outputDir: path.join(root, 'android', 'app', 'src', 'main', 'jniLibs', 'x86_64'),
        filename: 'libterradrive_rclone.so',
        cgo: true,
        cc: path.join(process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? '', 'ndk', '27.2.12479018', 'toolchains', 'llvm', 'prebuilt', process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64', 'bin', 'x86_64-linux-android24-clang'),
      },
    ]
  : process.platform === 'darwin'
    ? [
        { goos: 'darwin', goarch: 'arm64', cgo: true, tags: ['cmount'] },
        { goos: 'darwin', goarch: 'amd64', cgo: true, tags: ['cmount'] },
      ]
    : process.platform === 'win32'
      ? [{ goos: 'windows', goarch: process.arch === 'arm64' ? 'arm64' : 'amd64', tags: ['cmount'] }]
      : [{ goos: process.platform, goarch: process.arch === 'arm64' ? 'arm64' : 'amd64' }];

for (const target of targets) {
  const folder = `${target.goos}-${target.goarch === 'amd64' ? 'x64' : target.goarch}`;
  const outDir = target.outputDir ?? path.join(root, 'native', 'bin', folder);
  const output = path.join(outDir, target.filename ?? (target.goos === 'windows' ? 'rclone.exe' : 'rclone'));
  mkdirSync(outDir, { recursive: true });
  console.log(`Building TeraBox-enabled rclone ${version} for ${folder}`);
  const buildEnv = { ...process.env, GOOS: target.goos, GOARCH: target.goarch, CGO_ENABLED: target.cgo ? '1' : '0' };
  if (target.cc) buildEnv.CC = target.cc;
  if (target.goos === 'darwin' && macFuseIncludePath) {
    buildEnv.CGO_CFLAGS = [process.env.CGO_CFLAGS, `-I${macFuseIncludePath}`].filter(Boolean).join(' ');
  }
  const buildArgs = ['build', '-trimpath', '-buildvcs=false'];
  if (target.tags?.length) buildArgs.push('-tags', target.tags.join(','));
  buildArgs.push('-o', output, '.');
  run('go', buildArgs, { cwd: work, env: buildEnv });

  const hostGoos = process.platform === 'win32' ? 'windows' : process.platform;
  const hostGoarch = process.arch === 'x64' ? 'amd64' : process.arch;
  if (!androidBuild && target.goos === hostGoos && target.goarch === hostGoarch) {
    run(output, ['mount', '--help']);
    console.log(`Verified that ${folder} rclone includes its mount command.`);
  }
}

console.log(androidBuild
  ? 'Android TeraBox helper is ready under android/app/src/main/jniLibs/.'
  : 'TeraBox-enabled rclone binaries are ready under native/bin/.');
