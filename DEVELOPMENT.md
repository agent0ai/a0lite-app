# Developing A0 Lite Desktop

Install Rust stable and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), including Xcode Command Line Tools on macOS or GTK 3 and WebKitGTK 4.1 on Linux. With curl, tar, gzip, sha256sum or shasum and network access:

```sh
cargo run --locked --manifest-path src-tauri/Cargo.toml
```

First launch downloads checksum-pinned uv, its own managed Python 3.13 and the latest compatible A0 Lite from PyPI. No system Python, Node or terminal A0 Lite installation is required. Choose defaults in Settings → Model. For OpenAI Codex, select **Sign in with ChatGPT**, open OpenAI in the browser, enter the device code and approve. Return to the app to choose a model and save. No API key is needed. This login is shared across desktop projects, separate from terminal A0 Lite.

When adding or changing a working folder, review undecided sources together with the other detected folders. Check only folders you trust, including future additions there. A newly relevant parent needs its own decision. Use **Untrusted** beside **Context** or review folder trust in Context. Changes apply to the next turn. Trust controls project-provided context and code, not the agent’s file permissions.

Right-click a project name in the sidebar or chat header to start a chat, open its folder, edit it, open Context or delete it. Only the sidebar menu includes global actions. General, Model and Context share one project dialog. The chat header opens Context directly. Deleting a project permanently deletes its active and archived chats, not project files or settings. Global instructions are under Settings → Context. In either Context tab, edit personal `AGENTS.md` or expand Skills, Plugins and Extensions to view their names and descriptions. These lists are read-only.

Choose **+ New project** at the bottom of the project list to add a folder. Right-click anywhere in the sidebar for project creation, settings, archive and theme. Click anywhere on the project heading for a blank chat, or press Ctrl+N in the active project. Chats appear on the first request. Right-click a chat to open, rename, archive or permanently delete it. The archive icon beside Settings opens archived chats by project for restoration or deletion. Cleanup in the sidebar menu or footer archives or deletes chats older than the chosen number of days across all projects. Delete includes archived chats. Running chats and chats without a known date are skipped. Deleting a chat removes its private CLI session, display history and tool transcripts. Drag projects or chats to reorder them. Drag a chat to another project to continue it in that folder. Pick a project color under General. Type `/` for live command suggestions. Filter by name or alias, navigate with ↑/↓, click or Tab to complete, Enter to run a command, Esc to dismiss. A space shows available first arguments. Paste files/images, drop files or use the paperclip. Files are passed as local paths, not automatically submitted as vision inputs.

Replies support GitHub-flavored Markdown, including tables and inline images. Local image paths resolve from the turn’s working directory; remote images load from their URLs without a referrer. Click an image in a draft or chat to view it. Use ←/→ to browse, scroll or +/− to zoom, drag to pan, 0 to fit and Esc to close. Local previews require the original file (up to 64 MiB).

Click image, audio, video and PDF attachments to browse them together. Right-click inside the viewer for the same file actions as in chat. Arrow keys move between files; Page Up/Down change PDF pages. Image and PDF previews support zoom and pan. Playback depends on WebKit and installed codecs (GStreamer on Linux). Linux PDF previews use `pdfinfo` and `pdftoppm` when present. Use Open for unsupported formats or oversized local previews (64 MiB for images, 256 MiB for audio/video).

Attachments and reply files point to originals, not snapshots. Right-click to open, show in folder, copy a path or URL, or save a copy. Drag out to copy. The message download icon saves one file by name or all distinct files to a chosen folder. Existing names are never overwritten. Folder copies reject links and special files; remote downloads are limited to 1 GiB each. Locating a moved file in a sent message or reply applies to that chat until restart and leaves the original prompt intact.

Below messages, **Copy message** copies the original text. **Branch in new chat** creates an independent conversation through the selected user or assistant message, keeping the draft. Times follow the system locale; hover for the full date and time.

While a chat runs, keep typing or branch from a saved message. **Enter** sends after the next tool or model response; **Tab** queues a separate turn. Each group has one arrow and pencil for sending or editing the entire list. **F2/F3** interrupt and send or edit all waiting messages; **F4/F5** move all queued messages to waiting or edit them. Stop and errors hold unsent messages in memory until you resume. Run slash commands between turns. `/continue` streams the CLI continuation like a normal response. The model button opens settings; bare `/model` and `/provider` show the CLI values.

