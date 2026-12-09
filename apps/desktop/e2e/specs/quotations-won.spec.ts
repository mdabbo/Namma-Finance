import { test, expect, completeOnboarding, countRows, execute, queryOne } from "../fixtures";

/**
 * Winning a quotation (plan step D3, PR 3): the conversion dialog turns the
 * sent offer into a contract, in a new project or an existing one of the same
 * client and currency. Checked in the DATABASE, since the contract it creates
 * feeds every financial figure. Also the client page and dashboard sections.
 */

const USD_RATE = 50_000_000; // EGP 50 per dollar

async function id(sql: string, params: unknown[] = []): Promise<number> {
  return (await queryOne<{ id: number }>(sql, params))!.id;
}

/** A client, a sent USD quotation for $10,000 + 14% VAT, and three projects. */
async function seed(): Promise<{ clientId: number; quotationId: number; usdProjectId: number }> {
  await execute("INSERT INTO clients (name) VALUES ('Red Sea Hotels'), ('Nile Developments')");
  const clientId = await id("SELECT id FROM clients WHERE name='Red Sea Hotels'");
  const otherClientId = await id("SELECT id FROM clients WHERE name='Nile Developments'");
  await execute(
    `INSERT INTO projects (code,name,client_id,status,currency,fx_rate_micro) VALUES
     ('PRJ-T-01','Hotel tower',$1,'ACTIVE','USD',$3),
     ('PRJ-T-02','Lobby fit-out',$1,'ACTIVE','EGP',1000000),
     ('PRJ-T-03','Marina',$2,'ACTIVE','USD',$3)`,
    [clientId, otherClientId, USD_RATE],
  );
  const usdProjectId = await id("SELECT id FROM projects WHERE code='PRJ-T-01'");
  await execute("INSERT INTO quotations (number,client_id,title) VALUES ('QUO-2026-0001',$1,'BIM coordination')", [clientId]);
  const quotationId = await id("SELECT id FROM quotations WHERE number='QUO-2026-0001'");
  await execute(
    `INSERT INTO quotation_revisions (quotation_id,revision_number,value_minor,vat_bp,currency,fx_rate_micro,valid_until,issued_at)
     VALUES ($1,0,1000000,1400,'USD',$2,'2099-12-31','2026-12-01')`,
    [quotationId, USD_RATE],
  );
  return { clientId, quotationId, usdProjectId };
}

test.beforeEach(async () => {
  await completeOnboarding();
});

test("wins a quotation into an existing project of the same client and currency", async ({ page }) => {
  const { clientId, quotationId, usdProjectId } = await seed();

  // A workspace with no certificate or payment yet still shows its open
  // offers on the dashboard, valued in EGP ($10,000 at 50).
  await page.goto("/#/overview");
  await expect(page.getByRole("heading", { name: "Set up your office workspace" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Quotations" })).toContainText("500,000");

  // The client page shows the open offer.
  await page.goto(`/#/projects/clients/${clientId}`);
  await expect(page.getByRole("link", { name: /BIM coordination/ })).toBeVisible();
  await expect(page.getByText(/1 open/)).toBeVisible();

  await page.goto(`/#/finance/quotations/${quotationId}`);
  await page.getByRole("button", { name: "Mark as won" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("An existing project of this client").check();

  // Only Hotel tower qualifies: the EGP project and the other client's are left out.
  // The label wraps its error text, so match the name by its start.
  const project = dialog.getByRole("combobox", { name: /^Project/ });
  await expect(project.locator("option")).toHaveText(["Choose a project…", "PRJ-T-01 · Hotel tower"]);

  // Refused until a project is chosen, and nothing is written.
  await dialog.getByRole("button", { name: "Create the contract" }).click();
  await expect(dialog.getByText("Choose the project the contract goes to.")).toBeVisible();
  expect(await countRows("contracts")).toBe(0);

  await project.selectOption({ label: "PRJ-T-01 · Hotel tower" });
  await dialog.getByRole("button", { name: "Create the contract" }).click();
  await expect(page).toHaveURL(new RegExp(`#/projects/${usdProjectId}\\?tab=contracts`));

  const won = await queryOne<{ outcome: string; project_id: number; contract_id: number }>(
    "SELECT outcome, project_id, contract_id FROM quotations WHERE id=$1",
    [quotationId],
  );
  expect(won).toMatchObject({ outcome: "WON", project_id: usdProjectId });
  const contract = await queryOne<{ project_id: number; value_minor: number; vat_bp: number; currency: string }>(
    `SELECT c.project_id, c.value_minor, c.vat_bp, r.currency
     FROM contracts c JOIN contract_revisions r ON r.contract_id=c.id WHERE c.id=$1`,
    [won!.contract_id],
  );
  expect(contract).toEqual({ project_id: usdProjectId, value_minor: 1_000_000, vat_bp: 1400, currency: "USD" });
  expect(await countRows("projects")).toBe(3); // no new project
});

test("wins a quotation into a new project, and a draft cannot be won", async ({ page }) => {
  const { clientId, quotationId } = await seed();
  await execute(
    `INSERT INTO quotations (number,client_id,title) VALUES ('QUO-2026-0002',$1,'Draft offer')`,
    [clientId],
  );
  const draftId = await id("SELECT id FROM quotations WHERE number='QUO-2026-0002'");
  await execute(
    `INSERT INTO quotation_revisions (quotation_id,revision_number,value_minor,vat_bp,currency,fx_rate_micro,valid_until)
     VALUES ($1,0,500000,1400,'EGP',1000000,'2099-12-31')`,
    [draftId],
  );
  await page.goto(`/#/finance/quotations/${draftId}`);
  await expect(page.getByRole("button", { name: "Mark as sent" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark as won" })).toHaveCount(0);

  await page.goto(`/#/finance/quotations/${quotationId}`);
  await page.getByRole("button", { name: "Mark as won" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Project name").fill("BIM coordination, tower B");
  await dialog.getByRole("button", { name: "Create the contract" }).click();
  await expect(page).toHaveURL(/#\/projects\/\d+\?tab=contracts/);

  const created = await queryOne<{ name: string; client_id: number; currency: string; fx_rate_micro: number; contract_value: number }>(
    `SELECT p.name, p.client_id, p.currency, p.fx_rate_micro, c.value_minor AS contract_value
     FROM quotations q JOIN projects p ON p.id=q.project_id JOIN contracts c ON c.id=q.contract_id WHERE q.id=$1`,
    [quotationId],
  );
  expect(created).toEqual({
    name: "BIM coordination, tower B", client_id: clientId, currency: "USD", fx_rate_micro: USD_RATE, contract_value: 1_000_000,
  });
  expect(await countRows("projects")).toBe(4);

  // With a contract in place the dashboard shows the sales cards: one won,
  // none lost, and the draft is not in the pipeline.
  await page.goto("/#/overview");
  const section = page.getByRole("region", { name: "Quotations" });
  await expect(section).toContainText("100%");
  await expect(section).toContainText("1 won, 0 lost");
});
