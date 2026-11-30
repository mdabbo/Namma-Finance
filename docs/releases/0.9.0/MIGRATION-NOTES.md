# Database migration notes — 0.9.0

0.9.0 is forward-only from 0.8.0 and moves the schema from **30 to 32**.

| Migration | Adds |
| --- | --- |
| `0009_assignment_contract_fees.sql` | Nullable `project_assignments.contract_fees`. Existing assignments keep one fee split by value share. |
| `0010_expense_claims.sql` | The `expense_claims` table and its rules. A claim affects no financial figure until accepted. |

## Cloud project (check before installing or syncing)

Run in the Supabase SQL editor whatever is not applied yet, in this order. The
full list and its prerequisites are in `docs/PHASE3-SETUP.md`.

| Script in `docs/` | Needed |
| --- | --- |
| `supabase-0021-time-entry-capture.sql` | Required by 0025. Run `supabase-0021-preflight.sql` first. |
| `supabase-0022-assignment-lifecycle.sql` | **Required** (since 0.7.0). |
| `supabase-0023-assignment-contract-fees.sql` | **Required** for schema 31. |
| `supabase-0024-fx-rates.sql` | Optional: shares the desktop's exchange rates with the phone. |
| `supabase-0025-expense-claims.sql` | **Required** for schema 32. Needs 0013 and 0021. |

`supabase-0022-assignment-contract-fees.sql` is an earlier script for the same
column as 0023. Use 0023; a project that already ran the earlier one has the
column, and 0023 is safe to run on it.

## Existing databases

A 0.8.0 database (schema 30) upgrades on first start. Builds made after the
v0.8.0 tag also report 0.8.0 and may already be at schema 31 or 32.

**Settings → Backup does not work on any 0.8.0 build.** Before upgrading, close
the app and copy the whole `%APPDATA%com.mepfinance.app` folder with File
Explorer. After upgrading, take a backup to a new file and confirm it succeeds.

## Phone

Install an APK built from the released commit. An APK built earlier still
reports version 0.8.0.
