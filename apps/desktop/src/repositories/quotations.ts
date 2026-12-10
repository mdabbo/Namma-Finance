import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QuotationFacts, QuotationOutcome } from "@mep/core";
import { execute, select, selectOne } from "../lib/db";
import { atomicCommand } from "../lib/atomic";
import { reserveNextNumberWithinExistingLock } from "./numbering";

/**
 * Quotations: price offers sent to a client before a contract exists (plan
 * step D3, docs/QUOTATIONS-DESIGN.md, migration 0011).
 *
 * Two writes span several rows and run in Rust, in one transaction each:
 *  - createQuotation (create_quotation_atomic): number + quotation + draft R00;
 *  - convertQuotation (convert_quotation_atomic): project (new or existing) +
 *    contract + its first revision + the WON outcome.
 * Everything else here is a single guarded statement. Sent revisions and
 * decided quotations are evidence; the migration's triggers refuse changes.
 */

export interface Quotation {
  id: number;
  number: string;
  clientId: number;
  clientName: string;
  title: string;
  discipline: string;
  projectType: string | null;
  country: string | null;
  city: string | null;
  contactName: string | null;
  outcome: QuotationOutcome | null;
  outcomeDate: string | null;
  outcomeReason: string | null;
  projectId: number | null;
  contractId: number | null;
  notes: string | null;
  createdAt: string;
  archivedAt: string | null;
  /** The newest revision, which is the one that counts. */
  latest: QuotationRevision | null;
}

export interface QuotationRevision {
  id: number;
  quotationId: number;
  revisionNumber: number;
  valueMinor: number;
  vatBp: number;
  currency: string;
  fxRateMicro: number;
  validUntil: string;
  issuedAt: string | null;
  scopeSummary: string | null;
  changeReason: string | null;
  createdAt: string;
}

interface QuotationRow {
  id: number; number: string; client_id: number; client_name: string | null; title: string; discipline: string;
  project_type: string | null; country: string | null; city: string | null; contact_name: string | null;
  outcome: QuotationOutcome | null; outcome_date: string | null; outcome_reason: string | null;
  project_id: number | null; contract_id: number | null; notes: string | null; created_at: string; archived_at: string | null;
  r_id: number | null; r_revision_number: number | null; r_value_minor: number | null; r_vat_bp: number | null;
  r_currency: string | null; r_fx_rate_micro: number | null; r_valid_until: string | null; r_issued_at: string | null;
  r_scope_summary: string | null; r_change_reason: string | null; r_created_at: string | null;
}

interface RevisionRow {
  id: number; quotation_id: number; revision_number: number; value_minor: number; vat_bp: number; currency: string;
  fx_rate_micro: number; valid_until: string; issued_at: string | null; scope_summary: string | null;
  change_reason: string | null; created_at: string;
}

const QUOTATION_SELECT = `
  SELECT q.*, c.name AS client_name,
         r.id AS r_id, r.revision_number AS r_revision_number, r.value_minor AS r_value_minor, r.vat_bp AS r_vat_bp,
         r.currency AS r_currency, r.fx_rate_micro AS r_fx_rate_micro, r.valid_until AS r_valid_until,
         r.issued_at AS r_issued_at, r.scope_summary AS r_scope_summary, r.change_reason AS r_change_reason,
         r.created_at AS r_created_at
  FROM quotations q
  JOIN clients c ON c.id = q.client_id
  LEFT JOIN quotation_revisions r ON r.quotation_id = q.id
    AND r.revision_number = (SELECT MAX(revision_number) FROM quotation_revisions WHERE quotation_id = q.id)`;

function toRevision(r: RevisionRow): QuotationRevision {
  return {
    id: r.id, quotationId: r.quotation_id, revisionNumber: r.revision_number, valueMinor: r.value_minor,
    vatBp: r.vat_bp, currency: r.currency, fxRateMicro: r.fx_rate_micro, validUntil: r.valid_until,
    issuedAt: r.issued_at, scopeSummary: r.scope_summary, changeReason: r.change_reason, createdAt: r.created_at,
  };
}

