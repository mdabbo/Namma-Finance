import type { ProjectStatus } from "../domain/types";

/**
 * Schedule health of an active project, derived only from stored evidence:
 * the project's dates, its recorded progress, and its overdue certificates.
 *
 * Nothing here is typed in by a user. A project without a usable schedule is
 * reported as NO_SCHEDULE rather than assumed to be on track.
 */
export type ProjectHealth = "ON_TRACK" | "ATTENTION" | "DELAYED" | "NO_SCHEDULE";

export type ProjectHealthReason =
  /** Today is after the end date and progress is below 100%. */
  | "PAST_END_DATE"
  /** Time used is ahead of progress by at least HEALTH_DELAYED_GAP_BP. */
  | "BEHIND_SCHEDULE"
  /** Time used is ahead of progress by at least HEALTH_ATTENTION_GAP_BP. */
  | "SLIGHTLY_BEHIND"
  /** At least one billable certificate is past its due date and unpaid. */
  | "OVERDUE_CERTIFICATES"
  /** Start or end date missing, malformed, or the end is not after the start. */
  | "NO_DATES";

/** Gap (time used − progress) at which a project needs attention: 10 points. */
export const HEALTH_ATTENTION_GAP_BP = 1_000;
/** Gap (time used − progress) at which a project is delayed: 25 points. */
export const HEALTH_DELAYED_GAP_BP = 2_500;

export interface ProjectHealthInput {
  status: ProjectStatus;
  startDate: string | null;
  endDate: string | null;
  progressBp: number;
  overdueCertificates: number;
}

export interface ProjectHealthAssessment {
  health: ProjectHealth;
  reasons: ProjectHealthReason[];
  /** Share of the schedule elapsed, 0..10000; null without a usable schedule. */
  timeUsedBp: number | null;
  progressBp: number;
  /** timeUsedBp − progressBp; null without a usable schedule. */
  scheduleGapBp: number | null;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** Days since the epoch for a strict YYYY-MM-DD date, or null if it is not a real date. */
function isoDay(value: string | null): number | null {
  if (!value) return null;
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return ms / DAY_MS;
}

/**
 * Assess one project on `todayIso` (YYYY-MM-DD). Returns null for any project
 * that is not ACTIVE: on-hold, completed and cancelled work has no schedule to
 * be behind.
 */
export function assessProjectHealth(
  input: ProjectHealthInput,
  todayIso: string,
): ProjectHealthAssessment | null {
  if (input.status !== "ACTIVE") return null;
  const today = isoDay(todayIso);
  if (today === null) throw new RangeError(`invalid ISO date: ${todayIso}`);

  const progressBp = Math.min(10_000, Math.max(0, Math.trunc(input.progressBp)));
  const reasons: ProjectHealthReason[] = [];
  let health: ProjectHealth = "ON_TRACK";
  let timeUsedBp: number | null = null;
  let scheduleGapBp: number | null = null;

  const start = isoDay(input.startDate);
  const end = isoDay(input.endDate);
  if (start === null || end === null || end <= start) {
    reasons.push("NO_DATES");
    health = "NO_SCHEDULE";
  } else {
    const elapsed = Math.min(end - start, Math.max(0, today - start));
    timeUsedBp = Math.floor((elapsed * 10_000) / (end - start));
    scheduleGapBp = timeUsedBp - progressBp;
    if (today > end && progressBp < 10_000) {
      reasons.push("PAST_END_DATE");
      health = "DELAYED";
    } else if (scheduleGapBp >= HEALTH_DELAYED_GAP_BP) {
      reasons.push("BEHIND_SCHEDULE");
      health = "DELAYED";
    } else if (scheduleGapBp >= HEALTH_ATTENTION_GAP_BP) {
      reasons.push("SLIGHTLY_BEHIND");
      health = "ATTENTION";
    }
  }

  if (input.overdueCertificates > 0) {
    reasons.push("OVERDUE_CERTIFICATES");
    if (health === "ON_TRACK" || health === "NO_SCHEDULE") health = "ATTENTION";
  }

  return { health, reasons, timeUsedBp, progressBp, scheduleGapBp };
}

/** Worst first: the order a list sorted by health should take. */
export const PROJECT_HEALTH_ORDER: readonly ProjectHealth[] = [
  "DELAYED",
  "ATTENTION",
  "NO_SCHEDULE",
  "ON_TRACK",
];

export type ProjectHealthCounts = Record<ProjectHealth, number>;

/** Count active projects by health; non-active projects are not counted. */
export function countProjectHealth(
  projects: readonly ProjectHealthInput[],
  todayIso: string,
): ProjectHealthCounts {
  const counts: ProjectHealthCounts = { ON_TRACK: 0, ATTENTION: 0, DELAYED: 0, NO_SCHEDULE: 0 };
  for (const project of projects) {
    const assessment = assessProjectHealth(project, todayIso);
    if (assessment) counts[assessment.health] += 1;
  }
  return counts;
}
