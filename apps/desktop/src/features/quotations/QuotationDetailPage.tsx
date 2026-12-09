import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Archive, ArrowLeft, ArrowRight, Ban, FilePlus2, FileText, Pencil, Send, Trophy } from "lucide-react";
import { quotationRevisionLabel } from "@mep/core";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../components/ui";
import { formatRateMicro } from "../expenses/claimRate";
import { todayIso, useFormat } from "../../lib/format";
import { useQuotation, useQuotationMutations, useQuotationRevisions, type Quotation, type QuotationRevision, type QuotationTerms } from "../../repositories/quotations";
import { EditDetailsDialog, MarkSentDialog, OutcomeDialog, TermsDialog, WonDialog } from "./QuotationForms";
import { ValidUntil } from "./QuotationsPage";
import { QUOTATION_STATUS_TONES, quotationActions, quotationErrorMessage, statusOf, totalWithVatMinor } from "./quotationModel";

type Dialog =
  | { kind: "details" }
  | { kind: "draft" }
  | { kind: "next" }
  | { kind: "sent" }
  | { kind: "won" }
  | { kind: "outcome"; outcome: "LOST" | "CANCELLED" }
  | { kind: "archive" }
  | null;

/**
 * One quotation: what it offers now, how it got there (every revision, with
 * the reason for each change), and what was decided. A sent revision and a
 * decided quotation are evidence, so their figures are shown, never edited.
 */
