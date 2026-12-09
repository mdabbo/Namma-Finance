import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { quotationRevisionLabel } from "@mep/core";
import { Badge, Button, Card, EmptyState } from "../../components/ui";
import { todayIso, useFormat } from "../../lib/format";
import { useQuotationMutations, useQuotations } from "../../repositories/quotations";
import { CreateQuotationDialog } from "./QuotationForms";
import { QUOTATION_STATUS_TONES, quotationErrorMessage, statusOf } from "./quotationModel";
import { useQuotationFigures } from "./useQuotationFigures";
import { ValidUntil } from "./QuotationsPage";

/**
 * A client's quotations, newest first, on the client page: what was offered,
 * where each one stands, and the open pipeline with this client in the
 * reporting currency. Archived quotations stay on the Quotations page.
 */
export function ClientQuotations({ clientId }: { clientId: number }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const navigate = useNavigate();
  const today = todayIso();
  const [creating, setCreating] = useState(false);
  const mutations = useQuotationMutations();
  const { data: quotations = [] } = useQuotations({ clientId });
  const figures = useQuotationFigures(quotations);

  return (
    <Card className="mt-4 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{t("quotations.title")}</h2>
          {figures && figures.pipeline.openCount > 0 && (
            <p className="text-xs text-muted">
              {t("quotations.client.pipeline", {
                count: figures.pipeline.openCount,
                value: fmt.money(figures.pipeline.openValue, figures.pipeline.currency, { compactFraction: true }),
              })}
            </p>
          )}
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus size={15} aria-hidden="true" /> {t("quotations.newQuotation")}
        </Button>
      </div>
      {quotations.length === 0 ? (
        <EmptyState message={t("quotations.client.empty")} />
      ) : (
        <div className="space-y-2">
          {quotations.map((q) => {
            const status = statusOf(q, today);
            return (
              <Link
                key={q.id}
                to={`/finance/quotations/${q.id}`}
                className="flex items-center justify-between gap-4 rounded-lg border border-border-subtle px-3 py-2.5 hover:border-brand-200 hover:bg-brand-50/40 dark:hover:bg-surface-subtle"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{q.title}</p>
                  <p className="text-xs text-muted tnum">
                    {q.number}
                    {q.latest && ` · ${quotationRevisionLabel(q.latest.revisionNumber)}`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-4 text-sm">
                  {q.latest && <span className="tnum">{fmt.money(q.latest.valueMinor, q.latest.currency)}</span>}
                  <ValidUntil quotation={q} today={today} />
                  <Badge value={status} label={t(`quotations.status.${status}`)} tone={QUOTATION_STATUS_TONES[status]} />
                </div>
              </Link>
            );
          })}
        </div>
      )}
      {creating && (
        <CreateQuotationDialog
          defaultClientId={clientId}
          busy={mutations.create.isPending}
          error={mutations.create.error ? quotationErrorMessage(t, mutations.create.error) : undefined}
          onCancel={() => {
            mutations.create.reset();
            setCreating(false);
          }}
          onSubmit={(header, terms) =>
            mutations.create.mutate(
              { ...header, ...terms, year: Number(today.slice(0, 4)) },
              { onSuccess: (id) => navigate(`/finance/quotations/${id}`) },
            )}
        />
      )}
    </Card>
  );
}
