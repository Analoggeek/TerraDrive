# TerraDrive

**Separate TeraBox sessions as Finder-mounted drives on macOS.** TerraDrive is an unofficial macOS desktop client for accounts you own or are authorized to access. It keeps session credentials on your Mac and gives each account its own virtual drive.

[Website](https://analoggeek.github.io/TerraDrive/) · [Download latest release](https://github.com/Analoggeek/TerraDrive/releases/latest) · [Star on GitHub](https://github.com/Analoggeek/TerraDrive/stargazers)

> **macOS only.** TerraDrive currently targets macOS on Intel and Apple silicon. Windows, Linux, and Android builds are not supported by this codebase. The TeraBox backend uses undocumented service endpoints that may change; successful builds do not establish live-service compatibility. Only connect accounts you own or are authorized to access.

## Download and install

Download the matching disk image from the [GitHub Releases page](https://github.com/Analoggeek/TerraDrive/releases/latest):

| Mac | Installer | Filesystem driver |
| --- | --- | --- |
| Apple silicon (arm64) | [DMG](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-0.2.21-arm64.dmg) | [macFUSE](https://macfuse.github.io/) |
| Intel (x64) | [DMG](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-0.2.21-x64.dmg) | [macFUSE](https://macfuse.github.io/) |

1. Install macFUSE from its official site and complete any macOS system-software approval or restart prompt.
2. Install TerraDrive by dragging it into Applications.
3. Open TerraDrive and check **Preferences → Cloud Accounts** for macFUSE status. If macFUSE is detected, do not reinstall it just because a drive is not mounted; read the account-specific mount notice.
4. Add a TeraBox account, then mount its drive. TerraDrive confirms the mount against macOS’s live mount table. Mounted volumes use account-specific names and can be opened in Finder.

These builds are not code-signed or notarized, so macOS may show a security warning. macFUSE must be installed, available, and approved by macOS for virtual drives to work.

## Accounts and privacy

Desktop credentials are stored encrypted with the macOS credential store. TerraDrive supports manual NDUS session entry and an optional isolated, user-consented TeraBox web-session compatibility flow. The latter reads only the secure `ndus` cookie from its dedicated login session; it does not read passwords or OTPs. Official OAuth and QR authorization are not configured. Live TeraBox login and account compatibility have not been independently verified, and TeraBox may change or disallow the compatibility flow.

A browser session is equivalent to account access. Enter it only into the installed app. Never paste it into a chat, issue, website, or screenshot. TerraDrive has no account server; the app communicates directly with TeraBox. Reconnect only if a saved session expires or is revoked, or if macOS cannot unlock its saved credential.

TerraDrive applies a conservative 4 GiB per-file safety cap to uploads and copies. Files larger than this limit are blocked locally, including for accounts whose service plan might allow larger uploads.

## Drives and files

Each account has a separate macOS mount point under `~/TerraDrive` by default. You can choose a different default mount location for future accounts, assign a display name, browse live drive contents in TerraDrive, and upload, download, create, rename, move, copy, or delete files. The app checks mount state against macOS rather than treating an rclone startup message as proof. A mounted drive remains active when the TerraDrive window is closed or the app is quit; unmount it from TerraDrive or Finder when you are finished. Drives do not survive a macOS restart. If **Launch at sign-in** is enabled, TerraDrive can restore saved mounts at the next login.

Keyboard shortcuts: `⌘K` search, `⌘U` upload, `⌘⇧N` new folder, `⌘R` refresh, `⌘1–5` navigate, `F2` rename, `⌘⇧M` move, and `⌘⌫` delete.

In **Preferences → App updates**, check for a release, download the matching Intel or Apple silicon DMG, and open it when ready. Installation requires your approval; TerraDrive does not silently replace the app.

## Build from source (macOS)

Requirements: macOS, Node.js 22+, Go 1.25+, Git, Xcode Command Line Tools, and macFUSE headers available to cgofuse. The build script fetches pinned macFUSE headers for compiling; the runtime macFUSE driver remains a separate installation.

```sh
npm ci
npm test
npm run build
npm run build:native
npm run dist:mac
```

The native build creates Intel and Apple silicon rclone helpers with the TeraBox backend overlay. The installer build produces Intel and Apple silicon DMGs; the GitHub Actions workflow builds both architectures on macOS.

## Architecture and provenance

TerraDrive is an Electron + React/Vite desktop app. Its rclone mount helper runs as a detached per-user process so closing or quitting the UI does not unexpectedly terminate a mounted drive. The macOS menu bar item offers open, unmount-all, quit-while-mounted, and unmount-all-and-quit actions. Login-item launch can restore saved mounts after sign-in; mounts do not survive macOS shutdown. The helper is built from upstream rclone v1.75.0 with the TeraBox backend overlay in `native/rclone/overlay/`.

The original installer used during investigation did not include its application source. TerraDrive is a clean-room implementation and does not include or repackage binaries from that installer. Its exact internal behavior could not be established from the packaged executable alone.

## License

Original TerraDrive application and website source code is proprietary and all rights reserved; no general reuse, modification, or redistribution license is granted. Some bundled/derived third-party components retain their own licenses. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). This project is unofficial and is not affiliated with or endorsed by TeraBox.
