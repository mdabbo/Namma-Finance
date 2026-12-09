# Quotations — schema design (plan step D3)

Status: **approved 2026-12-08** with the defaults in section 9.

## 1. What it is for

Quotations are the price offers the office sends to clients before a contract
exists. They answer three questions:

1. What have we offered, to whom, for how much, and is it still valid?
2. How much open work is in the pipeline, and how often do we win?
3. When a quotation is won, how do we start the project and contract from it
   without typing it all again?

## 2. Rules

- **Money is integer minor units, rates are basis points**, as everywhere else.
- **A sent revision is evidence.** Once a revision is issued to the client it
  is never edited; a change is a new revision (R00 → R01 → R02).
- **Status is derived, not typed**, except for the outcome, which is a decision
  someone records. "Expired" is calculated from the validity date.
- **Nothing is deleted.** Quotations are archived, like contracts.
- **Winning a quotation and creating its project and contract happen in one
  Rust transaction.** Either all of it lands or none of it does.
- A quotation never affects profit, receivables or any financial report. Only
  the contract created from it does.

## 3. Tables (migration `0011_quotations.sql`)

### 3.1 `quotations` — one row per quotation

| Column | Type | Notes |
|---|---|---|
| `id` | INTEGER PK | |
| `number` | TEXT NOT NULL UNIQUE | `QUO-2026-0001`, from `numbering_sequences` |
| `client_id` | INTEGER NOT NULL → `clients` | RESTRICT. A prospect is added as a client. |
| `title` | TEXT NOT NULL | e.g. "MEP design — Villa 12, New Cairo" |
| `discipline` | TEXT NOT NULL DEFAULT 'MULTI' | Same values as `projects.discipline`. Replaced by shared scopes (item 1.3) later. |
| `project_type` | TEXT | Same as projects |
| `country`, `city` | TEXT | Carried to the project on conversion |
| `contact_name` | TEXT | Who at the client receives it |
| `outcome` | TEXT NULL | `WON`, `LOST`, `CANCELLED`, or NULL while open |
| `outcome_date` | TEXT | Required when `outcome` is set |
| `outcome_reason` | TEXT | Required for `LOST` and `CANCELLED` |
| `project_id` | INTEGER → `projects` | Set only when won |
| `contract_id` | INTEGER → `contracts` | Set only when won |
| `notes` | TEXT | |
| `created_at`, `updated_at`, `sync_uuid` | | Sync bookkeeping, as every synced table |
| `archived_at`, `archived_by`, `archive_reason` | | Archive instead of delete |

Checks: `WON` requires `project_id` and `contract_id`; any other outcome
requires both to be NULL. A row with an outcome cannot change any business
column afterwards (trigger, like decided expense claims).

### 3.2 `quotation_revisions` — append-only

| Column | Type | Notes |
|---|---|---|
| `id` | INTEGER PK | |
| `quotation_id` | INTEGER NOT NULL → `quotations` | RESTRICT |
| `revision_number` | INTEGER NOT NULL ≥ 0 | 0 = R00. UNIQUE with `quotation_id` |
| `value_minor` | INTEGER NOT NULL ≥ 0 | Before VAT |
| `vat_bp` | INTEGER NOT NULL | Default from settings, 0–10000 |
| `currency` | TEXT NOT NULL (3) | |
| `fx_rate_micro` | INTEGER NOT NULL > 0 | To EGP, for pipeline totals, as on projects |
| `valid_until` | TEXT NOT NULL | Validity date |
| `issued_at` | TEXT NULL | NULL = draft; set when sent to the client |
| `scope_summary` | TEXT | What this revision covers |
| `change_reason` | TEXT | Required from R01 on |
| `created_at`, `created_by`, `updated_at`, `sync_uuid` | | |

Triggers: an issued revision cannot be edited or deleted; only the newest
revision of an open quotation may still be a draft; a new revision needs the
previous one issued.

### 3.3 Numbering

`numbering_sequences.sequence_type` has a CHECK that lists the five existing
types. SQLite cannot alter a CHECK, so the migration rebuilds that table
(create new → copy → drop → rename) to add `QUOTATION`, and
`NUMBERING_SEQUENCE_TYPES` in `lib.rs` gains `("QUOTATION", "quotations",
"number", 4)`.

## 4. Derived status

Calculated in `@mep/core` from the quotation and its latest revision:

