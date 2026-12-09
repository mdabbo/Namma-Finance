import type { MonthlyCashPoint } from "./dashboard";

/** One month of a KPI trend, in integer reporting minor units. */
export interface TrendPoint {
  month: string; // YYYY-MM
  value: number;
}

export interface MonthOverMonth {
  current: number;
  previous: number;
  delta: number;
  /** Relative change in basis points; null when last month was zero (no base to compare). */
  changeBp: number | null;
}

/** The `count` months ending at `currentMonth` (YYYY-MM), oldest first. */
export function trailingMonths(currentMonth: string, count: number): string[] {
  const match = /^(\d{4})-(\d{2})$/.exec(currentMonth);
  if (!match) throw new RangeError(`invalid month: ${currentMonth}`);
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const months: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(year, month - offset, 1));
    months.push(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return months;
}

/**
 * Cash collected per month for the trailing window. A month with no
 * collections is a real zero — the series is built from every cash-in record —
 * so the gap is filled with 0 rather than skipped.
 */
export function monthlyCashInTrend(
  series: readonly MonthlyCashPoint[],
  currentMonth: string,
  count = 6,
): TrendPoint[] {
  const byMonth = new Map(series.map((point) => [point.month, point.cashInReporting]));
  return trailingMonths(currentMonth, count).map((month) => ({ month, value: byMonth.get(month) ?? 0 }));
}

/**
 * Net cash position at the end of each month in the window, worked backwards
 * from today's position: the balance at the end of month M is the current
 * position minus the net of every later month. This keeps the last point equal
 * to the KPI it sits under instead of starting an unrelated running total.
 */
export function netCashPositionTrend(
  series: readonly MonthlyCashPoint[],
  currentPosition: number,
  currentMonth: string,
  count = 6,
): TrendPoint[] {
  const months = trailingMonths(currentMonth, count);
  return months.map((month) => {
    const later = series
      .filter((point) => point.month > month)
      .reduce((sum, point) => sum + point.netReporting, 0);
    return { month, value: currentPosition - later };
  });
}

/** This month against last month, from the last two points of a trend. */
export function monthOverMonth(trend: readonly TrendPoint[]): MonthOverMonth | null {
  if (trend.length < 2) return null;
  const current = trend[trend.length - 1]!.value;
  const previous = trend[trend.length - 2]!.value;
  const delta = current - previous;
  const changeBp = previous === 0 ? null : Math.round((delta * 10_000) / Math.abs(previous));
  return { current, previous, delta, changeBp };
}
