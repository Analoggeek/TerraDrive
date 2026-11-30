# TerraDrive

A cross-platform desktop client for mounting separate TeraBox accounts as virtual drives. Each account uses the user's own browser `ndus` session; the drive is backed by rclone's TeraBox backend and is intended to appear in the operating system's file manager.

This is an **unofficial, clean-room application**, not an official TeraBox product. The backend uses undocumented web endpoints; they can change or stop working without notice. Use only sessions and accounts you own or are authorized to access, and review the service's terms before use.

## What the source implements

- Add multiple TeraBox accounts using the email and the `ndus` session value copied from that account's browser cookies.
- Validate a session with `rclone about` before saving it.
- Keep each account in a separate profile and assign it a distinct mount point (Windows drive letters T:–Z:, or per-account folders under `~/TerraDrive` on macOS/Linux).
- Encrypt saved session values with Electron `safeStorage` (Windows DPAPI, macOS Keychain, or a Linux desktop keyring). The app fails closed if encryption is unavailable or Linux reports the insecure `basic_text` backend.
- Write a short-lived, owner-only rclone config for each operation, then remove it after rclone has loaded it. The secret is never returned to the renderer, placed in localStorage, or added to process arguments.
- Mount/unmount each account independently and restore saved mounts when the app starts.
- Use rclone VFS write caching for file-manager writes; temporary cache is kept under the app's user-data directory and capped per account.

The web preview does not have the Electron main process or native rclone helper, so its files and quota remain illustrative sample data. Actual cloud file access is through the mounted drive in Finder/File Explorer/your Linux file manager.

## Native filesystem prerequisites

Install the matching system driver before mounting:

- **Windows:** WinFsp. TeraDrive assigns each account a free drive letter from T: through Z:.
- **macOS:** macFUSE, including its system-extension approval if requested. Mounts live in `~/TerraDrive/`.
- **Linux:** FUSE 3 (`fuse3`) and permission for the current user to mount. Mounts live in `~/TerraDrive/`.

TeraBox can invalidate sessions or require renewed verification. If a mount fails, reconnect that account with a fresh session. A browser session is password-equivalent: never share it, put it in screenshots, or paste it into chat/issues.

## Development

Requires Node.js 22+, Go 1.25+, and Git.

```sh
npm ci
npm run dev
```

Run the desktop shell (after the Electron runtime has downloaded):

```sh
npm run desktop:dev
```

Build the TeraBox-enabled rclone helper for the current host, then build the UI:

```sh
npm run build:native
npm run build
```

The web preview can be used without Go. Native mounts and installers require `build:native` and the platform prerequisites above.

## Desktop installers

Build on the target OS:

```sh
npm run dist:win    # NSIS .exe, x64
npm run dist:mac    # separate x64 and arm64 .dmg installers
npm run dist:linux  # .AppImage and .deb, x64
```

`.github/workflows/build-installers.yml` installs Node and Go, builds the open-source helper from pinned source, and uploads per-OS artifacts. No generated binaries are checked into Git. Production releases still need Windows code signing and Apple signing/notarization configured through CI secrets.

## Android APK

The Android target currently packages a clearly labelled companion **UI preview APK**. Android support for secure TeraBox sessions, live cloud-file operations, and system file-manager mounting has not been implemented; this APK must not be used to enter session cookies or treated as a functional cloud-drive client.

The workflow builds `app-debug.apk` and uploads it as the `terradrive-Android-APK` artifact for 30 days. It is debug-signed for sideload testing, not a Play Store release. A production release needs a protected signing key and a separate Android storage/session implementation.

## TeraBox backend and notices

The rclone TeraBox backend source is based on the MIT-licensed `mill-master/rclone-terabox` overlay and is pinned to rclone v1.75.0. Its source and license are retained under `native/rclone/`; the build script fetches the pinned rclone source, applies the overlay, and builds a platform-specific helper. Required attribution is included in the installer resources.