export function QuotationDetailPage() {
  const { id } = useParams();
  const quotationId = Number(id);
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const today = todayIso();
  const { data: quotation, isLoading } = useQuotation(Number.isInteger(quotationId) ? quotationId : null);
  const { data: revisions = [] } = useQuotationRevisions(Number.isInteger(quotationId) ? quotationId : null);
  const mutations = useQuotationMutations();
  const [dialog, setDialog] = useState<Dialog>(null);
  const BackIcon = i18n.dir() === "rtl" ? ArrowRight : ArrowLeft;

  const back = (
    <button onClick={() => navigate("/finance/quotations")} className="mb-3 flex items-center gap-1 text-sm text-muted hover:text-brand-600">
      <BackIcon size={15} aria-hidden="true" /> {t("quotations.title")}
    </button>
  );

  if (isLoading) return <LoadingState label={t("common.loading")} />;
  if (!quotation) {
    return (
      <div>
        {back}
        <EmptyState icon={FileText} title={t("quotations.notFound")} />
      </div>
    );
  }

  const status = statusOf(quotation, today);
  const actions = quotationActions(quotation);
  const latest = quotation.latest;
  const latestLabel = latest ? quotationRevisionLabel(latest.revisionNumber) : "";
  const nextLabel = latest ? quotationRevisionLabel(latest.revisionNumber + 1) : "";
  const close = (reset: () => void) => () => {
    reset();
    setDialog(null);
  };
  const latestTerms: QuotationTerms | null = latest
    ? { valueMinor: latest.valueMinor, vatBp: latest.vatBp, currency: latest.currency, fxRateMicro: latest.fxRateMicro, validUntil: latest.validUntil, scopeSummary: latest.scopeSummary }
    : null;

  return (
    <div>
      {back}
      <PageHeader
        title={quotation.title}
        meta={
          <>
            <Badge tone={QUOTATION_STATUS_TONES[status]} label={t(`quotations.status.${status}`)} />
            {quotation.archivedAt && <Badge tone="neutral" label={t("lifecycle.archived")} />}
          </>
        }
        description={
          <span className="tnum">
            {quotation.number}
            {latest && ` · ${latestLabel}`} · {quotation.clientName}
          </span>
        }
        actions={
          <>
            {actions.markSent && (
              <Button variant="primary" onClick={() => setDialog({ kind: "sent" })}>
                <Send size={15} aria-hidden="true" /> {t("quotations.markSent")}
              </Button>
            )}
            {actions.editDraft && (
              <Button onClick={() => setDialog({ kind: "draft" })}>
                <Pencil size={15} aria-hidden="true" /> {t("quotations.editDraft", { revision: latestLabel })}
              </Button>
            )}
            {actions.markWon && (
              <Button variant="primary" onClick={() => setDialog({ kind: "won" })}>
                <Trophy size={15} aria-hidden="true" /> {t("quotations.won.action")}
              </Button>
            )}
            {actions.newRevision && (
              <Button onClick={() => setDialog({ kind: "next" })}>
                <FilePlus2 size={15} aria-hidden="true" /> {t("quotations.newRevision", { revision: nextLabel })}
              </Button>
            )}
            {actions.editDetails && (
              <Button variant="ghost" onClick={() => setDialog({ kind: "details" })}>
                <Pencil size={15} aria-hidden="true" /> {t("quotations.editDetails")}
              </Button>
            )}
            {actions.markLostOrCancelled && (
              <Button variant="ghost" onClick={() => setDialog({ kind: "outcome", outcome: "LOST" })}>
                <Ban size={15} aria-hidden="true" /> {t("quotations.close")}
              </Button>
            )}
            {actions.archive && (
              <Button variant="ghost" onClick={() => setDialog({ kind: "archive" })}>
                <Archive size={15} aria-hidden="true" /> {t("lifecycle.archive")}
              </Button>
            )}
          </>
        }
      />

      {quotation.outcome && <OutcomeCard quotation={quotation} />}

      <div className="grid gap-4 lg:grid-cols-2">
        <TermsCard quotation={quotation} today={today} />
        <DetailsCard quotation={quotation} />
      </div>

      <RevisionHistory revisions={revisions} />

      {dialog?.kind === "details" && (
        <EditDetailsDialog
          quotation={quotation}
          busy={mutations.update.isPending}
          error={mutations.update.error ? quotationErrorMessage(t, mutations.update.error) : undefined}
          onCancel={close(mutations.update.reset)}
          onSubmit={(header) => mutations.update.mutate({ id: quotation.id, header }, { onSuccess: () => setDialog(null) })}
        />
      )}
      {dialog?.kind === "draft" && latest && latestTerms && (
        <TermsDialog
          mode="edit"
          revisionLabel={latestLabel}
          initial={latestTerms}
          busy={mutations.saveDraft.isPending}
          error={mutations.saveDraft.error ? quotationErrorMessage(t, mutations.saveDraft.error) : undefined}
          onCancel={close(mutations.saveDraft.reset)}
          onSubmit={(terms) => mutations.saveDraft.mutate({ revisionId: latest.id, terms }, { onSuccess: () => setDialog(null) })}
        />
      )}
      {dialog?.kind === "next" && latestTerms && (
        <TermsDialog
          mode="next"
          revisionLabel={nextLabel}
          initial={latestTerms}
          busy={mutations.nextRevision.isPending}
          error={mutations.nextRevision.error ? quotationErrorMessage(t, mutations.nextRevision.error) : undefined}
          onCancel={close(mutations.nextRevision.reset)}
          onSubmit={(terms, reason) =>
            mutations.nextRevision.mutate({ quotationId: quotation.id, terms, reason }, { onSuccess: () => setDialog(null) })}
        />
      )}
      {dialog?.kind === "sent" && latest && (
        <MarkSentDialog
          quotation={quotation}
          revisionLabel={latestLabel}
          busy={mutations.issue.isPending}
          error={mutations.issue.error ? quotationErrorMessage(t, mutations.issue.error) : undefined}
          onCancel={close(mutations.issue.reset)}
          onSubmit={(issuedOn) => mutations.issue.mutate({ revisionId: latest.id, issuedOn }, { onSuccess: () => setDialog(null) })}
        />
      )}
      {dialog?.kind === "won" && (
        <WonDialog
          quotation={quotation}
          revisionLabel={latestLabel}
          busy={mutations.convert.isPending}
          error={mutations.convert.error ? quotationErrorMessage(t, mutations.convert.error) : undefined}
          onCancel={close(mutations.convert.reset)}
          onSubmit={(input) =>
            mutations.convert.mutate(
              { quotationId: quotation.id, ...input },
              // The contract now exists with the offer's value and VAT; its
              // retention, advance and payment terms are set on the project.
              { onSuccess: (result) => navigate(`/projects/${result.projectId}?tab=contracts`) },
            )}
        />
      )}
      {dialog?.kind === "outcome" && (
        <OutcomeDialog
          quotation={quotation}
          initialOutcome={dialog.outcome}
          busy={mutations.recordOutcome.isPending}
          error={mutations.recordOutcome.error ? quotationErrorMessage(t, mutations.recordOutcome.error) : undefined}
          onCancel={close(mutations.recordOutcome.reset)}
          onSubmit={(outcome, date, reason) =>
            mutations.recordOutcome.mutate({ id: quotation.id, outcome, date, reason }, { onSuccess: () => setDialog(null) })}
        />
      )}
      {dialog?.kind === "archive" && (
        <ConfirmDialog
          title={t("quotations.archiveTitle")}
          tone="neutral"
          confirmLabel={t("lifecycle.archive")}
          requireReason
          message={t("quotations.archiveMessage", { number: quotation.number })}
          busy={mutations.archive.isPending}
          error={mutations.archive.error ? quotationErrorMessage(t, mutations.archive.error) : undefined}
          onCancel={close(mutations.archive.reset)}
          onConfirm={(reason) =>
            mutations.archive.mutate({ id: quotation.id, reason: reason ?? "" }, { onSuccess: () => navigate("/finance/quotations") })}
        />
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="text-end font-medium">{children}</dd>
    </div>
  );
}

function TermsCard({ quotation, today }: { quotation: Quotation; today: string }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const latest = quotation.latest;
  if (!latest) return null;
  return (
    <Card className="p-4">
      <h2 className="mb-2 text-sm font-semibold">
        {t("quotations.currentTerms")} <span className="text-muted tnum">· {quotationRevisionLabel(latest.revisionNumber)}</span>
      </h2>
      <dl className="divide-y divide-border-subtle">
        <Row label={t("quotations.fields.value")}><span className="tnum">{fmt.money(latest.valueMinor, latest.currency)}</span></Row>
        <Row label={t("quotations.fields.vat")}><span className="tnum">{fmt.percent(latest.vatBp)}</span></Row>
        <Row label={t("quotations.fields.totalWithVat")}>
          <span className="tnum">{fmt.money(totalWithVatMinor(latest.valueMinor, latest.vatBp), latest.currency)}</span>
        </Row>
        {latest.currency !== "EGP" && (
          <Row label={t("projects.fxRate")}><span className="tnum" dir="ltr">{formatRateMicro(latest.fxRateMicro)}</span></Row>
        )}
        <Row label={t("quotations.fields.validUntil")}><ValidUntil quotation={quotation} today={today} /></Row>
        <Row label={t("quotations.fields.sentOn")}>
          {latest.issuedAt ? <span className="tnum">{fmt.date(latest.issuedAt)}</span> : <span className="text-muted">{t("quotations.notSentYet")}</span>}
        </Row>
      </dl>
      {latest.scopeSummary && (
        <div className="mt-3">
          <h3 className="mb-1 text-xs font-medium text-muted">{t("quotations.fields.scope")}</h3>
          <p className="whitespace-pre-line text-sm">{latest.scopeSummary}</p>
        </div>
      )}
    </Card>
  );
}

function DetailsCard({ quotation }: { quotation: Quotation }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const place = [quotation.city, quotation.country].filter(Boolean).join(", ");
  return (
    <Card className="p-4">
      <h2 className="mb-2 text-sm font-semibold">{t("quotations.details")}</h2>
      <dl className="divide-y divide-border-subtle">
        <Row label={t("quotations.fields.client")}>
          <Link className="text-brand-600 hover:underline" to={`/projects/clients/${quotation.clientId}`}>{quotation.clientName}</Link>
        </Row>
        <Row label={t("projects.discipline")}>{t(`discipline.${quotation.discipline}`)}</Row>
        {quotation.projectType && <Row label={t("projects.type")}>{quotation.projectType}</Row>}
        {place && <Row label={t("quotations.fields.location")}>{place}</Row>}
        {quotation.contactName && <Row label={t("quotations.fields.contact")}>{quotation.contactName}</Row>}
        <Row label={t("common.created")}><span className="tnum">{fmt.date(quotation.createdAt.slice(0, 10))}</span></Row>
      </dl>
      {quotation.notes && (
        <div className="mt-3">
          <h3 className="mb-1 text-xs font-medium text-muted">{t("common.notes")}</h3>
          <p className="whitespace-pre-line text-sm">{quotation.notes}</p>
        </div>
      )}
    </Card>
  );
}

function OutcomeCard({ quotation }: { quotation: Quotation }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const outcome = quotation.outcome!;
  return (
    <Card className="mb-4 p-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Badge tone={QUOTATION_STATUS_TONES[outcome]} label={t(`quotations.status.${outcome}`)} />
        <span className="tnum">{fmt.date(quotation.outcomeDate)}</span>
        {quotation.outcomeReason && (
          <span>
            <span className="text-muted">{t("quotations.fields.outcomeReason")}:</span> {quotation.outcomeReason}
          </span>
        )}
        {outcome === "WON" && quotation.projectId !== null && (
          <Link className="text-brand-600 hover:underline" to={`/projects/${quotation.projectId}?tab=contracts`}>
            {t("quotations.openProject")}
          </Link>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">{t("quotations.decidedHint")}</p>
    </Card>
  );
}

function RevisionHistory({ revisions }: { revisions: QuotationRevision[] }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  if (revisions.length === 0) return null;
  const newestFirst = [...revisions].sort((a, b) => b.revisionNumber - a.revisionNumber);
  return (
    <section className="mt-6" aria-labelledby="quotation-revisions">
      <h2 id="quotation-revisions" className="mb-2 text-sm font-semibold">{t("quotations.history")}</h2>
      <Card className="overflow-x-auto">
        <Table>
          <TableHead>
            <TableRow>
              <TableHeaderCell>{t("quotations.fields.revision")}</TableHeaderCell>
              <TableHeaderCell className="text-end">{t("quotations.fields.value")}</TableHeaderCell>
              <TableHeaderCell className="text-end">{t("quotations.fields.vat")}</TableHeaderCell>
              <TableHeaderCell>{t("quotations.fields.validUntil")}</TableHeaderCell>
              <TableHeaderCell>{t("quotations.fields.sentOn")}</TableHeaderCell>
              <TableHeaderCell>{t("quotations.fields.changeReason")}</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {newestFirst.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-medium tnum">{quotationRevisionLabel(r.revisionNumber)}</TableCell>
                <TableCell className="text-end tnum">{fmt.money(r.valueMinor, r.currency)}</TableCell>
                <TableCell className="text-end tnum">{fmt.percent(r.vatBp)}</TableCell>
                <TableCell className="tnum">{fmt.date(r.validUntil)}</TableCell>
                <TableCell className="tnum">
                  {r.issuedAt ? fmt.date(r.issuedAt) : <Badge tone="neutral" label={t("quotations.status.DRAFT")} />}
                </TableCell>
                <TableCell className="text-muted">{r.changeReason ?? (r.revisionNumber === 0 ? t("quotations.firstRevision") : "—")}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </section>
  );
}
