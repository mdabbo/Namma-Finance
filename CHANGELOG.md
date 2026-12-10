# Changelog

All notable changes to DABWORKS Finance (named NAMAA Finance before November
2026; entries from before then use the old name) are documented here. Versions
follow Semantic Versioning.

## [Unreleased]

**Before the first sync from this build, apply
`docs/supabase-0026-quotations.sql`** to the cloud project (see
`docs/PHASE3-SETUP.md`). Without it sync stops with an error.

### Added

- Quotations, the data side (the screens follow). A quotation is numbered
  QUO-2026-0001 and holds revisions R00, R01 ..., each with one total, VAT,
  currency, validity date and a scope summary. A revision that was sent cannot
  be changed, and a new one needs a reason. Lost and cancelled need a reason.
  Marking a quotation as won creates the project (or uses an existing one of the
  same client) and the contract from the last sent revision, in one step.
  Quotations sync between computers like contracts. Database schema 33.
- Quotations screens, under Finance → Quotations: the list with its status
  (draft, sent, expired, won, lost, cancelled), filters, CSV export and cards for
  the open pipeline, this year's win rate, offers expiring in 14 days and
  drafts; and a page per quotation with its current offer, every revision with
  the reason for each change, and the actions its state allows: edit, mark as
  sent, start the next revision, close as lost or cancelled with a reason, or
  archive. English and Arabic.
- Winning a quotation: "Mark as won" on a sent (or expired) quotation creates
  the contract with the offer's value and VAT, in a new project or in an
  existing project of the same client and currency, and closes the quotation
  as won. Each client's page lists its quotations, and the dashboard shows the
  open pipeline, this year's win rate and offers about to expire — also for an
  office that has not issued its first certificate yet.
- Quotation figures are now valued in the reporting currency, like every other
  consolidated figure: a SAR offer on a SAR dashboard shows its face value.

### Changed

- Settings → Data tools always shows the demo block, so the demo can be found:
  **Load demo workspace** when there is none, **Remove demo data** when there
  is one. Loading now asks first, because the sample projects, certificates
  and payment count in the dashboard and reports until removed.

## [0.9.0] - 2026-11-30

**Before the first sync from this build, check that the cloud project has
`docs/supabase-0022-assignment-lifecycle.sql`,
`docs/supabase-0023-assignment-contract-fees.sql` and
`docs/supabase-0025-expense-claims.sql`** (0025 needs 0013 and 0021 first).
Apply any that are missing in the order of `docs/PHASE3-SETUP.md`. Without
them sync stops with an error.

### Added

- Optional fee per contract on a team assignment. When a project has several
  contracts, a fee can be fixed for each one; that contract's payment stages then
  split exactly that fee (round fees give round stages) instead of every stage
  getting a share of one agreed fee by value. Contracts left empty share the
  rest proportionally, and assignments without per-contract fees are unchanged.
  Fees are keyed by contract number so they sync between devices.
- Expense claims. The phone files a claim, with an optional receipt photo, and
  the office decides it on the desktop (Finance → Expense claims). Accepting
  creates a numbered expense from the claim's own date, amount, description and
  supplier (the office picks the category and project); rejecting records a
  reason. A decided claim cannot be changed. Receipt photos are shown only if
  they match the fingerprint they were filed with.
- Android app, installed from an APK instead of running in Expo Go, redesigned
  with the DABWORKS look: project search and filters, a project page with
  certificates and team, and totals in EGP, SAR or USD.
- Time entries from the phone, dated today or up to 14 days back. Entries wait
  on the phone while offline and arrive once.
- Team payments from the phone: earned payments only, capped at what is due and
  dated within the last 14 days. The desktop checks each one again and adds the
  linked expense. **Sync from one PC only**: a second syncing PC would add its
  own linked expense.
- App lock on the phone, using the phone's fingerprint, face, PIN or pattern.
- The desktop shares its exchange rates with the phone (needs
  `docs/supabase-0024-fx-rates.sql`; optional).
