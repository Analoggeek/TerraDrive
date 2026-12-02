## TerraDrive 0.2.21 — desktop TeraBox login navigation fix

- Fixed the embedded desktop TeraBox sign-in window blocking its own initial navigation: Electron's current `will-frame-navigate` event exposes navigation data on the event object, rather than as the second callback argument.
- Kept the HTTPS TeraBox host allowlist, isolated login session, secure `ndus` cookie validation, encrypted credential storage, and manual session-entry flow unchanged.
- Android remains based on manual session entry; this release does not add OAuth or QR authorization.
- Automated tests and packaging build pass. The desktop web-session compatibility flow has not been verified against a live TeraBox account; compatibility may vary.

## TerraDrive 0.2.20 — in-app desktop account linking and file controls

- Added **Preferences → Cloud Accounts** with linked-account status, manage/disconnect shortcuts, a configurable default desktop mount folder, automatic mount-on-startup, and bounded transient-network reconnect preferences. Windows now allocates available drive letters from Z downward without replacing occupied letters.
- Added a desktop-only, explicitly consented TeraBox web-session compatibility flow. It opens the genuine TeraBox site in a per-attempt isolated Electron session, reads only the secure `ndus` cookie there, validates it with the existing TeraBox/rclone backend, then stores the credential in OS-encrypted storage. The existing manual session-entry feature is retained.
- Official OAuth and QR login are not configured. The web-session flow has not been validated against a live TeraBox account and may be incompatible or disallowed by TeraBox. Android does not have a supported OAuth/QR callback; its existing manual session flow remains.
- Added account display names, desktop file copy, and local 4 GiB safety checks for desktop upload batches/copies and Android staged uploads/copies. Android remains a Storage Access Framework DocumentsProvider, not a conventional mounted volume.
- Automated Node tests and the desktop production build pass. Android Gradle and physical-platform/live-account testing were not run in the release sandbox.

## TerraDrive 0.2.19 — handle TeraBox symbolic links on Windows

- Fixed the Windows mount failure shown in the user’s log: the TeraBox backend reported `symlinks not supported without the --links flag`, which caused rclone to exit before WinFsp could establish a stable drive. Windows mount commands now include rclone’s `--links` compatibility flag, so link entries are represented through rclone’s supported link-file behavior instead of aborting the mount.
- Added a tailored diagnostic for this error and regression coverage that verifies Windows mount arguments include `--links`.
- Automated tests and app build pass. CI can package the Windows installer, but live Windows/WinFsp/TeraBox verification still requires the affected machine.

## TerraDrive 0.2.18 — open macOS drives directly in Finder

- macOS mount helpers now set a recognizable `TeraBox - account` volume name. After a drive mounts from TerraDrive, the app opens its mounted folder in Finder so files can be opened, copied, pasted, and saved directly there. Newly connected accounts get the same Finder handoff.
- If Finder cannot open the folder, TerraDrive keeps the mount active and shows a clear notice with the existing **Open folder** action as a fallback.
- Added regression coverage for the macOS volume label. Automated tests and the app build pass; Finder/macFUSE behavior still needs a real Mac check.

## TerraDrive 0.2.17 — recover Windows drives after helper exits

- Fixed a Windows desktop lifecycle gap: if the mount helper exits unexpectedly after the drive was confirmed mounted, TerraDrive now attempts up to two automatic remounts with increasing delays instead of leaving the drive disconnected. The bounded retry budget prevents a rapid restart loop; an explicit user retry resets it, and an established healthy mount resets the budget when it later exits.
- Deliberate unmounts remain deliberate and do not trigger automatic remounts. macOS and Linux recovery behavior is unchanged except for the shared recovery bookkeeping.
- Added regression coverage for successful and failing Windows helper exits, repeated disconnects, bounded recovery, and manual retry reset.
- Automated tests and the app build pass. Physical Windows/WinFsp and live TeraBox verification were not available for this release; if the helper continues to exit, the local mount log is still needed to identify its underlying cause.

