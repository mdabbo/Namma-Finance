import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CURRENCIES } from "@mep/core";
import { Alert, Button, DateInput, Field, Input, Modal, Select, Textarea } from "../../components/ui";
import { MoneyInput } from "../../components/MoneyInput";
import { bpToInput, parseToBp, todayIso, useFormat } from "../../lib/format";
import { useClients } from "../../repositories/clients";
import { useCurrencyRates } from "../../repositories/currencies";
import { useProjectsByClient } from "../../repositories/projects";
import type { Quotation, QuotationHeader, QuotationTerms } from "../../repositories/quotations";
import {
  addDays,
  conversionFormErrors,
  conversionProjects,
  DEFAULT_VALIDITY_DAYS,
  termsFormErrors,
  totalWithVatMinor,
  type ConversionTarget,
  type TermsFormErrors,
} from "./quotationModel";

/**
 * The quotation dialogs. Each one only collects input: the page runs the
 * mutation and passes back `error` when the database refuses it, so the
 * guards in the repository stay the single authority.
 */

const DISCIPLINES = ["HVAC", "PLUMBING", "FIREFIGHTING", "ELECTRICAL", "BIM", "ARCHITECTURE", "STRUCTURAL", "ID", "MULTI"] as const;

const blank = (value: string) => (value.trim() === "" ? null : value.trim());

// ─── header (client, title, location …) ─────────────────────────────────────

interface HeaderState {
  clientId: number;
  title: string;
  discipline: string;
  projectType: string;
  country: string;
  city: string;
  contactName: string;
  notes: string;
}

function headerState(q?: Quotation | null): HeaderState {
  return {
    clientId: q?.clientId ?? 0,
    title: q?.title ?? "",
    discipline: q?.discipline ?? "MULTI",
    projectType: q?.projectType ?? "",
    country: q?.country ?? "",
    city: q?.city ?? "",
    contactName: q?.contactName ?? "",
    notes: q?.notes ?? "",
  };
}

function toHeader(h: HeaderState): QuotationHeader {
  return {
    clientId: h.clientId,
    title: h.title.trim(),
    discipline: h.discipline,
    projectType: blank(h.projectType),
    country: blank(h.country),
    city: blank(h.city),
    contactName: blank(h.contactName),
    notes: blank(h.notes),
  };
}

