import { useMemo } from "react";
import { quotationPipeline, quotationWinRate, type QuotationPipeline, type QuotationWinRate } from "@mep/core";
import { useReportingValuation } from "../../lib/baseCurrency";
import { todayIso } from "../../lib/format";
import { quotationFacts, type Quotation } from "../../repositories/quotations";

export interface QuotationFigures {
  pipeline: QuotationPipeline;
  /** Decided this calendar year (by outcome date). */
  winRate: QuotationWinRate;
  year: string;
}

/**
 * Pipeline and win rate for the quotations given, valued in the user's
 * reporting currency the same way as every other consolidated figure: a
 * quotation already in that currency counts at face value.
 *
 * Archived quotations are left out. `null` until the reporting rate has
 * loaded, or when the reporting currency has no rate at all — the caller shows
 * "—" rather than a figure valued at a guessed rate.
 */
export function useQuotationFigures(quotations: readonly Quotation[]): QuotationFigures | null {
  const { valuation } = useReportingValuation();
  const today = todayIso();
  return useMemo(() => {
    if (!valuation) return null;
    const live = quotations.filter((q) => !q.archivedAt).map(quotationFacts);
    const year = today.slice(0, 4);
    return {
      pipeline: quotationPipeline(live, today, valuation),
      winRate: quotationWinRate(live, `${year}-01-01`, `${year}-12-31`, valuation),
      year,
    };
  }, [quotations, valuation, today]);
}