## TerraDrive 0.2.16 — keep desktop mounts available when the window closes

- Closing the desktop window now hides TerraDrive in the system tray/menu bar where supported. The tray can reopen the app, unmount all drives, quit while leaving the detached mount helpers running, or unmount all drives and quit. A missing tray service falls back to normal close behavior.
- The detached per-user rclone process remains responsible for the OS mount; login-item startup can restore saved mounts after sign-in. Linux now writes/removes a per-user XDG autostart entry and launches hidden to the tray. This avoids a system service in Session 0, which would not reliably expose Windows drive letters or per-user FUSE mounts.
- Android already exposes accounts through an OS-managed DocumentsProvider, not a permanently mounted desktop filesystem. The provider can be re-created by Android after the UI is swiped away; Android may still stop in-progress operations under its background limits.
- Bundled the tray icon and added regression coverage/documentation for the existing provider/mount lifecycle. Desktop tray behavior was syntax/build tested; actual OS-tray and physical-device lifecycle verification requires Windows/macOS/Linux/Android devices.

## TerraDrive 0.2.15 — recover stale macFUSE mounts and retry busy devices

- macOS mount retries now detect orphaned macFUSE mounts at the exact TerraDrive account path, force-detach only that stale mount, wait for the OS mount table to release it, and then retry. A transient macFUSE “Resource busy” startup failure gets bounded automatic retries instead of requiring a Mac restart.
- Explicit unmount now verifies macFUSE released the path and attempts a targeted force-unmount if the helper exits but the OS mount remains. It reports a clear error if the mount still cannot be released.
- When macFUSE is already detected, mount-error notices no longer show a misleading “Set up macFUSE” action.
- Regression coverage simulates stale mount cleanup and repeated busy-device failures followed by a successful mount. CI builds all installer targets; this sandbox cannot validate a live macOS FUSE mount on physical hardware.

## TerraDrive 0.2.14 — retry temporary TeraBox disconnects and explain the 4GB limit

- The TeraBox backend now retries transient GET connection resets/EOFs with bounded exponential backoff. Mount startup also retries one time after a transient connection failure, and an unexpected post-mount network exit gets a small, bounded recovery attempt on both Windows and macOS.
- A failed remote request no longer gets mislabeled as WinFsp/macFUSE setup. The account notice identifies a TeraBox/network interruption and keeps the helper’s redacted error details.
- The 4GB free-plan upload rejection is now explained as a TeraBox per-file plan limit, not a mount failure. While mounted, TerraDrive surfaces the backend’s limit error in the account notice. Larger single files still cannot be uploaded on the free plan; the app does not bypass TeraBox’s limit.
- Node tests cover startup retries, existing mount checks, and the plan-limit diagnostic. A native Go regression test was added for a reset during login; the installer workflow builds the Go helper, but Go tests were not run in this sandbox because no Go toolchain is installed. No physical Windows/Mac device was available for live mount verification.

## TerraDrive 0.2.13 — verify real mount state and stop repeated macFUSE setup prompts

- Fixed a false-ready condition: rclone logs “Mounting on” before its FUSE mount call succeeds. TerraDrive now verifies the target path in macOS/Linux mount tables (and the Windows drive path) before showing Mounted, then confirms it remains mounted.
- At startup, TerraDrive reattaches only when both its saved rclone process and the OS mount are present. If its own saved helper is stale and the path is not mounted, it stops that helper before retrying, avoiding a duplicate FUSE start.
- Improved macFUSE runtime discovery for standard `/usr/local/lib`, Homebrew, and macFUSE framework/bundle library locations, and passes the discovered library path to cgofuse.
- macFUSE setup guidance/download now appears only when the driver/runtime is missing. A detected install no longer triggers repeated reinstall prompts; automatic mount failures are retained as a local account notice with redacted diagnostic details.
- Automated tests cover escaped mount-table paths, live-mount gating, stable confirmation, and existing mount serialization. Physical Mac/macFUSE and live TeraBox verification still requires the affected device.

