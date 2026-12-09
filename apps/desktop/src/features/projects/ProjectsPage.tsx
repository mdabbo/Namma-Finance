import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { PROJECT_HEALTH_ORDER, assessProjectHealth, currencyInfo, type ProjectStatus } from "@mep/core";
import { useProjectMutations, useProjects, nextProjectCode, projectCascadeInfo, type ProjectListItem } from "../../repositories/projects";
import { useWorkspaceFinancials } from "../../repositories/financials";
import { useSettings } from "../../lib/settings";
import { DataTable, type Column } from "../../components/DataTable";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Badge, Button, PageHeader, RatioBar, Select } from "../../components/ui";
import { minorToInput, todayIso, useFormat } from "../../lib/format";
import { ProjectHealthBadge } from "../../components/ProjectHealthBadge";
import { useBaseMoney } from "../../lib/baseCurrency";
import type { SavedViewFilters } from "../../lib/savedViews";
import { readModelDisplay, readModelExport } from "../../lib/readModel";
import { ProjectForm } from "./ProjectForm";

const PROJECT_STATUSES: readonly ProjectStatus[] = ["ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"];
const DISCIPLINES: readonly string[] = [
  "HVAC", "PLUMBING", "FIREFIGHTING", "ELECTRICAL", "BIM",
  "ARCHITECTURE", "STRUCTURAL", "ID", "MULTI",
];

