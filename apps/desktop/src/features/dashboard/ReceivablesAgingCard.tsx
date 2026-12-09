import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AGING_BUCKETS,
  certificateDueDate,
  computeAging,
  isBillable,
  type AgingBucket,
  type AgingInput,
  type AgingSummary,
} from "@mep/core";
import type { WorkspaceFinancials } from "../../repositories/financials";
import { Card, SectionHeader } from "../../components/ui";
import { useBaseMoney } from "../../lib/baseCurrency";

const BUCKET_FILLS: Record<AgingBucket, string> = {
  CURRENT: "var(--ui-success)",
  D1_30: "var(--ui-warning)",
  D31_60: "var(--ui-accent)",
  D61_90: "color-mix(in srgb, var(--ui-danger) 55%, var(--ui-accent))",
  D90_PLUS: "var(--ui-danger)",
};

/**
 * Unpaid billable certificates as aging inputs, valued in the reporting
 * currency by the workspace's own valuation — the same rule the Reports
 * aging table uses.
 */
export function agingInputsFromWorkspace(financials: WorkspaceFinancials): AgingInput[] {
  const projectById = new Map(financials.projects.map((item) => [item.project.id, item.project]));
  return [...financials.contractStates.values()].flatMap((state) => {
    const project = projectById.get(state.contract.projectId);
    if (!project) return [];
    return state.certificates
      .filter((cs) => isBillable(cs.certificate.status) && cs.unpaidMinor > 0)
      .map((cs) => ({
        certificateId: cs.certificate.id,
        certificateNumber: cs.certificate.number,
        projectName: project.name,
        clientName: "",
        dueDate: certificateDueDate(cs.certificate, state.contract.paymentTermsDays),
        unpaidReporting: financials.valuation.value(cs.unpaidMinor, project.currency, project.fxRateMicro),
      }));
  });
}

export function agingSummaryFor(financials: WorkspaceFinancials, todayIso: string): AgingSummary {
  return computeAging(agingInputsFromWorkspace(financials), todayIso);
}

/** Open receivables split by age, with each bucket's amount written out. */
export function ReceivablesAgingCard({ summary }: { summary: AgingSummary }) {
  const { t } = useTranslation();
  const base = useBaseMoney();
  if (summary.grandTotal <= 0) return null;
  return (
    <Card className="min-w-0 p-4">
      <SectionHeader
        title={t("reports.aging")}
        description={base.format(summary.grandTotal)}
        actions={
          <Link
            to="/finance/receivables"
            className="text-xs font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300"
          >
            {t("dashboard.viewAll")}
          </Link>
        }
      />
      <div
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle"
        role="img"
        aria-label={t("reports.aging")}
        data-testid="aging-bar"
      >
        {AGING_BUCKETS.filter((bucket) => summary.totals[bucket] > 0).map((bucket) => (
          <span
            key={bucket}
            style={{
              width: `${(summary.totals[bucket] / summary.grandTotal) * 100}%`,
              background: BUCKET_FILLS[bucket],
            }}
          />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-5">
        {AGING_BUCKETS.map((bucket) => (
          <li key={bucket} className="min-w-0">
            <span className="flex items-center gap-1.5 text-muted">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: BUCKET_FILLS[bucket] }}
                aria-hidden="true"
              />
              <span className="truncate">{t(`reports.aging${bucket}`)}</span>
            </span>
            <span className="mt-0.5 block font-semibold tnum" data-aging-bucket={bucket}>
              {base.format(summary.totals[bucket])}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
