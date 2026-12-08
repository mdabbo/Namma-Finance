# Phase 3 — Supabase sync setup (one-time, ~5 minutes)

The app syncs through a free Supabase project that **you** own. No keys are
stored in this repository — you paste them into the app's Settings once.

## 1. Create the project

1. Go to <https://supabase.com> → **Start your project** → sign up (GitHub login is easiest).
2. **New project** → name it `namaa-finance`, choose a strong database password
   (store it in your password manager — you rarely need it again), region:
   **Frankfurt (eu-central-1)** is closest to Egypt.
3. Wait ~1 minute for the project to provision.

## 2. Create the tables

1. In the left sidebar open **SQL Editor** → **New query**.
2. Paste the whole content of [`supabase-schema.sql`](./supabase-schema.sql) and press **Run**.
   It should end with "Success. No rows returned".

### Upgrading an existing cloud database

The base schema predates later financial hardening. Before syncing desktop
schema 23, run these forward-only files in the SQL Editor in this exact order:

1. `supabase-0007-time-entries.sql`
2. `supabase-0008-financial-lifecycle.sql`
3. `supabase-0009-contract-revisions.sql`
4. `supabase-0010-contract-revision-integrity.sql`
5. `supabase-0011-payment-allocation-integrity.sql`
6. `supabase-security-hardening.sql` (after `supabase-roles.sql`)
7. `supabase-0012-domain-validation.sql`
8. `supabase-0013-managed-documents.sql`
9. `supabase-0014-numbering-safety.sql`
10. `supabase-0015-contract-sync-security.sql`
11. `supabase-0018-sync-peers.sql` (optional compatibility metadata for v0.7.1+)
12. `supabase-0019-special-person-payments.sql`
13. `supabase-0020-stage-progress-log.sql` (required before the first sync from desktop schema 30)
14. `supabase-0021-time-entry-capture.sql` (only needed before an engineer logs
    time from the phone; run `supabase-0021-preflight.sql` first — it is
    read-only and must report `ready: true`. No desktop upgrade is required.)
15. `supabase-0022-assignment-lifecycle.sql` (**required** for every desktop from
    0.7.0 on: without it every sync stops with "Could not find the
    'cancellation_reason' column of 'project_assignments' in the schema cache")
16. `supabase-0023-assignment-contract-fees.sql` (**required** before the first
    sync from desktop schema 31: without it every sync stops with "Could not
    find the 'contract_fees' column of 'project_assignments' in the schema cache")
17. `supabase-0024-fx-rates.sql` (optional: lets the phone use the desktop's
    exchange rates. Without it sync still works; the desktop's Sync report
    records why the rates were not published, and the phone keeps typed rates)
18. `supabase-0025-expense-claims.sql` (**required before the first sync from
    desktop schema 32**: a schema-32 desktop pulls the `expense_claims` table,
    and without it every sync stops. Apply it BEFORE installing that desktop.
    Needs 0021 and 0013. Adds the claims table, its rules, and lets finance
    logins read receipt photos in the `namaa-documents` bucket.)
19. `supabase-0026-quotations.sql` (**required before the first sync from
    desktop schema 33**: a schema-33 desktop pulls and pushes the `quotations`
    and `quotation_revisions` tables, and without them every sync stops. Apply
    it BEFORE installing that desktop. Only adds the two tables and their rules;
    every login with a role can read them, only ADMIN and ACCOUNTANT can write.)

If migration 0014 rolls back on a cloud database that already contains expense
rows, first resolve the exact duplicates reported by
`supabase-numbering-collision-preflight.sql`, then run
`supabase-0016-numbering-trigger-safe-repair.sql`. The repair is forward-only,
preserves financial timestamps, and does not rename or delete records.

If `allocation_integrity_column` remains false on the cloud preflight, run
`supabase-0017-allocation-integrity-trigger-safe.sql` instead of re-running
migration 0011. It preserves allocation amounts and timestamps, and retains any
legacy duplicate links as explicit integrity exceptions.

Never re-run an earlier non-idempotent delta merely to repair a later one.
If the current cloud version is uncertain, stop and inspect it before applying
SQL; do not drop or recreate tables containing financial records.

## 3. Create the office login

1. Sidebar → **Authentication** → **Users** → **Add user** → **Create new user**.
2. Enter the office email + a password (this is what you'll type into the app).
3. Still under Authentication → **Sign In / Up → disable "Allow new users to sign up"**
   so nobody else can register into your project.

## 3b. (Phase 5) Enable roles

Run [`supabase-roles.sql`](./supabase-roles.sql) in the SQL Editor the same
way. The first account that signs into the app becomes **Admin**; add more
logins under Authentication → Users and assign their role (Admin /
Accountant / Engineer) from the app's Settings → Users & roles panel.

## 4. Get the two values the app needs

Sidebar → **Project Settings** → **API Keys**:

- **Project URL** — looks like `https://abcdefgh.supabase.co`
- **anon / public key** — the long `eyJ…` string (safe to use in the app;
  row-level security is what protects the data)

## 5. Connect the app

NAMAA Finance → **Settings → Cloud sync**: paste the URL and anon key, sign in
with the office email + password, then press **Sync now**. The first sync
uploads everything; from then on it's incremental both ways.

On your second PC (and later the mobile app), install the same app version,
enter the same URL/key/login, and press **Sync now** — both machines now share
the same data.

For a release acceptance run, follow
[`TWO-PC-SYNC-ACCEPTANCE.md`](./TWO-PC-SYNC-ACCEPTANCE.md) and save the stated
evidence with the release records.

> **Conflict rule:** if the same record was edited on two devices while
> offline, the most recent edit wins (per record). Deletions replicate too.
