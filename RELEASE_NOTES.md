## TerraDrive 0.1.0 — Desktop preview release

TerraDrive is an unofficial desktop client intended to connect a user's own TeraBox browser session to a separate virtual drive. This release is provided for evaluation; TeraBox uses undocumented endpoints that may change without notice.

### Downloads

- Windows x64: `TerraDrive-Setup-0.1.0-x64.exe`
- macOS x64: `TerraDrive-0.1.0-x64.dmg`
- macOS Apple silicon: `TerraDrive-0.1.0-arm64.dmg`
- Linux x64: `TerraDrive-0.1.0-x86_64.AppImage` or `TerraDrive-0.1.0-amd64.deb`

### Before connecting

- Install WinFsp on Windows, macFUSE on macOS, or FUSE 3 on Linux. These system filesystem drivers are not bundled by TerraDrive.
- The desktop app attempts to mount each account immediately after its session is verified. A mount will only succeed when its required system driver is installed and permitted by the OS.
- A browser `ndus` session is password-equivalent. Enter it only into the local desktop app; never post it in a chat, issue, or screenshot.
- Saved sessions use the operating-system credential store. The unofficial backend and live TeraBox compatibility have not been independently guaranteed.

### Status and limitations

These installers were produced by the cross-platform CI build. They are not code-signed/notarized. macOS may require a user to approve the app manually, and Windows may display an unsigned-app warning. The Android APK is a UI preview and is not included in this desktop release; it does not connect to TeraBox or mount Android storage.

See the README and THIRD_PARTY_NOTICES.md for setup, privacy, and license information.
