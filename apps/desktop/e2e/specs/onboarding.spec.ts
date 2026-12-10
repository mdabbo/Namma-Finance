import { test, expect, countRows, loadDemoWorkspace, queryOne } from "../fixtures";

/**
 * Milestone 6 acceptance: the guided first-use flow, its skip/resume state,
 * and the demo workspace — all against a genuinely empty workspace.
 */

test("guides a new workspace through the six setup steps", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Set up your office workspace/i })).toBeVisible();

  for (const step of [
    "Company profile",
    "Default currency",
    "Numbering format",
    "Create your first client",
    "Create your first project",
    "Create your first contract",
  ]) {
    await expect(page.getByText(step, { exact: true })).toBeVisible();
  }
  await expect(page.getByText("0 of 6")).toBeVisible();
});

test("the Settings demo block is always there: Load when empty, Remove once loaded", async ({ page }) => {
  await page.goto("/#/settings/data-tools");
  const load = page.getByRole("button", { name: "Load demo workspace" });
  await expect(load).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove demo data" })).toHaveCount(0);

  // Loading adds sample figures to every total, so it is confirmed; cancelling writes nothing.
  await load.click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText("count in the dashboard and reports");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect(await countRows("projects")).toBe(0);

  await load.click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  const remove = page.getByRole("button", { name: "Remove demo data" });
  await expect(remove).toBeVisible({ timeout: 30_000 });
  expect(await countRows("projects")).toBe(2);

  // And back: the block offers Load again once the demo is withdrawn.
  await remove.click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("button", { name: "Load demo workspace" })).toBeVisible({ timeout: 30_000 });
  const live = await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM projects WHERE archived_at IS NULL");
  expect(live?.n).toBe(0);
});

test("skips and resumes setup without losing progress", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Skip setup" }).click();

  await expect(page.getByText("Setup is paused")).toBeVisible();
  expect((await queryOne<{ value: string }>(
    "SELECT value FROM settings WHERE key='onboarding_skipped'",
  ))?.value).toBe("true");

  await page.getByRole("button", { name: "Resume setup" }).click();
  await expect(page.getByRole("heading", { name: /Set up your office workspace/i })).toBeVisible();
});

test("loads and removes the demo workspace, leaving no financial records", async ({ page }) => {
  // Real records created through the real repositories. The setup panel hides
  // as soon as the FIRST record exists, so wait for the seed to finish before
  // counting.
  await loadDemoWorkspace(page);
  expect(await countRows("projects")).toBe(2);
  expect(await countRows("payment_certificates")).toBe(3);
  expect(await countRows("payments")).toBe(1);
  const paid = await queryOne<{ n: number }>(
    "SELECT COUNT(*) AS n FROM payment_certificates WHERE status='PAID'",
  );
  expect(paid?.n).toBe(1);

  // Removal lives in Settings because the dashboard leaves its empty state
  // once demo data exists — the onboarding panel is gone by then. Milestone 7
  // grouped it with the other one-off technical operations under Data Tools.
  await page.goto("/#/settings/data-tools");
  await page.getByRole("button", { name: "Remove demo data" }).click();

  // Demo rows are ordinary records the office may have edited, so removal is
  // confirmed rather than firing on a single click. Cancelling keeps them.
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect(await countRows("projects")).toBe(2);

  await page.getByRole("button", { name: "Remove demo data" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("button", { name: "Remove demo data" }))
    .toBeHidden({ timeout: 30_000 });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Set up your office workspace/i }))
    .toBeVisible({ timeout: 20_000 });

  const live = await queryOne<{ n: number }>(
    "SELECT (SELECT COUNT(*) FROM projects WHERE archived_at IS NULL) AS n",
  );
  expect(live?.n).toBe(0);
});
