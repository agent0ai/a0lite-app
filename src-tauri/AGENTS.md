## Purpose

Tauri 2 Linux/macOS host. `src/main.rs` owns native IPC, GTK/AppKit paste, runtime lifecycle and updates. `runtime.sh` provisions an immutable-location environment.

## Ownership

Cargo package, build script, icons, app config and runtime installer. `.github/` owns release automation.

## Local Contracts

- `src/files.rs` owns file availability, open/reveal, native save dialogs and copy-only GTK/AppKit drag (`src/drag.m`). Keep blocking work off the UI thread. Never overwrite originals or existing copies. Reject recursive destinations, nested links and special files. Fetch HTTP(S) or decode embedded images only for user-requested export, open or preview; clear cached files on exit.
- `copy_text` writes message text to the system clipboard. `paste` prefers local paths, then images, then text. Read macOS pasteboard data in-process with AppKit (`src/paste.m`); save PNG directly or convert other images.
- `src/preview.rs` serves `preview://localhost/` on the blocking pool. Require regular files and verify signatures. Limit images to 64 MiB; sandbox SVG roots. Serve audio/video to the app origin in bounded ranges. `pdf_page` renders only the requested page as PNG via Core Graphics (`src/pdf.m`) or host Poppler tools. Never serve arbitrary files or embed active documents. `open_link` accepts only HTTP(S) URLs and launches the system browser.
- `login` runs one app-only `app-login` process, streaming device prompts over a channel. `cancel_login` signals stdin; `open_login` opens only the fixed OpenAI device URL.

- Private app data: `agent/` is A0LITE_HOME, `screenshots/` holds pasted PNGs, `runtime` links to the verified installation. Use `host_command` to exclude AppImage library paths from host subprocesses, including curl. Strip inherited session and Python environment overrides. Never reuse system Python.
- Only first launch and explicit Reinstall provision a new environment. Test before switching the symlink. On plugin refresh, satisfy the CLI minimum in place with the same rollback as an update. Keep the minimum aligned with `plugin/plugin.json`.
- `install`, `runtime_update` and `update` take a `progress` channel of one-based stage numbers matching `ui/app.js` setupSteps. Keep dry-run stdout as JSON; other runtime actions reserve stdout for stage numbers and stderr for diagnostics.
- `runtime_update` checks uv's dry-run plan, rechecks the approved version, upgrades only A0 Lite and required dependencies in the existing env and rolls back on failed verification. Keep uv and Python. `update` stages compatible content or installs a signed new shell and restarts; unsigned builds skip only this component.
- Reset backs up settings and trust, not chats. Never modify shell startup files.
- `turn` uses `--isolated [--chat=ID] pipe` in the selected CWD. Run blocking Pipe I/O on the blocking pool so concurrent chats do not starve other commands. Each turn has its own Tauri JSON event channel. A command reply marked `turn` is provisional; require Pipe `done` or `error` before accepting EOF. `stop` addresses only the requested session. Use CLI `app-state` on stdin for settings; never pass keys in argv.
- Only release builds set A0_UPDATER_PUBLIC_KEY. `src/content.rs` serves the embedded UI/plugin offline or a newer same-major package on the same origin. On first launch and approved updates, use fixed HTTPS GitHub Releases URLs and verify content SHA-256. Consume a pending trial once and promote only on content_ready; failed startup must preserve the previous package. Never modify the app bundle for content updates. Keep installer checksum and architecture in sync with the pinned uv archive.

## Work Guidance

Use a silver rounded square for `icons/icon.png` with the centered dark navy Agent Zero symbol and large red handwritten Lite angled up at lower right. Use the paths from `ui/brand.svg` (GitHub banner) and a soft drop shadow on Lite, no outline.

Use native Tauri capabilities only for the main webview. No new shell or filesystem permission layer for agent tasks.

## Verification

Root checks plus `cargo fmt --check` and `cargo test --locked` from this folder. Test release signing and in-place updates with two published versions before distribution.

## Child DOX Index

None.
