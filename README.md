# A0 Lite Desktop · Linux preview

Tauri 2, Linux x86_64. The app runs real A0 Lite commands with your normal shell permissions. A project folder is the starting directory, **not a sandbox**. Enable trusted project imports individually under Context.

## Run from source

Install Rust stable and the [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/), including GTK 3 and WebKitGTK 4.1. With curl, tar, gzip, sha256sum, Bash and network access:

```sh
cargo run --locked --manifest-path src-tauri/Cargo.toml
```

First launch downloads checksum-pinned uv, its own managed Python 3.13 and the latest compatible A0 Lite from PyPI. No system Python, Node or terminal A0 Lite installation is required. Choose defaults in Settings → Model. For OpenAI Codex, select **Sign in with ChatGPT**, open OpenAI in the browser, enter the device code and approve. Return to the app to choose a model and save. No API key is needed. This login is shared across desktop projects, separate from terminal A0 Lite.

Right-click a project to edit it, open Context or delete it. General, Model and Context share one project dialog. The chat header opens Context directly. Deleting a project permanently deletes its active and archived chats, not project files or settings. Global instructions are under Settings → Context. In either Context tab, edit personal `AGENTS.md` or expand Skills, Plugins and Extensions to view their names and descriptions. These lists are read-only.

Choose **+ New project** at the bottom of the project list to add a folder. Right-click anywhere in the sidebar for project creation, settings, archive and theme. Click anywhere on the project heading for a blank chat, or press Ctrl+N in the active project. Chats appear on the first request. Right-click a chat to open, rename, archive or permanently delete it. The archive icon beside Settings opens archived chats by project for restoration or deletion. Deleting a chat removes its private CLI session, display history and tool transcripts. Drag projects or chats to reorder them. Drag a chat to another project to continue it in that folder. Pick a project color under General. Type `/` for live command suggestions. Filter by name or alias, navigate with ↑/↓, click or Tab to complete, Enter to run a command, Esc to dismiss. A space shows available first arguments. Paste files/images, drop files or use the paperclip. Files are passed as local paths, not automatically submitted as vision inputs.

Replies support GitHub-flavored Markdown, including tables and inline images. Local image paths resolve from the turn’s working directory; remote images load from their URLs without a referrer. Click an image in a draft or chat to view it. Use ←/→ to browse, scroll or +/− to zoom, drag to pan, 0 to fit and Esc to close. Local previews require the original file (up to 64 MiB).

Below messages, **Copy message** copies the original text. **Branch in new chat** creates an independent conversation through the selected user or assistant message, keeping the draft. Times follow the system locale; hover for the full date and time.

Each turn resumes a saved CLI chat via Pipe. Chats can run concurrently, one turn per chat. Switch freely; Stop affects only the selected chat. Three animated bars mark a running chat, a blue dot marks an unread reply, and a red exclamation marks an unseen error. The unread marker clears when you view the latest message. Terminal processes do not persist across turns. Use the GUI for settings and switching chats. Commands requiring terminal dialogs or a process restart are not fully supported. Global and project settings are defaults; per-chat slash overrides can take precedence.

## Storage and recovery

```sh
base="${XDG_DATA_HOME:-$HOME/.local/share}/ai.agent-zero.a0lite"
"$base/runtime/env/bin/python" smoke.py "$base/runtime/env/bin/a0lite"
```

The smoke test uses temporary homes and no model. WebKit stores the project list and presentation history locally. Expand activity and click a command to inspect its input and result. These transcripts may contain sensitive output; WebKit stores them in IndexedDB until the last chat or branch referencing them is deleted. Older chats show summaries only. `agent/` holds CLI chats and private config; `screenshots/` holds clipboard images. Treat all of it as private. Normal inherited shell variables and shared `~/.agents/skills` still apply.

Under Settings → Runtime:

- **Check for updates** checks the desktop release and A0 Lite package together. Apply available updates with the same button. A0 Lite upgrades in place using the existing uv, Python and environment. The desktop restarts only for a desktop update. Local builds can still update A0 Lite.
- **Reinstall runtime** downloads a fresh uv, Python and A0 Lite environment. Use it for repairs.
- **Reset configuration** moves personal config and folder trust into a dated backup under `agent/`. Chats, project files and screenshots stay on disk.

## Distribution

The release workflow targets `agent0ai/a0lite-app`. Use [Tauri signing](https://v2.tauri.app/plugin/updater/) to generate a persistent keypair off-repo. Set GitHub variable `A0_UPDATER_PUBLIC_KEY` to the public key contents and secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Bump Cargo package version and lockfile, then tag `vX.Y.Z`. Review the draft AppImage, signature and `latest.json` before publishing. Keep the signing key backed up.

Settings → Runtime checks the GitHub latest release manifest; signed builds verify and replace the writable AppImage in place, then restart. Unsigned local builds cannot self-update. Keep the UI embedded instead of downloading executable JavaScript into a privileged WebView. Future macOS builds should sign and notarize the whole bundle in addition to updater signatures.
