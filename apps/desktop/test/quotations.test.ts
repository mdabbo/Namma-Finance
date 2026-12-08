import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The two-device sync rig backs the repositories and the sync engine, so a
// quotation is created, sent, won and synced exactly as it will be.
vi.mock("../src/lib/db", async () => await import("./sync-harness"));
vi.mock("../src/lib/sync/client", async () => {
  const rig = await import("./sync-harness");
  return {
    getSyncClient: async () => rig.makeFakeClient(),
    resetSyncClient: () => undefined,
    SyncNotConfiguredError: class extends Error {},
  };
});

import { quotationStatus } from "@mep/core";
import { runSync } from "../src/lib/sync/engine";
import { execute, newDevice, rawOn, rawOneOn, remoteRows, resetRig, useDevice } from "./sync-harness";
import { createClient } from "../src/repositories/clients";
import { createProject } from "../src/repositories/projects";
import { resolveSyncConflict } from "../src/repositories/syncConflicts";
import {
  archiveQuotation,
  convertQuotation,
  createQuotation,
  getQuotation,
  issueRevision,
  listQuotationRevisions,
  listQuotations,
  quotationFacts,
  recordQuotationOutcome,
  saveDraftRevision,
  startNextRevision,
  updateQuotation,
  type CreateQuotationInput,
  type QuotationTerms,
} from "../src/repositories/quotations";

/**
 * Quotations (plan step D3, migration 0011): numbered on creation with a draft
 * R00, sent revisions and decided quotations never change, winning creates the
 * project and contract in one step, and all of it survives sync between two
 * desktops — including two desktops issuing the same number while offline.
 */

const TODAY = "2026-12-08";

async function sync(deviceId: string) {
  useDevice(deviceId);
  const report = await runSync();
  if (!report.ok) throw new Error(`sync(${deviceId}) failed: ${report.error}`);
  return report;
}

async function aClient(name = "Villa Owner"): Promise<number> {
  return createClient({ name, company: null, address: null, phone: null, email: null, taxNumber: null, contacts: null, notes: null });
}

function quotationInput(clientId: number, overrides: Partial<CreateQuotationInput> = {}): CreateQuotationInput {
  return {
    clientId, title: "MEP design, Villa 12", discipline: "MULTI", projectType: "Residential", country: "Egypt",
    city: "New Cairo", contactName: "Eng. Sara", notes: null, valueMinor: 250_000_00, vatBp: 1400, currency: "EGP",
    fxRateMicro: 1_000_000, validUntil: "2026-12-31", scopeSummary: "HVAC, plumbing, fire fighting", year: 2026,
    ...overrides,
  };
}

const terms = (overrides: Partial<QuotationTerms> = {}): QuotationTerms => ({
  valueMinor: 240_000_00, vatBp: 1400, currency: "EGP", fxRateMicro: 1_000_000, validUntil: "2027-01-15",
  scopeSummary: "HVAC, plumbing", ...overrides,
});

async function sentQuotation(clientId: number, overrides: Partial<CreateQuotationInput> = {}) {
  const id = await createQuotation(quotationInput(clientId, overrides));
  const [r00] = await listQuotationRevisions(id);
  await issueRevision(r00!.id, "2026-12-01");
  return id;
}

const count = (device: string, table: string) => rawOneOn<{ n: number }>(device, `SELECT COUNT(*) AS n FROM ${table}`)!.n;

beforeEach(() => {
  resetRig();
  newDevice("A");
});
afterEach(() => resetRig());

describe("creating a quotation", () => {
  it("numbers it QUO-<year>-NNNN and starts it as a draft R00", async () => {
    const clientId = await aClient();
    const first = await createQuotation(quotationInput(clientId));
    const second = await createQuotation(quotationInput(clientId));
    const q = (await getQuotation(first))!;
    expect(q).toMatchObject({ number: "QUO-2026-0001", clientName: "Villa Owner", outcome: null, title: "MEP design, Villa 12" });
    expect(q.latest).toMatchObject({ revisionNumber: 0, valueMinor: 250_000_00, issuedAt: null, scopeSummary: "HVAC, plumbing, fire fighting" });
    expect(quotationStatus(quotationFacts(q), TODAY)).toBe("DRAFT");
    expect((await getQuotation(second))!.number).toBe("QUO-2026-0002");
  });

  it("refuses bad terms without leaving a quotation or a used number behind", async () => {
    const clientId = await aClient();
    const cases: [Partial<CreateQuotationInput>, string][] = [
      [{ title: "   " }, "QUOTATION_TITLE_REQUIRED"],
      [{ valueMinor: -1 }, "QUOTATION_VALUE_INVALID"],
      [{ vatBp: 10_001 }, "QUOTATION_VAT_INVALID"],
      [{ currency: "usd" }, "QUOTATION_CURRENCY_INVALID"],
      [{ fxRateMicro: 2_000_000 }, "QUOTATION_FX_RATE_INVALID"],
      [{ validUntil: "31/12/2026" }, "QUOTATION_VALID_UNTIL_INVALID"],
      [{ clientId: 999 }, "QUOTATION_CLIENT_NOT_FOUND"],
    ];
    for (const [overrides, error] of cases) {
      await expect(createQuotation(quotationInput(clientId, overrides))).rejects.toThrow(error);
    }
    expect(count("A", "quotations")).toBe(0);
    expect(rawOn("A", "SELECT * FROM numbering_sequences WHERE sequence_type='QUOTATION'")).toEqual([]);
    // The next good one still gets 0001.
    expect((await getQuotation(await createQuotation(quotationInput(clientId))))!.number).toBe("QUO-2026-0001");
  });
});