- Cloud rules that let an engineer login record its own time entries
  (`docs/supabase-0021-time-entry-capture.sql`).

### Changed

- Schema advances to **31** (migration 0009,
  `project_assignments.contract_fees`) and **32** (migration 0010,
  `expense_claims`). Both are forward-only.
- The desktop loads each screen when it is first opened, so the app starts with
  less than half as much code to read.
- The People, Audit, Settings, Clients and Time screens use the theme colours,
  with more readable secondary text in light and dark themes.
- The Rust toolchain is pinned, so a build can be reproduced.

### Fixed

- Backups and restores work again. From 0.8.0 the desktop refused every manual
  and automatic backup, and every restore, with
  `BACKUP_PREDATES_DATABASE_REBASE`, because the backup check did not accept
  migrations added after 0.7.1.
- Sync no longer reports a conflict when the cloud and the desktop write the
  same moment differently, for example on contract revisions nobody had edited.
- Sync no longer stops at team assignments with "Could not find the
  'cancellation_reason' column"; the missing cloud script is now provided
  (`docs/supabase-0022-assignment-lifecycle.sql`).
- The phone's "team payment due" alerts no longer count voided payments as paid,
  and they respect cancelled and archived assignments.
- The phone app is laid out right to left in Arabic.

## [0.8.0] - 2026-11-15

### Added

- Stage progress history: every change to a project stage's completion is
  recorded in an append-only log, so progress over time can be shown later. No
  screen uses it yet; collection starts with this release.
- Error boundary and a rotating log file for the desktop app (B1).
- Protected financial sync pulls that fail domain validation are preserved as
  `REMOTE_DOMAIN_REJECTED` conflicts with local state, incoming state, rejection
  reason and timestamps for later review.
- Optional Supabase `sync_peers` metadata lets clients advertise app/schema and
  financial sync protocol compatibility before exchanging data.

### Changed

- Schema advances to **30**. Schema 29 (special person payments) and 30 (stage
  progress history) are forward-only. **Before the first sync from 0.8.0 the
  cloud project needs `docs/supabase-0020-stage-progress-log.sql`**; a 0.8.0
  build without it stops sync with an error about `stage_progress_log`.
- Schema advances to **28** with a forward-only migration that extends
  `sync_conflicts.conflict_kind` for domain-rejected remote mutations.

### Fixed

- Sync no longer aborts the whole run when an invalid remote financial mutation
  is rejected by Rust domain validation; valid rows continue syncing while the
  rejected row remains reviewable.
- Conflict resolution fails closed for rejected remote financial mutations:
  `KEEP_REMOTE` is refused because it would bypass the same validation that
  rejected the incoming row.
- Sync fails closed with `SYNC_PROTOCOL_UPGRADE_REQUIRED` when a known active
  peer advertises an unsupported financial sync protocol.
- Consolidated figures no longer drift for amounts already in the reporting
  currency. A SAR 325,000 contract on a SAR dashboard read SAR 317,031.19: it
  was converted to EGP at the rate stored on its project and back at the
  current rate. Each source amount is now valued once, per record — at face
  value when it is already in the reporting currency, through the EGP pivot
  otherwise — so totals no longer move with the central-bank rate and the
  displayed parts sum exactly to the displayed total. EGP reports are unchanged.
  This restores behaviour first fixed in July 2026 and lost when the dashboard
  calculations were centralised; **consolidated totals for non-EGP reporting
  currencies will differ from those shown by earlier 0.7.x builds.**
- Printed payment certificates, team statements and reports name the office
  (the company name from Settings) as the issuing party. They previously
  printed the product name, including above the issuer's signature line.

## [0.7.0] - 2026-08-31

Interface redesign, development-database rebase, and post-redesign audit
remediation. The migration chain that builds the schema was replaced and then
carried forward to schema **27**, so **existing development databases must be
deleted and recreated** — see below.

### Added

