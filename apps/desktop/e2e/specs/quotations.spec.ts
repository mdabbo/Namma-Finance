import { test, expect, completeOnboarding, countRows, execute, queryOne, resetWorkspace } from "../fixtures";

/**
 * Quotations through the real screens (plan step D3, PR 2): create one, send
 * it, revise it, close it as lost. Every step is checked in the DATABASE as
 * well as on screen, because a status that only exists in the view would be a
 * false pass.
 */

async function seedClient(name: string): Promise<void> {
  await execute("INSERT INTO clients (name) VALUES ($1)", [name]);
}

test.beforeEach(async () => {
  await completeOnboarding();
});

test("creates a quotation, sends it, revises it and records it as lost", async ({ page }) => {
  await seedClient("Nile Developments");
  await page.goto("/#/finance");
  await page.getByRole("link", { name: "Quotations" }).click();
  await expect(page.getByRole("heading", { name: "Quotations" })).toBeVisible();

  // Create: numbered now, starts as draft R00.
  await page.getByRole("button", { name: "New quotation" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Client", exact: true }).selectOption({ label: "Nile Developments" });
  await dialog.getByLabel("Title", { exact: true }).fill("MEP design, Villa 12");
  await dialog.getByLabel("Value (before VAT)").fill("250000");
  await dialog.getByRole("button", { name: "Create quotation" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "MEP design, Villa 12" })).toBeVisible();
  await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();

  const created = await queryOne<{ number: string; n: number; value_minor: number; issued_at: string | null }>(
    `SELECT q.number, COUNT(r.id) AS n, MAX(r.value_minor) AS value_minor, MAX(r.issued_at) AS issued_at
     FROM quotations q JOIN quotation_revisions r ON r.quotation_id=q.id`,
  );
  expect(created?.number).toMatch(/^QUO-\d{4}-0001$/);
  expect(created).toMatchObject({ n: 1, value_minor: 250_000_00, issued_at: null });

  // Send R00: it becomes evidence, and the page offers a revision instead of edits.
  await page.getByRole("button", { name: "Mark as sent" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Mark as sent" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "New revision R01" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Edit R00/ })).toHaveCount(0);
  expect((await queryOne<{ issued_at: string | null }>("SELECT issued_at FROM quotation_revisions WHERE revision_number=0"))?.issued_at)
    .not.toBeNull();

  // R01 needs a reason, then starts from R00's terms.
  await page.getByRole("button", { name: "New revision R01" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Value (before VAT)").fill("240000");
  await dialog.getByRole("button", { name: "Start revision" }).click();
  await expect(dialog.getByText("Say what changed in this revision.")).toBeVisible();
  expect(await countRows("quotation_revisions")).toBe(1);
  await dialog.getByLabel("What changed").fill("Discount agreed with the client");
  await dialog.getByRole("button", { name: "Start revision" }).click();
  await expect(dialog).toBeHidden();
  const r01 = await queryOne<{ value_minor: number; change_reason: string; issued_at: string | null }>(
    "SELECT value_minor, change_reason, issued_at FROM quotation_revisions WHERE revision_number=1",
  );
  expect(r01).toEqual({ value_minor: 240_000_00, change_reason: "Discount agreed with the client", issued_at: null });
  // The sent R00 is unchanged.
  expect((await queryOne<{ value_minor: number }>("SELECT value_minor FROM quotation_revisions WHERE revision_number=0"))?.value_minor)
    .toBe(250_000_00);
  await expect(page.getByRole("cell", { name: "Discount agreed with the client" })).toBeVisible();

  // Close as lost: a reason is required, and afterwards nothing can change.
  await page.getByRole("button", { name: "Lost / cancelled" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Mark as lost" }).click();
  await expect(dialog.getByText("Give the reason.")).toBeVisible();
  await dialog.getByLabel("Reason").fill("Competitor 15% lower");
  await dialog.getByRole("button", { name: "Mark as lost" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("This quotation is decided, so it cannot change.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit details" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Lost / cancelled" })).toHaveCount(0);
  expect(await queryOne("SELECT outcome, outcome_reason FROM quotations")).toEqual({ outcome: "LOST", outcome_reason: "Competitor 15% lower" });

  // The list shows it with its worked-out status.
  await page.getByRole("button", { name: "Quotations" }).first().click();
  await expect(page.getByRole("cell", { name: created!.number })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Lost" })).toBeVisible();
});

test("refuses a quotation without a client or a value, and writes nothing", async ({ page }) => {
  await page.goto("/#/finance/quotations");
  await page.getByRole("button", { name: "New quotation" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create quotation" }).click();
  await expect(dialog.getByText(/^Choose a client/)).toBeVisible();
  await expect(dialog.getByText("Give the quotation a title.")).toBeVisible();
  await expect(dialog.getByText("Enter the value of the offer.")).toBeVisible();
  expect(await countRows("quotations")).toBe(0);
  expect(await queryOne("SELECT * FROM numbering_sequences WHERE sequence_type='QUOTATION'")).toBeUndefined();
});

test("shows quotations in Arabic, right to left", async ({ page }) => {
  await resetWorkspace("ar");
  await completeOnboarding();
  await seedClient("شركة النيل");
  await page.goto("/#/finance/quotations");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "عروض الأسعار" })).toBeVisible();
  await page.getByRole("button", { name: "عرض سعر جديد" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "العميل", exact: true }).selectOption({ label: "شركة النيل" });
  await dialog.getByLabel("العنوان", { exact: true }).fill("تصميم أعمال كهروميكانيكية");
  await dialog.getByLabel("القيمة (قبل الضريبة)").fill("100000");
  await dialog.getByRole("button", { name: "إنشاء عرض السعر" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "تصميم أعمال كهروميكانيكية" })).toBeVisible();
  await expect(page.getByText("مسودة", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "تعليم كمُرسل" })).toBeVisible();
});
