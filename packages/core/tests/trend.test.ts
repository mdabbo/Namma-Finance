import { describe, expect, it } from "vitest";
import {
  monthOverMonth,
  monthlyCashInTrend,
  netCashPositionTrend,
  trailingMonths,
  type MonthlyCashPoint,
} from "../src";

const point = (month: string, cashIn: number, cashOut: number): MonthlyCashPoint => ({
  month,
  cashInReporting: cashIn,
  cashOutReporting: cashOut,
  netReporting: cashIn - cashOut,
});

describe("trailingMonths", () => {
  it("crosses a year boundary, oldest first", () => {
    expect(trailingMonths("2026-02", 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });

  it("rejects a malformed month", () => {
    expect(() => trailingMonths("2026-2", 3)).toThrow(RangeError);
  });
});

describe("monthlyCashInTrend", () => {
  it("fills months without collections with a real zero", () => {
    const trend = monthlyCashInTrend([point("2026-10", 500, 0), point("2026-12", 300, 50)], "2026-12", 4);
    expect(trend).toEqual([
      { month: "2026-09", value: 0 },
      { month: "2026-10", value: 500 },
      { month: "2026-11", value: 0 },
      { month: "2026-12", value: 300 },
    ]);
  });

  it("ignores months outside the window", () => {
    const trend = monthlyCashInTrend([point("2025-01", 999, 0)], "2026-12", 2);
    expect(trend.map((p) => p.value)).toEqual([0, 0]);
  });
});

describe("netCashPositionTrend", () => {
  it("ends on the current position and works backwards through later months", () => {
    const series = [point("2026-10", 1_000, 200), point("2026-11", 0, 300), point("2026-12", 500, 0)];
    // Position today 2,000. End of Nov = 2,000 − 500 = 1,500. End of Oct = 1,500 + 300 = 1,800.
    const trend = netCashPositionTrend(series, 2_000, "2026-12", 3);
    expect(trend).toEqual([
      { month: "2026-10", value: 1_800 },
      { month: "2026-11", value: 1_500 },
      { month: "2026-12", value: 2_000 },
    ]);
  });

  it("subtracts future-dated months so this month's point is still the position at its end", () => {
    const series = [point("2026-12", 100, 0), point("2027-01", 40, 0)];
    const trend = netCashPositionTrend(series, 140, "2026-12", 2);
    expect(trend.at(-1)).toEqual({ month: "2026-12", value: 100 });
  });
});

describe("monthOverMonth", () => {
  it("gives the delta and the relative change in basis points", () => {
    expect(monthOverMonth([{ month: "2026-11", value: 400 }, { month: "2026-12", value: 500 }])).toEqual({
      current: 500,
      previous: 400,
      delta: 100,
      changeBp: 2_500,
    });
  });

  it("measures change against the size of a negative base", () => {
    expect(monthOverMonth([{ month: "a", value: -200 }, { month: "b", value: -100 }])?.changeBp).toBe(5_000);
  });

  it("has no relative change when last month was zero", () => {
    expect(monthOverMonth([{ month: "a", value: 0 }, { month: "b", value: 100 }])?.changeBp).toBeNull();
  });

  it("needs two months", () => {
    expect(monthOverMonth([{ month: "a", value: 1 }])).toBeNull();
  });
});