- **Six-section navigation** — Overview, Projects, Finance, Team, Reports,
  Settings — with nested section navigation, breadcrumbs, active-route
  highlighting, a command palette (Ctrl+K), and correct Arabic RTL and English
  LTR layouts. Every previous route still resolves through redirects.
- **Design system**: typography, spacing, radius, shadow, and status scales
  behind consistent Button, IconButton, Input, Select, MoneyInput, DateInput,
  Modal, Drawer, Table, Badge, Alert, KPI card, EmptyState, and PageHeader
  components, in light and dark themes.
- **Redesigned dashboard**: four headline KPIs (contract value, total cash in,
  outstanding receivables, net cash position), an Attention Required section
  that links to the matching filtered page, cash-in/cash-out and project-health
  charts, recent activity, and top active projects.
- **Project workspace**: one page with six tabs — Summary, Contracts, Finance,
  Team, Time, Documents — replacing the previous tab sprawl. Engineers see only
  the operational tabs.
- **Finance workspace**: a Finance Overview plus Certificates, Payments,
  Expenses, Receivables, and Cash Flow. Receivables are a first-class page with
  overdue and project scoping and a record-payment action.
- **Data tables** gain spreadsheet-safe CSV export and saved views that restore
  search, sorting **and page filters**, enabled on Projects, Clients,
  Certificates, Payments, Expenses, Receivables, People and Time entries.
- **Guided onboarding**: six steps from company profile to first contract,
  skippable and resumable, with progress derived from real records rather than
  stored as a checklist.
- **Demo workspace**: optional, clearly marked sample data created through the
  real repositories — so numbering, audit evidence, and payment-driven
  certificate statuses are genuine — removable from Settings.
- **Playwright UI suite**: 148 tests across 1366×768, 1440×900, and 1920×1080
  covering the full client-to-payment cycle, expenses, team, time, navigation,
  language and theme switching, onboarding, saved views and CSV export,
  project-workspace routing, and eight visual regression states. The suite runs
  in GitHub Actions on every push and pull request. It drives the real UI
  against the real schema and migrations, but not the Rust transaction layer:
  no Tauri runtime exists in a browser, so multi-statement writes take a test
  double there. The shipped commands are covered by `cargo test`, and
  `test/atomic-dispatch.test.ts` pins that production dispatches to them.

### Changed

- The development migration chain `0001`–`0024` is consolidated into
  `0001_baseline.sql` and `0002_seed_reference_data.sql`. The baseline was
  generated by replaying the real chain and verified object-for-object against
  it, recreating schema **24**. Forward-only migrations then carry it to **27**:
  assignment lifecycle (25), cancellation evidence integrity (26), and truthful
  audit application version (27). The baseline files are never edited, so
  recorded migration checksums stay valid.
- The schema-27 migration stamps new audit rows `0.7.0` through `audit_context`,
  `finalize_audit_insert` and runtime release stamping. It does **not** rewrite
  historical audit rows: `audit_logs` is append-only by trigger, and a row
  stamped by a 0.6.x binary is factually correct for that row. Development
  databases that recorded migration 5 under its earlier checksum must be
  recreated — see `docs/MIGRATION-NOTES.md`.
- Backup validation now checks migration lineage, not just schema version.

#### Post-redesign audit remediation

- **Rust owns every transaction boundary.** The WebView can no longer open one.
  `tauri-plugin-sql` releases the pooled connection between statements, so a
  `BEGIN IMMEDIATE` issued from JavaScript did not open a transaction the caller
  owned — it stranded one on a shared connection, where the next statement from
  any source (a list refetch, the auto-sync tick, a Rust command's own
  transaction) joined it and committed or rolled back with it. Serializing the
  runtime pool to a single connection made that certain rather than merely
  likely. Number reservation, restore-audit finalisation, safety-backup
  registration and document creation are now Rust commands
  (`reserve_next_number_atomic`, `finalize_pending_restore_audit_atomic`,
  `finalize_pending_backup_metadata_atomic`, `create_document_atomic`), and
  `assertRestrictedSql` rejects transaction control outright, in the end-to-end
  bridge exactly as in production.