## TerraDrive 0.2.12 — remove unreliable website sign-in

- Removed the optional embedded TeraBox website sign-in flow because it was unreliable for users.
- Account connection continues through manual NDUS session entry; no automatic website login is offered.
- This release does not change existing saved accounts or the mount lifecycle.

## TerraDrive 0.2.11 — sign in to TeraBox directly on desktop

- Added an optional **Continue to TeraBox sign-in** path to the desktop Add session dialog. It opens a dedicated in-memory, isolated TeraBox sign-in window; the user enters their password only on TeraBox's HTTPS page.
- Once TeraBox issues its NDUS session cookie, TerraDrive captures it in the Electron main process, verifies it with the existing backend, encrypts it in the local OS credential store, and mounts the account automatically. The cookie is not sent to a TerraDrive server or renderer and the temporary browser partition is cleared afterward.
- Kept manual NDUS entry as a fallback. The website-session route is unofficial and may be restricted by TeraBox; the app presents a consent notice before opening the sign-in window. This is not TeraBox Open Platform OAuth, which requires approved developer credentials and a separate API implementation.
- Added tests for HTTPS authentication-domain allowlisting, NDUS-domain filtering, and the in-memory sign-in window flow.
- Updated desktop and Android release metadata for 0.2.11. Installers are generated by the release workflow; real TeraBox interactive sign-in remains to be verified on user devices.

## TerraDrive 0.2.10 — prevent overlapping macOS mounts

- Root-caused the latest macOS screenshot: it reports `Resource busy` on `/dev/macfuse2` while the same screen says one drive is Mounted. That combination points to a second/overlapping FUSE mount attempt colliding with an already active mount, not a TeraBox session rejection.
- Mount requests for one account now coalesce into a single in-flight operation; all FUSE mount startups are serialized; duplicate app instances are blocked. The UI and file operations report a drive mounted only after the helper confirms a stable mount.
- Improved the macFUSE `Resource busy` diagnostic to identify a competing/stale FUSE device and suggest safe recovery. TerraDrive does not force-unmount unknown filesystems. If an orphaned kernel mount remains after the update, unmount the TerraDrive drive once; if macFUSE still owns the device, restart macOS before retrying.
- Rebuilt all platform installers and APK. Automated tests cover concurrent mount coalescing and the readiness status.

## TerraDrive 0.2.9 — diagnose and load macFUSE runtime correctly

- Fixed macOS FUSE runtime discovery: macFUSE is no longer reported ready just because its filesystem bundle exists; TerraDrive checks for the `libfuse` runtime library and passes its resolved path to rclone/cgofuse when found in supported install locations.
- Replaced the generic macFUSE approval advice for `cgofuse: cannot find FUSE` with the actual cause and a concrete recovery step: reinstall/repair the official macFUSE package, complete any OS approval, restart if requested, and retry. This error is about macFUSE's user-space runtime library, not the TeraBox session ID.
- Retained automatic safe fallback to a clean sibling mount directory if a saved mount folder contains local files. No user files are deleted or moved.
- Rebuilt desktop and Android release assets.

## TerraDrive 0.2.8 — recover safely from a non-empty mount folder

- When the saved macOS/Linux mount folder contains local files (including Finder metadata), TerraDrive now preserves it and automatically assigns a clean sibling mount folder instead of failing the drive. The account path is saved, so future app launches reuse the clean location.
- The Accounts & drives screen confirms the mount location selected. No local files are deleted or moved.
- Confirmed saved desktop sessions remain encrypted in the local OS credential-backed store; ordinary app/PC restarts do not require entering the session again. A revoked/expired TeraBox session still needs reconnecting.
- Bumped the Android build version and rebuilt platform installers.

## TerraDrive 0.2.7 — correct Android top inset spacing

- Removed the extra safe-area top padding from the Android app shell and mobile header. The native Android window already keeps the WebView below the status bar, so applying the top inset again had pushed the header and page content too far down.
- Retained the system-owned status/navigation bars and the bottom gesture-area spacing. Bumped Android versionCode for the corrective APK.
- Rebuilt all platform installers and Android APK. Verify the top edge on the affected physical device after installing.

