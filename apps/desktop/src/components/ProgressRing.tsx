import { cx } from "./ui";

const TONES = {
  brand: "var(--color-brand-600)",
  accent: "var(--ui-accent)",
  success: "var(--ui-success)",
  warning: "var(--ui-warning)",
  danger: "var(--ui-danger)",
  muted: "var(--ui-muted)",
} as const;

export type ProgressRingTone = keyof typeof TONES;

/**
 * A circular gauge for a basis-point ratio. `ratioBp` of null draws an empty
 * track with a dash, so an unknown figure is never drawn as 0%.
 */
export function ProgressRing({
  ratioBp,
  label,
  valueText,
  detail,
  tone = "brand",
  size = 64,
  className,
}: {
  ratioBp: number | null;
  label: string;
  /** Text inside the ring, usually the formatted percentage. */
  valueText: string;
  /** Small line under the label, e.g. "7 of 11". */
  detail?: string;
  tone?: ProgressRingTone;
  size?: number;
  className?: string;
}) {
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = ratioBp === null ? 0 : Math.min(10_000, Math.max(0, ratioBp));
  const dash = (clamped / 10_000) * circumference;
  return (
    <div className={cx("flex min-w-0 items-center gap-3", className)} data-ring={label}>
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90 rtl:scale-y-[-1]"
          aria-hidden="true"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--ui-border-subtle)"
            strokeWidth={stroke}
          />
          {clamped > 0 && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={TONES[tone]}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${dash} ${circumference}`}
            />
          )}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-xs font-semibold tnum">
          {valueText}
        </span>
      </div>
      <div className="min-w-0">
        <p className="truncate text-[11px] font-medium uppercase tracking-wide text-muted">{label}</p>
        {detail && <p className="mt-0.5 truncate text-sm font-semibold tnum">{detail}</p>}
      </div>
    </div>
  );
}
