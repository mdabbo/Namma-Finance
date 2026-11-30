# Known limitations — 0.9.0 Beta

This build is **Beta**. It is not represented as production-ready.

## Data and security

- Databases from before the 0.7.0 rebase cannot be upgraded; pre-rebase backups
  restore only into a `pre-db-rebase-v0.6.7` build.
- 0.8.0 builds rejected every backup and restore. This build fixes that, tested
  automatically up to the safety backup and validation steps; no installed build
  has yet been used to back up and restore.
- Neither the desktop database nor its backups are encrypted (owner decision for
  backups, 2026-11-25). The app lock protects the screen, not the files.
- Cloud role rules are per table, with narrower rules for engineer time entries
  and expense claims. Any login with a role can read every table, and finance
  logins can read every file in the `namaa-documents` bucket.
- The demo workspace creates real records that count in every total while loaded.

## Phone

- A phone signed in with a finance login is not bound by the engineer rules in
  the cloud. The date windows and the cap on team payments are then enforced by
  the app, and the desktop re-checks each payment when it pulls it.
- Team payments from the phone assume **one syncing PC**. A second syncing PC
  would add its own linked expense.
- An accepted claim's receipt photo is not copied into the project's documents.
- There is no over-the-air update: a change to the phone app needs a new APK.
- No automated test runs the app on a device, and no record shows a claim with a
  photo being tried on a real phone.

## Interface

- Wide create and edit forms remain modal dialogs.
- Layouts are verified at 1366×768, 1440×900 and 1920×1080 only.
- Some desktop screens still use fixed grey colours instead of theme colours.

## Testing

- Visual regression baselines were generated on Windows.
- The end-to-end suite bridges the database and app-lock modules, so it does not
  exercise the Rust transaction layer; `cargo test` covers that.
- No automated test drives the packaged desktop binary.
- Arabic CSV output has not been opened in a real Excel installation.

## Financial model

- An archived contract or project is read-only for certificates.
- A consolidated total that includes other currencies uses the reporting
  currency's current rate, so it moves when that rate changes. Amounts already
  in the reporting currency are taken at face value.

## Operations

- The Windows installer is unsigned and must stay labelled Beta.
- The two-PC sync acceptance and a clean-machine install have not been done on
  this build.
