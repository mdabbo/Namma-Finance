import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { resources } from "@mep/core/i18n";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  DEFAULT_DISPLAY,
  applyDisplayPreferences,
  applyFontScale,
  applyTableDensity,
  applyThemePreference,
  currentResolvedTheme,
  parseFontScale,
  parseTableDensity,
  parseThemePreference,
  resolveTheme,
  toggledTheme,
} from "../src/lib/displayPrefs";
import { DataTable, type Column } from "../src/components/DataTable";

beforeAll(async () => {
  await i18next.use(initReactI18next).init({
    resources,
    lng: "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
});

const source = (path: string) => readFileSync(join(__dirname, "..", "src", path), "utf8");

/** A minimal <html> + window with a controllable Windows dark-mode switch. */
function fakeBrowser(systemDark: boolean) {
  const classes = new Set<string>();
  const dataset: Record<string, string> = {};
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const media = {
    matches: systemDark,
    addEventListener: (_: string, fn: (event: { matches: boolean }) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (event: { matches: boolean }) => void) => listeners.delete(fn),
  };
  (globalThis as Record<string, unknown>).document = {
    documentElement: {
      classList: {
        toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
        contains: (name: string) => classes.has(name),
      },
      dataset,
    },
  };
  (globalThis as Record<string, unknown>).window = {
    matchMedia: () => media,
    dispatchEvent: () => true,
  };
  return {
    dataset,
    listeners,
    switchWindows(dark: boolean) {
      media.matches = dark;
      for (const fn of [...listeners]) fn({ matches: dark });
    },
  };
}

afterEach(() => {
  applyThemePreference("light"); // drop any system listener while the fake is still installed
  delete (globalThis as Record<string, unknown>).document;
  delete (globalThis as Record<string, unknown>).window;
});

describe("display preference parsing", () => {
  it("keeps known values and falls back to defaults for anything else", () => {
    expect(parseThemePreference("dark")).toBe("dark");
    expect(parseThemePreference("system")).toBe("system");
    expect(parseThemePreference("light")).toBe("light");
    expect(parseThemePreference("blue")).toBe("light");
    expect(parseThemePreference(undefined)).toBe("light");
    expect(parseFontScale("large")).toBe("large");
    expect(parseFontScale("huge")).toBe("normal");
    expect(parseFontScale(undefined)).toBe("normal");
    expect(parseTableDensity("compact")).toBe("compact");
    expect(parseTableDensity("tiny")).toBe("comfortable");
    expect(parseTableDensity(undefined)).toBe("comfortable");
    expect(DEFAULT_DISPLAY).toEqual({ theme: "light", fontScale: "normal", tableDensity: "comfortable" });
  });

  it("resolves 'system' from the Windows setting and keeps explicit choices", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("the header button flips what is on screen into an explicit choice", () => {
    expect(toggledTheme("dark")).toBe("light");
    expect(toggledTheme("light")).toBe("dark");
  });
});

describe("applying display preferences", () => {
  it("follows Windows live while set to 'system'", () => {
    const browser = fakeBrowser(true);
    applyThemePreference("system");
    expect(currentResolvedTheme()).toBe("dark");
    browser.switchWindows(false);
    expect(currentResolvedTheme()).toBe("light");
    browser.switchWindows(true);
    expect(currentResolvedTheme()).toBe("dark");
  });

  it("stops following Windows once an explicit theme is chosen", () => {
    const browser = fakeBrowser(false);
    applyThemePreference("system");
    expect(browser.listeners.size).toBe(1);
    applyThemePreference("light");
    expect(browser.listeners.size).toBe(0);
    browser.switchWindows(true);
    expect(currentResolvedTheme()).toBe("light");
  });

  it("does not stack listeners when 'system' is applied twice", () => {
    const browser = fakeBrowser(false);
    applyThemePreference("system");
    applyThemePreference("system");
    expect(browser.listeners.size).toBe(1);
  });

  it("puts text size and density on <html> and removes them for the defaults", () => {
    const browser = fakeBrowser(false);
    applyDisplayPreferences({ theme: "dark", fontScale: "large", tableDensity: "compact" });
    expect(currentResolvedTheme()).toBe("dark");
    expect(browser.dataset).toEqual({ fontScale: "large", density: "compact" });
    applyFontScale("normal");
    applyTableDensity("comfortable");
    expect(browser.dataset).toEqual({});
  });
});

describe("table density", () => {
  const columns: Column<{ id: number; name: string }>[] = [{ key: "name", header: "Name", value: (r) => r.name }];
  const render = (density?: "comfortable" | "compact") =>
    renderToStaticMarkup(
      createElement(DataTable<{ id: number; name: string }>, {
        rows: [{ id: 1, name: "Row" }],
        columns,
        rowKey: (r) => r.id,
        searchable: false,
        density,
      }),
    );

  it("tables without a fixed density follow the user setting", () => {
    expect(render()).toContain("data-density-auto");
  });

  it("tables that fix their own density keep it", () => {
    expect(render("compact")).not.toContain("data-density-auto");
    expect(render("comfortable")).not.toContain("data-density-auto");
  });

  it("styles scale the root for large text and tighten only following tables", () => {
    const css = source("styles.css");
    expect(css).toMatch(/:root\[data-font-scale="large"\]\s*\{\s*font-size: 112\.5%;/);
    expect(css).toMatch(/:root\[data-density="compact"\] td\[data-density-auto\]/);
    // body text must be rem-based or "large" would leave it at 14px
    expect(css).toMatch(/body \{[^}]*font-size: 0\.875rem;/);
  });
});

describe("settings wiring", () => {
  it("stores the new preferences under their own keys and applies them on save and at startup", () => {
    const settings = source("lib/settings.ts");
    expect(settings).toContain('fontScale: "font_scale"');
    expect(settings).toContain('tableDensity: "table_density"');
    expect(settings).toContain('if (input.key === "fontScale") applyFontScale(input.value);');
    expect(settings).toContain('if (input.key === "tableDensity") applyTableDensity(input.value);');
    expect(source("main.tsx")).toContain("applyDisplayPreferences(display);");
  });

  it("offers all three choices in settings", () => {
    const page = source("features/settings/SettingsPage.tsx");
    expect(page).toContain('<option value="system">');
    expect(page).toContain('<option value="large">');
    expect(page).toContain('<option value="compact">');
  });
});
