import type { TFunction } from "i18next";
import { QUOTATION_STATUSES, addMinor, applyBp, quotationStatus, type QuotationStatus } from "@mep/core";
import { quotationFacts, type Quotation, type QuotationTerms } from "../../repositories/quotations";

/**
 * Pure helpers behind the quotation screens (plan step D3, PR 2): what each
 * status looks like, which actions a quotation offers in its current state,
 * how the list filters, and how a refused write is explained. Kept apart from
 * the components so they are tested without rendering anything.
 */

export type BadgeTone = "neutral" | "info" | "success" | "warning" | "danger";

export const QUOTATION_STATUS_TONES: Readonly<Record<QuotationStatus, BadgeTone>> = {
  DRAFT: "neutral",
  SENT: "info",
  EXPIRED: "warning",
  WON: "success",
  LOST: "danger",
  CANCELLED: "neutral",
};

export function isQuotationStatus(value: string): value is QuotationStatus {
  return (QUOTATION_STATUSES as readonly string[]).includes(value);
}

export function statusOf(q: Quotation, today: string): QuotationStatus {
  return quotationStatus(quotationFacts(q), today);
}

export function filterQuotations(quotations: readonly Quotation[], status: QuotationStatus | "", today: string): Quotation[] {
  return status === "" ? [...quotations] : quotations.filter((q) => statusOf(q, today) === status);
}

/**
 * What can be done to a quotation right now. Mirrors the repository's guards
 * so the screen never offers a write the database would refuse; the guards
 * still decide.
 */
export interface QuotationActions {
  editDetails: boolean;
  editDraft: boolean;
  markSent: boolean;
  newRevision: boolean;
  /** Win it: turn the sent offer into a contract (the conversion dialog). */
  markWon: boolean;
  markLostOrCancelled: boolean;
  archive: boolean;
}

export function quotationActions(q: Quotation): QuotationActions {
  const open = q.outcome === null && q.archivedAt === null;
  const latestIsDraft = q.latest !== null && q.latest.issuedAt === null;
  const latestIsSent = q.latest !== null && q.latest.issuedAt !== null;
  return {
    editDetails: open,
    editDraft: open && latestIsDraft,
    markSent: open && latestIsDraft,
    newRevision: open && latestIsSent,
    // Expired counts: a client may accept an offer after its date passed.
    markWon: open && latestIsSent,
    markLostOrCancelled: open,
    archive: q.archivedAt === null,
  };
}

/** Every refusal the quotation writes can raise, by code. */
export const QUOTATION_ERROR_CODES = [
  "QUOTATION_TITLE_REQUIRED",
  "QUOTATION_VALUE_INVALID",
  "QUOTATION_VAT_INVALID",
  "QUOTATION_CURRENCY_INVALID",
  "QUOTATION_FX_RATE_INVALID",
  "QUOTATION_VALID_UNTIL_INVALID",
  "QUOTATION_CLIENT_NOT_FOUND",
  "QUOTATION_CLIENT_ARCHIVED",
  "QUOTATION_NOT_FOUND",
  "QUOTATION_ARCHIVED",
  "QUOTATION_NOT_EDITABLE",
  "QUOTATION_REVISION_NOT_EDITABLE",
  "QUOTATION_REVISION_NOT_ISSUABLE",
  "QUOTATION_REVISION_NOT_STARTABLE",
  "QUOTATION_CHANGE_REASON_REQUIRED",
  "QUOTATION_ISSUE_DATE_INVALID",
  "QUOTATION_ALREADY_DECIDED",
  "QUOTATION_OUTCOME_DATE_INVALID",
  "QUOTATION_OUTCOME_REASON_REQUIRED",
  "QUOTATION_NOT_ISSUED",
  "QUOTATION_SIGNED_DATE_INVALID",
  "QUOTATION_PROJECT_NOT_FOUND",
  "QUOTATION_PROJECT_ARCHIVED",
  "QUOTATION_PROJECT_CLIENT_MISMATCH",
  "QUOTATION_CURRENCY_MISMATCH",
  "QUOTATION_DECIDED_IMMUTABLE",
  "ISSUED_QUOTATION_REVISION_IMMUTABLE",
  "ARCHIVE_REASON_REQUIRED",
] as const;

