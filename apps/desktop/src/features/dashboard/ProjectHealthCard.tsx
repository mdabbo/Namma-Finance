import { useTranslation } from "react-i18next";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import type { ProjectHealth, ProjectHealthCounts } from "@mep/core";
import { Card, SectionHeader } from "../../components/ui";
import { HEALTH_FILLS } from "../../components/ProjectHealthBadge";

/** Best first, then unscheduled last; the donut draws the same order. */
const LEGEND_ORDER: readonly ProjectHealth[] = ["ON_TRACK", "ATTENTION", "DELAYED", "NO_SCHEDULE"];

/**
 * Active projects by derived health, as a donut with a counted legend.
 * The legend carries the numbers, so the chart is never the only source.
 */
export function ProjectHealthCard({ counts }: { counts: ProjectHealthCounts }) {
  const { t } = useTranslation();
  const total = LEGEND_ORDER.reduce((sum, health) => sum + counts[health], 0);
  if (total === 0) return null;
  const slices = LEGEND_ORDER
    .filter((health) => counts[health] > 0)
    .map((health) => ({ health, value: counts[health] }));

  return (
    <Card className="min-w-0 p-4">
      <SectionHeader title={t("health.title")} description={t("health.hint")} />
      <div className="flex items-center gap-4" data-testid="project-health-card">
        <div className="relative h-28 w-28 shrink-0" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={slices}
                dataKey="value"
                nameKey="health"
                innerRadius="68%"
                outerRadius="100%"
                paddingAngle={slices.length > 1 ? 3 : 0}
                stroke="none"
                isAnimationActive={false}
              >
                {slices.map((slice) => (
                  <Cell key={slice.health} fill={HEALTH_FILLS[slice.health]} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl font-semibold tnum">{total}</span>
            <span className="text-[10px] uppercase tracking-wide text-muted">
              {t("health.activeProjects")}
            </span>
          </div>
        </div>
        <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
          {LEGEND_ORDER.map((health) => (
            <li key={health} className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: HEALTH_FILLS[health] }}
                  aria-hidden="true"
                />
                <span className="truncate">{t(`health.${health}`)}</span>
              </span>
              <span className="font-medium tnum" data-health-count={health}>
                {counts[health]}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
