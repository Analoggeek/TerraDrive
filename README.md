# TerraDrive

**Your TeraBox, in your desktop file manager.** TerraDrive is an unofficial, multi-account desktop client built around a local browser session and a separate virtual drive for each account.

[Website](https://analoggeek.github.io/TerraDrive/) · [Download latest desktop release](https://github.com/Analoggeek/TerraDrive/releases/latest) · [Star on GitHub](https://github.com/Analoggeek/TerraDrive/stargazers)

> **Preview release:** TeraBox uses undocumented web endpoints and can change them at any time. The desktop integration has not yet been independently verified with a live authorized TeraBox account on every supported OS. Android is currently a UI preview only; it does not connect to TeraBox or mount files.

## Desktop downloads

Installers are published on the [GitHub Releases page](https://github.com/Analoggeek/TerraDrive/releases/latest):

| Platform | Installer | Required filesystem driver |
| --- | --- | --- |
| Windows x64 | [TerraDrive Setup (.exe)](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-Setup-0.1.0-x64.exe) | [WinFsp](https://winfsp.dev/) |
| macOS Intel | [DMG](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-0.1.0-x64.dmg) | [macFUSE](https://macfuse.github.io/) |
| macOS Apple silicon | [DMG](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-0.1.0-arm64.dmg) | [macFUSE](https://macfuse.github.io/) |
| Linux x64 | [AppImage](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-0.1.0-x86_64.AppImage) · [DEB](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-0.1.0-amd64.deb) | FUSE 3 (`fuse3`) |

The OS filesystem driver is not bundled. Install it first and follow its OS prompts. TerraDrive attempts to mount as soon as the local session is verified; it cannot mount if the driver is absent, disabled, or blocked by system policy. These builds are not code-signed or notarized, so the OS may show an unsigned-app warning.

## What it does

- Keeps multiple TeraBox accounts separate, with one mount point per account.
- Accepts the `ndus` session value from the user's own browser; there is no password collection or remote credential service.
- Verifies the session through the native helper before saving it.
- Encrypts saved sessions using Electron `safeStorage` backed by the operating-system credential store. The app refuses insecure basic-text storage.
- Gives rclone a short-lived, owner-only configuration file, then removes it after the helper loads the session.
- Attempts to mount the drive immediately after account verification. Windows uses a free drive letter from T:–Z:; macOS and Linux use per-account folders under `~/TerraDrive/`.

**A browser session is equivalent to account access.** Enter it only into the locally installed desktop app. Never paste it into a chat, issue, website, or screenshot. Only use sessions for accounts you own or are authorized to access, and check TeraBox's terms before use.

## Android status

The [Android APK artifact](https://github.com/Analoggeek/TerraDrive/actions) currently wraps the responsive UI as a clearly marked preview. It does **not** support TeraBox sign-in, live cloud files, Android's Storage Access Framework, or system-wide drive mounting. Do not enter a session cookie into it. A functional Android client needs a separate secure session and document-provider implementation; it is not part of this desktop release.

## How the connection is intended to work

1. Install the platform filesystem driver and open TerraDrive.
2. Add an account with its email and the `ndus` value copied locally from that account's browser cookies.
3. TerraDrive verifies the session and stores it in the OS credential store.
4. The native rclone helper loads a temporary config and attempts to mount the account. On success, the drive appears in the OS file manager.
5. Repeat for each account; each gets a separate mount point.

A mount warning usually means the OS driver is missing/not approved, the mount point is unavailable, or the session expired. A successful CI package build does not prove that a live account can connect. That end-to-end check remains outstanding.

## Build from source

Requirements: Node.js 22+, Go 1.25+, Git, and the platform's native filesystem prerequisites.

```sh
npm ci
npm test
npm run build
npm run build:native
```

Platform installers are built on their target OS:

```sh
npm run dist:win    # Windows x64 NSIS installer
npm run dist:mac    # separate macOS x64 and arm64 DMGs
npm run dist:linux  # Linux x64 AppImage and DEB
```

GitHub Actions builds the desktop installers and a separate Android preview APK. To publish a desktop release, run the **Build TerraDrive installers** workflow from `main` with `publish_release` enabled and a semantic release tag. It packages all three desktop OS targets, then attaches the installers to a GitHub Release. The Android preview is not included in that release.

## Architecture and provenance

The desktop app is Electron + React/Vite. A constrained preload bridge exposes account operations to the UI; the main process stores encrypted account records and manages rclone helper processes. The helper is built from upstream rclone v1.75.0 with the MIT-licensed TeraBox backend overlay in `native/rclone/overlay/`.

The original installer used for investigation did not include its application source. TerraDrive is a clean-room implementation; it does not include or repackage the binaries from that installer. Its exact internal behavior could not be established from the packaged executable alone.

## License

Original TerraDrive application and website source code is proprietary and all rights reserved; no general reuse, modification, or redistribution license is granted. Some bundled/derived third-party components retain their own licenses. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). This project is unofficial and is not affiliated with or endorsed by TeraBox.
