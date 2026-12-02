# TerraDrive Testing Plan

## Automated tests available
- `npm test`: Node test suite for mounted-file path safety, mount lifecycle/recovery, quota parsing, auth policy and account handling.
- `npm run build`: TypeScript project build, Vite bundle and Electron asset verification.
- `node --check desktop/main.cjs`, `node --check desktop/rclone-controller.cjs`, `node --check desktop/terabox-auth.cjs`.
- `git diff --check`.

## Dependency security check
- `npm audit`: 0 vulnerabilities after overriding the vulnerable transitive `tar` dependency to 8.0.5. The initial audit had reported a high-severity issue in the pre-fix version.

## Windows regression coverage added
- Custom `WINFSP_INSTALL_DIR` detection.
- Registry `InstallDir` detection and `%ENV%` expansion.
- Graceful fallback when registry data or WinFsp is absent.
- Existing Windows mount lifecycle and bounded reconnect tests remain in the suite.

## Required CI/package checks
- Windows x64 installer and bundled rclone `mount` capability.
- macOS Intel and Apple Silicon DMGs; native macFUSE behavior is a manual test.
- Linux AppImage/DEB and FUSE3 behavior.
- Android APK build plus native bridge and SAF testing.
- PR #14 latest reported CI is not green: Android/Linux/Windows failed and macOS was pending at the time of audit. Review actual failure logs and rerun after fixing; do not infer a cause from the summary alone.

## Manual acceptance matrix (NOT TESTED here)
- Windows: WinFsp standard/custom location, free and occupied drive letters, mount confirmation, file CRUD, disconnect/reconnect, account removal and clean unmount.
- macOS: macFUSE approval/runtime, Intel and Apple Silicon mount, Finder volume, stale mount cleanup.
- Linux: FUSE3 permissions, mount-point selection, CRUD, cleanup.
- Android: supported SAF providers, persisted URI access, upload/download, queue recovery, cancel/retry, backgrounding/force-stop, Android 13+ notification permission and Android 14/15 behavior.
- Live TeraBox: login, session expiry, quota, real file operations and large transfer behavior with a test account.

## Integrity rules
Do not report live account or physical platform behavior as verified from unit tests or packaging alone. Never put real credentials or private user files in CI fixtures.
