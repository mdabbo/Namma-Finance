-- Quotations: the price offers sent to clients before a contract exists
-- (plan step D3, docs/QUOTATIONS-DESIGN.md).
--
-- Design:
--   * quotations holds one row per offer: who it is for, what it is, and the
--     OUTCOME once someone decides it (WON, LOST or CANCELLED). There is no
--     status column: draft / sent / expired are derived from the latest
--     revision and today's date (@mep/core quotationStatus).
--   * quotation_revisions is append-only: R00, R01, R02 ... Each carries its own
--     value, VAT, currency, rate and validity. A revision with issued_at set has
--     been sent to the client and is evidence: nothing it says may change.
--   * A quotation with an outcome is evidence too. A WON one points at the
--     project and contract created from it (convert_quotation_atomic, one
--     transaction); nothing it says may change afterwards.
--   * Nothing is deleted. Quotations are archived, like contracts.
--   * A quotation never touches profit, receivables or any report. Only the
--     contract created from it does.
--   * Ordering rules (one draft at a time, a new revision only after the last
--     was issued) are enforced by the commands, not by triggers, so a sync pull
--     that delivers rows in cloud order can never be refused by them.

-- ─── numbering ──────────────────────────────────────────────────────────────
-- SQLite cannot alter a CHECK, so the table is rebuilt to accept QUOTATION.
-- Nothing references it; the copy keeps every counter as it was.

CREATE TABLE numbering_sequences_v33(
 sequence_type TEXT NOT NULL CHECK(sequence_type IN ('PROJECT','CONTRACT','CERTIFICATE','PAYMENT','EXPENSE','QUOTATION')),
 year INTEGER NOT NULL CHECK(year BETWEEN 2000 AND 9999),
 prefix TEXT NOT NULL CHECK(length(prefix) BETWEEN 1 AND 12),
 last_number INTEGER NOT NULL DEFAULT 0 CHECK(last_number >= 0),
 PRIMARY KEY(sequence_type,year,prefix)
);
INSERT INTO numbering_sequences_v33(sequence_type,year,prefix,last_number)
SELECT sequence_type,year,prefix,last_number FROM numbering_sequences;
DROP TABLE numbering_sequences;
ALTER TABLE numbering_sequences_v33 RENAME TO numbering_sequences;

-- ─── quotations ─────────────────────────────────────────────────────────────

CREATE TABLE quotations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE CHECK (length(trim(number)) > 0),
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  discipline TEXT NOT NULL DEFAULT 'MULTI',
  project_type TEXT,
  country TEXT,
  city TEXT,
  contact_name TEXT,
  outcome TEXT CHECK (outcome IN ('WON','LOST','CANCELLED')),
  outcome_date TEXT,
  outcome_reason TEXT,
  project_id INTEGER REFERENCES projects(id) ON DELETE RESTRICT,
  contract_id INTEGER REFERENCES contracts(id) ON DELETE RESTRICT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  sync_uuid TEXT UNIQUE,
  updated_at TEXT,
  archived_at TEXT,
  archived_by TEXT,
  archive_reason TEXT,
  -- An open quotation has none of the outcome fields; a decided one has its date.
  CHECK ((outcome IS NULL AND outcome_date IS NULL AND outcome_reason IS NULL)
      OR (outcome IS NOT NULL AND outcome_date IS NOT NULL)),
  -- Lost and cancelled say why.
  CHECK (outcome IS NULL OR outcome = 'WON' OR length(trim(COALESCE(outcome_reason,''))) > 0),
  -- Won points at what it became; nothing else points anywhere. (CASE, not =:
  -- a NULL outcome must fall to the ELSE branch, never make the check NULL.)
  CHECK (CASE WHEN outcome = 'WON' THEN project_id IS NOT NULL AND contract_id IS NOT NULL
              ELSE project_id IS NULL AND contract_id IS NULL END)
);
CREATE INDEX idx_quotations_client ON quotations(client_id);
CREATE INDEX idx_quotations_updated ON quotations(updated_at, id);

