import { useTranslation } from "react-i18next";
import type { ProjectHealth, ProjectHealthAssessment } from "@mep/core";
import { useFormat } from "../lib/format";
import { Badge } from "./ui";

export const HEALTH_TONES: Record<ProjectHealth, "success" | "warning" | "danger" | "neutral"> = {
  ON_TRACK: "success",
  ATTENTION: "warning",
  DELAYED: "danger",
  NO_SCHEDULE: "neutral",
};

/** Chart fills per health, as theme tokens so both themes stay legible. */
export const HEALTH_FILLS: Record<ProjectHealth, string> = {
  ON_TRACK: "var(--ui-success)",
  ATTENTION: "var(--ui-warning)",
  DELAYED: "var(--ui-danger)",
  NO_SCHEDULE: "var(--ui-muted)",
};

/**
 * A derived health badge. The hover text gives the evidence behind it — time
 * used against progress, and each reason — so the label is never unexplained.
 */
export function ProjectHealthBadge({ assessment }: { assessment: ProjectHealthAssessment }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const lines = [
    ...(assessment.timeUsedBp === null
      ? []
      : [t("health.timeUsed", {
          time: fmt.percent(assessment.timeUsedBp),
          progress: fmt.percent(assessment.progressBp),
        })]),
    ...assessment.reasons.map((reason) => t(`health.reason.${reason}`)),
  ];
  return (
    <span title={lines.join("\n")} data-health={assessment.health}>
      <Badge tone={HEALTH_TONES[assessment.health]} label={t(`health.${assessment.health}`)} />
    </span>
  );
}
