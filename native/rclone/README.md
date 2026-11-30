# TeraBox rclone backend overlay

This overlay is retained under the MIT license from `mill-master/rclone-terabox` at commit `38482fe6bdabae350c627a43d3a4f57691bfb725`. It adds a TeraBox backend to the upstream rclone source pinned by `scripts/build-rclone.mjs` (`v1.75.0`). The upstream backend's MIT notice is in `TERABOX-BACKEND-LICENSE.txt`; rclone's own license is copied into the generated installer resources during the build.

The backend uses the `ndus` browser session cookie. TeraBox does not provide a stable public API contract for this integration, so compatibility is not guaranteed. Review the backend source and the service terms before distributing builds.
