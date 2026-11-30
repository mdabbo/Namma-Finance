# DABWORKS Finance 0.9.0 Beta release checklist

Release evidence index for v0.9.0 Beta. Local output is local evidence only; CI
evidence must come from the `Quality gates` run for the exact released commit.

## Release identity

- [x] Application version **0.9.0**, channel **Beta**, schema **32**.
- [x] Versions agree across the packages, Tauri, Cargo, generated constants and
      `release/release.json` (`pnpm version:check`).
- [x] Includes the backup and restore fix, PR
      [#44](https://github.com/mdabbo/Namma-Finance/pull/44), merged as `9b717bc`.

## Local gate

See `TEST-SUMMARY.md`.

## GitHub Actions evidence

| Item | Evidence |
| --- | --- |
| Release pull request | pending |
| Released commit | pending |
| Workflow run URL | pending |
| TypeScript and unit tests | pending |
| Rust quality | pending |
| Playwright E2E | pending |
| Desktop production build | pending |

## Before installing on real data (owner)

- [ ] App closed and `%APPDATA%com.mepfinance.app` copied.
- [ ] Cloud scripts checked and applied (`MIGRATION-NOTES.md`).

## Packaged-application checks (owner)

- [ ] The installed app opens the existing database and reports 0.9.0, schema 32.
- [ ] A backup to a new file succeeds.
- [ ] That backup restores.
- [ ] Sync completes.
- [ ] A phone claim with a photo arrives, and is accepted on the desktop.
- [ ] A second claim is rejected with a reason.

## Artifacts

- [ ] CI `release-evidence.txt` names the released commit.
- [ ] Installer SHA-256 recorded.
- [ ] Installer signature verified. Until signed, the release stays **Beta**.
- [ ] Phone APK built from the released commit.

## Recommendation

**NOT READY** until the release pull request is green and merged, and the backup
and restore checks above pass.
