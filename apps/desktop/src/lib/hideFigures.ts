import { useCallback, useEffect, useState } from "react";

/**
 * "Hide figures": blurs numbers on screen while it is shared or someone is
 * looking over a shoulder. A per-machine display preference only — it is kept
 * in localStorage, never in the database, never synced, and it changes no
 * value, export or print (print styles ignore it).
 */
export const HIDE_FIGURES_STORAGE_KEY = "dabworks.hideFigures";
const ATTRIBUTE = "figures";
const CHANGE_EVENT = "dabworks:hide-figures";

export function readHideFigures(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(HIDE_FIGURES_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Apply the preference to the document root, where the stylesheet reads it. */
export function applyHideFigures(hidden: boolean): void {
  if (typeof document === "undefined") return;
  if (hidden) document.documentElement.dataset[ATTRIBUTE] = "hidden";
  else delete document.documentElement.dataset[ATTRIBUTE];
}

export function useHideFigures(): [boolean, () => void] {
  const [hidden, setHidden] = useState(readHideFigures);

  useEffect(() => {
    applyHideFigures(hidden);
  }, [hidden]);

  useEffect(() => {
    const sync = () => setHidden(readHideFigures());
    window.addEventListener(CHANGE_EVENT, sync);
    return () => window.removeEventListener(CHANGE_EVENT, sync);
  }, []);

  const toggle = useCallback(() => {
    const next = !readHideFigures();
    try {
      if (next) localStorage.setItem(HIDE_FIGURES_STORAGE_KEY, "1");
      else localStorage.removeItem(HIDE_FIGURES_STORAGE_KEY);
    } catch {
      // Storage unavailable: still honour the toggle for this session.
    }
    setHidden(next);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return [hidden, toggle];
}
