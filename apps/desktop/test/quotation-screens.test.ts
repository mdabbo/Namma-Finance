import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import i18next from "i18next";
import { QUOTATION_STATUSES } from "@mep/core";
import { ar, en } from "@mep/core/i18n";
import type { Quotation, QuotationRevision } from "../src/repositories/quotations";
import {
  QUOTATION_ERROR_CODES,
  QUOTATION_STATUS_TONES,
  addDays,
  conversionFormErrors,
  conversionProjects,
  filterQuotations,
  isQuotationStatus,
  quotationActions,
  quotationErrorCode,
  quotationErrorMessage,
  termsFormErrors,
  totalWithVatMinor,
} from "../src/features/quotations/quotationModel";

/**
 * The rules behind the quotation screens (plan step D3, PR 2): which actions a
 * quotation offers in each state, how the list filters by worked-out status,
 * how a refused write is explained, and that every string the screens use
 * exists in English and Arabic.
 */

const TODAY = "2026-12-09";

function revision(overrides: Partial<QuotationRevision> = {}): QuotationRevision {
  return {
    id: 1, quotationId: 1, revisionNumber: 0, valueMinor: 250_000_00, vatBp: 1400, currency: "EGP", fxRateMicro: 1_000_000,
    validUntil: "2026-12-31", issuedAt: null, scopeSummary: null, changeReason: null, createdAt: "2026-12-01 10:00:00",
    ...overrides,
  };
}

function quotation(overrides: Partial<Quotation> = {}): Quotation {
  return {
    id: 1, number: "QUO-2026-0001", clientId: 1, clientName: "Client", title: "MEP design", discipline: "MULTI", projectType: null,
    country: null, city: null, contactName: null, outcome: null, outcomeDate: null, outcomeReason: null, projectId: null,
    contractId: null, notes: null, createdAt: "2026-12-01 10:00:00", archivedAt: null, latest: revision(),
    ...overrides,
  };
}

const sent = (overrides: Partial<QuotationRevision> = {}) => revision({ issuedAt: "2026-12-02", ...overrides });

describe("what a quotation offers in each state", () => {
  it("a draft can be edited and sent, but has nothing to revise yet", () => {
    expect(quotationActions(quotation())).toEqual({
      editDetails: true, editDraft: true, markSent: true, newRevision: false, markWon: false, markLostOrCancelled: true, archive: true,
    });
  });

  it("a sent quotation is revised, never edited, and cannot be sent twice", () => {
    expect(quotationActions(quotation({ latest: sent() }))).toEqual({
      editDetails: true, editDraft: false, markSent: false, newRevision: true, markWon: true, markLostOrCancelled: true, archive: true,
    });
  });

  it("a decided quotation offers nothing but archiving", () => {
    for (const outcome of ["WON", "LOST", "CANCELLED"] as const) {
      expect(quotationActions(quotation({ outcome, outcomeDate: TODAY, latest: sent() }))).toEqual({
        editDetails: false, editDraft: false, markSent: false, newRevision: false, markWon: false, markLostOrCancelled: false, archive: true,
      });
    }
  });

  it("an expired quotation can still be won: the client may accept late", () => {
    const expired = quotation({ latest: sent({ validUntil: "2026-11-30" }) });
    expect(quotationActions(expired).markWon).toBe(true);
  });

  it("an archived quotation offers nothing at all", () => {
    const actions = quotationActions(quotation({ archivedAt: "2026-12-05", latest: sent() }));
    expect(Object.values(actions).every((allowed) => !allowed)).toBe(true);
  });
});

describe("the list's status filter", () => {
  const rows = [
    quotation({ id: 1 }),
    quotation({ id: 2, latest: sent() }),
    quotation({ id: 3, latest: sent({ validUntil: "2026-11-30" }) }),
    quotation({ id: 4, latest: sent(), outcome: "LOST", outcomeDate: TODAY, outcomeReason: "Price" }),
  ];

  it("filters by the worked-out status, and shows everything with no filter", () => {
    expect(filterQuotations(rows, "", TODAY).map((q) => q.id)).toEqual([1, 2, 3, 4]);
    expect(filterQuotations(rows, "DRAFT", TODAY).map((q) => q.id)).toEqual([1]);
    expect(filterQuotations(rows, "SENT", TODAY).map((q) => q.id)).toEqual([2]);
    expect(filterQuotations(rows, "EXPIRED", TODAY).map((q) => q.id)).toEqual([3]);
    expect(filterQuotations(rows, "LOST", TODAY).map((q) => q.id)).toEqual([4]);
  });

  it("accepts only real statuses from a saved view", () => {
    for (const status of QUOTATION_STATUSES) expect(isQuotationStatus(status)).toBe(true);
    expect(isQuotationStatus("ACTIVE")).toBe(false);
    expect(isQuotationStatus("")).toBe(false);
  });

  it("gives every status a badge tone", () => {
    for (const status of QUOTATION_STATUSES) expect(QUOTATION_STATUS_TONES[status]).toBeDefined();
  });
});

