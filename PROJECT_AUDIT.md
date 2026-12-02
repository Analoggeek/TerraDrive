# TerraDrive Project Audit

## Audit scope and snapshot
This audit describes the checked-out `arena/1cf4c775-terradrive` branch (TerraDrive 0.2.21), not the separate head of PR #14. PR #14 was inspected remotely: it is open/draft and currently conflicts with `main`; its latest reported CI had Android, Linux and Windows failures, with macOS pending. No PR #14 code is present in this checkout.

## Architecture found
- **Renderer:** React 19 + TypeScript (`src/App.tsx`, `src/styles.css`), shared desktop/Android interface with capability checks.
- **Desktop shell:** Electron main process and a narrow context-isolated preload bridge (`desktop/main.cjs`, `desktop/preload.cjs`). File operations and account IPC execute in the main process.
- **Desktop storage/auth:** account metadata in a local JSON file; session encrypted with Electron `safeStorage`. TeraBox browser-linking is an isolated compatibility flow; manual session entry remains.
- **Cloud operations:** TeraBox is accessed through a bundled TeraBox-enabled rclone helper. Desktop file operations use OS-mounted paths (`desktop/file-service.cjs`); quota/session checks are in `desktop/rclone-controller.cjs`.
- **Android:** Capacitor renderer plus native Java plugin, rclone process wrapper, Android Keystore/AES-GCM account store, and SAF `DocumentsProvider`.
- **Build/release:** npm/Vite/TypeScript; native Go/rclone builds; GitHub Actions package Windows, macOS, Linux and Android artifacts. Release publishing is a manually dispatched workflow.

## Feature matrix (checked-out branch)
| Area | Status | Evidence / qualification |
| --- | --- | --- |
| Desktop account sessions | Implemented, limited | Isolated TeraBox web-session compatibility plus manual entry; live login is NOT TESTED. |
| Multiple desktop accounts | Implemented | Encrypted session records and account-scoped mounts. |
| Android accounts and SAF roots | Implemented, limited | Android Keystore-protected sessions and DocumentsProvider; Android physical-device behavior is NOT TESTED. |
| Desktop list/create/rename/move/copy/delete | Implemented, mount-dependent | `MountedFiles` operates on a live mount; upload is file-only and capped at 4 GiB. |
| Android file operations | Partial | SAF provider has core CRUD/open operations, but no full in-app transfer manager in this branch. |
| Desktop virtual mounts | Partial | Mount lifecycle, verification, retries and OS-driver guidance exist; Windows/macOS/Linux physical mount verification is NOT TESTED here. |
| Windows WinFsp detection | Fixed in this working tree, not yet Windows-verified | Detection now checks environment/registry install paths and the WinFsp DLL. |
| Transfer queue, resumability, pause/resume | Not implemented in this branch | No shared persistent transfer engine or verified resumable semantics. |
| Folder upload/download | Not implemented in this branch | Desktop chooser accepts files, not recursive folder transfers. |
| Search, favorites, trash, previews | Not implemented / provider-dependent | No safe preview engine or favorites/trash layer found. |
| Cache controls and LRU | Not implemented | rclone VFS cache is configured, but user-level cache policy/visibility is absent. |
| Quota | Partial | Real provider response is parsed when available; unavailable values remain unavailable. |
| Provider abstraction | Partial | A TypeScript contract exists, but runtime implementation is TeraBox/rclone-specific. |
| Update flow | Partial | Download/check workflow exists; robust package-signature verification and rollback are not established. |
| CI packages | Implemented, platform build only | Successful packaging does not verify live provider login, mounts, SAF or device lifecycle. |

## Security observations
- Electron windows use context isolation, sandboxing, disabled Node integration and a narrow preload bridge.
- Desktop saved sessions use `safeStorage`; Android sessions use Android Keystore-backed AES-GCM.
- Desktop and Android rclone calls use argument arrays rather than shell command concatenation.
- `npm audit` initially identified one high-severity transitive build-tool `tar` vulnerability; the root npm override now pins `tar` to 8.0.5. `npm audit` reports zero vulnerabilities after the update.
- Path validation and redacted mount diagnostics exist; this is not a complete security audit.
- TeraBox support relies on undocumented endpoints; never treat live compatibility as guaranteed.

## Immediate Windows finding
Before this change, `mountDriverStatus()` only looked for WinFsp DLLs under two fixed `C:` Program Files paths. A valid custom WinFsp installation could therefore be incorrectly reported as missing and mounting was rejected before rclone ran. This branch now also checks `WINFSP_INSTALL_DIR`, Windows Program Files environment paths and the WinFsp `InstallDir` registry value, with bounded, shell-free `reg.exe` calls. Unit tests cover these cases. Actual Windows/WinFsp mounting remains NOT TESTED in this environment.
