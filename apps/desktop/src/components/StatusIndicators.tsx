import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CloudOff, Cloud, CloudAlert, HardDrive } from "lucide-react";
import { useLastSyncReport, useSyncSession } from "../repositories/sync";
import { useBackups } from "../repositories/backups";
import { useSettings } from "../lib/settings";
import { cx } from "./ui";

/** Older than this, the last backup is flagged. */
export const BACKUP_STALE_DAYS = 7;

export type SyncIndicator =
  | { kind: "off" }
  | { kind: "signedOut" }
  | { kind: "never" }
  | { kind: "ok"; at: string }
  | { kind: "failed"; at: string };

export type BackupIndicator =
  | { kind: "never" }
  | { kind: "fresh"; at: string }
  | { kind: "stale"; at: string };

/** What the header says about sync. Nothing is shown when sync is not set up. */
export function syncIndicator(input: {
  configured: boolean;
  signedIn: boolean;
  report: { ok: boolean; finishedAt: string } | null | undefined;
}): SyncIndicator {
  if (!input.configured) return { kind: "off" };
  if (!input.signedIn) return { kind: "signedOut" };
  if (!input.report) return { kind: "never" };
  return input.report.ok
    ? { kind: "ok", at: input.report.finishedAt }
    : { kind: "failed", at: input.report.finishedAt };
}

/** SQLite `datetime('now')` is UTC without a zone; read it as UTC. */
export function parseSqliteUtc(value: string): number {
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(" ", "T")}Z`;
  return Date.parse(iso);
}

export function backupIndicator(latestCreatedAt: string | null | undefined, nowMs: number): BackupIndicator {
  if (!latestCreatedAt) return { kind: "never" };
  const at = parseSqliteUtc(latestCreatedAt);
  if (Number.isNaN(at)) return { kind: "never" };
  const ageDays = (nowMs - at) / 86_400_000;
  return ageDays > BACKUP_STALE_DAYS
    ? { kind: "stale", at: new Date(at).toISOString() }
    : { kind: "fresh", at: new Date(at).toISOString() };
}

/** "2 minutes ago" in the interface language. */
export function relativeTime(atMs: number, nowMs: number, locale: string): string {
  const seconds = Math.round((atMs - nowMs) / 1000);
  const format = new Intl.RelativeTimeFormat(locale === "ar" ? "ar-EG" : "en", { numeric: "auto" });
  const abs = Math.abs(seconds);
  if (abs < 60) return format.format(0, "minute");
  if (abs < 3_600) return format.format(Math.round(seconds / 60), "minute");
  if (abs < 86_400) return format.format(Math.round(seconds / 3_600), "hour");
  return format.format(Math.round(seconds / 86_400), "day");
}

/** Re-render every minute so relative times stay true while the app is open. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

const PILL =
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors";

export function SyncStatusPill() {
  const { t, i18n } = useTranslation();
  const { data: settings } = useSettings();
  const configured = !!settings?.syncUrl && !!settings?.syncAnonKey;
  const session = useSyncSession();
  const report = useLastSyncReport();
  const now = useNow();
  const state = syncIndicator({
    configured,
    signedIn: !!session.data,
    report: report.data,
  });
  if (state.kind === "off" || session.isLoading || report.isLoading) return null;

  const when = "at" in state ? relativeTime(Date.parse(state.at), now, i18n.language) : "";
  const { label, Icon, tone } = {
    ok: { label: t("statusBar.synced", { when }), Icon: Cloud, tone: "ok" },
    failed: { label: t("statusBar.syncFailed", { when }), Icon: CloudAlert, tone: "bad" },
    never: { label: t("statusBar.neverSynced"), Icon: Cloud, tone: "warn" },
    signedOut: { label: t("statusBar.syncSignedOut"), Icon: CloudOff, tone: "warn" },
  }[state.kind];

  return (
    <Link
      to="/settings/sync"
      data-sync-state={state.kind}
      title={t("settings.syncTitle")}
      className={cx(
        PILL,
        tone === "ok" &&
          "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200",
        tone === "warn" &&
          "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
        tone === "bad" &&
          "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200",
      )}
    >
      <Icon size={13} aria-hidden="true" />
      {label}
    </Link>
  );
}

export function BackupStatus() {
  const { t, i18n } = useTranslation();
  const backups = useBackups();
  const now = useNow();
  if (backups.isLoading || backups.isError) return null;
  const state = backupIndicator(backups.data?.[0]?.createdAt, now);
  const label =
    state.kind === "never"
      ? t("statusBar.neverBackedUp")
      : t("statusBar.lastBackup", { when: relativeTime(Date.parse(state.at), now, i18n.language) });
  return (
    <Link
      to="/settings/backup"
      data-backup-state={state.kind}
      className={cx(
        PILL,
        state.kind === "fresh"
          ? "border-border-subtle text-muted hover:bg-surface-subtle"
          : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
      )}
    >
      <HardDrive size={12} aria-hidden="true" />
      {label}
    </Link>
  );
}