describe("explaining a refused write", () => {
  it("finds the code inside a database message, preferring the longest match", () => {
    expect(quotationErrorCode(new Error("QUOTATION_NOT_EDITABLE"))).toBe("QUOTATION_NOT_EDITABLE");
    expect(quotationErrorCode(new Error("error returned from database: (code: 1811) ISSUED_QUOTATION_REVISION_IMMUTABLE")))
      .toBe("ISSUED_QUOTATION_REVISION_IMMUTABLE");
    expect(quotationErrorCode("QUOTATION_REVISION_NOT_EDITABLE")).toBe("QUOTATION_REVISION_NOT_EDITABLE");
    expect(quotationErrorCode(new Error("disk I/O error"))).toBeNull();
  });

  it("shows a translated message, and the raw text when the code is unknown", async () => {
    const t = i18next.createInstance();
    await t.init({ lng: "en", resources: { en: { translation: en } }, interpolation: { escapeValue: false } });
    expect(quotationErrorMessage(t.t, new Error("QUOTATION_ALREADY_DECIDED"))).toBe("This quotation has already been decided.");
    expect(quotationErrorMessage(t.t, new Error("disk I/O error"))).toBe("The change was not saved: disk I/O error");
  });

  it("has a message in both languages for every code", () => {
    for (const code of QUOTATION_ERROR_CODES) {
      expect(en.quotations.errors[code], `en ${code}`).toBeTruthy();
      expect(ar.quotations.errors[code], `ar ${code}`).toBeTruthy();
    }
  });
});

describe("the terms form", () => {
  const good = { valueMinor: 100_00, vatBp: 1400, currency: "EGP", fxRateMicro: 1_000_000, validUntil: "2026-12-31" };

  it("accepts sensible terms", () => {
    expect(termsFormErrors(good)).toEqual({});
  });

  it("asks for a value, a valid VAT, a rate for foreign currency and a date", () => {
    expect(termsFormErrors({ ...good, valueMinor: 0 })).toHaveProperty("valueMinor");
    expect(termsFormErrors({ ...good, vatBp: 10_001 })).toHaveProperty("vatBp");
    expect(termsFormErrors({ ...good, currency: "USD", fxRateMicro: 0 })).toHaveProperty("fxRateMicro");
    expect(termsFormErrors({ ...good, currency: "USD", fxRateMicro: 50_000_000 })).toEqual({});
    expect(termsFormErrors({ ...good, validUntil: "" })).toHaveProperty("validUntil");
  });

  it("adds VAT with the same rounding as the rest of the app", () => {
    expect(totalWithVatMinor(100_00, 1400)).toBe(114_00);
    expect(totalWithVatMinor(1, 5000)).toBe(2); // half rounds away from zero
    expect(totalWithVatMinor(250_000_00, 0)).toBe(250_000_00);
  });

  it("works out the default validity across month and year ends", () => {
    expect(addDays("2026-12-09", 30)).toBe("2027-01-08");
    expect(addDays("2026-02-27", 2)).toBe("2026-03-01");
  });
});

describe("winning a quotation", () => {
  const usdOffer = quotation({ clientId: 7, latest: sent({ currency: "USD", fxRateMicro: 50_000_000 }) });
  const project = (id: number, clientId: number, currency: string, archivedAt: string | null = null) => ({ id, clientId, currency, archivedAt });

  it("offers only this client's open projects in the offer's currency", () => {
    const projects = [
      project(1, 7, "USD"), // eligible
      project(2, 8, "USD"), // another client
      project(3, 7, "EGP"), // another currency: the contract would be repriced
      project(4, 7, "USD", "2026-10-01"), // archived
      project(5, 7, "USD"), // eligible
    ];
    expect(conversionProjects(projects, usdOffer).map((p) => p.id)).toEqual([1, 5]);
  });

  it("offers nothing when the client has no matching project", () => {
    expect(conversionProjects([project(3, 7, "EGP")], usdOffer)).toEqual([]);
  });

  it("asks for a project only when adding to an existing one, and always for a date", () => {
    expect(conversionFormErrors({ kind: "new", projectName: "" }, TODAY)).toEqual({});
    expect(conversionFormErrors({ kind: "existing", projectId: 5 }, TODAY)).toEqual({});
    expect(conversionFormErrors({ kind: "existing", projectId: null }, TODAY)).toEqual({ project: "quotations.won.projectRequired" });
    expect(conversionFormErrors({ kind: "new", projectName: "x" }, "")).toEqual({ signedDate: "quotations.errors.QUOTATION_SIGNED_DATE_INVALID" });
  });
});

describe("every string the quotation screens use", () => {
  const dir = join(__dirname, "../src/features/quotations");
  const sources = readdirSync(dir).map((file) => readFileSync(join(dir, file), "utf8"));
  const nav = readFileSync(join(__dirname, "../src/app/navigation.ts"), "utf8");
  const keys = new Set<string>();
  for (const text of [...sources, nav]) {
    for (const match of text.matchAll(/["'`]((?:dashboard\.)?quotations\.[A-Za-z.]+[A-Za-z])["'`]/g)) keys.add(match[1]!);
  }

  function lookup(dictionary: unknown, key: string): unknown {
    return key.split(".").reduce<unknown>((node, part) => (node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined), dictionary);
  }

  it("finds the keys it checks", () => {
    expect(keys.size).toBeGreaterThan(70);
    expect(keys.has("quotations.won.submit")).toBe(true);
    expect(keys.has("dashboard.quotations.title")).toBe(true);
  });

  it("exists in English and Arabic", () => {
    const missing = [...keys].flatMap((key) => [
      ...(typeof lookup(en, key) === "string" ? [] : [`en ${key}`]),
      ...(typeof lookup(ar, key) === "string" ? [] : [`ar ${key}`]),
    ]);
    expect(missing).toEqual([]);
  });

  it("names every status the screens build from a template", () => {
    for (const status of QUOTATION_STATUSES) {
      expect(typeof lookup(en, `quotations.status.${status}`)).toBe("string");
      expect(typeof lookup(ar, `quotations.status.${status}`)).toBe("string");
    }
  });
});
