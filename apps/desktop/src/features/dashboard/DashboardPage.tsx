import { useMemo, type ComponentType } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Activity,
  AlarmClock,
  ArrowRight,
  Banknote,
  BriefcaseBusiness,
  CircleDollarSign,
  FileCheck2,
  HandCoins,
  WalletCards,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  assessProjectHealth,
  computeDashboardAttention,
  computeDashboardOverview,
  countProjectHealth,
  minorPerMajor,
  monthOverMonth,
  monthlyCashInTrend,
  netCashPositionTrend,
  type MonthOverMonth,
} from "@mep/core";
import { useWorkspaceFinancials } from "../../repositories/financials";
import { useClients } from "../../repositories/clients";
import { useRecentAuditRecords, type AuditRecord } from "../../repositories/audit";
import { parseDemoWorkspace } from "../../repositories/demo";
import { useSettings } from "../../lib/settings";
import { onboardingStatus } from "../onboarding/onboardingModel";
import { OnboardingPanel, OnboardingResumeCard } from "../onboarding/OnboardingPanel";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LoadingState,
  PageHeader,
  RatioBar,
  SectionHeader,
  cx,
} from "../../components/ui";
import { KpiCard, type KpiChange } from "../../components/KpiCard";
import { todayIso, useFormat } from "../../lib/format";
import { ProjectHealthBadge } from "../../components/ProjectHealthBadge";
import { ProjectHealthCard } from "./ProjectHealthCard";
import { ReceivablesAgingCard, agingSummaryFor } from "./ReceivablesAgingCard";
import { DashboardQuotations } from "../quotations/DashboardQuotations";
import { useBaseMoney } from "../../lib/baseCurrency";
import {
  DASHBOARD_ATTENTION_ROUTES,
  activityRoute,
  buildMonthlyCashSeries,
  selectProjectHealth,
} from "./dashboardModel";

type AttentionTone = "danger" | "warning" | "info" | "success";

const ATTENTION_STYLES: Record<AttentionTone, { icon: string; hover: string }> = {
  danger: {
    icon: "bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-300",
    hover: "hover:border-red-200 dark:hover:border-red-900",
  },
  warning: {
    icon: "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300",
    hover: "hover:border-amber-200 dark:hover:border-amber-900",
  },
  info: {
    icon: "bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-300",
    hover: "hover:border-brand-200 dark:hover:border-brand-900",
  },
  success: {
    icon: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300",
    hover: "hover:border-emerald-200 dark:hover:border-emerald-900",
  },
};

const ACTIVITY_ACTION_KEYS: Record<string, string> = {
  CREATE: "dashboard.activityActions.create",
  UPDATE: "dashboard.activityActions.update",
  DELETE: "dashboard.activityActions.delete",
  ARCHIVE: "dashboard.activityActions.archive",
  RESTORE: "dashboard.activityActions.restore",
  STATUS_CHANGE: "dashboard.activityActions.status",
  VOID: "dashboard.activityActions.void",
  BACKUP: "dashboard.activityActions.backup",
  SETTING_CHANGE: "dashboard.activityActions.settings",
};

const ACTIVITY_ENTITY_KEYS: Record<string, string> = {
  project: "dashboard.activityEntities.project",
  client: "dashboard.activityEntities.client",
  contract: "dashboard.activityEntities.contract",
  contract_revision: "dashboard.activityEntities.contract",
  payment_certificate: "dashboard.activityEntities.certificate",
  payment: "dashboard.activityEntities.payment",
  payment_allocation: "dashboard.activityEntities.payment",
  expense: "dashboard.activityEntities.expense",
  recurring_expense: "dashboard.activityEntities.expense",
  person: "dashboard.activityEntities.person",
  project_assignment: "dashboard.activityEntities.assignment",
  person_payment: "dashboard.activityEntities.teamPayment",
  time_entry: "dashboard.activityEntities.timeEntry",
  project_stage: "dashboard.activityEntities.projectStage",
  backup: "dashboard.activityEntities.backup",
  setting: "dashboard.activityEntities.settings",
};

