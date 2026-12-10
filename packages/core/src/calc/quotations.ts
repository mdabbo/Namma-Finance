/**
 * Quotations (plan step D3, docs/QUOTATIONS-DESIGN.md): price offers sent to a
 * client before a contract exists. Pure functions only: the status a quotation
 * shows, the pipeline value, the win rate and what expires soon.
 *
 * A quotation never feeds profit, receivables or any financial report. These
 * figures are a sales view, kept apart from the contract figures on purpose.
 */

import { addMinor, ratioBp, toEgpPiasters } from "../money/money";
import { EGP_VALUATION, type CurrencyValuation } from "../money/currencyValuation";

export type QuotationOutcome = "WON" | "LOST" | "CANCELLED";

/** What the app shows. Only the outcome is stored; the rest is derived. */
export type QuotationStatus = "DRAFT" | "SENT" | "EXPIRED" | QuotationOutcome;

export const QUOTATION_STATUSES: readonly QuotationStatus[] = ["DRAFT", "SENT", "EXPIRED", "WON", "LOST", "CANCELLED"];

/** The parts of a quotation and its latest revision the figures need. */
export interface QuotationFacts {
  outcome: QuotationOutcome | null;
  /** YYYY-MM-DD, set with the outcome. */
  outcomeDate: string | null;
  /** The newest revision; null only for a quotation still being pulled by sync. */
  latest: {
    valueMinor: number;
    currency: string;
    fxRateMicro: number;
    /** YYYY-MM-DD. */
    validUntil: string;
    issuedAt: string | null;
  } | null;
}

/** Days the "expiring soon" list looks ahead. */
export const QUOTATION_EXPIRING_DAYS = 14;

function dayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / 86_400_000);
}

/**
 * The status a quotation shows on `today` (YYYY-MM-DD). A quotation is valid
 * through its `validUntil` day and expired from the day after.
 */
export function quotationStatus(q: QuotationFacts, today: string): QuotationStatus {
  if (q.outcome) return q.outcome;
  if (!q.latest || q.latest.issuedAt === null) return "DRAFT";
  return dayNumber(q.latest.validUntil) < dayNumber(today) ? "EXPIRED" : "SENT";
}

/** Days left before a sent quotation expires (0 on its last valid day); null otherwise. */
export function quotationDaysLeft(q: QuotationFacts, today: string): number | null {
  if (quotationStatus(q, today) !== "SENT") return null;
  return dayNumber(q.latest!.validUntil) - dayNumber(today);
}

/** The latest revision's value in EGP piasters (0 for a quotation with no revision yet). */
export function quotationValueEgp(q: QuotationFacts): number {
  if (!q.latest) return 0;
  return toEgpPiasters(q.latest.valueMinor, q.latest.currency, q.latest.fxRateMicro);
}

/**
 * The latest revision's value in `valuation`'s currency: face value when the
 * quotation is already in that currency, otherwise through the EGP pivot at
 * the revision's own stored rate (0 with no revision yet).
 */
export function quotationValue(q: QuotationFacts, valuation: CurrencyValuation = EGP_VALUATION): number {
  if (!q.latest) return 0;
  return valuation.value(q.latest.valueMinor, q.latest.currency, q.latest.fxRateMicro);
}

export interface QuotationPipeline {
  /** The currency every value below is expressed in. */
  currency: string;
  /** Sent and still valid: what the office is waiting to hear about. */
  openCount: number;
  openValue: number;
  /** Sent, valid, and expiring within QUOTATION_EXPIRING_DAYS. */
  expiringCount: number;
  expiredCount: number;
  draftCount: number;
}

export function quotationPipeline(
  quotations: readonly QuotationFacts[],
  today: string,
  valuation: CurrencyValuation = EGP_VALUATION,
): QuotationPipeline {
  const result: QuotationPipeline = { currency: valuation.currency, openCount: 0, openValue: 0, expiringCount: 0, expiredCount: 0, draftCount: 0 };
  for (const q of quotations) {
    const status = quotationStatus(q, today);
    if (status === "SENT") {
      result.openCount += 1;
      result.openValue = addMinor(result.openValue, quotationValue(q, valuation));
      if (quotationDaysLeft(q, today)! <= QUOTATION_EXPIRING_DAYS) result.expiringCount += 1;
    } else if (status === "EXPIRED") {
      result.expiredCount += 1;
    } else if (status === "DRAFT") {
      result.draftCount += 1;
    }
  }
  return result;
}

export interface QuotationWinRate {
  /** The currency the values are expressed in. */
  currency: string;
  wonCount: number;
  lostCount: number;
  wonValue: number;
  lostValue: number;
  /** won ÷ (won + lost), in basis points; 0 when nothing was decided. */
  byCountBp: number;
  byValueBp: number;
}

/**
 * Win rate over quotations decided between `from` and `to` (inclusive,
 * YYYY-MM-DD, by outcome date; either bound may be null). Cancelled quotations
 * are left out: the client withdrew, nobody won or lost.
 */
export function quotationWinRate(
  quotations: readonly QuotationFacts[],
  from: string | null,
  to: string | null,
  valuation: CurrencyValuation = EGP_VALUATION,
): QuotationWinRate {
  let wonCount = 0, lostCount = 0, wonValue = 0, lostValue = 0;
  const lo = from ? dayNumber(from) : -Infinity;
  const hi = to ? dayNumber(to) : Infinity;
  for (const q of quotations) {
    if (q.outcome !== "WON" && q.outcome !== "LOST") continue;
    if (!q.outcomeDate) continue;
    const day = dayNumber(q.outcomeDate);
    if (day < lo || day > hi) continue;
    if (q.outcome === "WON") {
      wonCount += 1;
      wonValue = addMinor(wonValue, quotationValue(q, valuation));
    } else {
      lostCount += 1;
      lostValue = addMinor(lostValue, quotationValue(q, valuation));
    }
  }
  return {
    currency: valuation.currency,
    wonCount,
    lostCount,
    wonValue,
    lostValue,
    byCountBp: ratioBp(wonCount, wonCount + lostCount),
    byValueBp: ratioBp(wonValue, addMinor(wonValue, lostValue)),
  };
}

/** "R00", "R01" … as the office writes revisions. */
export function quotationRevisionLabel(revisionNumber: number): string {
  return `R${String(revisionNumber).padStart(2, "0")}`;
}
