# TerraDrive

A clean-room, cross-platform desktop starter for a session-backed TeraBox virtual drive. The intended product flow is: authenticate with the user's own browser session, then mount the user's cloud storage as a filesystem drive so file-manager operations reach the cloud. This repository did not contain the original application's source; this implementation is new code based on the user's described workflow, public v0.3.1 release notes, and read-only inspection of the Windows installer.

## Current status

This is an **early UI and packaging foundation**, not a working TeraBox client yet. The installer inspection showed a Tauri-based Windows package bundling `rclone.exe`, `tbx-core.exe`, and WinFsp. Those compiled components do not provide the original source, and this project does not copy or redistribute them.

The desktop UI currently provides:

- Overview, sample file browser, transfer queue, and preferences screens.
- Search, navigation, modal/help states, and locally persisted preview preferences.
- A clearly marked sample workspace; it makes no cloud requests and does not ask for account credentials.
- A secure Electron shell with context isolation, sandboxing, and no renderer Node access.

**Not implemented yet:** validating/storing the browser session, live listing/upload/download/delete/move/copy, cache management, crash recovery, or virtual-drive mounting. Do not enter account credentials into this preview. `src/services/drive-contract.ts` defines the intended multi-account session-vault, cloud-provider, and mount boundaries. Each account is keyed independently and receives its own mount path; these are contracts only, not a working connector. A verified provider integration is needed before enabling operations. Windows, macOS, and Linux also require separate native filesystem/mount implementations and the appropriate platform drivers/permissions (for example, WinFsp on Windows and FUSE-compatible drivers on macOS/Linux).

## Development

Requires Node.js 22 or newer.

```sh
npm ci
npm run dev
```

For the desktop shell during development:

```sh
npm run desktop:dev
```

Build the web UI:

```sh
npm run build
```

## Installers

Electron Builder configuration is in `package.json`:

- Windows: NSIS setup `.exe`
- macOS: universal `.dmg`
- Linux: `.AppImage` and `.deb`

Build each target on its native OS:

```sh
npm run dist:win
npm run dist:mac
npm run dist:linux
```

The GitHub Actions workflow at `.github/workflows/build-installers.yml` produces OS-specific artifacts when a `v*` tag is pushed or the workflow is manually run. These packages are unsigned; release signing/notarization credentials must be configured securely in CI before publishing production installers.

## Clean source policy

The UI and bundled application code intentionally contain no social-media links or promotional embeds. Dependency notices and required third-party license texts should not be removed from production packages. No proprietary executable from the inspected installer is included in this repository.
