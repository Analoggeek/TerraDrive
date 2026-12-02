# Known Limitations

These limitations describe the checked-out `arena/1cf4c775-terradrive` branch, not unmerged code in PR #14.

- TeraBox uses undocumented rclone/backend behavior; live login and account compatibility can change and are NOT TESTED here.
- Desktop web-session linking is not official OAuth or QR login. Manual session entry remains available.
- Windows WinFsp detection now supports environment, registry and common installation paths, but real Windows mount behavior is NOT TESTED in this environment.
- macOS/macFUSE and Linux/FUSE mounts also need physical platform verification; CI package success is not equivalent to a live mount.
- Android is a Storage Access Framework DocumentsProvider, not a mounted filesystem path. Physical Android testing is NOT TESTED here.
- The checked-out branch lacks a persistent transfer queue, provider-backed pause/resume/resumable upload guarantees, folder upload/download, checksum verification and guaranteed background continuation.
- Desktop uploads are regular-file based and retain the existing 4 GiB safety cap. Folder chooser operations are not implemented here.
- No integrated preview system, user-visible LRU cache controls, offline pinning or provider-backed trash/favorites is present here.
- Quota is unavailable when TeraBox does not return a usable value; TerraDrive must not invent a quota.
- The provider contract in `src/services/drive-contract.ts` is not a complete provider-neutral runtime abstraction.
- PR #14 is still a draft with a base conflict and non-green CI in the latest observed status. It must be repaired and tested before it is a candidate for acceptance.
- Do not merge PR #14 or publish a release without explicit user approval.
