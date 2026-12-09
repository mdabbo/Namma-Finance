import { useSyncExternalStore } from "react";

/**
 * Display preferences: theme (light / dark / follow Windows), interface text
 * size and table density. Presentation only — none of them touches data,
 * calculations or exports. Stored in the settings table like the theme was.
 */
export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";
export type FontScale = "normal" | "large";
export type TableDensity = "comfortable" | "compact";

export interface DisplayPreferences {
  theme: ThemePreference;
  fontScale: FontScale;
  tableDensity: TableDensity;
}

export const DEFAULT_DISPLAY: DisplayPreferences = {
  theme: "light",
  fontScale: "normal",
  tableDensity: "comfortable",
};

/** Unknown or damaged stored values fall back to the default, never throw. */
export function parseThemePreference(value: unknown): ThemePreference {
  return value === "dark" || value === "system" || value === "light" ? value : DEFAULT_DISPLAY.theme;
}

export function parseFontScale(value: unknown): FontScale {
  return value === "large" ? "large" : "normal";
}

export function parseTableDensity(value: unknown): TableDensity {
  return value === "compact" ? "compact" : "comfortable";
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return preference;
}

/**
 * The header's sun/moon button flips what the user currently SEES, and that
 * choice is explicit: pressing it while following Windows stops following.
 */
export function toggledTheme(current: ResolvedTheme): ThemePreference {
  return current === "dark" ? "light" : "dark";
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(DARK_QUERY).matches
    : false;
}

/** The theme on screen right now, read from the document. */
export function currentResolvedTheme(): ResolvedTheme {
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "dark" : "light";
}

let stopFollowingSystem: (() => void) | null = null;
export const THEME_CHANGED_EVENT = "dabworks:theme-changed";

function setDarkClass(theme: ResolvedTheme): void {
  document.documentElement.classList.toggle("dark", theme === "dark");
  window.dispatchEvent(new Event(THEME_CHANGED_EVENT));
}

/**
 * Apply a theme preference. "system" follows Windows live: switching Windows
 * to dark while the app is open switches the app too.
 */
export function applyThemePreference(preference: ThemePreference): void {
  if (typeof document === "undefined") return;
  stopFollowingSystem?.();
  stopFollowingSystem = null;
  setDarkClass(resolveTheme(preference, systemPrefersDark()));
  if (preference !== "system" || typeof window.matchMedia !== "function") return;
  const media = window.matchMedia(DARK_QUERY);
  const onChange = (event: MediaQueryListEvent) => setDarkClass(event.matches ? "dark" : "light");
  media.addEventListener("change", onChange);
  stopFollowingSystem = () => media.removeEventListener("change", onChange);
}

/** Text size and table density live on <html> as data attributes read by styles.css. */
export function applyFontScale(scale: FontScale): void {
  if (typeof document === "undefined") return;
  if (scale === "large") document.documentElement.dataset.fontScale = "large";
  else delete document.documentElement.dataset.fontScale;
}

export function applyTableDensity(density: TableDensity): void {
  if (typeof document === "undefined") return;
  if (density === "compact") document.documentElement.dataset.density = "compact";
  else delete document.documentElement.dataset.density;
}

function subscribeTheme(onChange: () => void): () => void {
  window.addEventListener(THEME_CHANGED_EVENT, onChange);
  return () => window.removeEventListener(THEME_CHANGED_EVENT, onChange);
}

/** The theme on screen, kept current when Windows switches while following the system. */
export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribeTheme, currentResolvedTheme, () => "light");
}

export function applyDisplayPreferences(prefs: DisplayPreferences): void {
  applyThemePreference(prefs.theme);
  applyFontScale(prefs.fontScale);
  applyTableDensity(prefs.tableDensity);
}
