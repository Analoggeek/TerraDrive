# TerraDrive Implementation Roadmap

This tracks completion against the requested scope without reducing or replacing that scope. Work is attached to `arena/1cf4c775-terradrive`; the requested `release/cross-platform-file-manager` branch is not the active branch in this Arena session, so these changes cannot update PR #14 from here.

## Completed in this work session
- [x] Inspect current desktop, Android, auth, file-service and CI architecture.
- [x] Inspect PR #14 status and its stated limitations without merging or releasing it.
- [x] Fix WinFsp detection for non-default install directories using the Windows registry and environment paths.
- [x] Add deterministic tests for custom, registry-provided and missing WinFsp installs.
- [x] Run `npm test` (31 passing), `npm run build`, syntax checks and `git diff --check` after the WinFsp change.
- [x] Audit npm dependencies and override vulnerable transitive `tar` to 8.0.5; full `npm audit` reports zero vulnerabilities.

## Still required, in dependency order
1. **Windows mount validation:** run the packaged app on Windows with standard and custom WinFsp installs; capture redacted errors; verify free drive-letter selection, OS-confirmed mount, browsing, disconnect/reconnect and clean unmount. NOT TESTED here.
2. **PR #14 integration:** rebase/resolve its conflict, inspect the full diff and CI failures, preserve the current plan, and rerun all checks on its actual branch. Not possible from the current fixed branch.
3. **Android transfer reliability:** inspect the PR's WorkManager path; verify task persistence, cancellation/retry, SAF grants, API 33+ notifications, Android 14/15 foreground-service restrictions and physical-device behavior. Pause/resume and resumability require provider support; NOT TESTED.
4. **Transfer engine:** define explicit states, bounded scheduling, safe conflict rules, persistence/recovery and honest byte progress; add deterministic mock-provider interruption tests before enabling UI claims.
5. **Folder transfers and local cache:** stream recursively with bounded concurrency; add partial-failure reporting, temp cleanup and bounded per-account caching only after provider/SAF contracts are verified.
6. **Preview and organization:** add safe on-demand preview handling, search/pagination and supported favorites/trash only where provider capabilities are confirmed.
7. **Security/performance:** threat review IPC, auth, path handling, previews, logs, process management and dependency health; test large directory behavior and memory bounds.
8. **Platform acceptance:** CI packaging plus manual Windows, macOS, Linux and Android test matrices. Mark physical-device and live-account checks NOT TESTED until executed.
9. **Documentation and release:** finish platform-specific docs and update PR #14 only in a session attached to that branch. Do not merge or publish without explicit approval.

## Current caveat
The registry detection unit tests establish that the detector recognizes simulated registry/environment paths; they do not establish that WinFsp mounting succeeds on a physical Windows machine.
