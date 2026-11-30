# Rollback notes — 0.9.0

A database upgraded to schema **32** cannot be opened by a 0.8.0 build, which
expects schema 30. Rolling back the build alone is therefore not enough.

A 0.8.0 build can neither make nor restore a backup. To return to it: close the
app, put back the copy of `%APPDATA%com.mepfinance.app` made before the
upgrade (see `MIGRATION-NOTES.md`), and run the build that copy came from. Move
the newer folder aside rather than deleting it. Anything entered after the copy
is not in the older database.

Sync is not reversible in the cloud. Contract fees, expense claims, phone time
entries and phone payments already written stay there. The cloud scripts only
add to the schema and do not need to be undone.
