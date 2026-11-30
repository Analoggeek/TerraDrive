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
