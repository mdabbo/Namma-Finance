import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarClock, FilePen, Plus, Send, Trophy } from "lucide-react";
import {
  QUOTATION_EXPIRING_DAYS,
  QUOTATION_STATUSES,
  currencyInfo,
  quotationDaysLeft,
  quotationPipeline,
  quotationRevisionLabel,
  quotationWinRate,
  type QuotationStatus,
} from "@mep/core";
import { DataTable, type Column } from "../../components/DataTable";
import { KpiCard } from "../../components/KpiCard";
import { Badge, Button, PageHeader, Select } from "../../components/ui";
import type { SavedViewFilters } from "../../lib/savedViews";
import { minorToInput, todayIso, useFormat } from "../../lib/format";
import { quotationFacts, useQuotationMutations, useQuotations, type Quotation } from "../../repositories/quotations";
import { CreateQuotationDialog } from "./QuotationForms";
import { QUOTATION_STATUS_TONES, filterQuotations, isQuotationStatus, quotationErrorMessage, statusOf } from "./quotationModel";

/**
 * Quotations (plan step D3): every price offer sent to a client before a
 * contract exists. Status is worked out, never stored: draft until the latest
 * revision is sent, then sent or expired by its validity date, until someone
 * records won, lost or cancelled.
 */
export function QuotationsPage() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const navigate = useNavigate();
  const today = todayIso();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [statusFilter, setStatusFilter] = useState<QuotationStatus | "">("");
  const [creating, setCreating] = useState(false);
  const { data: quotations = [], isLoading } = useQuotations({ includeArchived });
  const mutations = useQuotationMutations();

  // KPIs describe the live pipeline, so archived rows never count.
  const live = useMemo(() => quotations.filter((q) => !q.archivedAt), [quotations]);
  const pipeline = useMemo(() => quotationPipeline(live.map(quotationFacts), today), [live, today]);
  const year = today.slice(0, 4);
  const winRate = useMemo(() => quotationWinRate(live.map(quotationFacts), `${year}-01-01`, `${year}-12-31`), [live, year]);
  const rows = useMemo(() => filterQuotations(quotations, statusFilter, today), [quotations, statusFilter, today]);

  const viewFilters: SavedViewFilters = { status: statusFilter, archived: includeArchived ? "1" : "" };
  function applyViewFilters(next: SavedViewFilters) {
    const status = next.status ?? "";
    setStatusFilter(isQuotationStatus(status) ? status : "");
    setIncludeArchived(next.archived === "1");
  }

  const columns: Column<Quotation>[] = [
    { key: "number", header: t("quotations.fields.number"), value: (q) => q.number, sortable: true, render: (q) => <span className="font-medium tnum">{q.number}</span> },
    { key: "client", header: t("quotations.fields.client"), value: (q) => q.clientName, sortable: true },
    {
      key: "title",
      header: t("quotations.fields.title"),
      value: (q) => q.title,
      sortable: true,
      render: (q) => (
        <span className="flex items-center gap-2">
          {q.title}
          {q.archivedAt && <Badge tone="neutral" label={t("lifecycle.archived")} />}
        </span>
      ),
    },
    {
      key: "revision",
      header: t("quotations.fields.revision"),
      value: (q) => (q.latest ? quotationRevisionLabel(q.latest.revisionNumber) : null),
      render: (q) => <span className="tnum">{q.latest ? quotationRevisionLabel(q.latest.revisionNumber) : "—"}</span>,
    },
    {
      key: "value",
      header: t("quotations.fields.value"),
      align: "end",
      sortable: true,
      value: (q) => q.latest?.valueMinor ?? null,
      exportValue: (q) => (q.latest ? minorToInput(q.latest.valueMinor, currencyInfo(q.latest.currency).exponent) : null),
      render: (q) => <span className="tnum">{q.latest ? fmt.money(q.latest.valueMinor, q.latest.currency) : "—"}</span>,
    },
    { key: "currency", header: t("common.currency"), value: (q) => q.latest?.currency ?? null },
    {
      key: "validUntil",
      header: t("quotations.fields.validUntil"),
      sortable: true,
      value: (q) => q.latest?.validUntil ?? null,
      render: (q) => <ValidUntil quotation={q} today={today} />,
    },
    {
      key: "status",
      header: t("common.status"),
      value: (q) => t(`quotations.status.${statusOf(q, today)}`),
      render: (q) => {
        const status = statusOf(q, today);
        return <Badge tone={QUOTATION_STATUS_TONES[status]} label={t(`quotations.status.${status}`)} />;
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title={t("quotations.title")}
        description={t("quotations.description")}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus size={16} aria-hidden="true" />
            {t("quotations.newQuotation")}
          </Button>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label={t("quotations.kpi.pipeline")}
          value={fmt.moneyCompact(pipeline.openValueEgp)}
          icon={Send}
          hint={t("quotations.kpi.pipelineHint", { count: pipeline.openCount })}
        />
        <KpiCard
          label={t("quotations.kpi.winRate", { year })}
          value={winRate.wonCount + winRate.lostCount === 0 ? "—" : fmt.percent(winRate.byCountBp)}
          icon={Trophy}
          tone="positive"
          hint={t("quotations.kpi.winRateHint", { won: winRate.wonCount, lost: winRate.lostCount })}
        />
        <KpiCard
          label={t("quotations.kpi.expiring")}
          value={String(pipeline.expiringCount)}
          icon={CalendarClock}
          tone={pipeline.expiringCount > 0 ? "warning" : "default"}
          hint={t("quotations.kpi.expiringHint", { expired: pipeline.expiredCount })}
        />
        <KpiCard
          label={t("quotations.kpi.drafts")}
          value={String(pipeline.draftCount)}
          icon={FilePen}
          hint={t("quotations.kpi.draftsHint")}
        />
      </div>

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(q) => q.id}
        onRowClick={(q) => navigate(`/finance/quotations/${q.id}`)}
        loading={isLoading}
        emptyMessage={quotations.length === 0 ? t("quotations.empty") : t("common.noResults")}
        initialSort={{ key: "number", dir: "desc" }}
        exportName="quotations"
        viewKey="quotations"
        filters={viewFilters}
        onApplyFilters={applyViewFilters}
        onResetFilters={() => applyViewFilters({})}
        toolbar={
          <>
            <Select
              className="!w-44"
              aria-label={t("common.status")}
              value={statusFilter}
              onChange={(e) => setStatusFilter(isQuotationStatus(e.target.value) ? e.target.value : "")}
            >
              <option value="">{t("common.status")}: {t("common.all")}</option>
              {QUOTATION_STATUSES.map((s) => (
                <option key={s} value={s}>{t(`quotations.status.${s}`)}</option>
              ))}
            </Select>
            <label className="flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} />
              {t("lifecycle.includeArchived")}
            </label>
          </>
        }
      />

      {creating && (
        <CreateQuotationDialog
          busy={mutations.create.isPending}
          error={mutations.create.error ? quotationErrorMessage(t, mutations.create.error) : undefined}
          onCancel={() => {
            mutations.create.reset();
            setCreating(false);
          }}
          onSubmit={(header, terms) =>
            mutations.create.mutate(
              { ...header, ...terms, year: Number(today.slice(0, 4)) },
              {
                onSuccess: (id) => {
                  setCreating(false);
                  navigate(`/finance/quotations/${id}`);
                },
              },
            )}
        />
      )}
    </div>
  );
}

/** The validity date, with how many days are left while it is still open. */
export function ValidUntil({ quotation, today }: { quotation: Quotation; today: string }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  if (!quotation.latest) return <span>—</span>;
  const status = statusOf(quotation, today);
  const days = quotationDaysLeft(quotationFacts(quotation), today);
  return (
    // Each part is bidi-isolated: in Arabic a date next to "N days left" would
    // otherwise reorder, pushing the day number to the far end of the line.
    <span className="inline-flex flex-col tnum">
      <bdi className="whitespace-nowrap">{fmt.date(quotation.latest.validUntil)}</bdi>
      {status === "SENT" && days !== null && (
        <bdi className={days <= QUOTATION_EXPIRING_DAYS ? "text-xs text-amber-600 dark:text-amber-400" : "text-xs text-muted"}>
          {t("quotations.daysLeft", { count: days })}
        </bdi>
      )}
    </span>
  );
}