- **Sync conflict resolution moved to Rust with the rest.** It was the last
  holdout and the worst place for a stranded boundary: resolving a conflict
  renumbers records, deletes allocations, writes audit rows and rewinds pull
  cursors, so a partial application leaves the local database disagreeing with
  the cloud about which row won. `resolve_sync_conflict_atomic` applies the whole
  resolution under one transaction. Every dynamic table name is looked up in a
  fixed allowlist before a statement is built, and the renumbering path shares
  the same reservation used everywhere else rather than open-coding a second
  copy. The escape hatch the old path used is gone from every module, so
  `test/security.test.ts` now asserts that no source file can open a WebView
  transaction at all — the list it used to carry is empty.
- **One dispatch seam for multi-statement writes.** Every such write used to
  carry its own `if (Tauri) invoke(x_atomic) else <transaction>` branch, and
  nothing in the suite ever took the first branch — neither vitest nor the
  Playwright bridge defines a Tauri runtime, so the green suite was measuring
  the fallback while the shipped Rust path went unexercised and the two halves
  were free to drift. They now route through `lib/atomic.ts`, the second half is
  labelled a test double rather than a fallback, and `atomic-dispatch.test.ts`
  asserts that with a runtime present every caller reaches its Rust command with
  the arguments that command expects.
- **The project workspace no longer reports money it has not measured.** The
  list query and the financial read model resolve independently, so on every
  open of a project there was a window in which contract value, certified
  revenue, collections, outstanding, cost and profit all printed 0.00 — a
  definite financial claim standing in for "not known yet", on the screen a
  project manager looks at first. They now render the not-known placeholder, as
  do the certified and collection ratios and the client-detail KPIs; a measured
  zero still prints as zero. Tone and percentage hints follow the same rule,
  because a colour asserted over an absent figure is the same claim in another
  form.
- **Exported money is a number again.** Report exports wrote localized strings
  into every money cell, so a workbook would not sum, chart or sort them — and
  `sanitizeExportCell` additionally quoted anything beginning with `-`, forcing
  every loss, negative margin and credit note to text in precisely the rows a
  reader most wants to total. Report rows are now built numerically for
  workbooks and formatted only for printing, in the reporting currency named by
  the header and in each amount's own source currency. The formula-injection
  rule is one shared implementation between table exports and report exports
  rather than two that had already diverged, and it exempts plain numbers while
  still neutralizing `=`, `+`, `@` and a leading `-` followed by anything else.
- **A certificate with nothing left to collect now settles.** Settlement
  required a positive net payable, so any certificate whose payable was fully
  consumed by advance recovery, retention and withholding stayed APPROVED
  permanently — reported as an open claim for money nobody would ever pay, and
  re-examined by every reconciliation pass. On a contract billed fully in
  advance that is every certificate on the job. The rule now uses the certified
  base to separate the two things a zero payable can mean: a certificate that
  claims nothing is still left alone, while certified work that has been fully
  offset is closed. Drafts and submitted certificates are still never promoted.
  The shared fixture asserted by both engines carries the certified base and
  five new cases covering it.
- **Voiding a payment twice is refused.** The guard checked only `voided_at`, so
  a payment already retired from the ledger could be voided again, stamping a
  fresh void date and reason over a record that left the books earlier.
- **CI builds the desktop application, not just the web bundle.** The job named
  "Desktop production build" ran `vite build` only: it never invoked cargo, so
  it could stay green through a Rust compile error while the release evidence
  beside it recorded a commit SHA for an artifact that had never been built. It
  now runs `tauri build`, which compiles the Rust binary and produces the NSIS
  installer, and uploads the installers themselves rather than only the log
  saying a build happened.