CREATE TABLE quotation_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quotation_id INTEGER NOT NULL REFERENCES quotations(id) ON DELETE RESTRICT,
  revision_number INTEGER NOT NULL CHECK (revision_number >= 0),
  value_minor INTEGER NOT NULL CHECK (value_minor >= 0),
  vat_bp INTEGER NOT NULL CHECK (vat_bp BETWEEN 0 AND 10000),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  fx_rate_micro INTEGER NOT NULL CHECK (fx_rate_micro > 0),
  valid_until TEXT NOT NULL,
  issued_at TEXT,
  scope_summary TEXT,
  change_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by TEXT,
  sync_uuid TEXT UNIQUE,
  updated_at TEXT,
  UNIQUE(quotation_id, revision_number),
  -- From R01 on, a revision says what changed.
  CHECK (revision_number = 0 OR length(trim(COALESCE(change_reason,''))) > 0)
);
CREATE INDEX idx_quotation_revisions_updated ON quotation_revisions(updated_at, id);

-- ─── evidence rules ─────────────────────────────────────────────────────────

CREATE TRIGGER prevent_delete_quotations BEFORE DELETE ON quotations
BEGIN SELECT RAISE(ABORT, 'PROTECTED_RECORD_USE_ARCHIVE'); END;

CREATE TRIGGER prevent_delete_quotation_revisions BEFORE DELETE ON quotation_revisions
BEGIN SELECT RAISE(ABORT, 'PROTECTED_RECORD_USE_ARCHIVE'); END;

-- A decided quotation is evidence: only archiving, sync bookkeeping and the
-- number remain changeable. The number is a label, and resolving a sync number
-- collision renumbers the local record (audited as NUMBER_COLLISION_RENUMBER).
CREATE TRIGGER prevent_decided_quotation_edit BEFORE UPDATE ON quotations
WHEN OLD.outcome IS NOT NULL AND (
     NEW.client_id IS NOT OLD.client_id OR NEW.title IS NOT OLD.title
  OR NEW.discipline IS NOT OLD.discipline OR NEW.project_type IS NOT OLD.project_type
  OR NEW.country IS NOT OLD.country OR NEW.city IS NOT OLD.city OR NEW.contact_name IS NOT OLD.contact_name
  OR NEW.outcome IS NOT OLD.outcome OR NEW.outcome_date IS NOT OLD.outcome_date
  OR NEW.outcome_reason IS NOT OLD.outcome_reason OR NEW.project_id IS NOT OLD.project_id
  OR NEW.contract_id IS NOT OLD.contract_id OR NEW.notes IS NOT OLD.notes
  OR NEW.created_at IS NOT OLD.created_at)
BEGIN SELECT RAISE(ABORT, 'QUOTATION_DECIDED_IMMUTABLE'); END;

-- A revision sent to the client is evidence: nothing it says may change.
CREATE TRIGGER prevent_issued_quotation_revision_edit BEFORE UPDATE ON quotation_revisions
WHEN OLD.issued_at IS NOT NULL AND (
     NEW.quotation_id IS NOT OLD.quotation_id OR NEW.revision_number IS NOT OLD.revision_number
  OR NEW.value_minor IS NOT OLD.value_minor OR NEW.vat_bp IS NOT OLD.vat_bp
  OR NEW.currency IS NOT OLD.currency OR NEW.fx_rate_micro IS NOT OLD.fx_rate_micro
  OR NEW.valid_until IS NOT OLD.valid_until OR NEW.issued_at IS NOT OLD.issued_at
  OR NEW.scope_summary IS NOT OLD.scope_summary OR NEW.change_reason IS NOT OLD.change_reason
  OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by)
BEGIN SELECT RAISE(ABORT, 'ISSUED_QUOTATION_REVISION_IMMUTABLE'); END;

-- ─── sync bookkeeping, as every synced table has ───────────────────────────