/**
 * The code inside an error. A database trigger's code arrives wrapped in the
 * driver's message ("error returned from database: ... QUOTATION_..."), so the
 * longest known code found anywhere in the text wins.
 */
export function quotationErrorCode(error: unknown): string | null {
  const text = error instanceof Error ? error.message : String(error ?? "");
  const found = QUOTATION_ERROR_CODES.filter((code) => text.includes(code));
  return found.sort((a, b) => b.length - a.length)[0] ?? null;
}

export function quotationErrorMessage(t: TFunction, error: unknown): string {
  const code = quotationErrorCode(error);
  if (code) return t(`quotations.errors.${code}`);
  const text = error instanceof Error ? error.message : String(error ?? "");
  return t("quotations.errors.unknown", { detail: text });
}

/** YYYY-MM-DD, `days` after `iso` (UTC calendar arithmetic). */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

/** A new quotation is valid for 30 days unless the office says otherwise. */
export const DEFAULT_VALIDITY_DAYS = 30;

export interface TermsFormErrors {
  valueMinor?: string;
  vatBp?: string;
  fxRateMicro?: string;
  validUntil?: string;
}

/** The checks the form can make before asking the database. Keys are i18n keys. */
export function termsFormErrors(terms: Pick<QuotationTerms, "valueMinor" | "vatBp" | "currency" | "fxRateMicro" | "validUntil">): TermsFormErrors {
  const errors: TermsFormErrors = {};
  if (!Number.isSafeInteger(terms.valueMinor) || terms.valueMinor <= 0) errors.valueMinor = "quotations.form.valueRequired";
  if (!Number.isInteger(terms.vatBp) || terms.vatBp < 0 || terms.vatBp > 10_000) errors.vatBp = "quotations.errors.QUOTATION_VAT_INVALID";
  if (terms.currency !== "EGP" && (!Number.isSafeInteger(terms.fxRateMicro) || terms.fxRateMicro <= 0)) {
    errors.fxRateMicro = "quotations.errors.QUOTATION_FX_RATE_INVALID";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(terms.validUntil)) errors.validUntil = "quotations.errors.QUOTATION_VALID_UNTIL_INVALID";
  return errors;
}

/** Value including VAT, in the quotation's own currency. */
export function totalWithVatMinor(valueMinor: number, vatBp: number): number {
  return addMinor(valueMinor, applyBp(valueMinor, vatBp));
}

// ─── conversion (Won) ───────────────────────────────────────────────────────

/** The parts of a project the conversion dialog needs. */
export interface ConversionProjectCandidate {
  id: number;
  clientId: number;
  currency: string;
  archivedAt: string | null;
}

/**
 * Projects the contract may be added to: the quotation's client, not
 * archived, and in the quotation's currency — a contract takes its project's
 * currency, so a mismatch would silently reprice the offer. The same checks
 * as convert_quotation_atomic.
 */
export function conversionProjects<P extends ConversionProjectCandidate>(projects: readonly P[], quotation: Quotation): P[] {
  const currency = quotation.latest?.currency;
  return projects.filter((p) => p.clientId === quotation.clientId && p.archivedAt === null && p.currency === currency);
}

export type ConversionTarget = { kind: "new"; projectName: string } | { kind: "existing"; projectId: number | null };

export interface ConversionFormErrors {
  project?: string;
  signedDate?: string;
}

/** Translation keys for what is missing before the conversion can be sent. */
export function conversionFormErrors(target: ConversionTarget, signedDate: string): ConversionFormErrors {
  const errors: ConversionFormErrors = {};
  if (target.kind === "existing" && target.projectId === null) errors.project = "quotations.won.projectRequired";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(signedDate)) errors.signedDate = "quotations.errors.QUOTATION_SIGNED_DATE_INVALID";
  return errors;
}
