## Purpose

Tauri 2 Linux host. `src/main.rs` owns native IPC, GTK paste, runtime lifecycle and updates. `runtime.sh` provisions an immutable-location environment.

## Ownership

Cargo package, build script, icons, app config and runtime installer. Root owns release automation.

## Local Contracts

- `copy_text` writes message text to the GTK system clipboard. `paste` handles local paths, images and text.
- `preview://localhost/` serves percent-encoded local image paths on the blocking pool. Limit to regular files up to 64 MiB with image signatures or SVG roots. Never serve arbitrary files. `open_link` accepts only HTTP(S) URLs and launches the system browser.
- `login` runs one app-only `app-login` process, streaming device prompts over a channel. `cancel_login` signals stdin; `open_login` opens only the fixed OpenAI device URL.

- Private app data: `agent/` is A0LITE_HOME, `screenshots/` holds pasted PNGs, `runtime` links to the verified installation. Strip inherited session and Python environment overrides. Never reuse system Python.
- Only first launch and explicit Reinstall provision a new environment. Test before switching the symlink. Refresh changed bundled plugin files in place.
- `runtime_update` checks uv's dry-run plan, rechecks the approved version, upgrades only A0 Lite and required dependencies in the existing env and rolls back on failed verification. Keep uv and Python. `update` handles signed desktop releases and restart; unsigned builds skip only this component.
- Reset backs up settings and trust, not chats. Never modify shell startup files.
- `turn` uses `--isolated [resume ID] pipe` in the selected CWD. Run blocking Pipe I/O on the blocking pool so concurrent chats do not starve other commands. Each turn has its own Tauri JSON event channel. `stop` addresses only the requested session. Use CLI `app-state` on stdin for settings; never pass keys in argv.
- Only signed releases have an updater key. Embed UI assets in the binary. Keep installer checksum and architecture in sync with the pinned uv archive.

## Work Guidance

Keep `icons/icon.png` sourced from the official `agent-zero.ai/web/res/favicon_round.png`.

Use native Tauri capabilities only for the main webview. No new shell or filesystem permission layer for agent tasks.

## Verification

Root checks plus `cargo fmt --check` from this folder. Test release signing and in-place updates with two published versions before distribution.

## Child DOX Index

None.