describe("revisions", () => {
  it("edits a draft freely, then freezes it once it is sent", async () => {
    const id = await createQuotation(quotationInput(await aClient()));
    const [r00] = await listQuotationRevisions(id);
    await saveDraftRevision(r00!.id, terms({ valueMinor: 260_000_00 }));
    expect((await getQuotation(id))!.latest!.valueMinor).toBe(260_000_00);

    await issueRevision(r00!.id, "2026-12-01");
    const sent = (await getQuotation(id))!;
    expect(quotationStatus(quotationFacts(sent), TODAY)).toBe("SENT");
    await expect(saveDraftRevision(r00!.id, terms())).rejects.toThrow("QUOTATION_REVISION_NOT_EDITABLE");
    await expect(issueRevision(r00!.id, "2026-12-02")).rejects.toThrow("QUOTATION_REVISION_NOT_ISSUABLE");
    await expect(execute("UPDATE quotation_revisions SET value_minor=1 WHERE id=$1", [r00!.id])).rejects.toThrow("ISSUED_QUOTATION_REVISION_IMMUTABLE");
  });

  it("starts R01 only after R00 was sent, and only with a reason", async () => {
    const id = await createQuotation(quotationInput(await aClient()));
    await expect(startNextRevision(id, terms(), "Client asked for a discount")).rejects.toThrow("QUOTATION_REVISION_NOT_STARTABLE");
    const [r00] = await listQuotationRevisions(id);
    await issueRevision(r00!.id, "2026-12-01");
    await expect(startNextRevision(id, terms(), "  ")).rejects.toThrow("QUOTATION_CHANGE_REASON_REQUIRED");

    const r01 = await startNextRevision(id, terms(), "Client asked for a discount");
    const revisions = await listQuotationRevisions(id);
    expect(revisions.map((r) => [r.revisionNumber, r.issuedAt !== null])).toEqual([[0, true], [1, false]]);
    expect(revisions[1]).toMatchObject({ id: r01, valueMinor: 240_000_00, changeReason: "Client asked for a discount" });
    // While R01 is a draft there is no R02, and R00 can no longer be "sent again".
    await expect(startNextRevision(id, terms(), "Again")).rejects.toThrow("QUOTATION_REVISION_NOT_STARTABLE");
    await expect(issueRevision(r00!.id, "2026-12-03")).rejects.toThrow("QUOTATION_REVISION_NOT_ISSUABLE");
    // The quotation now shows R01 and, as a draft, counts as a draft again.
    expect(quotationStatus(quotationFacts((await getQuotation(id))!), TODAY)).toBe("DRAFT");
  });

  it("an expired quotation can still be revised with a new validity", async () => {
    const id = await sentQuotation(await aClient(), { validUntil: "2026-11-30" });
    expect(quotationStatus(quotationFacts((await getQuotation(id))!), TODAY)).toBe("EXPIRED");
    const r01 = await startNextRevision(id, terms({ validUntil: "2027-01-31" }), "Validity extended");
    await issueRevision(r01, TODAY);
    expect(quotationStatus(quotationFacts((await getQuotation(id))!), TODAY)).toBe("SENT");
  });
});