export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const fmt = useFormat();
  const base = useBaseMoney();
  const workspace = useWorkspaceFinancials();
  const clients = useClients(false);
  const settingsQuery = useSettings();
  const recentActivity = useRecentAuditRecords(6);

  const financials = workspace.data;
  const money = useMemo(() => {
    if (!financials) return null;
    const overview = computeDashboardOverview(
      financials.projects,
      financials.allExpenses,
      financials.valuation,
    );
    // Already in the reporting currency: the workspace was valued per source
    // record when it was loaded. Converting here is what once turned a
    // SAR 325,000 contract into SAR 317,031.19.
    return {
      contractValue: overview.contractValueReporting,
      totalCashIn: overview.totalCashInReporting,
      outstanding: overview.outstandingReceivablesReporting,
      netCash: overview.netCashPositionReporting,
    };
  }, [financials]);

  const monthly = useMemo(
    () =>
      financials
        ? buildMonthlyCashSeries(financials.cashIn, financials.allExpenses, financials.valuation)
        : [],
    [financials],
  );

  const healthProjects = useMemo(
    () => selectProjectHealth(financials?.projects ?? [], 5),
    [financials],
  );

  const today = todayIso();

  const aging = useMemo(
    () => (financials ? agingSummaryFor(financials, today) : null),
    [financials, today],
  );

  // Trends only where monthly records exist: cash in and the cash position.
  // Contract value and receivables have no stored history, so they get none.
  const trends = useMemo(() => {
    if (!money) return null;
    const month = today.slice(0, 7);
    const cashIn = monthlyCashInTrend(monthly, month);
    const netCash = netCashPositionTrend(monthly, money.netCash, month);
    return { cashIn, netCash, cashInChange: monthOverMonth(cashIn), netCashChange: monthOverMonth(netCash) };
  }, [monthly, money, today]);
  const healthCounts = useMemo(
    () =>
      countProjectHealth(
        (financials?.projects ?? []).map(({ project, overdueCertificates }) => ({
          ...project,
          overdueCertificates,
        })),
        today,
      ),
    [financials, today],
  );

  const attention = useMemo(() => {
    if (!financials || !money) return [];
    const projectById = new Map(
      financials.projects.map((project) => [
        project.project.id,
        project.project,
      ]),
    );
    const summary = computeDashboardAttention({
      contracts: [...financials.contractStates.values()].flatMap((state) => {
        const project = projectById.get(state.contract.projectId);
        return project ? [{
          state,
          projectCurrency: project.currency,
          projectFxRateMicro: project.fxRateMicro,
        }] : [];
      }),
      projects: financials.projects,
      readyToInvoiceReporting: financials.readyToCollect.map((item) => item.readyReporting),
      teamPaymentsDueReporting: financials.teamPayables.map((item) => item.dueReporting),
    }, financials.valuation);

    return [
      {
        id: "overdue",
        title: t("dashboard.attention.overdue"),
        detail: t("dashboard.attention.overdueDetail", {
          count: summary.overdueCertificates.count,
        }),
        count: summary.overdueCertificates.count,
        amount: summary.overdueCertificates.amountReporting,
        to: DASHBOARD_ATTENTION_ROUTES.overdue,
        icon: AlarmClock,
        tone: "danger" as const,
      },
      {
        id: "ready",
        title: t("dashboard.attention.ready"),
        detail: t("dashboard.attention.readyDetail", {
          count: summary.readyToInvoice.count,
        }),
        count: summary.readyToInvoice.count,
        amount: summary.readyToInvoice.amountReporting,
        to: DASHBOARD_ATTENTION_ROUTES.readyToInvoice,
        icon: FileCheck2,
        tone: "success" as const,
      },
      {
        id: "unallocated",
        title: t("dashboard.attention.unallocated"),
        detail: t("dashboard.attention.unallocatedDetail", {
          count: summary.unallocatedPayments.count,
        }),
        count: summary.unallocatedPayments.count,
        amount: summary.unallocatedPayments.amountReporting,
        to: DASHBOARD_ATTENTION_ROUTES.unallocated,
        icon: WalletCards,
        tone: "warning" as const,
      },
      {
        id: "team",
        title: t("dashboard.attention.team"),
        detail: t("dashboard.attention.teamDetail", {
          count: summary.teamPaymentsDue.count,
        }),
        count: summary.teamPaymentsDue.count,
        amount: summary.teamPaymentsDue.amountReporting,
        to: DASHBOARD_ATTENTION_ROUTES.teamPayments,
        icon: HandCoins,
        tone: "info" as const,
      },
    ].filter((item) => item.count > 0 || item.amount > 0);
    // `base.code` changes the EGP-to-reporting-currency conversion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [financials, money, base.code, t]);

  // isPending, not isLoading: the workspace waits for the reporting currency
  // to be known, and a query waiting on its inputs is not "loading" yet has
  // no data either.
  if (workspace.isPending || clients.isLoading || settingsQuery.isLoading) {
    return <LoadingState label={t("common.loading")} className="min-h-[50vh]" />;
  }
  if (workspace.isError || clients.isError || !financials || !money) {
    return (
      <ErrorState
        title={t("common.error")}
        description={t("dashboard.loadFailed")}
        action={
          <Button
            onClick={() => {
              void workspace.refetch();
              void clients.refetch();
            }}
          >
            {t("common.retry")}
          </Button>
        }
        className="min-h-[50vh]"
      />
    );
  }

  const certificateCount = [...financials.contractStates.values()].reduce(
    (sum, state) => sum + state.certificates.length,
    0,
  );
  const isNewWorkspace =
    certificateCount === 0 &&
    financials.cashIn.length === 0 &&
    financials.allExpenses.length === 0;

  if (isNewWorkspace) {
    const settings = settingsQuery.data;
    const onboarding = onboardingStatus({
      companyName: settings?.companyName ?? "",
      currencyConfirmed: settings?.onboardingCurrencyDone ?? false,
      numberingConfirmed: settings?.onboardingNumberingDone ?? false,
      clientCount: clients.data?.length ?? 0,
      projectCount: financials.projects.length,
      contractCount: financials.contractStates.size,
      skipped: settings?.onboardingSkipped ?? false,
    });
    const demoLoaded = parseDemoWorkspace(settings?.demoWorkspace ?? "") !== null;
    return (
      <div>
        <DashboardHeader currency={base.code} />
        {onboarding.showPanel ? (
          <OnboardingPanel
            status={onboarding}
            firstProjectId={financials.projects[0]?.project.id ?? null}
            demoLoaded={demoLoaded}
          />
        ) : (
          <OnboardingResumeCard finished={onboarding.finished} demoLoaded={demoLoaded} />
        )}
        {/* An office often quotes before its first certificate or payment. */}
        <div className="mt-5">
          <DashboardQuotations />
        </div>
      </div>
    );
  }

  const currencyScale = minorPerMajor(base.code);
  const cashChart = monthly.map((point) => ({
    month: point.month,
    cashIn: point.cashInReporting / currencyScale,
    cashOut: point.cashOutReporting / currencyScale,
  }));
  const healthChart = healthProjects.map((project) => ({
    name:
      project.project.name.length > 18
        ? `${project.project.name.slice(0, 16)}…`
        : project.project.name,
    progress: project.project.progressBp / 100,
    certified: project.certifiedRatioBp / 100,
    collected: project.collectionRatioBp / 100,
  }));
  /** This month against last month, worded and coloured; rising is good for both trended KPIs. */
  function kpiChange(change: MonthOverMonth, mode: "percent" | "amount"): KpiChange {
    const direction = change.delta > 0 ? "up" : change.delta < 0 ? "down" : "flat";
    if (direction === "flat") return { label: t("dashboard.trend.flat"), direction, good: true };
    const sign = change.delta > 0 ? "+" : "−";
    const amount =
      mode === "percent" && change.changeBp !== null
        ? `${sign}${fmt.percent(Math.abs(change.changeBp))}`
        : `${sign}${fmt.money(Math.abs(change.delta), base.code, { compactFraction: true })}`;
    // Isolate the signed figure (LRI … PDI) so RTL text cannot move its sign.
    return { label: t("dashboard.trend.vsLastMonth", { change: `⁦${amount}⁩` }), direction, good: change.delta > 0 };
  }

  const compactTick = (value: number) =>
    new Intl.NumberFormat(i18n.language === "ar" ? "ar-EG" : "en-US", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);

  return (
    <div>
      <DashboardHeader currency={base.code} />

      <section
        aria-label={t("dashboard.primaryKpis")}
        className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4"
      >
        <KpiCard
          label={t("dashboard.contractValue")}
          hint={t("dashboard.contractValueHint")}
          value={fmt.money(money.contractValue, base.code, {
            compactFraction: true,
          })}
          icon={BriefcaseBusiness}
        />
        <KpiCard
          label={t("dashboard.totalCashIn")}
          hint={t("dashboard.totalCashInHint")}
          value={fmt.money(money.totalCashIn, base.code, {
            compactFraction: true,
          })}
          icon={Banknote}
          tone="positive"
          trend={trends?.cashIn.map((point) => point.value)}
          change={trends?.cashInChange ? kpiChange(trends.cashInChange, "percent") : undefined}
        />
        <KpiCard
          label={t("dashboard.kpiOutstanding")}
          hint={t("cash.outstandingReceivablesHint")}
          value={fmt.money(money.outstanding, base.code, {
            compactFraction: true,
          })}
          icon={CircleDollarSign}
          tone={money.outstanding > 0 ? "warning" : "default"}
        />
        <KpiCard
          label={t("dashboard.netCashPosition")}
          hint={t("dashboard.netCashPositionHint")}
          value={fmt.money(money.netCash, base.code, {
            compactFraction: true,
          })}
          icon={WalletCards}
          tone={money.netCash >= 0 ? "positive" : "negative"}
          trend={trends?.netCash.map((point) => point.value)}
          change={trends?.netCashChange ? kpiChange(trends.netCashChange, "amount") : undefined}
        />
      </section>

      {attention.length > 0 && (
        <section className="mb-5" aria-labelledby="attention-heading">
          <SectionHeader
            title={
              <span id="attention-heading">{t("dashboard.attention.title")}</span>
            }
            description={t("dashboard.attention.description")}
          />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {attention.map((item) => (
              <AttentionCard
                key={item.id}
                title={item.title}
                detail={item.detail}
                amount={fmt.money(item.amount, base.code, {
                  compactFraction: true,
                })}
                to={item.to}
                icon={item.icon}
                tone={item.tone}
              />
            ))}
          </div>
        </section>
      )}

      <DashboardQuotations />

      {(cashChart.length > 0 || healthChart.length > 0) && (
        <section
          className="mb-5 grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
          aria-label={t("dashboard.insights")}
        >
          {cashChart.length > 0 && (
            <Card className="min-w-0 p-4">
              <SectionHeader
                title={t("dashboard.cashInVsCashOut")}
                description={t("dashboard.lastTwelveMonths")}
              />
              <ResponsiveContainer width="100%" height={224}>
                <BarChart data={cashChart}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--ui-border-subtle)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 10 }}
                    reversed={i18n.dir() === "rtl"}
                  />
                  <YAxis
                    tick={{ fontSize: 10 }}
                    tickFormatter={compactTick}
                    orientation={i18n.dir() === "rtl" ? "right" : "left"}
                    width={50}
                  />
                  <Tooltip
                    formatter={(value) =>
                      fmt.money(
                        Math.round(Number(value) * currencyScale),
                        base.code,
                        { compactFraction: true },
                      )
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="cashIn"
                    name={t("dashboard.cashIn")}
                    fill="var(--color-brand-600)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={26}
                  />
                  <Bar
                    dataKey="cashOut"
                    name={t("dashboard.cashOut")}
                    fill="var(--ui-accent)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={26}
                  />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          )}

          {healthChart.length > 0 && (
            <Card className="min-w-0 p-4">
              <SectionHeader
                title={t("dashboard.projectHealth")}
                description={t("dashboard.projectHealthHint")}
              />
              <ResponsiveContainer width="100%" height={224}>
                <BarChart data={healthChart} layout="vertical" barGap={1}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--ui-border-subtle)"
                    horizontal={false}
                  />
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    tick={{ fontSize: 10 }}
                    tickFormatter={(value) => `${value}%`}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    tick={{ fontSize: 10 }}
                    width={92}
                    orientation={i18n.dir() === "rtl" ? "right" : "left"}
                  />
                  <Tooltip formatter={(value) => `${Number(value).toFixed(0)}%`} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="progress"
                    name={t("dashboard.progress")}
                    fill="var(--ui-muted)"
                    radius={3}
                    barSize={6}
                  />
                  <Bar
                    dataKey="certified"
                    name={t("projects.certified")}
                    fill="var(--color-brand-600)"
                    radius={3}
                    barSize={6}
                  />
                  <Bar
                    dataKey="collected"
                    name={t("dashboard.collected")}
                    fill="var(--ui-success)"
                    radius={3}
                    barSize={6}
                  />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          )}
        </section>
      )}

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(19rem,0.65fr)]">
        <div className="flex min-w-0 flex-col gap-3">
        {healthProjects.length > 0 && (
          <Card className="min-w-0 overflow-hidden">
            <div className="p-4 pb-2">
              <SectionHeader
                title={t("dashboard.topActiveProjects")}
                actions={
                  <Link
                    to="/projects"
                    className="text-xs font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300"
                  >
                    {t("dashboard.viewAll")}
                  </Link>
                }
              />
            </div>
            <div className="divide-y divide-border-subtle">
              {healthProjects.map((project) => (
                <Link
                  key={project.project.id}
                  to={`/projects/${project.project.id}`}
                  className="grid grid-cols-[minmax(0,1fr)_8rem_9rem_1rem] items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-subtle"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {project.project.name}
                    </p>
                    <p className="truncate text-xs text-muted tnum">
                      {project.project.code} ·{" "}
                      {base.format(project.contractValueReporting)}
                    </p>
                  </div>
                  {(() => {
                    // Active work shows its derived health; on-hold work has no
                    // schedule to be behind, so it keeps its status.
                    const assessment = assessProjectHealth(
                      { ...project.project, overdueCertificates: project.overdueCertificates },
                      today,
                    );
                    return assessment ? (
                      <ProjectHealthBadge assessment={assessment} />
                    ) : (
                      <Badge
                        value={project.project.status}
                        label={t(`status.${project.project.status}`)}
                      />
                    );
                  })()}
                  <div>
                    <RatioBar
                      ratioBp={project.collectionRatioBp}
                      secondaryBp={project.certifiedRatioBp}
                    />
                    <p className="mt-1 text-end text-[10px] text-muted tnum">
                      {fmt.percent(project.collectionRatioBp)}
                    </p>
                  </div>
                  <ArrowRight
                    size={14}
                    className="text-slate-400 rtl:rotate-180"
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </div>
          </Card>
        )}

        {aging && <ReceivablesAgingCard summary={aging} />}
        </div>

        <div className="flex min-w-0 flex-col gap-3">
        <ProjectHealthCard counts={healthCounts} />
        {(recentActivity.data?.length ?? 0) > 0 && (
          <Card className="min-w-0 p-4">
            <SectionHeader
              title={t("dashboard.recentActivity")}
              actions={
                <Link
                  to="/settings/audit"
                  className="text-xs font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300"
                >
                  {t("dashboard.viewAuditLog")}
                </Link>
              }
            />
            <div className="space-y-1">
              {recentActivity.data!.map((record) => (
                <ActivityRow key={record.id} record={record} />
              ))}
            </div>
          </Card>
        )}
        </div>
      </div>
    </div>
  );
}

function DashboardHeader({ currency }: { currency: string }) {
  const { t } = useTranslation();
  return (
    <PageHeader
      title={t("dashboard.title")}
      description={t("dashboard.subtitle")}
      meta={
        <Badge
          tone="info"
          label={t("dashboard.reportingCurrency", { currency })}
        />
      }
    />
  );
}

function AttentionCard({
  title,
  detail,
  amount,
  to,
  icon: Icon,
  tone,
}: {
  title: string;
  detail: string;
  amount: string;
  to: string;
  icon: ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  tone: AttentionTone;
}) {
  const styles = ATTENTION_STYLES[tone];
  return (
    <Link to={to} className="group">
      <Card
        className={cx(
          "h-full p-3.5 transition-[border-color,box-shadow] group-hover:shadow-sm",
          styles.hover,
        )}
      >
        <div className="flex items-start gap-3">
          <div className={cx("shrink-0 rounded-lg p-2", styles.icon)}>
            <Icon size={17} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="truncate text-sm font-semibold">{title}</p>
              <ArrowRight
                size={14}
                className="mt-0.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                aria-hidden="true"
              />
            </div>
            <p className="mt-1 text-lg font-semibold tracking-tight tnum">
              {amount}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted">{detail}</p>
          </div>
        </div>
      </Card>
    </Link>
  );
}

function ActivityRow({ record }: { record: AuditRecord }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const actionKey =
    ACTIVITY_ACTION_KEYS[record.action] ?? "dashboard.activityActions.other";
  const entityKey =
    ACTIVITY_ENTITY_KEYS[record.entityType] ??
    "dashboard.activityEntities.record";
  return (
    <Link
      to={activityRoute(record)}
      className="flex items-start gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-surface-subtle"
    >
      <div className="mt-0.5 rounded-full bg-surface-subtle p-1.5 text-slate-500">
        <Activity size={13} aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">
          {t("dashboard.activityLine", {
            action: t(actionKey),
            entity: t(entityKey),
          })}
        </p>
        <p className="mt-0.5 text-[11px] text-muted tnum">
          {fmt.date(record.timestamp.slice(0, 10))}
        </p>
      </div>
    </Link>
  );
}