## TerraDrive 0.2.6 — Android polish, consistent branding, and update checks

- Android now explicitly keeps system bars outside the app viewport, prevents fullscreen/cutout layout, uses matching status/navigation bar colors, and adds safe-area spacing to the mobile shell. The compact five-tab layout and readable settings cards remain mobile-first.
- Replaced the generic Android launcher artwork with the TerraDrive three-bar mark on the dark green brand tile; added matching Windows, macOS, and Linux icon assets.
- Added an in-app release checker in Preferences. It checks GitHub Releases, selects the platform/architecture installer, and offers a download link with clear manual-install and OS-approval guidance. Updates are not silently installed; Android may require the user to enable APK installs and approve the package installer.
- Android APKs remain CI debug-signed without a persistent signing key. An APK signed with a different key cannot update an installed copy in place; users may need to uninstall first (which removes locally saved sessions). Configure a persistent protected signing key before relying on Android in-place updates.
- Validation must include the hosted multi-platform package workflow. This environment cannot render Android on a physical device; verify the status-bar inset and APK install/update behavior on a real Android handset before calling those device-specific behaviors confirmed.

## TerraDrive 0.2.5 — include the actual macOS and Windows mount command

- Fixed the root cause shown in the macOS screenshot: the bundled rclone was built without its `cmount` build tag, so rclone did not contain the `mount` command. macOS and Windows require this tag; Windows uses rclone’s supported CGO-disabled build, while macOS now enables CGO, fetches a pinned set of public macFUSE FUSE headers for compile-time use, and builds with `-tags cmount`; it does not package the driver.
- The native build now runs `rclone mount --help` on its host target and fails the installer job if mount support is missing, preventing another package without the command. macOS CI builds both architectures on the Intel runner, with a native x64 command check and arm64 cross-build.
- Kept the mount-confirmation/stability checks and private local diagnostics from v0.2.4. If an older/mismatched helper is encountered, TerraDrive now reports the missing mount command explicitly.
- Linux and Android build paths are unchanged. Windows, macOS, and Linux installer builds plus live physical-drive behavior still need real-device verification; the macOS/Windows command is now verified during native packaging.

## TerraDrive 0.2.4 — stable mount confirmation and useful failure details

- Fixed the macOS/Windows/Linux mount flow so TerraDrive no longer calls a drive “Mounted” just because rclone is still alive. It now waits for rclone’s mount-confirmation log and verifies the process remains up for a short stability window; failed startups are stopped and reported instead of leaving a brief ghost mount.
- Preserved rclone’s startup diagnostics in a private per-account local log while keeping the detached process independent of the app, so stderr remains available without making app exit kill a mounted drive. The app shows a short redacted cause with driver guidance; session and cookie values are filtered from the displayed diagnostic.
- Improved error classification for blocked macFUSE/WinFsp/FUSE setup, occupied mount paths, invalid mount options, and rejected sessions. The macFUSE Step 1 download and approval guidance remains in-app.
- Added regression tests for stability gating, process reattachment, explicit unmount, and diagnostic redaction. Native macFUSE/WinFsp behavior still needs retesting on the affected computer; if the driver reports a new cause, TerraDrive now surfaces it rather than hiding it behind the generic message.

## TerraDrive 0.2.3 — macFUSE setup and persistent desktop mounts

- macOS setup now has an in-app “Step 1 · Download macFUSE” action that opens the official macFUSE site, followed by clear install, system-approval, restart-if-requested, and retry steps. macFUSE remains a separately installed system component; TerraDrive cannot approve it for the user.
- Desktop rclone mounts now run detached from the app window/process on Windows, macOS, and Linux. Closing TerraDrive no longer intentionally unmounts drives; reopening the app reattaches to verified still-running mount processes. Explicit Unmount or Remove still stops that drive. OS shutdown ends active mounts; saved drives are restored when TerraDrive next starts.
- Added a private local process registry containing process IDs and mount paths only (no session credentials), plus checks to avoid adopting unrelated processes.
- Builds and unit tests cannot substitute for testing FUSE/WinFsp mounts on physical machines. Verify driver approval and live mounts on each target OS.