export function ProjectsPage() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const base = useBaseMoney();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const attentionView = searchParams.get("view");
  const [includeArchived, setIncludeArchived] = useState(false);
  const { data: projects = [], isLoading } = useProjects(includeArchived);
  const { data: financials } = useWorkspaceFinancials();
  const { data: settings } = useSettings();
  const mutations = useProjectMutations();

  const [statusFilter, setStatusFilter] = useState<ProjectStatus | "">("");
  const [disciplineFilter, setDisciplineFilter] = useState("");
  const [editing, setEditing] = useState<ProjectListItem | null>(null);
  const [creating, setCreating] = useState<string | null>(null); // next code
  const [deleting, setDeleting] = useState<{ project: ProjectListItem; details: string[] } | null>(null);

  // Filter state travels with a saved view. Values are re-validated on the way
  // back in: storage is user-writable, so a stored status must be one this page
  // actually offers before it reaches component state.
  const viewFilters: SavedViewFilters = {
    status: statusFilter,
    discipline: disciplineFilter,
    archived: includeArchived ? "1" : "",
    view: attentionView ?? "",
  };

  function applyViewFilters(next: SavedViewFilters) {
    const status = next.status ?? "";
    setStatusFilter(PROJECT_STATUSES.includes(status as ProjectStatus) ? (status as ProjectStatus) : "");
    const discipline = next.discipline ?? "";
    setDisciplineFilter(DISCIPLINES.includes(discipline) ? discipline : "");
    setIncludeArchived(next.archived === "1");
    const params = new URLSearchParams(searchParams);
    if (next.view === "ready-to-invoice") params.set("view", next.view);
    else params.delete("view");
    setSearchParams(params, { replace: true });
  }

  const finOf = (id: number) => financials?.projects.find((f) => f.project.id === id);

  // Health needs the project's overdue certificates, so it waits for the read
  // model like every other figure here rather than judging a project without them.
  const today = todayIso();
  const healthOf = (p: ProjectListItem) => {
    const fin = finOf(p.id);
    return fin ? assessProjectHealth({ ...p, overdueCertificates: fin.overdueCertificates }, today) : undefined;
  };

  const readyProjectIds = new Set(
    financials?.readyToCollect.map((item) => item.projectId) ?? [],
  );
  const filtered = projects.filter(
    (project) =>
      (!statusFilter || project.status === statusFilter) &&
      (!disciplineFilter || project.discipline === disciplineFilter) &&
      (attentionView !== "ready-to-invoice" || readyProjectIds.has(project.id)),
  );

  const columns: Column<ProjectListItem>[] = [
    { key: "code", header: t("projects.code"), value: (p) => p.code, render: (p) => <span className="tnum text-xs text-slate-500">{p.code}</span>, width: "110px" },
    { key: "name", header: t("common.name"), value: (p) => p.name, render: (p) => <span className="font-medium">{p.name}</span> },
    { key: "client", header: t("projects.client"), value: (p) => p.clientName },
    { key: "discipline", header: t("projects.discipline"), value: (p) => t(`discipline.${p.discipline}`) },
    {
      key: "value",
      // The consolidated currency is named in the header so the export cannot
      // be read as some other currency.
      header: `${t("cash.contractValueExcludingVat")} (${base.code})`,
      value: (p) => finOf(p.id)?.contractValueReporting ?? 0,
      // Sorting uses exact EGP piasters; the export carries major units. A row
      // the read model has not produced yet exports blank, never a zero a
      // spreadsheet would sum as a real contract value.
      exportValue: (p) =>
        readModelExport(finOf(p.id), (fin) =>
          minorToInput(fin.contractValueReporting, currencyInfo(base.code).exponent)),
      render: (p) => (
        <span className="tnum">
          {readModelDisplay(finOf(p.id), (fin) => base.format(fin.contractValueReporting))}
        </span>
      ),
      align: "end",
    },
    {
      key: "certified",
      header: t("cash.certifiedRevenue"),
      value: (p) => finOf(p.id)?.certifiedRatioBp ?? 0,
      // Basis points sort exactly but read as nonsense in a spreadsheet.
      exportValue: (p) =>
        readModelExport(finOf(p.id), (fin) => (fin.certifiedRatioBp / 100).toFixed(2)),
      render: (p) => {
        const fin = finOf(p.id);
        return (
          <div className="min-w-28">
            <div className="mb-1 flex justify-between text-xs text-slate-500">
              <span className="tnum">{fmt.percent(fin?.certifiedRatioBp ?? 0)}</span>
            </div>
            <RatioBar ratioBp={fin?.collectionRatioBp ?? 0} secondaryBp={fin?.certifiedRatioBp ?? 0} />
          </div>
        );
      },
    },
    {
      key: "status",
      header: t("common.status"),
      value: (p) => p.status,
      render: (p) => <Badge value={p.status} label={t(`status.${p.status}`)} />,
      width: "110px",
    },
    {
      key: "health",
      header: t("health.column"),
      // Worst first when sorted ascending; projects that are not assessed sort last.
      value: (p) => {
        const health = healthOf(p)?.health;
        return health ? PROJECT_HEALTH_ORDER.indexOf(health) : PROJECT_HEALTH_ORDER.length;
      },
      exportValue: (p) => {
        const health = healthOf(p)?.health;
        return health ? t(`health.${health}`) : "";
      },
      render: (p) => {
        const assessment = healthOf(p);
        return assessment ? <ProjectHealthBadge assessment={assessment} /> : <span className="text-muted">—</span>;
      },
      width: "120px",
    },
    {
      key: "actions",
      header: "",
      sortable: false,
      width: "120px",
      render: (p) => p.archivedAt ? <Badge value="CANCELLED" label={t("lifecycle.archived")} /> : (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button variant="ghost" onClick={() => setEditing(p)}>{t("common.edit")}</Button>
          <Button
            variant="ghost"
            onClick={async () => {
              const info = await projectCascadeInfo(p.id);
              setDeleting({
                project: p,
                details: [
                  `${info.contracts} ${t("contracts.title")}`,
                  `${info.certificates} ${t("certificates.title")}`,
                  `${info.payments} ${t("payments.title")}`,
                  `${info.expenses} ${t("expenses.title")}`,
                ],
              });
            }}
          >
            {t("lifecycle.archiveProject")}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title={t("projects.title")}
        actions={
          <Button
            variant="primary"
            onClick={async () => setCreating(await nextProjectCode(settings?.projectCodePrefix ?? "PRJ"))}
          >
            <Plus size={16} aria-hidden="true" />
            {t("projects.newProject")}
          </Button>
        }
      />

      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(p) => p.id}
        onRowClick={(p) => { if (!p.archivedAt) navigate(`/projects/${p.id}`); }}
        loading={isLoading || (attentionView === "ready-to-invoice" && !financials)}
        emptyMessage={t("common.empty")}
        exportName="projects"
        viewKey="projects"
        filters={viewFilters}
        onApplyFilters={applyViewFilters}
        onResetFilters={() => applyViewFilters({})}
        toolbar={
          <>
            <Select className="!w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as ProjectStatus | "")}>
              <option value="">{t("common.status")}: {t("common.all")}</option>
              {(["ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"] as const).map((s) => (
                <option key={s} value={s}>{t(`status.${s}`)}</option>
              ))}
            </Select>
            <Select className="!w-40" value={disciplineFilter} onChange={(e) => setDisciplineFilter(e.target.value)}>
              <option value="">{t("projects.discipline")}: {t("common.all")}</option>
              {(["HVAC", "PLUMBING", "FIREFIGHTING", "ELECTRICAL", "BIM", "ARCHITECTURE", "STRUCTURAL", "ID", "MULTI"] as const).map((d) => (
                <option key={d} value={d}>{t(`discipline.${d}`)}</option>
              ))}
            </Select>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} />
              {t("lifecycle.includeArchived")}
            </label>
            {attentionView === "ready-to-invoice" && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete("view");
                  setSearchParams(next);
                }}
              >
                {t("dashboard.filtered.ready")} · {t("common.clearFilters")}
              </Button>
            )}
          </>
        }
      />

      {creating !== null && (
        <ProjectForm
          nextCode={creating}
          busy={mutations.create.isPending}
          onClose={() => setCreating(null)}
          onSubmit={(input) => mutations.create.mutate({ code: creating, input }, { onSuccess: () => setCreating(null) })}
        />
      )}
      {editing && (
        <ProjectForm
          initial={editing}
          busy={mutations.update.isPending}
          onClose={() => setEditing(null)}
          onSubmit={(input, revision) => mutations.update.mutate({ id: editing.id, input, revision }, { onSuccess: () => setEditing(null) })}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t("lifecycle.archiveProject")}
          tone="neutral"
          confirmLabel={t("lifecycle.archive")}
          requireReason
          message={`${t("lifecycle.confirmArchiveProject")} (${deleting.project.name})`}
          details={deleting.details}
          busy={mutations.remove.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={(reason) => mutations.remove.mutate({ id: deleting.project.id, reason }, { onSuccess: () => setDeleting(null) })}
        />
      )}
    </div>
  );
}
