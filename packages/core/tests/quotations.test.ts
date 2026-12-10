import { describe, expect, it } from "vitest";
import {
  QUOTATION_EXPIRING_DAYS,
  quotationDaysLeft,
  quotationPipeline,
  quotationRevisionLabel,
  quotationStatus,
  quotationValue,
  quotationValueEgp,
  quotationWinRate,
  type QuotationFacts,
} from "../src/calc/quotations";
import { reportingValuation } from "../src/money/currencyValuation";

const TODAY = "2026-12-08";

type FactsInput = Partial<Omit<QuotationFacts, "latest">> & { latest?: Partial<NonNullable<QuotationFacts["latest"]>> | null };

function q(partial: FactsInput = {}): QuotationFacts {
  const latest = partial.latest === null ? null : {
    valueMinor: 100_000_00,
    currency: "EGP",
    fxRateMicro: 1_000_000,
    validUntil: "2026-12-31",
    issuedAt: "2026-12-01",
    ...partial.latest,
  };
  return { outcome: partial.outcome ?? null, outcomeDate: partial.outcomeDate ?? null, latest };
}

describe("quotation status", () => {
  it("is a draft until the latest revision is sent", () => {
    expect(quotationStatus(q({ latest: { issuedAt: null } }), TODAY)).toBe("DRAFT");
    expect(quotationStatus(q({ latest: null }), TODAY)).toBe("DRAFT");
  });

  it("is sent through its last valid day and expired from the day after", () => {
    expect(quotationStatus(q({ latest: { validUntil: TODAY } }), TODAY)).toBe("SENT");
    expect(quotationStatus(q({ latest: { validUntil: "2026-12-07" } }), TODAY)).toBe("EXPIRED");
  });

  it("a draft never expires: nothing was offered yet", () => {
    expect(quotationStatus(q({ latest: { issuedAt: null, validUntil: "2026-01-01" } }), TODAY)).toBe("DRAFT");
  });

  it("an outcome wins over everything the dates say", () => {
    for (const outcome of ["WON", "LOST", "CANCELLED"] as const) {
      expect(quotationStatus(q({ outcome, outcomeDate: TODAY, latest: { validUntil: "2026-01-01" } }), TODAY)).toBe(outcome);
    }
  });

  it("counts the days left only while sent", () => {
    expect(quotationDaysLeft(q({ latest: { validUntil: "2026-12-10" } }), TODAY)).toBe(2);
    expect(quotationDaysLeft(q({ latest: { validUntil: TODAY } }), TODAY)).toBe(0);
    expect(quotationDaysLeft(q({ latest: { validUntil: "2026-12-07" } }), TODAY)).toBeNull();
    expect(quotationDaysLeft(q({ outcome: "WON", outcomeDate: TODAY }), TODAY)).toBeNull();
  });

  it("labels revisions the way the office writes them", () => {
    expect(quotationRevisionLabel(0)).toBe("R00");
    expect(quotationRevisionLabel(3)).toBe("R03");
    expect(quotationRevisionLabel(12)).toBe("R12");
  });
});

describe("quotation pipeline", () => {
  it("adds only sent, still-valid quotations, converted to EGP", () => {
    const usd = q({ latest: { valueMinor: 1_000_00, currency: "USD", fxRateMicro: 50_000_000 } }); // $1,000 at 50 = EGP 50,000
    const pipeline = quotationPipeline([
      q(), // EGP 100,000, sent
      usd,
      q({ latest: { issuedAt: null } }), // draft
      q({ latest: { validUntil: "2026-11-30" } }), // expired
      q({ outcome: "WON", outcomeDate: TODAY }),
      q({ outcome: "LOST", outcomeDate: TODAY }),
    ], TODAY);
    expect(pipeline).toEqual({ currency: "EGP", openCount: 2, openValue: 150_000_00, expiringCount: 0, expiredCount: 1, draftCount: 1 });
    expect(quotationValueEgp(usd)).toBe(50_000_00);
  });

  it("values each quotation in the reporting currency, keeping face value when it already is", () => {
    // SAR reported at 13 EGP today; the quotation was priced at 12.85.
    const sar = reportingValuation("SAR", 13_000_000);
    const inSar = q({ latest: { valueMinor: 325_000_00, currency: "SAR", fxRateMicro: 12_850_000 } });
    const inEgp = q({ latest: { valueMinor: 130_000_00, currency: "EGP", fxRateMicro: 1_000_000 } });
    expect(quotationValue(inSar, sar)).toBe(325_000_00); // no round trip through two rates
    expect(quotationValue(inEgp, sar)).toBe(10_000_00); // EGP 130,000 at 13
    expect(quotationPipeline([inSar, inEgp], TODAY, sar)).toMatchObject({ currency: "SAR", openCount: 2, openValue: 335_000_00 });
    const won = q({ outcome: "WON", outcomeDate: TODAY, latest: { valueMinor: 325_000_00, currency: "SAR", fxRateMicro: 12_850_000 } });
    expect(quotationWinRate([won], null, null, sar)).toMatchObject({ currency: "SAR", wonValue: 325_000_00 });
    // The EGP default is unchanged.
    expect(quotationValue(inSar)).toBe(quotationValueEgp(inSar));
  });

  it("flags as expiring exactly those within the window", () => {
    const edge = q({ latest: { validUntil: "2026-12-22" } }); // 14 days left
    const beyond = q({ latest: { validUntil: "2026-12-23" } }); // 15 days left
    expect(QUOTATION_EXPIRING_DAYS).toBe(14);
    expect(quotationPipeline([edge, beyond], TODAY).expiringCount).toBe(1);
  });
});

describe("quotation win rate", () => {
  const decided = [
    q({ outcome: "WON", outcomeDate: "2026-11-10", latest: { valueMinor: 300_00 } }),
    q({ outcome: "LOST", outcomeDate: "2026-11-20", latest: { valueMinor: 100_00 } }),
    q({ outcome: "LOST", outcomeDate: "2026-10-05", latest: { valueMinor: 100_00 } }),
    q({ outcome: "CANCELLED", outcomeDate: "2026-11-15", latest: { valueMinor: 999_00 } }),
    q(), // open
  ];

  it("is won over won-plus-lost, by count and by value; cancelled is left out", () => {
    expect(quotationWinRate(decided, null, null)).toEqual({
      currency: "EGP", wonCount: 1, lostCount: 2, wonValue: 300_00, lostValue: 200_00,
      byCountBp: 3333, byValueBp: 6000,
    });
  });

  it("filters by outcome date, both bounds inclusive", () => {
    const november = quotationWinRate(decided, "2026-11-10", "2026-11-20");
    expect([november.wonCount, november.lostCount, november.byCountBp]).toEqual([1, 1, 5000]);
  });

  it("is zero, not a division error, when nothing was decided", () => {
    expect(quotationWinRate([q()], null, null)).toMatchObject({ byCountBp: 0, byValueBp: 0 });
  });
});