## TerraDrive 0.2.2 — live files, driver guidance, and shortcuts

- Removed fabricated storage totals, file rows, and transfer counts from the desktop app. Account quota is refreshed from TeraBox periodically and can be refreshed manually; mounted directory contents update every five seconds.
- Added live mounted-drive browsing and in-app file operations: upload, download, create folder, rename, move, delete, and open the mount in the OS file manager.
- Added system-driver detection and guided setup links for macFUSE, WinFsp, and FUSE 3, with clearer mount failure messages. macFUSE remains a separate macOS system install requiring explicit approval; macOS does not permit TerraDrive to silently install/approve it.
- Added menu and keyboard shortcuts: ⌘/Ctrl+K search, ⌘/Ctrl+U upload, ⌘/Ctrl+Shift+N new folder, ⌘/Ctrl+R refresh, ⌘/Ctrl+1–5 navigation, and Esc close/clear focus.
- Improved the desktop files and account screens. This release does not claim live TeraBox mounts have been physically verified on each OS.

## TerraDrive 0.2.1 — desktop startup fix and Android mobile UI

- Fixed the blank desktop window on Windows, macOS, and Linux. Vite now emits relative production asset URLs so Electron can load the app bundle from its packaged `file://` entry point.
- Refined Android layout for narrow screens, with compact navigation and clearer account/file actions. The Android status bar remains visible and content starts below it.
- Rebuilt all platform installers and the Android APK from this version. Live TeraBox account/device operations have not been independently verified.
- Windows x64: `TerraDrive-Setup-0.2.1-x64.exe`; macOS: `TerraDrive-0.2.1-x64.dmg` and `TerraDrive-0.2.1-arm64.dmg`; Linux: `TerraDrive-0.2.1-amd64.deb` and `TerraDrive-0.2.1-x86_64.AppImage`; Android: `TerraDrive-Android-0.2.1.apk`.
- Android APKs are CI debug-signed without a persistent signing key. Installing over an earlier APK may require uninstalling first, which deletes locally saved sessions; confirm you can re-enter your session locally before uninstalling.

## TerraDrive 0.2.0 — Android Files integration preview

TerraDrive 0.2.0 adds an Android Storage Access Framework provider alongside the Windows, macOS, and Linux desktop installers. On Android, each verified TeraBox account appears as an independent storage location in the system document picker and apps that support Android Open/Save dialogs.

### Android capabilities

- Add separate TeraBox accounts through the app; verify the NDUS browser session before saving.
- Encrypt each session with its own Android Keystore AES-GCM key; remove that key when an account is removed.
- Browse folders, open/download files, create folders/files, upload, rename, move, and delete through the Android document provider.
- Include ARM64 and x86_64 rclone helpers in the installable debug-signed APK.

### Desktop installers

- Windows x64: `TerraDrive-Setup-0.2.0-x64.exe`
- macOS Intel: `TerraDrive-0.2.0-x64.dmg`
- macOS Apple silicon: `TerraDrive-0.2.0-arm64.dmg`
- Linux x64: `TerraDrive-0.2.0-amd64.deb` and `TerraDrive-0.2.0-x86_64.AppImage`

### Important limitations

TeraBox support is unofficial and uses undocumented web endpoints; compatibility can change without notice. Live account and physical-device file-manager operations have not yet been independently verified. The Android package is debug-signed for direct sideloading, not signed for Play Store distribution; replacing it with a future key-signed build may require uninstalling it first. Desktop builds remain unsigned and macOS builds are not notarized. Install WinFsp, macFUSE, or FUSE 3 as appropriate before mounting a desktop drive.

Only use sessions for accounts you own or are authorized to access. Never share an NDUS session value.
