## Purpose

App-only bundled `a0lite/app` plugin. One concise native-app context section plus CLI-backed settings inspection and editing.

## Ownership

`plugin.json` and `app.py` (installed as `extensions/app.py`). No changes in A0 Lite itself.

## Local Contracts

- Require A0 Lite 0.19.0 or newer for chat selection and Pipe reloads. Pipe owns reloads, command dispatch and turn completion. Never rewrite restart arguments or replace its streams. Reissue steering on the resumed turn.
- During Pipe, issue a per-turn `steering` token. Route `app-state` action `steer` through the live CLI session; add or withdraw waiting messages by ID, emit `joined` on actual echo and leave follow-up turns to the UI. Match steered branch points using the CLI steering prompt.
- Forward `phase` changes from agent state, tool-call generation and retry hooks during Pipe only. Send labels, not reasoning or partial arguments. Keep Compacting visible during the internal summary call.
- During Pipe, follow each plain `tool` with `toolStart` (unique step ID, name, task-local arguments). Match `toolEnd` by ID, including status, elapsed seconds and result before model shortening. Never log transcripts.
- `app-login` adapts Codex's device dialog to JSON label/error lines and stdin cancellation. Keep token writes in the private global root even for isolated turns. `app-state` exposes only sign-in status and model IDs for Codex. Hide both native commands, nested transports and terminal-only chat controls from the slash picker.

- `app-state` reads one JSON object on stdin, returns JSON. Use A0 Lite discovery for trusted context, skills, providers, plugins and commands. Each command exposes `names` (canonical name then aliases), `description` and `options` for local completion. Never return credential values.
- `project-preview` returns canonical CWD, all CLI project folders nearest first with decisions and name-only inventories and a snapshot. Never load untrusted code, settings or file contents. `trust` validates the snapshot and boolean choices against current discovery before recording changed decisions via the CLI.
- `app-state` action `branch-chat` creates a fresh session through a specified role, text and occurrence across saved message generations. Preserve prior tool results; copy only the effective provider, model and context limits from settings, never later messages, pending tool calls or credentials.
- `app-state` action `delete-chats` removes only validated, inactive session folders under the private chats root. Check the entire list under the CLI lock before removal; tolerate missing chats for retries.
- `app-state` returns read-only `skills`, `plugins` and `extensions` maps keyed by canonical name with descriptions and optional titles. Match `read` by Unicode-normalized path and open only the CLI-discovered active instruction file. Restrict `write` to personal `AGENTS.md` via `paths.personal`; reject skill writes.
- Pin the effective provider/model and `context.compact` and `context.limit` at isolated session start. Use CLI defaults and token parsing; enforce `0 < compact < limit`. Limits follow model scope and respect `/context`. Inspect validated session overrides, including an empty model after `/provider`. `pin-chats` preserves legacy choices before default changes. Composer saves also set the project default, let model-less chats inherit it and initialize global defaults only if unset. Explicit settings and slash changes stay in their own scopes.
- For providers asking for `url`, return the scoped override and inherited default separately. Clear only the scoped URL on explicit blank; omit credentials.
- Save API keys using `config.set_env`, referencing the variable from settings. Changes load on next CLI invocation.

## Work Guidance

Standard library and existing CLI APIs only. Keep the agent prompt terse.

## Verification

Run root smoke test after installing the current plugin in the managed runtime.

## Child DOX Index

None.
