# TerraDrive

**Your TeraBox, in your desktop file manager—and Android Files.** TerraDrive is an unofficial client for separate TeraBox accounts, using a browser session you supply locally. Desktop accounts use virtual drive mounts; Android accounts appear as individual Storage Access Framework locations in the system file picker.

[Website](https://analoggeek.github.io/TerraDrive/) · [Download latest release](https://github.com/Analoggeek/TerraDrive/releases/latest) · [Star on GitHub](https://github.com/Analoggeek/TerraDrive/stargazers)

> **Unofficial preview release:** The TeraBox backend relies on undocumented web endpoints that may change. CI confirms the packages build, but live account and device testing is still needed. Only connect accounts you own or are authorized to access.

## Desktop downloads

Installers are published on the [GitHub Releases page](https://github.com/Analoggeek/TerraDrive/releases/latest):

| Platform | Installer | Required filesystem driver |
| --- | --- | --- |
| Windows x64 | [TerraDrive Setup (.exe)](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-Setup-0.2.18-x64.exe) | [WinFsp](https://winfsp.dev/) |
| macOS Intel | [DMG](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-0.2.18-x64.dmg) | [macFUSE](https://macfuse.github.io/) |
| macOS Apple silicon | [DMG](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-0.2.18-arm64.dmg) | [macFUSE](https://macfuse.github.io/) |
| Linux x64 | [AppImage](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-0.2.18-x86_64.AppImage) · [DEB](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-0.2.18-amd64.deb) | FUSE 3 (`fuse3`) |

Install the platform filesystem driver first and follow its OS prompts. TerraDrive checks for WinFsp, macFUSE plus its libfuse runtime, or FUSE 3; it offers installation guidance only when the required driver is not detected. On macOS, if macFUSE is already detected, do not reinstall it just because an account is not mounted: attempt Mount drive and read the account’s specific error notice. macOS approval is separate from installation and may still be required. TerraDrive confirms a mount against the operating system’s live mount table instead of treating rclone’s startup log as proof. On macOS, a mounted drive opens directly in Finder with an account-specific volume name; use **Show in Finder** on the drive card to reopen its folder. Mounted drives stay active when you quit TerraDrive on Windows, macOS, and Linux; reopening the app reconnects only when both its helper process and the OS mount are present. Explicitly unmount or remove a session to stop its drive. OS shutdown ends mounts; if Launch at sign-in is enabled, TerraDrive restores saved sessions at next login. It cannot mount if the driver is absent, disabled, or blocked by system policy. These desktop builds are not code-signed or notarized, so the OS may show an unsigned-app warning.

Desktop account sessions are saved encrypted with the OS credential store, so normal app/browser or computer restarts do not require re-entering the session ID. Reconnect only if you remove the saved account, its TeraBox session is expired/revoked, or macOS cannot unlock the saved credential. TeraBox free accounts reject individual uploads larger than 4GB; this is a service-plan limit, not a mount-driver problem. Use smaller files or a plan that allows larger single-file uploads.


The desktop **My files** view lists the selected mounted drive’s real contents and refreshes every five seconds. You can upload/download files and create, rename, move, or delete items from that screen; quota refreshes periodically and can be requested manually. Shortcuts: `⌘/Ctrl+K` search, `⌘/Ctrl+U` upload, `⌘/Ctrl+Shift+N` new folder, `⌘/Ctrl+R` refresh, `⌘/Ctrl+1–5` navigate, `F2` rename, `⌘/Ctrl+Shift+M` move, and `⌘/Ctrl+Backspace` delete.

In **Preferences → App updates**, check for a release, download the matching installer with an in-app progress bar, and open it when ready. The installer is also saved in `Downloads/TerraDrive Updates` and a desktop notification appears when download completes. Installing still requires your approval; TerraDrive does not silently replace the app.

## Android

[Download the Android APK](https://github.com/Analoggeek/TerraDrive/releases/latest/download/TerraDrive-Android-0.2.18.apk) for Android 7.0+ on ARM64 or x86_64 devices. This is a directly installable, debug-signed APK (sideloading may require enabling installs from your browser); it is not a Play Store release.

Add an account in TerraDrive with its email and the `ndus` value copied locally from that account's browser cookies. The app verifies the session and stores it encrypted using an individual Android Keystore key. Each connected account becomes its own TerraDrive location in Android's system document picker/Files provider. Supported apps can browse, open, create, rename, move, delete, and save files through Android's Storage Access Framework. This is a document-provider integration—not a mounted POSIX filesystem path—and files are fetched or uploaded through the network helper.

In **Preferences → App updates**, check for a release and start the Android APK download. Android reports download progress and notifies you when the APK is ready; tap that notification or find it under Android Downloads to approve the package installer. Android may require allowing TerraDrive to install apps from this source.

The Android helper includes ARM64 and x86_64 builds. The workflow supports a persistent protected signing key through the GitHub Actions secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEYSTORE_PASSWORD`, and `ANDROID_KEY_PASSWORD`. Without those secrets, CI uses a temporary debug signing key; APKs from different runs may not update an earlier installation in place. If Android rejects the signature, uninstalling first removes locally saved sessions—make sure you can re-enter your session locally. Configure these secrets in the repository settings (never paste key material into chat) before relying on seamless Android in-place updates. Live TeraBox sessions and physical-device file-manager/update installation have not yet been independently tested; service compatibility is not guaranteed.

**A browser session is equivalent to account access.** Enter it only into the installed app. Never paste it into a chat, issue, website, or screenshot. TerraDrive has no account server; the app communicates directly with TeraBox.

## Desktop connection overview

1. Install the platform filesystem driver and open TerraDrive.
2. Add an account with its email and the `ndus` value copied locally from that account's browser cookies.
3. TerraDrive verifies the session and stores it encrypted using the operating system's credential store.
4. The native rclone helper loads a temporary config and attempts to mount the account. On success, the drive appears in the OS file manager.
5. Repeat for each account; each gets a separate mount point.

A desktop mount warning usually means the OS driver is missing/not approved, the mount point is unavailable, or the session expired. A successful CI package build does not prove that a live account can connect; that end-to-end check remains outstanding.

## Build from source

Requirements: Node.js 22+, Go 1.25+, Git, Java 21, Android SDK platform/build-tools 36, and Android NDK 27.2.12479018 for Android builds. Desktop builds also need the platform's filesystem prerequisites.

```sh
npm ci
npm test
npm run build
npm run build:native
npm run build:native:android  # Android ARM64 and x86_64 helper binaries; needs Android NDK
npm run build:android         # Capacitor web assets and Android project sync
cd android && ./gradlew assembleDebug
```

Desktop installers are built on their target OS:

```sh
npm run dist:win    # Windows x64 NSIS installer
npm run dist:mac    # separate macOS x64 and arm64 DMGs
npm run dist:linux  # Linux x64 AppImage and DEB
```

GitHub Actions builds all desktop installers and the Android APK. To publish a release, run the **Build TerraDrive installers** workflow from `main` with `publish_release` enabled and a semantic release tag. The release job waits for both desktop packages and Android, then publishes only installable packages.

## Architecture and provenance

The desktop app is Electron + React/Vite. The rclone mount helper is a detached per-user process: closing the window hides the app in the system tray/menu bar where supported; quitting the UI does not terminate an active mount. The tray offers open, unmount-all, quit-while-mounted, and unmount-all-and-quit actions. Login-item launch can restore saved mounts after sign-in; mounts do not survive OS shutdown. Per-user mounts are intentional: Windows drive letters and macOS/Linux FUSE mounts must remain in the signed-in user's session rather than Session 0 or a system daemon. Android uses Capacitor, a native Capacitor bridge, a `DocumentsProvider`, Android Keystore-backed per-account secrets, and an Android rclone helper. Android Files may start the provider again after the app is swiped from Recents; this is an on-demand SAF provider, not an always-mounted POSIX drive. Android may still stop an in-progress provider operation under background restrictions. The helper is built from upstream rclone v1.75.0 with the MIT-licensed TeraBox backend overlay in `native/rclone/overlay/`.

The original installer used for investigation did not include its application source. TerraDrive is a clean-room implementation; it does not include or repackage the binaries from that installer. Its exact internal behavior could not be established from the packaged executable alone.

## License

Original TerraDrive application and website source code is proprietary and all rights reserved; no general reuse, modification, or redistribution license is granted. Some bundled/derived third-party components retain their own licenses. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). This project is unofficial and is not affiliated with or endorsed by TeraBox.