function HeaderFields({
  value,
  onChange,
  showErrors,
  clientLocked,
}: {
  value: HeaderState;
  onChange: (next: HeaderState) => void;
  showErrors: boolean;
  clientLocked?: string | undefined;
}) {
  const { t } = useTranslation();
  const { data: clients = [] } = useClients();
  const set = (patch: Partial<HeaderState>) => onChange({ ...value, ...patch });
  return (
    <>
      <Field label={t("quotations.fields.client")} error={showErrors && !value.clientId ? t("quotations.form.clientRequired") : undefined}>
        {clientLocked ? (
          <Input value={clientLocked} disabled />
        ) : (
          <Select value={value.clientId} onChange={(e) => set({ clientId: Number(e.target.value) })}>
            <option value={0}>—</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t("quotations.fields.title")} error={showErrors && !value.title.trim() ? t("quotations.errors.QUOTATION_TITLE_REQUIRED") : undefined}>
        <Input value={value.title} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <Field label={t("projects.discipline")}>
        <Select value={value.discipline} onChange={(e) => set({ discipline: e.target.value })}>
          {DISCIPLINES.map((d) => (
            <option key={d} value={d}>{t(`discipline.${d}`)}</option>
          ))}
        </Select>
      </Field>
      <Field label={t("projects.type")}>
        <Input value={value.projectType} onChange={(e) => set({ projectType: e.target.value })} />
      </Field>
      <Field label={t("projects.country")}>
        <Input value={value.country} onChange={(e) => set({ country: e.target.value })} />
      </Field>
      <Field label={t("projects.city")}>
        <Input value={value.city} onChange={(e) => set({ city: e.target.value })} />
      </Field>
      <Field label={t("quotations.fields.contact")} className="col-span-2">
        <Input value={value.contactName} onChange={(e) => set({ contactName: e.target.value })} />
      </Field>
    </>
  );
}

// ─── terms (value, VAT, currency, validity, scope) ──────────────────────────

function termsState(source?: Pick<QuotationTerms, "valueMinor" | "vatBp" | "currency" | "fxRateMicro" | "validUntil" | "scopeSummary"> | null): QuotationTerms {
  return {
    valueMinor: source?.valueMinor ?? 0,
    vatBp: source?.vatBp ?? 1400,
    currency: source?.currency ?? "EGP",
    fxRateMicro: source?.fxRateMicro ?? 1_000_000,
    validUntil: source?.validUntil ?? addDays(todayIso(), DEFAULT_VALIDITY_DAYS),
    scopeSummary: source?.scopeSummary ?? null,
  };
}

function TermsFields({ value, onChange, errors }: { value: QuotationTerms; onChange: (next: QuotationTerms) => void; errors: TermsFormErrors | null }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { data: rates = [] } = useCurrencyRates();
  const set = (patch: Partial<QuotationTerms>) => onChange({ ...value, ...patch });

  function changeCurrency(currency: string) {
    // EGP is always 1; another currency starts from the rate in Settings.
    const rate = currency === "EGP" ? 1_000_000 : rates.find((r) => r.code === currency)?.fxRateMicro ?? 0;
    set({ currency, fxRateMicro: rate });
  }

  return (
    <>
      <Field label={t("common.currency")}>
        <Select value={value.currency} onChange={(e) => changeCurrency(e.target.value)}>
          {Object.keys(CURRENCIES).map((code) => (
            <option key={code} value={code}>{code}</option>
          ))}
        </Select>
      </Field>
      <Field label={t("projects.fxRate")} error={errors?.fxRateMicro ? t(errors.fxRateMicro) : undefined}>
        <Input
          dir="ltr"
          className="text-end tnum"
          disabled={value.currency === "EGP"}
          value={value.currency === "EGP" ? "1" : value.fxRateMicro ? String(value.fxRateMicro / 1_000_000) : ""}
          onChange={(e) => {
            const v = Number(e.target.value);
            set({ fxRateMicro: Number.isFinite(v) && v > 0 ? Math.round(v * 1_000_000) : 0 });
          }}
        />
      </Field>
      <Field label={t("quotations.fields.value")} error={errors?.valueMinor ? t(errors.valueMinor) : undefined} hint={t("quotations.form.valueHint")}>
        <MoneyInput valueMinor={value.valueMinor} currency={value.currency} onChange={(minor) => set({ valueMinor: minor ?? 0 })} />
      </Field>
      <Field label={t("quotations.fields.vat")} error={errors?.vatBp ? t(errors.vatBp) : undefined}>
        <Input
          dir="ltr"
          className="text-end tnum"
          value={bpToInput(value.vatBp)}
          onChange={(e) => {
            const bp = parseToBp(e.target.value);
            if (bp !== null) set({ vatBp: bp });
            else if (e.target.value.trim() === "") set({ vatBp: 0 });
          }}
        />
      </Field>
      <Field label={t("quotations.fields.validUntil")} error={errors?.validUntil ? t(errors.validUntil) : undefined}>
        <DateInput value={value.validUntil} onChange={(e) => set({ validUntil: e.target.value })} />
      </Field>
      <Field label={t("quotations.fields.totalWithVat")}>
        <div className="py-2 text-sm font-semibold tnum">{fmt.money(totalWithVatMinor(value.valueMinor, value.vatBp), value.currency)}</div>
      </Field>
      <Field label={t("quotations.fields.scope")} className="col-span-2" hint={t("quotations.form.scopeHint")}>
        <Textarea rows={3} value={value.scopeSummary ?? ""} onChange={(e) => set({ scopeSummary: blank(e.target.value) })} />
      </Field>
    </>
  );
}

function hasErrors(errors: TermsFormErrors): boolean {
  return Object.keys(errors).length > 0;
}

function Footer({ busy, onCancel, submitLabel, onSubmit }: { busy: boolean; onCancel: () => void; submitLabel: string; onSubmit: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="mt-5 flex justify-end gap-2">
      <Button onClick={onCancel}>{t("common.cancel")}</Button>
      <Button variant="primary" disabled={busy} onClick={onSubmit}>{submitLabel}</Button>
    </div>
  );
}

// ─── dialogs ────────────────────────────────────────────────────────────────

export function CreateQuotationDialog({
  busy,
  error,
  onCancel,
  onSubmit,
  defaultClientId,
}: {
  busy: boolean;
  error?: string | undefined;
  onCancel: () => void;
  onSubmit: (header: QuotationHeader, terms: QuotationTerms) => void;
  defaultClientId?: number;
}) {
  const { t } = useTranslation();
  const [header, setHeader] = useState<HeaderState>(() => ({ ...headerState(), clientId: defaultClientId ?? 0 }));
  const [terms, setTerms] = useState<QuotationTerms>(() => termsState());
  const [submitted, setSubmitted] = useState(false);
  const termErrors = termsFormErrors(terms);

  function submit() {
    setSubmitted(true);
    if (!header.clientId || !header.title.trim() || hasErrors(termErrors)) return;
    onSubmit(toHeader(header), terms);
  }

  return (
    <Modal title={t("quotations.newQuotation")} onClose={onCancel} wide>
      <p className="mb-4 text-sm text-muted">{t("quotations.form.createHint")}</p>
      <div className="grid grid-cols-2 gap-3">
        <HeaderFields value={header} onChange={setHeader} showErrors={submitted} />
        <h3 className="col-span-2 mt-2 text-sm font-semibold">{t("quotations.form.termsHeading")}</h3>
        <TermsFields value={terms} onChange={setTerms} errors={submitted ? termErrors : null} />
        <Field label={t("common.notes")} className="col-span-2">
          <Textarea rows={2} value={header.notes} onChange={(e) => setHeader({ ...header, notes: e.target.value })} />
        </Field>
      </div>
      {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
      <Footer busy={busy} onCancel={onCancel} submitLabel={t("quotations.create")} onSubmit={submit} />
    </Modal>
  );
}

export function EditDetailsDialog({
  quotation,
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  quotation: Quotation;
  busy: boolean;
  error?: string | undefined;
  onCancel: () => void;
  onSubmit: (header: QuotationHeader) => void;
}) {
  const { t } = useTranslation();
  const [header, setHeader] = useState<HeaderState>(() => headerState(quotation));
  const [submitted, setSubmitted] = useState(false);
  return (
    <Modal title={t("quotations.editDetails")} onClose={onCancel} wide>
      <div className="grid grid-cols-2 gap-3">
        <HeaderFields value={header} onChange={setHeader} showErrors={submitted} />
        <Field label={t("common.notes")} className="col-span-2">
          <Textarea rows={2} value={header.notes} onChange={(e) => setHeader({ ...header, notes: e.target.value })} />
        </Field>
      </div>
      {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
      <Footer
        busy={busy}
        onCancel={onCancel}
        submitLabel={t("common.save")}
        onSubmit={() => {
          setSubmitted(true);
          if (header.clientId && header.title.trim()) onSubmit(toHeader(header));
        }}
      />
    </Modal>
  );
}

/**
 * Edits the draft revision, or — with `revisionLabel` and a reason — starts
 * the next one from the terms of the revision that was sent.
 */
export function TermsDialog({
  mode,
  revisionLabel,
  initial,
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  mode: "edit" | "next";
  revisionLabel: string;
  initial: QuotationTerms;
  busy: boolean;
  error?: string | undefined;
  onCancel: () => void;
  onSubmit: (terms: QuotationTerms, reason: string) => void;
}) {
  const { t } = useTranslation();
  const [terms, setTerms] = useState<QuotationTerms>(() => termsState(initial));
  const [reason, setReason] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const termErrors = termsFormErrors(terms);
  const reasonMissing = mode === "next" && !reason.trim();

  return (
    <Modal title={mode === "next" ? t("quotations.nextRevisionTitle", { revision: revisionLabel }) : t("quotations.editDraftTitle", { revision: revisionLabel })} onClose={onCancel} wide>
      {mode === "next" && <p className="mb-4 text-sm text-muted">{t("quotations.form.nextRevisionHint")}</p>}
      <div className="grid grid-cols-2 gap-3">
        <TermsFields value={terms} onChange={setTerms} errors={submitted ? termErrors : null} />
        {mode === "next" && (
          <Field label={t("quotations.fields.changeReason")} className="col-span-2" error={submitted && reasonMissing ? t("quotations.errors.QUOTATION_CHANGE_REASON_REQUIRED") : undefined}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </div>
      {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
      <Footer
        busy={busy}
        onCancel={onCancel}
        submitLabel={mode === "next" ? t("quotations.startRevision") : t("common.save")}
        onSubmit={() => {
          setSubmitted(true);
          if (!hasErrors(termErrors) && !reasonMissing) onSubmit(terms, reason.trim());
        }}
      />
    </Modal>
  );
}

export function MarkSentDialog({
  quotation,
  revisionLabel,
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  quotation: Quotation;
  revisionLabel: string;
  busy: boolean;
  error?: string | undefined;
  onCancel: () => void;
  onSubmit: (issuedOn: string) => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const [date, setDate] = useState(todayIso());
  const latest = quotation.latest!;
  return (
    <Modal title={t("quotations.markSentTitle", { revision: revisionLabel })} onClose={onCancel}>
      <p className="mb-4 text-sm">
        {t("quotations.markSentMessage", {
          number: quotation.number,
          revision: revisionLabel,
          value: fmt.money(latest.valueMinor, latest.currency),
          client: quotation.clientName,
        })}
      </p>
      <Field label={t("quotations.fields.sentOn")}>
        <DateInput value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <p className="mt-3 text-xs text-muted">{t("quotations.markSentHint")}</p>
      {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
      <Footer busy={busy || !date} onCancel={onCancel} submitLabel={t("quotations.markSent")} onSubmit={() => onSubmit(date)} />
    </Modal>
  );
}

export function OutcomeDialog({
  quotation,
  initialOutcome,
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  quotation: Quotation;
  initialOutcome: "LOST" | "CANCELLED";
  busy: boolean;
  error?: string | undefined;
  onCancel: () => void;
  onSubmit: (outcome: "LOST" | "CANCELLED", date: string, reason: string) => void;
}) {
  const { t } = useTranslation();
  const [outcome, setOutcome] = useState<"LOST" | "CANCELLED">(initialOutcome);
  const [date, setDate] = useState(todayIso());
  const [reason, setReason] = useState("");
  const [submitted, setSubmitted] = useState(false);
  useEffect(() => setOutcome(initialOutcome), [initialOutcome]);
  return (
    <Modal title={t("quotations.closeTitle", { number: quotation.number })} onClose={onCancel}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("quotations.fields.outcome")}>
          <Select value={outcome} onChange={(e) => setOutcome(e.target.value as "LOST" | "CANCELLED")}>
            <option value="LOST">{t("quotations.status.LOST")}</option>
            <option value="CANCELLED">{t("quotations.status.CANCELLED")}</option>
          </Select>
        </Field>
        <Field label={t("common.date")}>
          <DateInput value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field
          label={t("quotations.fields.outcomeReason")}
          className="col-span-2"
          hint={t(outcome === "LOST" ? "quotations.form.lostReasonHint" : "quotations.form.cancelledReasonHint")}
          error={submitted && !reason.trim() ? t("quotations.errors.QUOTATION_OUTCOME_REASON_REQUIRED") : undefined}
        >
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
      <p className="mt-3 text-xs text-muted">{t("quotations.closeHint")}</p>
      {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
      <Footer
        busy={busy || !date}
        onCancel={onCancel}
        submitLabel={t(outcome === "LOST" ? "quotations.markLost" : "quotations.markCancelled")}
        onSubmit={() => {
          setSubmitted(true);
          if (reason.trim()) onSubmit(outcome, date, reason.trim());
        }}
      />
    </Modal>
  );
}

export function WonDialog({
  quotation,
  revisionLabel,
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  quotation: Quotation;
  revisionLabel: string;
  busy: boolean;
  error?: string | undefined;
  onCancel: () => void;
  onSubmit: (input: { projectId: number | null; projectName: string | null; signedDate: string }) => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const latest = quotation.latest!;
  const { data: clientProjects = [] } = useProjectsByClient(quotation.clientId);
  const eligible = conversionProjects(clientProjects, quotation);
  const [kind, setKind] = useState<"new" | "existing">("new");
  const [projectName, setProjectName] = useState(quotation.title);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [signedDate, setSignedDate] = useState(todayIso());
  const [submitted, setSubmitted] = useState(false);
  const target: ConversionTarget = kind === "new" ? { kind, projectName } : { kind, projectId };
  const errors = conversionFormErrors(target, signedDate);
  const total = totalWithVatMinor(latest.valueMinor, latest.vatBp);

  return (
    <Modal title={t("quotations.won.title", { number: quotation.number })} onClose={onCancel}>
      <p className="mb-4 text-sm">
        {t("quotations.won.message", { revision: revisionLabel, client: quotation.clientName })}
      </p>
      <dl className="mb-4 grid grid-cols-3 gap-3 rounded-lg border border-border-subtle p-3 text-sm">
        <div>
          <dt className="text-xs text-muted">{t("quotations.fields.value")}</dt>
          <dd className="font-medium tnum">{fmt.money(latest.valueMinor, latest.currency)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t("quotations.fields.vat")}</dt>
          <dd className="font-medium tnum">{fmt.percent(latest.vatBp)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t("quotations.fields.totalWithVat")}</dt>
          <dd className="font-medium tnum">{fmt.money(total, latest.currency)}</dd>
        </div>
      </dl>

      <fieldset className="mb-3 space-y-2" aria-label={t("quotations.won.where")}>
        <legend className="mb-1 text-sm font-medium">{t("quotations.won.where")}</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="won-target" checked={kind === "new"} onChange={() => setKind("new")} />
          {t("quotations.won.newProject")}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="won-target"
            checked={kind === "existing"}
            disabled={eligible.length === 0}
            onChange={() => setKind("existing")}
          />
          {t("quotations.won.existingProject")}
        </label>
        {eligible.length === 0 && (
          <p className="text-xs text-muted">{t("quotations.won.noEligible", { currency: latest.currency })}</p>
        )}
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        {kind === "new" ? (
          <Field label={t("quotations.won.projectName")} className="col-span-2" hint={t("quotations.won.projectNameHint")}>
            <Input value={projectName} onChange={(e) => setProjectName(e.target.value)} />
          </Field>
        ) : (
          <Field
            label={t("quotations.won.project")}
            className="col-span-2"
            error={submitted && errors.project ? t(errors.project) : undefined}
          >
            <Select
              value={projectId ?? ""}
              onChange={(e) => setProjectId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">{t("quotations.won.chooseProject")}</option>
              {eligible.map((p) => (
                <option key={p.id} value={p.id}>{`${p.code} · ${p.name}`}</option>
              ))}
            </Select>
          </Field>
        )}
        <Field
          label={t("quotations.won.signedDate")}
          error={submitted && errors.signedDate ? t(errors.signedDate) : undefined}
        >
          <DateInput value={signedDate} onChange={(e) => setSignedDate(e.target.value)} />
        </Field>
      </div>
      <p className="mt-3 text-xs text-muted">{t("quotations.won.hint")}</p>
      {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
      <Footer
        busy={busy}
        onCancel={onCancel}
        submitLabel={t("quotations.won.submit")}
        onSubmit={() => {
          setSubmitted(true);
          if (Object.keys(errors).length > 0) return;
          onSubmit(
            kind === "new"
              ? { projectId: null, projectName: projectName.trim() || null, signedDate }
              : { projectId, projectName: null, signedDate },
          );
        }}
      />
    </Modal>
  );
}