describe("lost and cancelled", () => {
  it("records the outcome with a reason, and then nothing about the quotation changes", async () => {
    const clientId = await aClient();
    const id = await sentQuotation(clientId);
    await expect(recordQuotationOutcome(id, "LOST", TODAY, " ")).rejects.toThrow("QUOTATION_OUTCOME_REASON_REQUIRED");
    await recordQuotationOutcome(id, "LOST", TODAY, "Price: competitor 15% lower");
    const lost = (await getQuotation(id))!;
    expect(lost).toMatchObject({ outcome: "LOST", outcomeDate: TODAY, outcomeReason: "Price: competitor 15% lower" });
    expect(quotationStatus(quotationFacts(lost), TODAY)).toBe("LOST");

    await expect(recordQuotationOutcome(id, "CANCELLED", TODAY, "x")).rejects.toThrow("QUOTATION_ALREADY_DECIDED");
    await expect(updateQuotation(id, { clientId, title: "Renamed", discipline: "MULTI", projectType: null, country: null, city: null, contactName: null, notes: null }))
      .rejects.toThrow("QUOTATION_NOT_EDITABLE");
    await expect(convertQuotation({ quotationId: id, projectId: null, projectName: null, signedDate: TODAY })).rejects.toThrow("QUOTATION_ALREADY_DECIDED");
    await expect(execute("UPDATE quotations SET title='Renamed' WHERE id=$1", [id])).rejects.toThrow("QUOTATION_DECIDED_IMMUTABLE");
    await expect(execute("DELETE FROM quotations WHERE id=$1", [id])).rejects.toThrow("PROTECTED_RECORD_USE_ARCHIVE");
  });

  it("archives instead of deleting, and hides archived ones by default", async () => {
    const id = await createQuotation(quotationInput(await aClient()));
    await expect(archiveQuotation(id, "")).rejects.toThrow("ARCHIVE_REASON_REQUIRED");
    await archiveQuotation(id, "Entered twice");
    expect(await listQuotations()).toEqual([]);
    expect((await listQuotations({ includeArchived: true })).map((q) => q.id)).toEqual([id]);
  });
});

describe("winning a quotation", () => {
  it("creates the project and the contract from the last sent revision, in one step", async () => {
    const clientId = await aClient();
    const id = await sentQuotation(clientId);
    const won = await convertQuotation({ quotationId: id, projectId: null, projectName: "Villa 12", signedDate: TODAY });

    const project = rawOneOn<Record<string, unknown>>("A", "SELECT * FROM projects WHERE id=$1", [won.projectId])!;
    expect(project).toMatchObject({ code: "PRJ-2026-001", name: "Villa 12", client_id: clientId, currency: "EGP", city: "New Cairo", start_date: TODAY, status: "ACTIVE" });
    const contract = rawOneOn<Record<string, unknown>>("A", "SELECT * FROM contracts WHERE id=$1", [won.contractId])!;
    expect(contract).toMatchObject({ number: "CON-2026-0001", project_id: won.projectId, value_minor: 250_000_00, vat_bp: 1400, signed_date: TODAY, notes: "From quotation QUO-2026-0001" });
    expect(rawOn("A", "SELECT revision_number FROM contract_revisions WHERE contract_id=$1 AND approved_at IS NOT NULL", [won.contractId])).toEqual([{ revision_number: 1 }]);
    expect(await getQuotation(id)).toMatchObject({ outcome: "WON", outcomeDate: TODAY, projectId: won.projectId, contractId: won.contractId });
  });

  it("can add the contract to an existing project of the same client instead", async () => {
    const clientId = await aClient();
    const existing = await createProject("PRJ-2026-050", { name: "Villa 12 phase 1", clientId, country: null, city: null, manager: null, discipline: "MULTI", projectType: null, status: "ACTIVE", currency: "EGP", fxRateMicro: 1_000_000, startDate: null, endDate: null, progressBp: 0, description: null });
    const id = await sentQuotation(clientId);
    const won = await convertQuotation({ quotationId: id, projectId: existing, projectName: null, signedDate: TODAY });
    expect(won.projectId).toBe(existing);
    expect(count("A", "projects")).toBe(1);
  });

  it("refuses what the client never accepted, or a project that does not fit, without creating anything", async () => {
    const clientId = await aClient();
    const otherClient = await aClient("Someone Else");
    const elsewhere = await createProject("PRJ-2026-060", { name: "Not theirs", clientId: otherClient, country: null, city: null, manager: null, discipline: "MULTI", projectType: null, status: "ACTIVE", currency: "EGP", fxRateMicro: 1_000_000, startDate: null, endDate: null, progressBp: 0, description: null });
    const dollars = await createProject("PRJ-2026-061", { name: "Dollars", clientId, country: null, city: null, manager: null, discipline: "MULTI", projectType: null, status: "ACTIVE", currency: "USD", fxRateMicro: 50_000_000, startDate: null, endDate: null, progressBp: 0, description: null });
    const draft = await createQuotation(quotationInput(clientId));
    const sent = await sentQuotation(clientId);
    const before = [count("A", "projects"), count("A", "contracts")];

    await expect(convertQuotation({ quotationId: draft, projectId: null, projectName: null, signedDate: TODAY })).rejects.toThrow("QUOTATION_NOT_ISSUED");
    await expect(convertQuotation({ quotationId: sent, projectId: elsewhere, projectName: null, signedDate: TODAY })).rejects.toThrow("QUOTATION_PROJECT_CLIENT_MISMATCH");
    await expect(convertQuotation({ quotationId: sent, projectId: dollars, projectName: null, signedDate: TODAY })).rejects.toThrow("QUOTATION_CURRENCY_MISMATCH");
    await expect(convertQuotation({ quotationId: sent, projectId: null, projectName: null, signedDate: "8/12/2026" })).rejects.toThrow("QUOTATION_SIGNED_DATE_INVALID");
    expect([count("A", "projects"), count("A", "contracts")]).toEqual(before);
    expect(rawOn("A", "SELECT * FROM numbering_sequences WHERE sequence_type IN ('PROJECT','CONTRACT')")).toEqual([]);
  });

  it("leaves an audit trail of creation, sending and winning", async () => {
    const id = await sentQuotation(await aClient());
    await convertQuotation({ quotationId: id, projectId: null, projectName: null, signedDate: TODAY });
    const actions = rawOn<{ action: string; entity_type: string }>("A", "SELECT action, entity_type FROM audit_logs WHERE entity_type LIKE 'quotation%' ORDER BY id")
      .map((row) => `${row.entity_type}:${row.action}`);
    expect(actions).toEqual(["quotation:CREATE", "quotation_revision:REVISION_CREATE", "quotation_revision:QUOTATION_ISSUE", "quotation:QUOTATION_WON"]);
  });
});