| Status | When |
|---|---|
| Draft | No outcome, latest revision not issued |
| Sent | No outcome, latest revision issued, `valid_until` ≥ today |
| Expired | No outcome, latest revision issued, `valid_until` < today |
| Won / Lost / Cancelled | From `outcome` |

An expired quotation can still be revised (a new revision with a new validity
date) or marked won or lost.

## 5. Calculations (`@mep/core`, pure, tested)

- **Pipeline value**: sum of the latest revision's value for Sent quotations,
  in the reporting currency through the shared `CurrencyValuation`: an offer
  already in that currency counts at face value, any other goes through the EGP
  pivot at its revision's `fx_rate_micro`. (EGP when no valuation is given.)
  Changed in PR 3 from "always EGP", so the figure agrees with the rest of a
  SAR or USD dashboard.
- **Win rate**: by count and by value, `won ÷ (won + lost)` over a date range
  of `outcome_date`. Cancelled ones are excluded. Values use the same valuation.
- **Expiring soon**: Sent quotations whose `valid_until` falls in the next 14
  days.

## 6. Writes

Only the two writes that touch several rows are Rust commands (each with a
TypeScript double and tests on both sides):

| Command | Does |
|---|---|
| `create_quotation_atomic` | Reserves the number, inserts the quotation and draft R00 |
| `convert_quotation_atomic` | **Won**: creates the project (new code) and the contract with the latest revision's value, VAT and currency, then links them and sets the outcome — one transaction. Option to attach to an existing project instead of creating one. |

The others are each one guarded SQL statement in
`apps/desktop/src/repositories/quotations.ts`; the `WHERE` clause carries the
rule, and no matching row means the write is refused:

| Function | Does | Refused with |
|---|---|---|
| `updateQuotation` | Edits header fields of an open quotation | `QUOTATION_NOT_EDITABLE` |
| `saveDraftRevision` | Edits the draft revision | `QUOTATION_REVISION_NOT_EDITABLE` |
| `issueRevision` | Marks the latest, draft revision as sent | `QUOTATION_REVISION_NOT_ISSUABLE` |
| `startNextRevision` | Starts R(n+1) once the latest was sent; reason required | `QUOTATION_REVISION_NOT_STARTABLE`, `QUOTATION_CHANGE_REASON_REQUIRED` |
| `recordQuotationOutcome` | Lost or Cancelled, with a reason | `QUOTATION_ALREADY_DECIDED`, `QUOTATION_OUTCOME_REASON_REQUIRED` |
| `archiveQuotation` | Archives with a reason (nothing is deleted) | `ARCHIVE_REASON_REQUIRED` |

Ordering rules (only the latest revision is sent, one draft at a time) live in
these writes, not in triggers, so a sync pull is never refused. Triggers guard
only what must never change: a sent revision, and a decided quotation (its
number excepted, so a sync number collision can still be settled).

## 7. Audit and sync

- Audit triggers on both tables, as for contracts.
- Both tables join the sync registry, the Supabase schema
  (`docs/supabase-00xx-quotations.sql`) and `SYNC_TABLE_POLICIES`.
- Conflicts: revisions are evidence, treated like `contract_revisions`. The
  quotation header is last-write-wins while open; once it has an outcome it is
  immutable on both sides.

## 8. Screens (built after the schema is approved)

- **Quotations page** in the sidebar under Finance: table with number, client,
  title, latest revision, value, valid until, derived status; filters by status
  and client; KPI cards for pipeline value, win rate and expiring soon.
- **Quotation page**: header, revision history, "New revision", "Mark as sent",
  "Mark as won" (opens the conversion dialog prefilled), "Mark as lost".
- Client page gets a Quotations tab.
- English and Arabic, both directions.

## 9. Owner decisions (2026-12-08: "use your defaults")

1. **Number format**: `QUO-2026-0001`.
2. **Value**: one total per revision plus a text summary. Line items can be
   added later in their own table without changing these.
3. **Prospects**: added to the existing Clients list.
4. **Conversion**: both — create a new project, or add the contract to an
   existing project of the same client.
5. **Lost / cancelled reasons**: free text, required.

## 10. Delivery

Three PRs, each with tests and the full gate:

1. Migration, Rust commands, TypeScript doubles, core calculations, sync.
2. Quotations list and quotation page.
3. Conversion dialog, client tab, dashboard KPIs.
