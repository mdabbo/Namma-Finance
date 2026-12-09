import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { resources } from "@mep/core/i18n";
import { computeAging } from "@mep/core";
import { BriefcaseBusiness } from "lucide-react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { KpiCard, Sparkline } from "../src/components/KpiCard";
import { ProgressRing } from "../src/components/ProgressRing";
import {
  BACKUP_STALE_DAYS,
  backupIndicator,
  parseSqliteUtc,
  relativeTime,
  syncIndicator,
} from "../src/components/StatusIndicators";
import {
  COLUMN_STORAGE_PREFIX,
  parseHiddenColumns,
  readHiddenColumns,
  toggleHiddenColumn,
  writeHiddenColumns,
} from "../src/lib/columnVisibility";
import { HIDE_FIGURES_STORAGE_KEY, readHideFigures } from "../src/lib/hideFigures";
import { ReceivablesAgingCard } from "../src/features/dashboard/ReceivablesAgingCard";

beforeAll(async () => {
  await i18next.use(initReactI18next).init({
    resources,
    lng: "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
});

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  };
}

afterEach(() => {
  delete (globalThis as { localStorage?: Storage }).localStorage;
});

const source = (path: string) => readFileSync(join(__dirname, "..", "src", path), "utf8");

describe("KpiCard trend", () => {
  it("draws a sparkline and the change only when given", () => {
    const plain = renderToStaticMarkup(createElement(KpiCard, { label: "A", value: "1", icon: BriefcaseBusiness }));
    expect(plain).not.toContain("data-sparkline");
    expect(plain).not.toContain("data-kpi-change");

    const html = renderToStaticMarkup(
      createElement(KpiCard, {
        label: "Cash in",
        value: "500",
        icon: BriefcaseBusiness,
        trend: [1, 2, 3],
        change: { label: "+25% vs last month", direction: "up", good: true },
      }),
    );
    expect(html).toContain('data-sparkline="3"');
    expect(html).toContain('data-kpi-change="up"');
    expect(html).toContain("+25% vs last month");
    expect(html).toContain("text-emerald-700");
  });

  it("colours a bad change red and draws a flat series mid-height", () => {
    const html = renderToStaticMarkup(
      createElement(KpiCard, {
        label: "Net",
        value: "1",
        icon: BriefcaseBusiness,
        trend: [5, 5],
        change: { label: "−1", direction: "down", good: false },
      }),
    );
    expect(html).toContain("text-red-700");
    expect(html).toContain("var(--ui-danger)");
    expect(renderToStaticMarkup(createElement(Sparkline, { values: [5, 5], color: "x" }))).toContain(
      'points="2.0,13.0 86.0,13.0"',
    );
  });

  it("trends only the KPIs that have monthly records behind them", () => {
    const text = source("features/dashboard/DashboardPage.tsx");
    expect(text).toContain("monthlyCashInTrend(monthly");
    expect(text).toContain("netCashPositionTrend(monthly, money.netCash");
    // Contract value and receivables have no stored history: exactly two trends.
    expect(text.match(/trend=\{trends\?\./g)).toHaveLength(2);
  });
});

describe("ProgressRing", () => {
  it("draws no arc for an unknown ratio instead of a 0% claim", () => {
    const html = renderToStaticMarkup(createElement(ProgressRing, { ratioBp: null, label: "Collected", valueText: "—" }));
    expect(html.match(/<circle/g)).toHaveLength(1);
    expect(html).toContain(">—<");
  });

  it("draws the arc in proportion and clamps above 100%", () => {
    const half = renderToStaticMarkup(createElement(ProgressRing, { ratioBp: 5_000, label: "P", valueText: "50%", size: 64 }));
    const circumference = 2 * Math.PI * 29;
    expect(half).toContain(`stroke-dasharray="${circumference / 2} ${circumference}"`);
    const over = renderToStaticMarkup(createElement(ProgressRing, { ratioBp: 15_000, label: "P", valueText: "150%", size: 64 }));
    expect(over).toContain(`stroke-dasharray="${circumference} ${circumference}"`);
  });
});

describe("sync and backup indicators", () => {
  it("says nothing about sync when it is not set up", () => {
    expect(syncIndicator({ configured: false, signedIn: true, report: { ok: true, finishedAt: "x" } })).toEqual({ kind: "off" });
  });

  it("distinguishes signed out, never run, ok and failed", () => {
    expect(syncIndicator({ configured: true, signedIn: false, report: null }).kind).toBe("signedOut");
    expect(syncIndicator({ configured: true, signedIn: true, report: null }).kind).toBe("never");
    expect(syncIndicator({ configured: true, signedIn: true, report: { ok: true, finishedAt: "t" } })).toEqual({ kind: "ok", at: "t" });
    expect(syncIndicator({ configured: true, signedIn: true, report: { ok: false, finishedAt: "t" } })).toEqual({ kind: "failed", at: "t" });
  });

  it("reads SQLite datetime('now') as UTC", () => {
    expect(parseSqliteUtc("2026-12-07 10:00:00")).toBe(Date.UTC(2026, 11, 7, 10));
    expect(parseSqliteUtc("2026-12-07T10:00:00Z")).toBe(Date.UTC(2026, 11, 7, 10));
  });

  it("flags a backup older than the stale limit, and a missing one", () => {
    const now = Date.UTC(2026, 11, 20, 12);
    expect(backupIndicator(null, now)).toEqual({ kind: "never" });
    expect(backupIndicator("garbage", now)).toEqual({ kind: "never" });
    expect(backupIndicator("2026-12-14 12:00:00", now).kind).toBe("fresh");
    const staleDay = new Date(now - (BACKUP_STALE_DAYS + 1) * 86_400_000).toISOString();
    expect(backupIndicator(staleDay, now).kind).toBe("stale");
  });

  it("writes relative times in both languages", () => {
    const now = Date.UTC(2026, 11, 7, 12);
    expect(relativeTime(now - 2 * 60_000, now, "en")).toBe("2 minutes ago");
    expect(relativeTime(now - 3 * 86_400_000, now, "en")).toBe("3 days ago");
    expect(relativeTime(now - 2 * 60_000, now, "ar")).toMatch(/دقيقت|دقائق/);
  });

  it("shows backup status only to roles that can open backups", () => {
    expect(source("app/Layout.tsx")).toContain('role !== "ENGINEER" && !rolePending && <BackupStatus />');
  });
});

describe("hide figures", () => {
  it("is a per-machine preference read from localStorage, off by default", () => {
    expect(readHideFigures()).toBe(false);
    globalThis.localStorage = memoryStorage();
    expect(readHideFigures()).toBe(false);
    localStorage.setItem(HIDE_FIGURES_STORAGE_KEY, "1");
    expect(readHideFigures()).toBe(true);
  });

  it("blurs on screen only, so print and PDF are unaffected", () => {
    const css = source("styles.css");
    const rule = css.slice(css.indexOf("/* Hide figures"));
    expect(rule.indexOf("@media screen")).toBeGreaterThan(-1);
    expect(rule.indexOf("@media screen")).toBeLessThan(rule.indexOf(':root[data-figures="hidden"]'));
  });
});

describe("column chooser", () => {
  const keys = ["code", "name", "value"];

  it("keeps only known string keys from storage", () => {
    expect(parseHiddenColumns(["name", 3, "nope", "name"], keys)).toEqual(["name"]);
    expect(parseHiddenColumns("name", keys)).toEqual([]);
  });

  it("never hides the last visible column", () => {
    expect(toggleHiddenColumn(["code", "name"], "value", keys)).toEqual(["code", "name"]);
    expect(toggleHiddenColumn(["code"], "name", keys)).toEqual(["code", "name"]);
    expect(toggleHiddenColumn(["code"], "code", keys)).toEqual([]);
  });

  it("round-trips through storage and clears when nothing is hidden", () => {
    globalThis.localStorage = memoryStorage();
    writeHiddenColumns("projects", ["value"]);
    expect(readHiddenColumns("projects", keys)).toEqual(["value"]);
    writeHiddenColumns("projects", []);
    expect(localStorage.getItem(`${COLUMN_STORAGE_PREFIX}projects`)).toBeNull();
  });

  it("hides columns on screen but exports every column", () => {
    const text = source("components/DataTable.tsx");
    expect(text).toContain("buildCsv(columns, filtered)");
    expect(text.match(/shownColumns\.map/g)).toHaveLength(2);
  });
});

describe("ReceivablesAgingCard", () => {
  it("writes each bucket's amount and hides itself when nothing is owed", () => {
    const summary = computeAging(
      [
        { certificateId: 1, certificateNumber: "C1", projectName: "P", clientName: "", dueDate: "2026-12-10", unpaidReporting: 100_00 },
        { certificateId: 2, certificateNumber: "C2", projectName: "P", clientName: "", dueDate: "2026-08-01", unpaidReporting: 50_00 },
      ],
      "2026-12-07",
    );
    const render = (s: typeof summary) =>
      renderToStaticMarkup(createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(MemoryRouter, null, createElement(ReceivablesAgingCard, { summary: s })),
        ));
    const html = render(summary);
    expect(html).toContain('data-aging-bucket="CURRENT"');
    expect(html).toContain('data-aging-bucket="D90_PLUS"');
    expect(html).toContain("Over 90 days");
    expect(render(computeAging([], "2026-12-07"))).toBe("");
  });

  it("values certificates with the workspace valuation, never a fixed EGP rule", () => {
    const text = source("features/dashboard/ReceivablesAgingCard.tsx");
    expect(text).toContain("financials.valuation.value(");
    expect(text).not.toContain("EGP_VALUATION");
  });
});
