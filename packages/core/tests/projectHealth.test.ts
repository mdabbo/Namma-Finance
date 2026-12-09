import { describe, expect, it } from "vitest";
import {
  HEALTH_ATTENTION_GAP_BP,
  HEALTH_DELAYED_GAP_BP,
  assessProjectHealth,
  countProjectHealth,
  type ProjectHealthInput,
} from "../src";

// A 100-day schedule: each day is exactly 100 bp of time used.
const project = (overrides: Partial<ProjectHealthInput> = {}): ProjectHealthInput => ({
  status: "ACTIVE",
  startDate: "2026-01-01",
  endDate: "2026-04-11",
  progressBp: 5_000,
  overdueCertificates: 0,
  ...overrides,
});

describe("assessProjectHealth", () => {
  it("is on track when progress keeps pace with time", () => {
    // Day 50 of 100: 50% time used, 50% progress.
    const result = assessProjectHealth(project(), "2026-02-20");
    expect(result).toEqual({
      health: "ON_TRACK",
      reasons: [],
      timeUsedBp: 5_000,
      progressBp: 5_000,
      scheduleGapBp: 0,
    });
  });

  it("needs attention exactly at the attention gap, not one point before", () => {
    // Day 60: 60% time used. Progress 50% → gap 1000.
    expect(assessProjectHealth(project(), "2026-03-02")?.health).toBe("ATTENTION");
    expect(assessProjectHealth(project(), "2026-03-02")?.reasons).toEqual(["SLIGHTLY_BEHIND"]);
    expect(assessProjectHealth(project({ progressBp: 5_001 }), "2026-03-02")?.health).toBe("ON_TRACK");
    expect(HEALTH_ATTENTION_GAP_BP).toBe(1_000);
  });

  it("is delayed exactly at the delayed gap", () => {
    // Day 75: 75% time used. Progress 50% → gap 2500.
    const result = assessProjectHealth(project(), "2026-03-17");
    expect(result?.health).toBe("DELAYED");
    expect(result?.reasons).toEqual(["BEHIND_SCHEDULE"]);
    expect(result?.scheduleGapBp).toBe(HEALTH_DELAYED_GAP_BP);
    expect(assessProjectHealth(project({ progressBp: 5_001 }), "2026-03-17")?.health).toBe("ATTENTION");
  });

  it("is delayed once the end date has passed with work left", () => {
    const result = assessProjectHealth(project({ progressBp: 9_900 }), "2026-04-12");
    expect(result?.health).toBe("DELAYED");
    expect(result?.reasons).toEqual(["PAST_END_DATE"]);
    expect(result?.timeUsedBp).toBe(10_000);
  });

  it("is on track past the end date when the work is complete", () => {
    expect(assessProjectHealth(project({ progressBp: 10_000 }), "2026-06-01")?.health).toBe("ON_TRACK");
  });

  it("treats the end date itself as still within the schedule", () => {
    const result = assessProjectHealth(project({ progressBp: 9_900 }), "2026-04-11");
    expect(result?.reasons).not.toContain("PAST_END_DATE");
    expect(result?.timeUsedBp).toBe(10_000);
  });

  it("counts no time used before the start date", () => {
    const result = assessProjectHealth(project({ progressBp: 0 }), "2025-12-01");
    expect(result?.timeUsedBp).toBe(0);
    expect(result?.health).toBe("ON_TRACK");
  });

  it("never assumes a project without a schedule is on track", () => {
    for (const dates of [
      { startDate: null },
      { endDate: null },
      { endDate: "2026-01-01" }, // end equals start
      { endDate: "2025-12-01" }, // end before start
      { startDate: "2026-02-30" }, // not a real date
      { startDate: "01/01/2026" }, // not ISO
    ]) {
      const result = assessProjectHealth(project(dates), "2026-02-20");
      expect(result?.health, JSON.stringify(dates)).toBe("NO_SCHEDULE");
      expect(result?.reasons).toEqual(["NO_DATES"]);
      expect(result?.timeUsedBp).toBeNull();
      expect(result?.scheduleGapBp).toBeNull();
    }
  });

  it("raises an on-track or unscheduled project to attention for overdue certificates", () => {
    const onTrack = assessProjectHealth(project({ overdueCertificates: 2 }), "2026-02-20");
    expect(onTrack?.health).toBe("ATTENTION");
    expect(onTrack?.reasons).toEqual(["OVERDUE_CERTIFICATES"]);

    const unscheduled = assessProjectHealth(project({ endDate: null, overdueCertificates: 1 }), "2026-02-20");
    expect(unscheduled?.health).toBe("ATTENTION");
    expect(unscheduled?.reasons).toEqual(["NO_DATES", "OVERDUE_CERTIFICATES"]);
  });

  it("keeps a delayed project delayed when certificates are also overdue", () => {
    const result = assessProjectHealth(project({ overdueCertificates: 1 }), "2026-03-17");
    expect(result?.health).toBe("DELAYED");
    expect(result?.reasons).toEqual(["BEHIND_SCHEDULE", "OVERDUE_CERTIFICATES"]);
  });

  it("does not assess projects that are not active", () => {
    for (const status of ["ON_HOLD", "COMPLETED", "CANCELLED"] as const) {
      expect(assessProjectHealth(project({ status }), "2026-03-17")).toBeNull();
    }
  });

  it("clamps stored progress outside 0..10000", () => {
    expect(assessProjectHealth(project({ progressBp: 12_000 }), "2026-06-01")?.progressBp).toBe(10_000);
    expect(assessProjectHealth(project({ progressBp: -5 }), "2026-01-01")?.progressBp).toBe(0);
  });

  it("rejects an invalid today", () => {
    expect(() => assessProjectHealth(project(), "2026-13-01")).toThrow(RangeError);
  });
});

describe("countProjectHealth", () => {
  it("counts active projects only, by health", () => {
    const counts = countProjectHealth(
      [
        project(),
        project({ progressBp: 1_000 }),
        project({ overdueCertificates: 1 }),
        project({ startDate: null }),
        project({ status: "COMPLETED", progressBp: 0 }),
      ],
      "2026-02-20",
    );
    expect(counts).toEqual({ ON_TRACK: 1, ATTENTION: 1, DELAYED: 1, NO_SCHEDULE: 1 });
  });
});
