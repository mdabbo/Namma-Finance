# Test summary — 0.9.0 Beta

> **A local run is not release evidence.** The authoritative record is the
> `Quality gates` GitHub Actions run on the released commit.

## CI evidence

Pending. Fill in after the release pull request is merged.

## Local gate (supporting only)

Run on 2026-11-30 on `9b717bc` (main after PR #44) plus the release changes,
before they were committed.

| Gate | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | pass |
| `pnpm version:check` | 0.9.0 (Beta), schema 32 verified |
| `pnpm lint` | 0 errors, 2 `react-hooks/exhaustive-deps` warnings |
| `pnpm typecheck` | pass |
| `pnpm test` | scripts 11, core 264, desktop 789 passed |
| `pnpm test:coverage` | core statements 97.13%, branches 90.54%, functions 96.34% |
| `cargo fmt --check` | pass |
| `cargo clippy --all-targets -D warnings` | pass |
| `cargo test` | 72 passed |
| Playwright | 160 passed, 2 skipped |

## Not run

- The packaged desktop build was not built or run locally.
- Nothing was run on a phone.
- Two-PC sync acceptance and a clean-machine install remain open.