function toQuotation(r: QuotationRow): Quotation {
  return {
    id: r.id, number: r.number, clientId: r.client_id, clientName: r.client_name ?? "", title: r.title,
    discipline: r.discipline, projectType: r.project_type, country: r.country, city: r.city,
    contactName: r.contact_name, outcome: r.outcome, outcomeDate: r.outcome_date, outcomeReason: r.outcome_reason,
    projectId: r.project_id, contractId: r.contract_id, notes: r.notes, createdAt: r.created_at, archivedAt: r.archived_at,
    latest: r.r_id === null ? null : toRevision({
      id: r.r_id, quotation_id: r.id, revision_number: r.r_revision_number!, value_minor: r.r_value_minor!,
      vat_bp: r.r_vat_bp!, currency: r.r_currency!, fx_rate_micro: r.r_fx_rate_micro!, valid_until: r.r_valid_until!,
      issued_at: r.r_issued_at, scope_summary: r.r_scope_summary, change_reason: r.r_change_reason, created_at: r.r_created_at!,
    }),
  };
}

/** What the core figures (status, pipeline, win rate) need from a quotation. */
export function quotationFacts(q: Quotation): QuotationFacts {
  return { outcome: q.outcome, outcomeDate: q.outcomeDate, latest: q.latest };
}

export async function listQuotations(options: { includeArchived?: boolean; clientId?: number } = {}): Promise<Quotation[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (!options.includeArchived) where.push("q.archived_at IS NULL");
  if (options.clientId !== undefined) {
    params.push(options.clientId);
    where.push(`q.client_id = $${params.length}`);
  }
  const rows = await select<QuotationRow>(
    `${QUOTATION_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY q.created_at DESC, q.id DESC`,
    params,
  );
  return rows.map(toQuotation);
}

export async function getQuotation(id: number): Promise<Quotation | null> {
  const row = await selectOne<QuotationRow>(`${QUOTATION_SELECT} WHERE q.id = $1`, [id]);
  return row ? toQuotation(row) : null;
}

export async function listQuotationRevisions(quotationId: number): Promise<QuotationRevision[]> {
  const rows = await select<RevisionRow>(
    "SELECT * FROM quotation_revisions WHERE quotation_id=$1 ORDER BY revision_number",
    [quotationId],
  );
  return rows.map(toRevision);
}

// ─── writes ─────────────────────────────────────────────────────────────────

export interface QuotationTerms {
  valueMinor: number;
  vatBp: number;
  currency: string;
  /** EGP per major unit × 1,000,000; exactly 1,000,000 for EGP. */
  fxRateMicro: number;
  /** YYYY-MM-DD. */
  validUntil: string;
  scopeSummary: string | null;
}

export interface QuotationHeader {
  clientId: number;
  title: string;
  discipline: string;
  projectType: string | null;
  country: string | null;
  city: string | null;
  contactName: string | null;
  notes: string | null;
}

export type CreateQuotationInput = QuotationHeader & QuotationTerms & {
  /** The year the number is drawn from: QUO-<year>-NNNN. */
  year: number;
};

export interface ConvertQuotationInput {
  quotationId: number;
  /** Add the contract to this project of the same client; null creates a new project. */
  projectId: number | null;
  /** The new project's name; the quotation title when null. */
  projectName: string | null;
  /** YYYY-MM-DD: the contract's signed date and the outcome date. */
  signedDate: string;
}

