-- Apply after supabase-0025-expense-claims.sql (it needs only supabase-schema.sql
-- and supabase-security-hardening.sql, but keep the numbered order).
--
-- Quotations, plan step D3 (desktop migration 0011, docs/QUOTATIONS-DESIGN.md):
-- the price offers the office sends to clients before a contract exists.
--
--  * public.quotations: one row per quotation. There is no status column: draft,
--    sent and expired are worked out from the latest revision. The OUTCOME (won,
--    lost, cancelled) is the decision someone records; a won one points at the
--    project and contract created from it.
--  * public.quotation_revisions: R00, R01 ... A revision with issued_at set was
--    sent to the client and is evidence.
--  * Every login with a role may read them, like contracts. Only ADMIN and
--    ACCOUNTANT may write: quotations are created on the desktop only.
--  * No login may change what a sent revision or a decided quotation says
--    (archiving a quotation, and renumbering one to settle a sync number
--    collision, stay allowed). Only the SQL editor / service role can.
--
-- It only ADDS two tables and their rules. Nothing existing is read, changed or
-- removed. Apply it BEFORE installing a schema-33 desktop: such a desktop pulls
-- and pushes these tables and cannot sync without them.
--
-- Safe to re-run.

DO $$
BEGIN
  IF to_regprocedure('public.nf_lww_guard()') IS NULL THEN
    RAISE EXCEPTION 'PREREQUISITE_MISSING: nf_lww_guard() does not exist (apply supabase-schema.sql first)';
  END IF;
  IF to_regprocedure('public.nf_is_member()') IS NULL OR to_regprocedure('public.nf_can_manage_finance()') IS NULL THEN
    RAISE EXCEPTION 'PREREQUISITE_MISSING: role helpers do not exist (apply supabase-security-hardening.sql first)';
  END IF;
  IF to_regclass('public.clients') IS NULL OR to_regclass('public.projects') IS NULL OR to_regclass('public.contracts') IS NULL THEN
    RAISE EXCEPTION 'PREREQUISITE_MISSING: clients, projects or contracts does not exist (apply supabase-schema.sql first)';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.quotations (
  uuid uuid PRIMARY KEY,
  number text NOT NULL UNIQUE CHECK (btrim(number) <> ''),
  client_id uuid NOT NULL REFERENCES public.clients(uuid) ON DELETE RESTRICT,
  title text NOT NULL CHECK (btrim(title) <> ''),
  discipline text NOT NULL DEFAULT 'MULTI',
  project_type text,
  country text,
  city text,
  contact_name text,
  outcome text CHECK (outcome IN ('WON', 'LOST', 'CANCELLED')),
  -- Dates are kept exactly as the desktop wrote them (YYYY-MM-DD).
  outcome_date text,
  outcome_reason text,
  project_id uuid REFERENCES public.projects(uuid) ON DELETE RESTRICT,
  contract_id uuid REFERENCES public.contracts(uuid) ON DELETE RESTRICT,
  notes text,
  created_at text,
  archived_at text,
  archived_by text,
  archive_reason text,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  -- The same shape rules as the desktop (migration 0011).
  CONSTRAINT quotations_outcome_shape CHECK (
    (outcome IS NULL AND outcome_date IS NULL AND outcome_reason IS NULL)
    OR (outcome IS NOT NULL AND outcome_date IS NOT NULL)
  ),
  CONSTRAINT quotations_outcome_reason CHECK (
    outcome IS NULL OR outcome = 'WON' OR (outcome_reason IS NOT NULL AND btrim(outcome_reason) <> '')
  ),
  CONSTRAINT quotations_won_links CHECK (
    CASE WHEN outcome = 'WON' THEN project_id IS NOT NULL AND contract_id IS NOT NULL
         ELSE project_id IS NULL AND contract_id IS NULL END
  )
);

CREATE TABLE IF NOT EXISTS public.quotation_revisions (
  uuid uuid PRIMARY KEY,
  quotation_id uuid NOT NULL REFERENCES public.quotations(uuid) ON DELETE RESTRICT,
  revision_number integer NOT NULL CHECK (revision_number >= 0),
  value_minor bigint NOT NULL CHECK (value_minor >= 0),
  vat_bp integer NOT NULL CHECK (vat_bp BETWEEN 0 AND 10000),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  fx_rate_micro bigint NOT NULL CHECK (fx_rate_micro > 0),
  valid_until text NOT NULL,
  issued_at text,
  scope_summary text,
  change_reason text,
  created_at text,
  created_by text,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  CONSTRAINT quotation_revisions_number UNIQUE (quotation_id, revision_number),
  CONSTRAINT quotation_revisions_change_reason CHECK (
    revision_number = 0 OR (change_reason IS NOT NULL AND btrim(change_reason) <> '')
  )
);

