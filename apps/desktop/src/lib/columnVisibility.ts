/**
 * Which table columns a user has hidden, per table. A display preference kept
 * in localStorage: it never changes the data, the search, or the CSV export,
 * which always carries every column so a hidden figure is not silently lost.
 */
export const COLUMN_STORAGE_PREFIX = "dabworks.columns.";
const MAX_HIDDEN = 64;

/** Keys stored for `tableKey`, kept only if they name a column the table has. */
export function parseHiddenColumns(value: unknown, knownKeys: readonly string[]): string[] {
  if (!Array.isArray(value)) return [];
  const known = new Set(knownKeys);
  const hidden = new Set<string>();
  for (const key of value) {
    if (typeof key === "string" && known.has(key)) hidden.add(key);
    if (hidden.size >= MAX_HIDDEN) break;
  }
  return [...hidden];
}

export function readHiddenColumns(tableKey: string, knownKeys: readonly string[]): string[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const stored = localStorage.getItem(`${COLUMN_STORAGE_PREFIX}${tableKey}`);
    return stored === null ? [] : parseHiddenColumns(JSON.parse(stored), knownKeys);
  } catch {
    return [];
  }
}

export function writeHiddenColumns(tableKey: string, hidden: readonly string[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (hidden.length === 0) localStorage.removeItem(`${COLUMN_STORAGE_PREFIX}${tableKey}`);
    else localStorage.setItem(`${COLUMN_STORAGE_PREFIX}${tableKey}`, JSON.stringify(hidden));
  } catch {
    // Storage blocked or full: the choice lasts for this session only.
  }
}

/**
 * Toggle one column. Refuses to hide the last visible hideable column, so a
 * table can never be left with nothing to read.
 */
export function toggleHiddenColumn(
  hidden: readonly string[],
  key: string,
  hideableKeys: readonly string[],
): string[] {
  if (hidden.includes(key)) return hidden.filter((candidate) => candidate !== key);
  const stillVisible = hideableKeys.filter((candidate) => candidate !== key && !hidden.includes(candidate));
  if (stillVisible.length === 0) return [...hidden];
  return [...hidden, key];
}