describe("quotations across two desktops", () => {
  it("a won quotation arrives on the other desktop linked to its own copies of the project and contract", async () => {
    const id = await sentQuotation(await aClient());
    const r01 = await startNextRevision(id, terms(), "Discount agreed");
    await issueRevision(r01, TODAY);
    await convertQuotation({ quotationId: id, projectId: null, projectName: null, signedDate: TODAY });
    await sync("A");
    expect(remoteRows("quotations")).toHaveLength(1);
    expect(remoteRows("quotation_revisions")).toHaveLength(2);

    newDevice("B");
    await sync("B");
    const onB = rawOneOn<Record<string, unknown>>("B", "SELECT * FROM quotations")!;
    expect(onB).toMatchObject({ number: "QUO-2026-0001", outcome: "WON", outcome_date: TODAY });
    const projectOnB = rawOneOn<{ id: number; code: string }>("B", "SELECT id, code FROM projects")!;
    const contractOnB = rawOneOn<{ id: number; value_minor: number }>("B", "SELECT id, value_minor FROM contracts")!;
    expect(onB.project_id).toBe(projectOnB.id);
    expect(onB.contract_id).toBe(contractOnB.id);
    expect(contractOnB.value_minor).toBe(240_000_00);
    expect(rawOn("B", "SELECT revision_number, issued_at FROM quotation_revisions ORDER BY revision_number"))
      .toEqual([{ revision_number: 0, issued_at: "2026-12-01" }, { revision_number: 1, issued_at: TODAY }]);
  });

  it("two desktops issuing the same number offline surface a conflict, and keeping local renumbers it", async () => {
    await createQuotation(quotationInput(await aClient()));
    newDevice("B");
    useDevice("B");
    await createQuotation(quotationInput(await aClient("B's client")));
    await sync("A");
    const report = await sync("B");
    expect(report.conflicts).toBeGreaterThanOrEqual(1);
    const conflict = rawOneOn<{ id: number }>("B", "SELECT id FROM sync_conflicts WHERE table_name='quotations' AND conflict_kind='DUPLICATE_RECORD'")!;
    expect(conflict).toBeDefined();

    useDevice("B");
    await resolveSyncConflict(conflict.id, "KEEP_LOCAL", "Both offices quoted the same morning");
    await sync("B");
    const numbers = rawOn<{ number: string }>("B", "SELECT number FROM quotations ORDER BY number").map((row) => row.number);
    expect(numbers).toEqual(["QUO-2026-0001", "QUO-2026-0002"]);
    expect(rawOn("B", "SELECT * FROM audit_logs WHERE action='NUMBER_COLLISION_RENUMBER' AND entity_type='quotations'")).toHaveLength(1);
  });
});
