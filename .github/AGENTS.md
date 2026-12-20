## Purpose

Publish A0 Lite Desktop from version tags to GitHub Releases only and manage incoming issues and pull requests.

## Ownership

`workflows/auto-close.yml` mirrors A0 Lite: comment, label and close all new issues and PRs. Remove `auto-closed` on reopening. Never check out PR code in this workflow.

`workflows/release.yml` builds, signs and publishes. `release.py` validates tags and assembles content and the updater manifest. `desktop.png` shows a running chat and multiple color-coded projects in the native app with synthetic data. `FUNDING.yml` links GitHub Sponsors to agent0ai.

## Local Contracts

- Follow DEVELOPMENT.md for Shell.Features.Patch, first draft review and signing inputs. Without the updater secret, leave native artifacts for offline signing. Never publish without all four platform signatures and signed, notarized Mac apps.
- Bundle matching GStreamer plugins with AppImages. Manual `linux_tag` dispatch builds just the Linux artifacts from a native tag with the current packaging workflow; it never publishes.
- Preserve versionless asset names and README order. Reuse unchanged shells, including their detached signatures, for content releases. Do not bind a reused signature to one content version.

## Work Guidance

Keep `content.json` compatible with `src-tauri/src/content.rs`. Keep private keys out of Git and logs.

## Verification

Run actionlint, check `release.py plan` for builds, reuse and rejected shell changes, and validate the 12 release assets against README and `latest.json`.

## Child DOX Index

None.