CREATE TRIGGER trg_quotations_sync_init AFTER INSERT ON quotations
WHEN NEW.sync_uuid IS NULL OR NEW.updated_at IS NULL
BEGIN
  UPDATE quotations SET
    sync_uuid = COALESCE(sync_uuid, lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
    updated_at = COALESCE(updated_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  WHERE id = NEW.id;
END;
CREATE TRIGGER trg_quotations_sync_touch AFTER UPDATE ON quotations
WHEN NEW.updated_at IS OLD.updated_at
BEGIN
  UPDATE quotations SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER trg_quotation_revisions_sync_init AFTER INSERT ON quotation_revisions
WHEN NEW.sync_uuid IS NULL OR NEW.updated_at IS NULL
BEGIN
  UPDATE quotation_revisions SET
    sync_uuid = COALESCE(sync_uuid, lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
    updated_at = COALESCE(updated_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  WHERE id = NEW.id;
END;
CREATE TRIGGER trg_quotation_revisions_sync_touch AFTER UPDATE ON quotation_revisions
WHEN NEW.updated_at IS OLD.updated_at
BEGIN
  UPDATE quotation_revisions SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

-- ─── audit ──────────────────────────────────────────────────────────────────

CREATE TRIGGER audit_quotation_insert AFTER INSERT ON quotations BEGIN
 INSERT INTO audit_logs(user_id,device_id,action,entity_type,entity_id,entity_uuid,after_json)
 VALUES((SELECT value FROM settings WHERE key='sync_email'),(SELECT value FROM settings WHERE key='device_id'),'CREATE','quotation',NEW.id,NEW.sync_uuid,
 json_object('number',NEW.number,'clientId',NEW.client_id,'title',NEW.title,'discipline',NEW.discipline,'projectType',NEW.project_type,'country',NEW.country,'city',NEW.city,'contactName',NEW.contact_name,'outcome',NEW.outcome,'outcomeDate',NEW.outcome_date,'projectId',NEW.project_id,'contractId',NEW.contract_id));
END;

CREATE TRIGGER audit_quotation_update AFTER UPDATE ON quotations
WHEN NEW.number IS NOT OLD.number OR NEW.client_id IS NOT OLD.client_id OR NEW.title IS NOT OLD.title
  OR NEW.discipline IS NOT OLD.discipline OR NEW.project_type IS NOT OLD.project_type
  OR NEW.country IS NOT OLD.country OR NEW.city IS NOT OLD.city OR NEW.contact_name IS NOT OLD.contact_name
  OR NEW.outcome IS NOT OLD.outcome OR NEW.outcome_date IS NOT OLD.outcome_date
  OR NEW.outcome_reason IS NOT OLD.outcome_reason OR NEW.project_id IS NOT OLD.project_id
  OR NEW.contract_id IS NOT OLD.contract_id OR NEW.notes IS NOT OLD.notes OR NEW.archived_at IS NOT OLD.archived_at
BEGIN
 INSERT INTO audit_logs(user_id,device_id,action,entity_type,entity_id,entity_uuid,before_json,after_json,reason)
 VALUES((SELECT value FROM settings WHERE key='sync_email'),(SELECT value FROM settings WHERE key='device_id'),
 CASE WHEN OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN 'ARCHIVE'
      WHEN OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL THEN 'RESTORE'
      WHEN OLD.outcome IS NULL AND NEW.outcome IS NOT NULL THEN 'QUOTATION_' || NEW.outcome
      ELSE 'UPDATE' END,
 'quotation',NEW.id,COALESCE(NEW.sync_uuid,OLD.sync_uuid),
 json_object('number',OLD.number,'clientId',OLD.client_id,'title',OLD.title,'discipline',OLD.discipline,'projectType',OLD.project_type,'country',OLD.country,'city',OLD.city,'contactName',OLD.contact_name,'outcome',OLD.outcome,'outcomeDate',OLD.outcome_date,'projectId',OLD.project_id,'contractId',OLD.contract_id,'archivedAt',OLD.archived_at),
 json_object('number',NEW.number,'clientId',NEW.client_id,'title',NEW.title,'discipline',NEW.discipline,'projectType',NEW.project_type,'country',NEW.country,'city',NEW.city,'contactName',NEW.contact_name,'outcome',NEW.outcome,'outcomeDate',NEW.outcome_date,'projectId',NEW.project_id,'contractId',NEW.contract_id,'archivedAt',NEW.archived_at),
 COALESCE(NEW.outcome_reason,NEW.archive_reason,OLD.archive_reason));
END;

CREATE TRIGGER bind_audit_quotation_uuid AFTER UPDATE OF sync_uuid ON quotations
WHEN OLD.sync_uuid IS NULL AND NEW.sync_uuid IS NOT NULL
BEGIN UPDATE audit_logs SET entity_uuid=NEW.sync_uuid WHERE entity_type='quotation' AND entity_id=NEW.id AND entity_uuid IS NULL; END;

CREATE TRIGGER audit_quotation_revision_insert AFTER INSERT ON quotation_revisions BEGIN
 INSERT INTO audit_logs(user_id,device_id,action,entity_type,entity_id,entity_uuid,after_json,reason)
 VALUES((SELECT value FROM settings WHERE key='sync_email'),(SELECT value FROM settings WHERE key='device_id'),'REVISION_CREATE','quotation_revision',NEW.id,NEW.sync_uuid,
 json_object('quotationId',NEW.quotation_id,'revisionNumber',NEW.revision_number,'valueMinor',NEW.value_minor,'vatBp',NEW.vat_bp,'currency',NEW.currency,'fxRateMicro',NEW.fx_rate_micro,'validUntil',NEW.valid_until,'issuedAt',NEW.issued_at),
 NEW.change_reason);
END;

CREATE TRIGGER audit_quotation_revision_update AFTER UPDATE ON quotation_revisions
WHEN NEW.value_minor IS NOT OLD.value_minor OR NEW.vat_bp IS NOT OLD.vat_bp OR NEW.currency IS NOT OLD.currency
  OR NEW.fx_rate_micro IS NOT OLD.fx_rate_micro OR NEW.valid_until IS NOT OLD.valid_until
  OR NEW.issued_at IS NOT OLD.issued_at OR NEW.scope_summary IS NOT OLD.scope_summary
  OR NEW.change_reason IS NOT OLD.change_reason
BEGIN
 INSERT INTO audit_logs(user_id,device_id,action,entity_type,entity_id,entity_uuid,before_json,after_json,reason)
 VALUES((SELECT value FROM settings WHERE key='sync_email'),(SELECT value FROM settings WHERE key='device_id'),
 CASE WHEN OLD.issued_at IS NULL AND NEW.issued_at IS NOT NULL THEN 'QUOTATION_ISSUE' ELSE 'UPDATE' END,
 'quotation_revision',NEW.id,COALESCE(NEW.sync_uuid,OLD.sync_uuid),
 json_object('revisionNumber',OLD.revision_number,'valueMinor',OLD.value_minor,'vatBp',OLD.vat_bp,'currency',OLD.currency,'fxRateMicro',OLD.fx_rate_micro,'validUntil',OLD.valid_until,'issuedAt',OLD.issued_at),
 json_object('revisionNumber',NEW.revision_number,'valueMinor',NEW.value_minor,'vatBp',NEW.vat_bp,'currency',NEW.currency,'fxRateMicro',NEW.fx_rate_micro,'validUntil',NEW.valid_until,'issuedAt',NEW.issued_at),
 NEW.change_reason);
END;

CREATE TRIGGER bind_audit_quotation_revision_uuid AFTER UPDATE OF sync_uuid ON quotation_revisions
WHEN OLD.sync_uuid IS NULL AND NEW.sync_uuid IS NOT NULL
BEGIN UPDATE audit_logs SET entity_uuid=NEW.sync_uuid WHERE entity_type='quotation_revision' AND entity_id=NEW.id AND entity_uuid IS NULL; END;

PRAGMA user_version = 33;
INSERT INTO app_metadata(key,value) VALUES('schema_version','33')
ON CONFLICT(key) DO UPDATE SET value='33';
