## Purpose

Publish A0 Lite Desktop from version tags to GitHub Releases only.

## Ownership

`workflows/release.yml` builds, signs and publishes. `release.py` validates tags and assembles content and the updater manifest. `desktop.png` shows a running chat and multiple color-coded projects in the native app with synthetic data. `FUNDING.yml` links GitHub Sponsors to agent0ai.

## Local Contracts

- Follow DEVELOPMENT.md for Shell.Features.Patch, first draft review and signing inputs. Never publish without all four platform signatures and signed, notarized Mac apps.
- Preserve versionless asset names and README order. Reuse unchanged shells, including their detached signatures, for content releases. Do not bind a reused signature to one content version.

## Work Guidance

Keep `content.json` compatible with `src-tauri/src/content.rs`. Keep private keys out of Git and logs.

## Verification

Run actionlint, check `release.py plan` for builds, reuse and rejected shell changes, and validate the 12 release assets against README and `latest.json`.

## Child DOX Index

None.
