# Known limitations

Current as of v0.9.0 (Beta), schema 32. Each entry states what the limitation
is, why it exists, and what to do about it.

## Database and migrations

### Pre-rebase and early-v0.7.0 databases are not upgradeable

Databases from the v0.6.x migration chain, and development databases that
recorded migration 5 under the previous `0005` checksum, are rejected at
startup with a checksum mismatch and must be recreated. This is deliberate: the
alternative is applying a baseline over a populated database.

See [MIGRATION-NOTES.md](./MIGRATION-NOTES.md) for the full table and the reset
procedure. v0.7.0 is unreleased, so no production database is affected.

### Historical audit rows keep their original application version

Rows written by a 0.6.x-era binary remain stamped `0.6.0` or `0.6.3`. They are
not restamped, because `audit_logs` is append-only by trigger and because the
old stamp is factually correct for those rows. Rows written from schema 27
carry the version of the build that wrote them.

Consequence: `application_version` in `audit_logs` is a record of *what wrote
the row*, not of the schema the database currently has. Reports that group by
application version should expect a mix on any database that predates schema 27.

### Pre-rebase backups are refused

A pre-rebase backup reports the same `schema_version` as a rebased database, so
the version alone cannot distinguish them. Restore validation checks the
migration lineage in `_sqlx_migrations` instead and fails with
`BACKUP_PREDATES_DATABASE_REBASE` before touching any file. To read such a
backup, check out the `pre-db-rebase-v0.6.7` tag and run that build.

## Financial records

### Role enforcement is per table, not per record

Roles (ADMIN / ACCOUNTANT / ENGINEER) gate the UI, and the cloud database
enforces them with row-level security once `docs/supabase-security-hardening.sql`
is applied (confirmed live on the office project on 2026-11-16 with
`docs/supabase-policy-preflight.sql`). Any login with a role can read every
table. Only ADMIN and ACCOUNTANT can write, except `project_stages`, `documents`
and `stage_progress_log`, which ENGINEER can also write.

What remains:

- The rules are per table, except time entries (`supabase-0021`) and expense
  claims (`supabase-0025`), where an engineer login linked to a `people` row is
  limited to its own records. A finance login, including one used on the phone,
  is not bound by those narrower rules.
- A cloud project that has not had the hardening script applied still grants
  full access to any authenticated login. Run the preflight to check.
- Uploaded files in the `namaa-documents` bucket are readable by the login that
  uploaded them and, once `supabase-0025` is applied, by finance logins.
- The local desktop database is not role-protected; roles there gate the UI
  only.

### The app lock does not encrypt the database

`set_app_lock` protects the application door with Argon2id. The SQLite file
itself is not encrypted, so anyone with filesystem access to the Windows account
can read it. Database or volume encryption is a separate deployment option.

### Older sync peers may not advertise protocol metadata

v0.7.1 clients can publish application version, schema version, and financial
protocol version through the optional `sync_peers` table. Older clients, or
Supabase projects that have not applied `docs/supabase-0018-sync-peers.sql`,
cannot provide that proactive signal. Supabase projects must also apply
`docs/supabase-0019-special-person-payments.sql` before syncing schema-29
clients that create special team-member payments.

This does not permit silent financial corruption: protected financial pulls
still pass through the local Rust domain validation paths. Invalid incoming
certificate, payment, allocation, assignment, person-payment, expense, approved
revision, and variation-order mutations are preserved as reviewable
`REMOTE_DOMAIN_REJECTED` conflicts instead of being applied.

## Mobile companion

The Expo app writes only time entries, earned team payments (the desktop
re-checks each payment and adds its expense) and expense claims (which become
expenses only when accepted on the desktop); everything else financial stays
on the desktop It installs from
an APK built with EAS, is on Expo SDK 54, and has no over-the-air update. Team
payments assume one syncing PC: a second would add its own linked expense. See
[PHASE4-MOBILE.md](./PHASE4-MOBILE.md).