- **Rust derives the figure it freezes at cancellation.** The frozen earned
  figure decides an assignment's committed cost and what is still owed, and
  migration 0004 makes it final once written — so a wrong figure is permanent.
  It used to arrive as a command argument that Rust could only bound-check to
  `0..=agreed fee`, which a wrong-but-plausible value passes.
  `cancel_assignment_atomic` now takes no financial input at all: it recomputes
  the released value from stored evidence inside the transaction that writes it,
  so the read that decides the figure and the write that freezes it cannot be
  separated by a concurrent payment or collection.
  That required porting `computeTeamPayout`'s schedule — largest-remainder
  allocation, milestone parsing, the uncertified remainder stage — and
  `fixtures/team-payout.json` is asserted by both engines so they cannot drift.
  One trap the port had to clear: Rust zeroed a draft certificate's certified
  base, but the payout weights a stage by every certificate's base, drafts
  included, so a contract holding a draft would have produced different stage
  weights in each engine. Cancellation also refuses archived projects instead
  of freezing a misleading zero, and Rust now applies the same milestone shape
  and safe-integer validation as the shared TypeScript schema.
- **The RTL gate is geometry, not pixels.** Whether the Arabic layout actually
  mirrors was left to a full-page screenshot whose tolerance had to be raised to
  8% to absorb font metrics differing between machines — a budget large enough
  to hide a mirrored-wrong panel. A new assertion checks portable geometry
  instead: the sidebar moves to the right half and still reaches the edge at the
  same width, and the main region fills exactly what it vacated. The screenshot
  stays as a colour and gross-layout supplement.
