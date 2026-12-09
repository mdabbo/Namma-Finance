import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { resources } from "@mep/core/i18n";
import { assessProjectHealth } from "@mep/core";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ProjectHealthBadge } from "../src/components/ProjectHealthBadge";
import { ProjectHealthCard } from "../src/features/dashboard/ProjectHealthCard";

beforeAll(async () => {
  await i18next.use(initReactI18next).init({
    resources,
    lng: "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
});

afterEach(async () => {
  await i18next.changeLanguage("en");
});

const delayed = assessProjectHealth(
  {
    status: "ACTIVE",
    startDate: "2026-01-01",
    endDate: "2026-04-11",
    progressBp: 5_000,
    overdueCertificates: 1,
  },
  "2026-03-17",
)!;

describe("ProjectHealthBadge", () => {
  it("labels the derived health and explains it on hover", () => {
    const html = renderToStaticMarkup(createElement(ProjectHealthBadge, { assessment: delayed }));
    expect(html).toContain('data-health="DELAYED"');
    expect(html).toContain(">Delayed<");
    expect(html).toContain("75% of time used · 50% progress");
    expect(html).toContain("25 points or more behind");
    expect(html).toContain("Certificates are past due");
    expect(html).toContain("bg-red-50"); // danger tone
  });

  it("renders in Arabic", async () => {
    await i18next.changeLanguage("ar");
    const html = renderToStaticMarkup(createElement(ProjectHealthBadge, { assessment: delayed }));
    expect(html).toContain(">متأخر<");
    expect(html).toContain("توجد شهادات");
  });
});

describe("ProjectHealthCard", () => {
  const render = (counts: Parameters<typeof ProjectHealthCard>[0]["counts"]) =>
    renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ProjectHealthCard, { counts })));

  it("shows the total and a count for every health, including zero", () => {
    const html = render({ ON_TRACK: 5, ATTENTION: 2, DELAYED: 1, NO_SCHEDULE: 0 });
    expect(html).toContain('data-testid="project-health-card"');
    expect(html).toContain(">8<");
    for (const [health, count] of [["ON_TRACK", 5], ["ATTENTION", 2], ["DELAYED", 1], ["NO_SCHEDULE", 0]]) {
      expect(html).toContain(`data-health-count="${health}">${count}<`);
    }
  });

  it("renders nothing when there are no active projects", () => {
    expect(render({ ON_TRACK: 0, ATTENTION: 0, DELAYED: 0, NO_SCHEDULE: 0 })).toBe("");
  });
});

describe("where health is shown", () => {
  const source = (path: string) => readFileSync(join(__dirname, "..", "src", path), "utf8");

  it("the projects list and the dashboard derive health, never read a stored one", () => {
    for (const path of ["features/projects/ProjectsPage.tsx", "features/dashboard/DashboardPage.tsx"]) {
      const text = source(path);
      expect(text, path).toContain("assessProjectHealth");
      expect(text, path).toContain("overdueCertificates");
    }
    expect(source("features/dashboard/DashboardPage.tsx")).toContain("countProjectHealth");
  });
});