CREATE INDEX IF NOT EXISTS idx_quotations_updated ON public.quotations (updated_at);
CREATE INDEX IF NOT EXISTS idx_quotation_revisions_updated ON public.quotation_revisions (updated_at);

-- ─── who may do what ───────────────────────────────────────────────────────

ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotation_revisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS namaa_member_read ON public.quotations;
CREATE POLICY namaa_member_read ON public.quotations
  FOR SELECT TO authenticated USING (public.nf_is_member());
DROP POLICY IF EXISTS namaa_finance_write ON public.quotations;
CREATE POLICY namaa_finance_write ON public.quotations
  FOR ALL TO authenticated
  USING (public.nf_can_manage_finance()) WITH CHECK (public.nf_can_manage_finance());

DROP POLICY IF EXISTS namaa_member_read ON public.quotation_revisions;
CREATE POLICY namaa_member_read ON public.quotation_revisions
  FOR SELECT TO authenticated USING (public.nf_is_member());
DROP POLICY IF EXISTS namaa_finance_write ON public.quotation_revisions;
CREATE POLICY namaa_finance_write ON public.quotation_revisions
  FOR ALL TO authenticated
  USING (public.nf_can_manage_finance()) WITH CHECK (public.nf_can_manage_finance());

-- ─── evidence ──────────────────────────────────────────────────────────────
-- What a decided quotation or a sent revision says cannot change for any login.
-- The SQL editor and the service role (auth.uid() is null) are untouched.

CREATE OR REPLACE FUNCTION public.nf_quotation_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF auth.uid() IS NULL OR OLD.outcome IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.client_id IS DISTINCT FROM OLD.client_id
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.discipline IS DISTINCT FROM OLD.discipline
     OR NEW.project_type IS DISTINCT FROM OLD.project_type
     OR NEW.country IS DISTINCT FROM OLD.country
     OR NEW.city IS DISTINCT FROM OLD.city
     OR NEW.contact_name IS DISTINCT FROM OLD.contact_name
     OR NEW.outcome IS DISTINCT FROM OLD.outcome
     OR NEW.outcome_date IS DISTINCT FROM OLD.outcome_date
     OR NEW.outcome_reason IS DISTINCT FROM OLD.outcome_reason
     OR NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.contract_id IS DISTINCT FROM OLD.contract_id
     OR NEW.notes IS DISTINCT FROM OLD.notes
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'QUOTATION_DECIDED_IMMUTABLE' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.nf_quotation_revision_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF auth.uid() IS NULL OR OLD.issued_at IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.quotation_id IS DISTINCT FROM OLD.quotation_id
     OR NEW.revision_number IS DISTINCT FROM OLD.revision_number
     OR NEW.value_minor IS DISTINCT FROM OLD.value_minor
     OR NEW.vat_bp IS DISTINCT FROM OLD.vat_bp
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.fx_rate_micro IS DISTINCT FROM OLD.fx_rate_micro
     OR NEW.valid_until IS DISTINCT FROM OLD.valid_until
     OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
     OR NEW.scope_summary IS DISTINCT FROM OLD.scope_summary
     OR NEW.change_reason IS DISTINCT FROM OLD.change_reason
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'ISSUED_QUOTATION_REVISION_IMMUTABLE' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

-- BEFORE triggers fire in name order: "evidence" runs before "lww".
DROP TRIGGER IF EXISTS trg_quotations_evidence ON public.quotations;
CREATE TRIGGER trg_quotations_evidence
  BEFORE UPDATE ON public.quotations
  FOR EACH ROW EXECUTE FUNCTION public.nf_quotation_guard();
DROP TRIGGER IF EXISTS trg_quotations_lww ON public.quotations;
CREATE TRIGGER trg_quotations_lww
  BEFORE UPDATE ON public.quotations
  FOR EACH ROW EXECUTE FUNCTION public.nf_lww_guard();

DROP TRIGGER IF EXISTS trg_quotation_revisions_evidence ON public.quotation_revisions;
CREATE TRIGGER trg_quotation_revisions_evidence
  BEFORE UPDATE ON public.quotation_revisions
  FOR EACH ROW EXECUTE FUNCTION public.nf_quotation_revision_guard();
DROP TRIGGER IF EXISTS trg_quotation_revisions_lww ON public.quotation_revisions;
CREATE TRIGGER trg_quotation_revisions_lww
  BEFORE UPDATE ON public.quotation_revisions
  FOR EACH ROW EXECUTE FUNCTION public.nf_lww_guard();

-- Make the new tables visible to the API straight away.
NOTIFY pgrst, 'reload schema';