- **The two financial engines round negatives the same way.** Rust rounded the
  signed value with truncating integer division while TypeScript strips the sign
  first, so a −1400 VAT line came out −1399 in Rust — the two were not the same
  function. Nothing reaches it with a negative amount today (SQLite CHECKs keep a
  certificate's base at or above zero), which is why it went unnoticed; the
  shared fixture now carries ten rounding cases asserted by both engines.
- **Dashboard cash components always sum to the total.** The cash valuation was
  an optional argument, and without it certificate collections were valued at
  each certificate's FX snapshot while every other component used the project
  rate — so the four parts stopped adding up to the headline they are shown
  beside. The mobile workspace took that path in production. The valuation is
  now required and built by one shared `computeProjectCashValuation` in core:
  every receipt is valued once, and the unallocated remainder is derived from
  the receipt rather than converted separately, so rounding cannot split them.
- **Linting runs in CI.** `pnpm lint` gates the unit job. The ruleset is narrow
  on purpose — unused symbols, fallthrough, constant conditions, hook rules —
  because a wide one on audited financial code trains everyone to ignore
  warnings. It immediately found dead imports and, in this branch's own test
  suite, a regex whose escaping made a negative assertion vacuous.
- **An import derives the status of what it imported, and nothing else.** The
  wizard used to call a whole-database reconciliation after the import had
  already committed. That was wrong twice: unscoped, so importing clients swept
  every certificate in the file and attributed any correction to an import that
  did not cause it; and outside the boundary, so a crash between the two left
  imported rows carrying a status that had never been derived. Reconciliation
  now runs inside the import's own transaction, over the certificates it
  created. An import creates no allocations — imported cash stays explicitly
  unallocated until someone links it — so the only claim this can close is one
  whose payable is already fully consumed by advance recovery, retention and
  withholding, which would otherwise arrive as an open claim while every
  identical certificate elsewhere reads as settled.
- **One archived boundary, applied by every engine.** The read model dropped an
  archived project's certificates while the reconciliation and allocation engine
  still walked them, so the two computed over different rows for the same
  contract. Nothing compared them directly yet, which is why it went unnoticed.
  Rust and the reconciliation double now join through contracts and projects
  like the read model does. The mobile workspace was the visible half of this:
  its fetch filtered only the sync tombstone, so archived projects and contracts
  arrived as live rows and their certificates, payments and expenses were
  reported as current money — the same workspace showed different figures
  depending on which app you opened. Queries that legitimately ignore the
  boundary, such as the next-sequence lookup which must count archived rows to
  avoid reissuing a number, are deliberately left alone.
- **Rust owns payment-driven certificate status.** The payment commands no
  longer accept a status derived by the frontend; create, update and void
  recalculate the affected certificates from stored evidence inside the same
  transaction that writes the payment. Collection evidence can no longer promote
  a SUBMITTED certificate past approval. One shared fixture file is asserted by
  both the Rust and TypeScript engines so the two cannot drift.
- **Explicit assignment lifecycle** (ACTIVE / COMPLETED / CANCELLED) separate
  from archiving, which is visibility only. Cancelling drops the unearned
  remainder of the commitment while preserving earned and paid history. The
  frozen earned figure is derived from stored evidence inside the Rust
  transaction that writes it, and is immutable once written, so it cannot be
  rewritten without evidence.
- **Accurate lifecycle wording.** The interface no longer says "Delete" for
  operations that archive or void — the schema forbids deleting any primary
  record. Each dialog states the real effect, and payment, expense and
  certificate voids record a reason that reaches the audit log.
- **Truthful cash KPIs.** The headline is Total Cash In, not "Cash Collected",
  with certificate collections, advances, retention releases and unallocated
  customer credit reported beside it. Collected cash is valued at the rate
  effective when the cash arrived, so the components reconcile to the total.
- **URL-driven project workspace.** Tab and finance subview live in the URL, so
  refresh, browser history and shared links all work. Tabs a role may not open
  are refused by the parser, not merely hidden.
- **Reports holds reporting only**; the import wizard and payment-integrity
  review moved to Settings › Data Tools, and Settings became one linkable
  section at a time with role access enforced per section.
- Money the financial read model has not produced yet is reported as unknown
  rather than as zero, on screen and in CSV exports.

#### Release hardening

Six milestones ran after the redesign, each followed by an independent audit
pass whose confirmed defects were fixed with regression coverage before the
next milestone began.

- **Certificate lifecycle and reconciliation are atomic.** Creating, editing,
  transitioning and voiding a certificate are Rust-owned transactions that
  reserve the sequence, bind the applicable approved contract revision, assert
  contract-wide allocation integrity and reconcile the whole contract before
  commit. Advance recovery is cumulative, so any one certificate's change can
  shift a later certificate's payable; reconciling only the edited row left
  statuses that stored evidence did not support. Financial terms are frozen once
  a certificate leaves DRAFT, PAID certificates are immutable, and PAID is
  reachable only through payment evidence — never by assertion.
- **The schema-27 audit migration no longer aborts.** It carried an
  `UPDATE audit_logs` that the append-only trigger refused, so the migration
  failed and left `user_version` pinned at 26 — the database neither upgraded
  nor cleanly rejected. The migration now stamps `audit_context` and the
  insert trigger only, touching no historical row, and a schema-26 database
  holding finalized 0.6.x-stamped rows upgrades cleanly.
- **Person Detail, team statements and person payments use the audited
  assignment lifecycle.** A cancelled assignment reports its frozen earned
  figure rather than a live recomputation, an archived assignment cannot be paid
  further, and the payable ceiling is derived in Rust inside the transaction so
  a payment cannot exceed what evidence supports.
- **Finance saved views restore project scope.** `parseFinanceScope` reads
  `?projectId=`, but saved views wrote and cleared `?project=`, a key nothing
  read — so restoring a project-scoped view reported "View applied" over an
  unscoped list, and "Reset filters" removed a parameter that had never been set
  while leaving the real scope in the URL. `projectId` is now the single
  canonical parameter, with legacy bookmarks rewritten once on arrival.
- **Settings navigation is no longer duplicated.** Its sections were rendered
  twice — by the global secondary navigation and again inside the page — putting
  two consecutive rows of the same eleven destinations on screen. Settings now
  has one navigator: a grouped sidebar, with menu visibility and route
  authorization sharing a single source of truth, and Audit embedded as a
  section rather than routed standalone.
- **A certificate cannot be bound to another contract's terms.** The edit path
  located the row by id but bound the revision snapshot with the caller's
  contract id, so a caller could graft a foreign contract's value, VAT,
  retention, withholding, advance, payment terms, currency and historical FX
  rate onto a certificate that stayed filed under its own contract. The stored
  contract is now the only truth. Separately, every certificate read path
  excludes archived contracts and projects but no write path did, so a
  certificate written against an archived contract was invisible to listing,
  reconciliation and the allocation-integrity check; archived is now read-only
  for certificates, as it already was for payments.
- **Release metadata is checked against the migrations.** `version:check` synced
  the Rust schema constant from the release manifest but never looked at the
  migration that stamps `PRAGMA user_version`, so bumping the schema version
  without adding the matching migration produced a green gate on a build that
  would refuse to open every database. A release-script test now asserts the
  manifest, all four package versions, Tauri, Cargo, the generated constants,
  the Rust constant and the newest migration all agree.

### Fixed

- Finance lists excluded archived projects inconsistently with the dashboard,
  so an archived project's certificates were listed with net payable and unpaid
  shown as zero.
- CSV export wrote integer minor units into money columns, overstating exported
  amounts a hundredfold.
- The project workspace formatted missing read-model figures as money, showing
  a consolidated payment amount and team payout balances of zero while the
  audited snapshot was still loading.
- Demo-workspace removal aborted on the first record the user had already
  archived, stranding the remaining sample records permanently.

### Security

- The end-to-end database and app-lock bridges are restricted to the dev server,
  so no build can ship a bundle whose data layer is an HTTP endpoint or whose
  Argon2 lock gate is bypassed.
- Pre-rebase backups are rejected before any file is replaced, instead of
  restoring a database the migration plugin then refuses to open.

### Database reset required

Development databases built by the retired migration chain are **not
upgradeable and were not migrated**. The migration plugin rejects the changed
lineage and the application will not start until the old database is removed:

```
%APPDATA%\com.mepfinance.app\mep-finance.db
```

Delete or move that file and start the app; a clean database is created
automatically. Backups taken before this release restore only into a pre-rebase
build. The complete pre-rebase source and migration history is preserved at the
git tags `pre-db-rebase-v0.6.7` and `pre-ui-redesign-v0.6.0`. Full detail in
`docs/DATABASE-REBASE-0.7.0.md`.

### Release status

This build is a **Beta** release. It is not represented as production-ready and
must not be relabelled Stable without explicit approval and a passing release
checklist. Known limitations are listed in
`docs/releases/0.7.0/KNOWN-LIMITATIONS.md`.

## [0.6.7] - 2026-07-20

### Verified

- Independent audit of the hardening branch: migration path 7 → 23 dry-run against a copy of real data (integrity/FK intact, data preserved), and runtime confirmation that sqlx applies all 23 migrations under the production stack and the app launches without freezing.
- Immutability triggers confirmed at runtime: physical DELETE of protected records is blocked; archive/void updates succeed.

### Notes

- Same feature set and schema (23) as the 0.6.0 hardening line; version relabelled to distinguish the audited, installer-packaged build from earlier development builds.

## [0.6.0] - 2026-07-22

### Added

- Transactional financial mutation boundaries and explicit payment-allocation integrity.
- Contract revisions and immutable historical commercial-term snapshots.
- Separate cash, accrual, committed, and forecast financial definitions.
- Immutable audit history, hardened backup/restore, application security controls, managed documents, sync-conflict review, and transactional numbering.
- Deterministic financial property tests, coverage thresholds, and Windows CI quality gates.
- A single release manifest, release-channel indicator, and visible application/schema versions.

### Security

- Restrictive Tauri CSP and filesystem capabilities.
- Argon2id application lock with retry throttling and fail-closed corrupt-state handling.
- Backup integrity, checksum, schema, and foreign-key validation.

### Release status

This build is a **Beta** release. It is not represented as production-ready; release approval requires the checklist and all P0 data-integrity gates to pass.
