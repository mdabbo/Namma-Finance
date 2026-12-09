import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { Card, cx } from "./ui";

export interface KpiChange {
  /** Ready-to-show text, e.g. "+12% vs last month". */
  label: string;
  direction: "up" | "down" | "flat";
  /** Whether this direction is good news for this figure (colours the line). */
  good: boolean;
}

interface KpiCardProps {
  label: string;
  value: string;
  icon: LucideIcon;
  tone?: "default" | "positive" | "negative" | "warning";
  hint?: string;
  /** Monthly values, oldest first. Only pass a trend built from real records. */
  trend?: readonly number[];
  change?: KpiChange;
}

const TONES = {
  default: "text-brand-600 bg-brand-50 dark:bg-brand-900/40 dark:text-brand-200",
  positive: "text-emerald-600 bg-emerald-50 dark:bg-emerald-900/40 dark:text-emerald-300",
  negative: "text-red-600 bg-red-50 dark:bg-red-900/40 dark:text-red-300",
  warning: "text-amber-600 bg-amber-50 dark:bg-amber-900/40 dark:text-amber-300",
};

const CHANGE_ICONS = { up: ArrowUpRight, down: ArrowDownRight, flat: ArrowRight };

export function KpiCard({ label, value, icon: Icon, tone = "default", hint, trend, change }: KpiCardProps) {
  const ChangeIcon = change ? CHANGE_ICONS[change.direction] : null;
  return (
    <Card variant="summary" className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-muted">{label}</p>
          <p className="mt-1 truncate text-xl font-semibold tracking-tight tnum" title={value}>
            {value}
          </p>
          {hint && <p className="mt-1 text-xs leading-4 text-muted">{hint}</p>}
        </div>
        <div className={cx("shrink-0 rounded-lg p-2", TONES[tone])}>
          <Icon size={18} aria-hidden="true" />
        </div>
      </div>
      {(change || (trend && trend.length > 1)) && (
        <div className="mt-2 flex items-end justify-between gap-2">
          {change && ChangeIcon ? (
            <span
              data-kpi-change={change.direction}
              className={cx(
                "inline-flex min-w-0 items-center gap-0.5 whitespace-nowrap text-[11px] font-medium tnum",
                change.direction === "flat"
                  ? "text-muted"
                  : change.good
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-red-700 dark:text-red-300",
              )}
            >
              <ChangeIcon size={12} className="rtl:-scale-x-100" aria-hidden="true" />
              {change.label}
            </span>
          ) : (
            <span />
          )}
          {trend && trend.length > 1 && (
            <Sparkline
              values={trend}
              color={change && change.direction !== "flat" && !change.good ? "var(--ui-danger)" : "var(--ui-success)"}
            />
          )}
        </div>
      )}
    </Card>
  );
}

/**
 * A small line of monthly values. Decorative: the figure and the change text
 * carry the information, so it is hidden from assistive technology.
 */
export function Sparkline({ values, color }: { values: readonly number[]; color: string }) {
  const width = 88;
  const height = 26;
  const pad = 2;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = (width - pad * 2) / (values.length - 1);
  const points = values.map((value, index) => {
    const x = pad + index * step;
    // A flat series sits mid-height rather than on the floor.
    const y = max === min ? height / 2 : height - pad - ((value - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 rtl:-scale-x-100"
      aria-hidden="true"
      data-sparkline={values.length}
    >
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
