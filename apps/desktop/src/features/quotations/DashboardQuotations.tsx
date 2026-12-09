import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarClock, Send, Trophy } from "lucide-react";
import { KpiCard } from "../../components/KpiCard";
import { SectionHeader } from "../../components/ui";
import { useFormat } from "../../lib/format";
import { useQuotations } from "../../repositories/quotations";
import { useQuotationFigures } from "./useQuotationFigures";

/**
 * The sales side of the dashboard: open pipeline, this year's win rate and
 * offers about to expire, in the reporting currency. Shown only once the
 * office has a quotation, so a workspace that does not use them sees nothing
 * new. These figures never enter the contract, cash or profit cards above.
 */
export function DashboardQuotations() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { data: quotations = [] } = useQuotations();
  const figures = useQuotationFigures(quotations);
  if (quotations.length === 0) return null;

  const decided = figures ? figures.winRate.wonCount + figures.winRate.lostCount : 0;
  return (
    <section className="mb-5" aria-labelledby="quotations-heading">
      <SectionHeader
        title={<span id="quotations-heading">{t("dashboard.quotations.title")}</span>}
        description={t("dashboard.quotations.description")}
        actions={
          <Link to="/finance/quotations" className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-300">
            {t("dashboard.quotations.open")}
          </Link>
        }
      />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <KpiCard
          label={t("quotations.kpi.pipeline")}
          value={figures ? fmt.money(figures.pipeline.openValue, figures.pipeline.currency, { compactFraction: true }) : "—"}
          icon={Send}
          hint={t("quotations.kpi.pipelineHint", { count: figures?.pipeline.openCount ?? 0 })}
        />
        <KpiCard
          label={t("quotations.kpi.winRate", { year: figures?.year ?? "" })}
          value={!figures || decided === 0 ? "—" : fmt.percent(figures.winRate.byCountBp)}
          icon={Trophy}
          tone="positive"
          hint={t("quotations.kpi.winRateHint", { won: figures?.winRate.wonCount ?? 0, lost: figures?.winRate.lostCount ?? 0 })}
        />
        <KpiCard
          label={t("quotations.kpi.expiring")}
          value={figures ? String(figures.pipeline.expiringCount) : "—"}
          icon={CalendarClock}
          tone={(figures?.pipeline.expiringCount ?? 0) > 0 ? "warning" : "default"}
          hint={t("quotations.kpi.expiringHint", { expired: figures?.pipeline.expiredCount ?? 0 })}
        />
      </div>
    </section>
  );
}
