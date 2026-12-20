## Purpose

App-only bundled `a0lite/app` plugin. One concise native-app context section plus CLI-backed settings inspection and editing.

## Ownership

`plugin.json` and `app.py` (installed as `extensions/app.py`). No changes in A0 Lite itself.

## Local Contracts

- Forward `phase` changes from agent state, tool-call generation and retry hooks during Pipe only. Send labels, not reasoning or partial arguments.
- During Pipe, follow each plain `tool` with `toolStart` (unique step ID, name, task-local arguments). Match `toolEnd` by ID, including status, elapsed seconds and result before model shortening. Never log transcripts.
- `app-login` adapts Codex's device dialog to JSON label/error lines and stdin cancellation. Keep token writes in the private global root even for isolated turns. `app-state` exposes only sign-in status and model IDs for Codex. Hide both native commands from the slash picker.

- `app-state` reads one JSON object on stdin, returns JSON. Use A0 Lite discovery for trusted context, skills, providers, plugins and commands. Each command exposes `names` (canonical name then aliases), `description` and `options` for local completion. Never return credential values.
- `app-state` action `branch-chat` creates a fresh session through a specified role, text and occurrence across saved message generations. Preserve prior tool results; never copy later messages, pending tool calls or private session settings.
- `app-state` action `delete-chats` removes only validated, inactive session folders under the private chats root. Check the entire list under the CLI lock before removal; tolerate missing chats for retries.
- `app-state` returns read-only `skills`, `plugins` and `extensions` maps keyed by canonical name with descriptions and optional titles. Restrict `read` to active instructions and `write` to personal `AGENTS.md` via `paths.personal`; reject skill writes.
- Save API keys using `config.set_env`, referencing the variable from settings. Changes load on next CLI invocation.

## Work Guidance

Standard library and existing CLI APIs only. Keep the agent prompt terse.

## Verification

Run root smoke test after installing the current plugin in the managed runtime.

## Child DOX Index

None.
