## Purpose

Minimal desktop chat, projects and configuration. Dark by default, one-click light mode.

## Ownership

`index.html`, `brand.svg`, `style.css`, `app.js`, `markdown.js` and vendored Marked (`marked.esm.js`, `marked.LICENSE.md`); native bridge via `window.__TAURI__`.

## Local Contracts

- Each project heading is one full-width button with a single hover highlight, including its folder, name and right-aligned compose icon. Clicking anywhere on it opens a blank chat; Ctrl+N targets the current project. Add a chat to the list only on its first request.
- Keep + New project last in the scrollable tree, outside drag targets. Everywhere in the sidebar, right-click offers New project, Settings, Archived chats, Cleanup and theme after any item-specific actions.
- Allow navigation and concurrent work across chats. Bind events, timers and Stop to the originating chat and launch CWD; retain drafts in memory for existing chats. Never archive, move or delete a running chat, delete its project, or change the runtime during work.
- Keep typing and branching from saved messages available during work. Enter steers the current turn; Tab queues separate FIFO turns. Keep Sending and Queued lists per chat in memory, with one edit/send pair immediately after each label matching F2–F5. Keep each preview on one line with an ellipsis on overflow. Record steering only on CLI join. Preserve drafts and attachments; hold unsent items on Stop or error.
- Align status on the right, separate from the selection rail. Use three small animated bars for running, a single blue dot for unseen replies and a quiet coral exclamation for unseen errors. No badges or bold unread titles. Persist unread states until the latest message is visible in the focused chat, not transient running state.
- Drag project rows to reorder groups and chats to reorder or move across projects. Keep session IDs and active selection; subsequent turns use the destination folder. Use pointer events so native attachment drops remain independent.
- Store one named project color from 24 paired variants. Apply the theme variant to folder icons and the active chat rail. Use instant hovers, no browser context menus, and hide sidebar scrollbars under menus.
- Right-click targets the clicked project or chat without switching chats. Offer Open, Rename, Archive and Delete for chats. Archive moves the intact chat into its project’s archived list. The icon-only footer opens Settings, Archived chats (restore or delete by project), Cleanup and theme switching. General, Model and Context share one dialog; chat shortcuts open its tabs. Protect Home. Confirm permanent deletion. Delete private CLI sessions and tool transcripts before dropping chat records. Project deletion includes archived chats but never project files or settings.
- Cleanup opens from the sidebar context menu and footer. Its Chats tab uses whole days since last interaction across all projects. Archive only active matches; confirm deletion of both active and archived matches. Skip running and undated chats. Track `lastInteraction` on turns and new branches; use the last history page for older chats.
- Settings owns global Model, Context and Runtime. After startup or runtime setup, open global Model settings if the active chat has no effective provider or model. The composer shows the effective provider and model, including slash overrides. Composer selection updates the chat and project, and initializes an unset global default. Explicit settings edit only their own defaults. Include Compact at and Total limit token counts in all model dialogs, reflecting chat-local `/context` overrides. For Codex show ChatGPT device login, not a key field. Cancel pending authorization on close.
- Match dropdowns to regular 43px fields, including macOS WebKit. Show a compact centered setup dialog and inline update progress with numbered stages, a segmented bar and a brief description. Use native progress events, not timers.
- Display `desktop_version` and report `content_ready` after boot succeeds or fails. Silently check both components after startup and hourly by default. Persist the Runtime opt-out in localStorage. Label the switch “Automatic check”. Only show a blue button with a simple up arrow inside a circle in the footer for available updates; open Runtime with the known versions. Never auto-install. One update control checks both components and applies available updates, runtime before desktop restart. Keep Reinstall and Reset separate under Recovery. Avoid explanatory filler and redundant labels; retain consequential confirmations.
- Keep only workspace metadata and theme in localStorage. Migrate legacy histories to IndexedDB before dropping inline data. Page display history in 32-message chunks, mount at most 64 messages, preserve scroll anchors and stream into the live tail. Copy-all, gallery and branching must include offscreen history. Never store credentials here.
- Put `/ for commands` on the second line of the empty composer placeholder. Show live slash completions from the active command registry, including aliases and fixed first arguments. Tab/click completes; arrows select, Enter runs a selected command, Escape dismisses. Strip ANSI sequences from command, error and tool display including saved history.
- Limit page selection and Ctrl/Cmd+A to user and assistant message contents. Exclude timestamps, controls, tool activity and the composer. Preserve normal selection inside drafts, form fields and dialog transcripts.
- Below messages use small copy, conditional download and branch icons and locale-aware time (date for older days, full timestamp on hover). Store `at` as epoch milliseconds; omit missing legacy times. Copy source Markdown. Branch from user/assistant messages through the chosen message into a separate session, retaining the draft.
- Show one transient CLI phase line below the latest content with the same animated bars as the sidebar (no spinner), elapsed turn time and reduced-motion support. Text deltas mean Writing. Show Compacting during automatic and manual compaction. Never persist progress in chat history.
- Render assistant Markdown with the bundled Marked lexer (same v15.0.12 as Agent Zero). Build known DOM nodes only, never insert model HTML. Open HTTP(S) links externally. Keep tables and code horizontally scrollable.
- Attachments and reply assets reference originals. Recognize local Markdown links, path-only text blocks and absolute paths, images and clear download URLs, not ordinary links or code. Right-click for applicable open, reveal, save, copy and draft removal actions; support dragging out. Deduplicate saves within the draft or one message only. Locate missing sources without rewriting sent text or branch prompts.
- Use one gallery for Markdown, standalone paths and draft or sent attachments. Show each resolved source once in first-seen order, keeping the clicked occurrence for file actions. Match Tuxee image, audio, video and PDF types. Use the same context menu inside and outside the viewer, scoped to the current file and original message or draft. Preserve zoom, fit, pan, source paths and original CWD. Stop playback and release media on navigation and close. Never persist preview bytes.
- Show only the command or action count in activity headings, without failure counts. Create rows only while open, in batches of 100, with syntax-colored one-line commands, status and duration. Keep legacy strings readable. Open full input/output on click; store transcripts separately in IndexedDB by step ID and remove them when no chat or archived branch still references them. Preserve path attachments; only clipboard images need a copy.
- When saving a new or changed project directory, prompt separately for each undecided folder with detected project content. Show the inventory and code warning, offer trust or continue without trust. Preserve the open Folder trust list, scroll position and unsaved instructions when changing trust in Context.
- Context edits only personal global or project AGENTS.md. Keep Skills, Plugins and Extensions read-only and collapsed by default, with counts and expandable names or titles and descriptions. No skill creation or editing. Show active imports and request explicit trust before enabling project code.

## Work Guidance

Use only the horizontal Agent Zero Lite wordmark in the sidebar, without the separate symbol. Use `ui/brand.svg` (rearranged official paths from `a0lite/.github/assets/banner.svg`), a deep navy sidebar, neutral slate surfaces, high-contrast text and restrained Lite blue accents. Use subtle hover states, a thin active chat rail and underlined tabs instead of large filled highlights. Keep sidebar gutters narrow and new chats free of example prompts. Avoid blue-on-blue, black and green themes; reserve mint for syntax and successful steps.

Keep it static. No frontend dependency or build required.

## Verification

Run root checks plus `node --check ui/markdown.js`. Inspect both themes in WebKit. Check tables, nested lists, literal HTML, pasted files, broken images, file menus, single and batch saves, inbound/outbound drag, mixed-media navigation, viewer menus, playback, PDF pages and zoom after restart.

## Child DOX Index

None.