Desktop requires A0 Lite 0.19.0 or newer. Plugin refresh upgrades older private runtimes in place, rolling back on failure. Each turn uses `--isolated [--chat=ID] pipe`. Chats can run concurrently, one turn per chat. Switch freely; Stop affects only the selected chat. Three animated bars mark a running chat, a blue dot marks an unread reply, and a red exclamation marks an unseen error. The unread marker clears when you view the latest message. Terminal processes do not persist across turns. Use the GUI for settings and switching chats. Commands requiring terminal dialogs or a process restart are not fully supported. The composer shows the current provider and model. Choosing a model there sets this chat and the project default, and initializes the global default if unset. New chats remember their starting model; chats without a model inherit the project choice. Global and project settings change only their respective defaults. Slash overrides stay in the chat. **Compact at** and **Total limit** follow the same model settings scopes. Enter token counts such as `150000` or `150k`, with compaction below the total. `/context` shows or changes the chat limits. The status reads **Compacting** during automatic compaction and `/compact`.

## Storage and recovery

```sh
base="${XDG_DATA_HOME:-$HOME/.local/share}/ai.agent-zero.a0lite"
# macOS: base="$HOME/Library/Application Support/ai.agent-zero.a0lite"
"$base/runtime/env/bin/python" smoke.py "$base/runtime/env/bin/a0lite"
```

The smoke test uses temporary homes and no model. Verify with a CLI that supports Pipe reload and `turn` acknowledgements before distributing the desktop build. WebKit keeps the project list in localStorage and migrates display history to paged IndexedDB records. Scrolling loads a bounded window; collapsed groups have no command rows. Expand activity and click a command to inspect its input and result. These transcripts may contain sensitive output; WebKit stores them in IndexedDB until the last chat or branch referencing them is deleted. Older chats show summaries only. `agent/` holds CLI chats and private config; `screenshots/` holds clipboard images. Treat all of it as private. Normal inherited shell variables and shared `~/.agents/skills` still apply.

Under Settings → Runtime:

- Desktop checks for updates at startup and every hour. The blue update button in the sidebar footer opens Runtime when an update is available. Turn off **Automatic check** to use manual checks only. Updates require confirmation.
- **Check for updates** checks the desktop release and A0 Lite package together. Apply available updates with the same button. A0 Lite upgrades in place using the existing uv, Python and environment. The desktop restarts only for a desktop update. Local builds can still update A0 Lite.
- **Reinstall runtime** downloads a fresh uv, Python and A0 Lite environment. Use it for repairs.
- **Reset configuration** moves personal config and folder trust into a dated backup under `agent/`. Chats, project files and screenshots stay on disk.

## Releases

Push a `vShell.Features.Patch` tag. `v1.0.0` builds four native installers and stays a draft for review. Publish it manually after testing. Later tags publish automatically when signing is available:

- `v1.1.0` or `v1.1.1`: change UI/plugin files, not Cargo. The workflow reuses the latest release's installers and signed updater payloads byte for byte.
- `v2.0.0`: change the shell, bump `src-tauri/Cargo.toml` and refresh `Cargo.lock`. Native changes without a new shell generation fail validation.

Set `TAURI_SIGNING_PRIVATE_KEY` to the unencrypted Tauri key matching `src-tauri/updater.pub` and keep a secure backup. For macOS, provide `MACOS_CERT_P12` (base64), `MACOS_CERT_PASSPHRASE`, `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`. If the updater secret is absent, native builds stop before publication. Download the four native artifacts from that tag’s run into `dist/`, sign each AppImage and `.app.tar.gz` with `tauri signer sign` (without a version), run `python3 .github/release.py vX.0.0` for that tag and upload `dist/*` to a draft. Verify all 12 assets before publishing.

Release builds check `latest.json` on first launch of each shell generation and on request. The app verifies the SHA-256 of `content.json` from the same GitHub release, then tries its UI and plugin together outside the signed bundle. A successful boot promotes the trial in `shell-N/`; otherwise the next start loads the previous package or embedded defaults. A new generation requires a Tauri-signed native update. Local builds omit the updater key.
