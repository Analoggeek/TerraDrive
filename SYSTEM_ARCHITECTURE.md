# TerraDrive System Architecture (As Implemented)

This document records the existing architecture; it does not replace the approved product plan.

## Desktop request flow
1. React renderer calls the restricted `window.terraDesktop` API from `desktop/preload.cjs`.
2. Electron main-process IPC validates/dispatches account, mount, settings and file requests.
3. `RcloneController` manages accounts, encrypted sessions, temporary rclone configs, native helper processes, mount state and quota refresh.
4. `MountedFiles` validates relative paths and performs file operations against the operating-system-confirmed mount.
5. Electron `safeStorage` encrypts account sessions at rest; renderer APIs do not return encrypted or raw session material.

## Android request flow
1. The shared React renderer calls the typed Capacitor bridge in `src/services/android-drive.ts`.
2. `TerraMobilePlugin` dispatches native operations; `AndroidRclone` creates a private short-lived config and starts the bundled helper with a `ProcessBuilder` argument list.
3. `AndroidDriveStore` stores account metadata in preferences and encrypts sessions using Android Keystore AES-GCM.
4. `TerraDocumentsProvider` exposes accounts as SAF roots for Android Files and compatible applications.
5. SAF grants and lifecycle behavior depend on Android and the selected document provider.

## Existing boundaries
- UI/platform boundary: `src/App.tsx`, `src/services/android-drive.ts`, `src/types/global.d.ts`.
- Electron main/preload boundary: `desktop/main.cjs`, `desktop/preload.cjs`.
- Desktop cloud/mount integration: `desktop/rclone-controller.cjs`, `desktop/file-service.cjs`.
- Desktop credential metadata: `desktop/account-store.cjs`.
- Android native cloud/storage: `AndroidRclone`, `AndroidDriveStore`, `TerraMobilePlugin`, `TerraDocumentsProvider`.
- Provider transport: TeraBox-specific rclone backend; there is no provider-neutral runtime implementation today.

## Important distinctions
- Android SAF is not a POSIX mount and does not imply a local cloud-drive path.
- A live process is not sufficient to claim a mount; mount state must be confirmed by the OS.
- Quota is displayed only when the provider returns parseable values.
- The desktop web-session link is an unofficial compatibility flow, not OAuth/QR authorization.
- No dedicated cross-platform transfer engine, preview service, or user-managed cache layer exists in the checked-out branch.