export interface ConvertQuotationResult {
  projectId: number;
  contractId: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The same checks as validate_quotation_terms in lib.rs. */
export function validateQuotationTerms(terms: Pick<QuotationTerms, "valueMinor" | "vatBp" | "currency" | "fxRateMicro" | "validUntil">): void {
  if (!Number.isSafeInteger(terms.valueMinor) || terms.valueMinor < 0) throw new Error("QUOTATION_VALUE_INVALID");
  if (!Number.isInteger(terms.vatBp) || terms.vatBp < 0 || terms.vatBp > 10_000) throw new Error("QUOTATION_VAT_INVALID");
  if (!/^[A-Z]{3}$/.test(terms.currency)) throw new Error("QUOTATION_CURRENCY_INVALID");
  if (!Number.isSafeInteger(terms.fxRateMicro) || terms.fxRateMicro <= 0 || (terms.currency === "EGP" && terms.fxRateMicro !== 1_000_000)) {
    throw new Error("QUOTATION_FX_RATE_INVALID");
  }
  if (!ISO_DATE.test(terms.validUntil)) throw new Error("QUOTATION_VALID_UNTIL_INVALID");
}

/** Returns the new quotation's id. */
export function createQuotation(input: CreateQuotationInput): Promise<number> {
  return atomicCommand<number>("create_quotation_atomic", { input }, () => createQuotationDouble(input));
}

export function convertQuotation(input: ConvertQuotationInput): Promise<ConvertQuotationResult> {
  return atomicCommand<ConvertQuotationResult>("convert_quotation_atomic", { input }, () => convertQuotationDouble(input));
}

/** Edits the header of an open quotation. */
export async function updateQuotation(id: number, header: QuotationHeader): Promise<void> {
  if (!header.title.trim()) throw new Error("QUOTATION_TITLE_REQUIRED");
  const result = await execute(
    `UPDATE quotations SET client_id=$1, title=$2, discipline=$3, project_type=$4, country=$5, city=$6,
       contact_name=$7, notes=$8
     WHERE id=$9 AND outcome IS NULL AND archived_at IS NULL`,
    [header.clientId, header.title.trim(), header.discipline, header.projectType, header.country, header.city,
     header.contactName, header.notes, id],
  );
  if (result.rowsAffected !== 1) throw new Error("QUOTATION_NOT_EDITABLE");
}

/** Edits the latest revision while it is still a draft. */
export async function saveDraftRevision(revisionId: number, terms: QuotationTerms): Promise<void> {
  validateQuotationTerms(terms);
  const result = await execute(
    `UPDATE quotation_revisions SET value_minor=$1, vat_bp=$2, currency=$3, fx_rate_micro=$4, valid_until=$5, scope_summary=$6
     WHERE id=$7 AND issued_at IS NULL
       AND quotation_id IN (SELECT id FROM quotations WHERE outcome IS NULL AND archived_at IS NULL)`,
    [terms.valueMinor, terms.vatBp, terms.currency, terms.fxRateMicro, terms.validUntil, terms.scopeSummary, revisionId],
  );
  if (result.rowsAffected !== 1) throw new Error("QUOTATION_REVISION_NOT_EDITABLE");
}

/** Marks the latest revision as sent to the client. From now on it is evidence. */
export async function issueRevision(revisionId: number, issuedOn: string): Promise<void> {
  if (!ISO_DATE.test(issuedOn)) throw new Error("QUOTATION_ISSUE_DATE_INVALID");
  const result = await execute(
    `UPDATE quotation_revisions SET issued_at=$1
     WHERE id=$2 AND issued_at IS NULL
       AND revision_number = (SELECT MAX(revision_number) FROM quotation_revisions r WHERE r.quotation_id = quotation_revisions.quotation_id)
       AND quotation_id IN (SELECT id FROM quotations WHERE outcome IS NULL AND archived_at IS NULL)`,
    [issuedOn, revisionId],
  );
  if (result.rowsAffected !== 1) throw new Error("QUOTATION_REVISION_NOT_ISSUABLE");
}

/**
 * Starts the next revision (R01, R02 …) after the latest one was sent. One
 * statement: the number is computed and the preconditions checked in the same
 * INSERT, so two clicks cannot create two R01s.
 */
export async function startNextRevision(quotationId: number, terms: QuotationTerms, changeReason: string): Promise<number> {
  validateQuotationTerms(terms);
  const reason = changeReason.trim();
  if (!reason) throw new Error("QUOTATION_CHANGE_REASON_REQUIRED");
  const result = await execute(
    `INSERT INTO quotation_revisions (quotation_id, revision_number, value_minor, vat_bp, currency, fx_rate_micro,
        valid_until, scope_summary, change_reason, created_by)
     SELECT q.id, latest.revision_number + 1, $2, $3, $4, $5, $6, $7, $8,
            COALESCE(NULLIF((SELECT value FROM settings WHERE key='sync_email'),''),'DESKTOP')
     FROM quotations q
     JOIN quotation_revisions latest ON latest.quotation_id = q.id
       AND latest.revision_number = (SELECT MAX(revision_number) FROM quotation_revisions WHERE quotation_id = q.id)
     WHERE q.id = $1 AND q.outcome IS NULL AND q.archived_at IS NULL AND latest.issued_at IS NOT NULL`,
    [quotationId, terms.valueMinor, terms.vatBp, terms.currency, terms.fxRateMicro, terms.validUntil, terms.scopeSummary, reason],
  );
  if (result.rowsAffected !== 1) throw new Error("QUOTATION_REVISION_NOT_STARTABLE");
  return result.lastInsertId ?? 0;
}

/** Records a quotation as lost or cancelled. Winning goes through convertQuotation. */
export async function recordQuotationOutcome(id: number, outcome: Exclude<QuotationOutcome, "WON">, date: string, reason: string): Promise<void> {
  if (!ISO_DATE.test(date)) throw new Error("QUOTATION_OUTCOME_DATE_INVALID");
  const why = reason.trim();
  if (!why) throw new Error("QUOTATION_OUTCOME_REASON_REQUIRED");
  const result = await execute(
    "UPDATE quotations SET outcome=$1, outcome_date=$2, outcome_reason=$3 WHERE id=$4 AND outcome IS NULL AND archived_at IS NULL",
    [outcome, date, why, id],
  );
  if (result.rowsAffected !== 1) throw new Error("QUOTATION_ALREADY_DECIDED");
}

export async function archiveQuotation(id: number, reason: string): Promise<void> {
  const why = reason.trim();
  if (!why) throw new Error("ARCHIVE_REASON_REQUIRED");
  const result = await execute(
    `UPDATE quotations SET archived_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), archive_reason=$1,
       archived_by=COALESCE(NULLIF((SELECT value FROM settings WHERE key='sync_email'),''),'DESKTOP')
     WHERE id=$2 AND archived_at IS NULL`,
    [why, id],
  );
  if (result.rowsAffected !== 1) throw new Error("QUOTATION_NOT_FOUND");
}

// ─── hooks ──────────────────────────────────────────────────────────────────

export function useQuotations(options: { includeArchived?: boolean; clientId?: number } = {}) {
  return useQuery({ queryKey: ["quotations", options], queryFn: () => listQuotations(options) });
}

export function useQuotation(id: number | null) {
  return useQuery({ queryKey: ["quotations", "one", id], queryFn: () => getQuotation(id!), enabled: id !== null });
}

export function useQuotationRevisions(quotationId: number | null) {
  return useQuery({
    queryKey: ["quotations", "revisions", quotationId],
    queryFn: () => listQuotationRevisions(quotationId!),
    enabled: quotationId !== null,
  });
}

export function useQuotationMutations() {
  const qc = useQueryClient();
  const invalidate = () => void qc.invalidateQueries({ queryKey: ["quotations"] });
  const invalidateWon = () => {
    invalidate();
    void qc.invalidateQueries({ queryKey: ["projects"] });
    void qc.invalidateQueries({ queryKey: ["contracts"] });
    void qc.invalidateQueries({ queryKey: ["financials"] });
  };
  return {
    create: useMutation({ mutationFn: createQuotation, onSuccess: invalidate }),
    update: useMutation({ mutationFn: (v: { id: number; header: QuotationHeader }) => updateQuotation(v.id, v.header), onSuccess: invalidate }),
    saveDraft: useMutation({ mutationFn: (v: { revisionId: number; terms: QuotationTerms }) => saveDraftRevision(v.revisionId, v.terms), onSuccess: invalidate }),
    issue: useMutation({ mutationFn: (v: { revisionId: number; issuedOn: string }) => issueRevision(v.revisionId, v.issuedOn), onSuccess: invalidate }),
    nextRevision: useMutation({ mutationFn: (v: { quotationId: number; terms: QuotationTerms; reason: string }) => startNextRevision(v.quotationId, v.terms, v.reason), onSuccess: invalidate }),
    recordOutcome: useMutation({
      mutationFn: (v: { id: number; outcome: Exclude<QuotationOutcome, "WON">; date: string; reason: string }) => recordQuotationOutcome(v.id, v.outcome, v.date, v.reason),
      onSuccess: invalidate,
    }),
    convert: useMutation({ mutationFn: convertQuotation, onSuccess: invalidateWon }),
    archive: useMutation({ mutationFn: (v: { id: number; reason: string }) => archiveQuotation(v.id, v.reason), onSuccess: invalidate }),
  };
}

// ─── test doubles: the same rules as lib.rs, for the vitest harness ──────────

const CREATED_BY = "COALESCE(NULLIF((SELECT value FROM settings WHERE key='sync_email'),''),'DESKTOP')";

async function numberPrefix(key: string, fallback: string): Promise<string> {
  const row = await selectOne<{ value: string }>("SELECT value FROM settings WHERE key=$1", [key]);
  return row?.value?.trim() ? row.value : fallback;
}

async function createQuotationDouble(input: CreateQuotationInput): Promise<number> {
  const title = input.title.trim();
  if (!title) throw new Error("QUOTATION_TITLE_REQUIRED");
  validateQuotationTerms(input);
  const client = await selectOne<{ archived_at: string | null }>("SELECT archived_at FROM clients WHERE id=$1", [input.clientId]);
  if (!client) throw new Error("QUOTATION_CLIENT_NOT_FOUND");
  if (client.archived_at) throw new Error("QUOTATION_CLIENT_ARCHIVED");
  const number = await reserveNextNumberWithinExistingLock("QUOTATION", await numberPrefix("quotation_number_prefix", "QUO"), new Date(Date.UTC(input.year, 0, 1)));
  const inserted = await execute(
    `INSERT INTO quotations (number,client_id,title,discipline,project_type,country,city,contact_name,notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [number, input.clientId, title, input.discipline, input.projectType, input.country, input.city, input.contactName, input.notes],
  );
  const id = inserted.lastInsertId ?? 0;
  await execute(
    `INSERT INTO quotation_revisions (quotation_id,revision_number,value_minor,vat_bp,currency,fx_rate_micro,valid_until,scope_summary,created_by)
     VALUES ($1,0,$2,$3,$4,$5,$6,$7,${CREATED_BY})`,
    [id, input.valueMinor, input.vatBp, input.currency, input.fxRateMicro, input.validUntil, input.scopeSummary],
  );
  return id;
}

async function convertQuotationDouble(input: ConvertQuotationInput): Promise<ConvertQuotationResult> {
  if (!ISO_DATE.test(input.signedDate)) throw new Error("QUOTATION_SIGNED_DATE_INVALID");
  const year = Number(input.signedDate.slice(0, 4));
  const quotation = await selectOne<{ number: string; client_id: number; title: string; discipline: string; project_type: string | null; country: string | null; city: string | null; outcome: string | null; archived_at: string | null }>(
    "SELECT number,client_id,title,discipline,project_type,country,city,outcome,archived_at FROM quotations WHERE id=$1",
    [input.quotationId],
  );
  if (!quotation) throw new Error("QUOTATION_NOT_FOUND");
  if (quotation.outcome !== null) throw new Error("QUOTATION_ALREADY_DECIDED");
  if (quotation.archived_at) throw new Error("QUOTATION_ARCHIVED");
  const latest = await selectOne<{ value_minor: number; vat_bp: number; currency: string; fx_rate_micro: number; issued_at: string | null; scope_summary: string | null }>(
    "SELECT value_minor,vat_bp,currency,fx_rate_micro,issued_at,scope_summary FROM quotation_revisions WHERE quotation_id=$1 ORDER BY revision_number DESC LIMIT 1",
    [input.quotationId],
  );
  if (!latest || latest.issued_at === null) throw new Error("QUOTATION_NOT_ISSUED");

  let projectId: number;
  let projectCurrency: string;
  let projectFx: number;
  if (input.projectId !== null) {
    const project = await selectOne<{ client_id: number; currency: string; fx_rate_micro: number; archived_at: string | null }>(
      "SELECT client_id,currency,fx_rate_micro,archived_at FROM projects WHERE id=$1",
      [input.projectId],
    );
    if (!project) throw new Error("QUOTATION_PROJECT_NOT_FOUND");
    if (project.archived_at) throw new Error("QUOTATION_PROJECT_ARCHIVED");
    if (project.client_id !== quotation.client_id) throw new Error("QUOTATION_PROJECT_CLIENT_MISMATCH");
    if (project.currency !== latest.currency) throw new Error("QUOTATION_CURRENCY_MISMATCH");
    projectId = input.projectId;
    projectCurrency = project.currency;
    projectFx = project.fx_rate_micro;
  } else {
    const name = input.projectName?.trim() || quotation.title;
    const code = await reserveNextNumberWithinExistingLock("PROJECT", await numberPrefix("project_code_prefix", "PRJ"), new Date(Date.UTC(year, 0, 1)));
    const inserted = await execute(
      `INSERT INTO projects (code,name,client_id,country,city,discipline,project_type,status,currency,fx_rate_micro,start_date,progress_bp,description)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'ACTIVE',$8,$9,$10,0,$11)`,
      [code, name, quotation.client_id, quotation.country, quotation.city, quotation.discipline, quotation.project_type,
       latest.currency, latest.fx_rate_micro, input.signedDate, latest.scope_summary],
    );
    projectId = inserted.lastInsertId ?? 0;
    projectCurrency = latest.currency;
    projectFx = latest.fx_rate_micro;
  }

  const contractNumber = await reserveNextNumberWithinExistingLock("CONTRACT", await numberPrefix("contract_number_prefix", "CON"), new Date(Date.UTC(year, 0, 1)));
  const contract = await execute(
    "INSERT INTO contracts (project_id,number,title,value_minor,vat_bp,signed_date,notes) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [projectId, contractNumber, quotation.title, latest.value_minor, latest.vat_bp, input.signedDate, `From quotation ${quotation.number}`],
  );
  const contractId = contract.lastInsertId ?? 0;
  await execute(
    `INSERT INTO contract_revisions (contract_id,revision_number,effective_date,contract_value_minor,vat_bp,retention_bp,withholding_bp,advance_minor,advance_recovery_method,payment_terms_days,currency,fx_rate_micro,reason,approved_at)
     SELECT id,1,$1,value_minor,vat_bp,retention_bp,withholding_bp,advance_minor,advance_recovery_method,payment_terms_days,$2,$3,'Initial contract terms',datetime('now')
     FROM contracts WHERE id=$4`,
    [input.signedDate, projectCurrency, projectFx, contractId],
  );
  const decided = await execute(
    "UPDATE quotations SET outcome='WON', outcome_date=$1, project_id=$2, contract_id=$3 WHERE id=$4 AND outcome IS NULL",
    [input.signedDate, projectId, contractId, input.quotationId],
  );
  if (decided.rowsAffected !== 1) throw new Error("QUOTATION_ALREADY_DECIDED");
  return { projectId, contractId };
}
