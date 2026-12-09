import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { execute, select } from "./db";
import { switchLanguage } from "./i18n";
import {
  applyFontScale,
  applyTableDensity,
  applyThemePreference,
  parseFontScale,
  parseTableDensity,
  parseThemePreference,
  type FontScale,
  type TableDensity,
  type ThemePreference,
} from "./displayPrefs";

export interface AppSettings {
  language: "ar" | "en";
  /** "system" follows the Windows light/dark setting. */
  theme: ThemePreference;
  /** Interface text size; scales the whole layout, not only the text. */
  fontScale: FontScale;
  /** Row height of data tables that do not fix their own density. */
  tableDensity: TableDensity;
  /** Office identity shown on printed documents and in onboarding. */
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  /** Onboarding progress. Confirmation flags are explicit user acknowledgments. */
  onboardingSkipped: boolean;
  onboardingCurrencyDone: boolean;
  onboardingNumberingDone: boolean;
  /** JSON references of the optional demo workspace ("" = none loaded). */
  demoWorkspace: string;
  projectCodePrefix: string;
  contractNumberPrefix: string;
  certificateNumberPrefix: string;
  paymentNumberPrefix: string;
  expenseNumberPrefix: string;
  lastAutoBackupDate: string;
  /** Currency the dashboard and consolidated totals are displayed in. */
  baseCurrency: "EGP" | "SAR" | "USD";
  /** Optional extra folder (e.g. Google Drive) that daily backups are copied into. */
  backupFolder: string;
  backupRetentionCount: number;
  deviceId: string;
  /** How office overhead is allocated to projects for net-profit reporting. */
  overheadRule: "REVENUE" | "DIRECT_COST" | "EVEN";
  /** Phase 3 cloud sync (Supabase). The anon key is public-safe; RLS guards the data. */
  syncUrl: string;
  syncAnonKey: string;
  syncEmail: string;
  /** Auth provider UUID used for attributable audit records. */
  syncUserId: string;
  syncAuto: boolean;
  /** Cached cloud role (ADMIN/ACCOUNTANT/ENGINEER); empty = never fetched. */
  syncRole: string;
}

const DEFAULTS: AppSettings = {
  language: "ar",
  theme: "light",
  fontScale: "normal",
  tableDensity: "comfortable",
  companyName: "",
  companyAddress: "",
  companyPhone: "",
  onboardingSkipped: false,
  onboardingCurrencyDone: false,
  onboardingNumberingDone: false,
  demoWorkspace: "",
  projectCodePrefix: "PRJ",
  contractNumberPrefix: "CON",
  certificateNumberPrefix: "CERT",
  paymentNumberPrefix: "PAY",
  expenseNumberPrefix: "EXP",
  lastAutoBackupDate: "",
  baseCurrency: "EGP",
  backupFolder: "",
  backupRetentionCount: 14,
  deviceId: "",
  overheadRule: "REVENUE",
  syncUrl: "",
  syncAnonKey: "",
  syncEmail: "",
  syncUserId: "",
  syncAuto: false,
  syncRole: "",
};

const KEY_MAP: Record<keyof AppSettings, string> = {
  language: "language",
  theme: "theme",
  fontScale: "font_scale",
  tableDensity: "table_density",
  companyName: "company_name",
  companyAddress: "company_address",
  companyPhone: "company_phone",
  onboardingSkipped: "onboarding_skipped",
  onboardingCurrencyDone: "onboarding_currency_done",
  onboardingNumberingDone: "onboarding_numbering_done",
  demoWorkspace: "demo_workspace",
  projectCodePrefix: "project_code_prefix",
  contractNumberPrefix: "contract_number_prefix",
  certificateNumberPrefix: "certificate_number_prefix",
  paymentNumberPrefix: "payment_number_prefix",
  expenseNumberPrefix: "expense_number_prefix",
  lastAutoBackupDate: "last_auto_backup_date",
  baseCurrency: "base_currency",
  backupFolder: "backup_folder",
  backupRetentionCount: "backup_retention_count",
  deviceId: "device_id",
  overheadRule: "overhead_rule",
  syncUrl: "sync_url",
  syncAnonKey: "sync_anon_key",
  syncEmail: "sync_email",
  syncUserId: "sync_user_id",
  syncAuto: "sync_auto",
  syncRole: "sync_role",
};

export async function loadSettings(): Promise<AppSettings> {
  const rows = await select<{ key: string; value: string }>("SELECT key, value FROM settings");
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    language: (map.get("language") as AppSettings["language"]) || DEFAULTS.language,
    theme: parseThemePreference(map.get("theme")),
    fontScale: parseFontScale(map.get("font_scale")),
    tableDensity: parseTableDensity(map.get("table_density")),
    companyName: map.get("company_name") ?? "",
    companyAddress: map.get("company_address") ?? "",
    companyPhone: map.get("company_phone") ?? "",
    onboardingSkipped: map.get("onboarding_skipped") === "true",
    onboardingCurrencyDone: map.get("onboarding_currency_done") === "true",
    onboardingNumberingDone: map.get("onboarding_numbering_done") === "true",
    demoWorkspace: map.get("demo_workspace") ?? "",
    projectCodePrefix: map.get("project_code_prefix") || DEFAULTS.projectCodePrefix,
    contractNumberPrefix: map.get("contract_number_prefix") || DEFAULTS.contractNumberPrefix,
    certificateNumberPrefix: map.get("certificate_number_prefix") || DEFAULTS.certificateNumberPrefix,
    paymentNumberPrefix: map.get("payment_number_prefix") || DEFAULTS.paymentNumberPrefix,
    expenseNumberPrefix: map.get("expense_number_prefix") || DEFAULTS.expenseNumberPrefix,
    lastAutoBackupDate: map.get("last_auto_backup_date") ?? "",
    baseCurrency: (map.get("base_currency") as AppSettings["baseCurrency"]) || DEFAULTS.baseCurrency,
    backupFolder: map.get("backup_folder") ?? "",
    backupRetentionCount: Math.min(365, Math.max(1, Number.parseInt(map.get("backup_retention_count") ?? "14", 10) || 14)),
    deviceId: map.get("device_id") ?? "",
    overheadRule: (map.get("overhead_rule") as AppSettings["overheadRule"]) || DEFAULTS.overheadRule,
    syncUrl: map.get("sync_url") ?? "",
    syncAnonKey: map.get("sync_anon_key") ?? "",
    syncEmail: map.get("sync_email") ?? "",
    syncUserId: map.get("sync_user_id") ?? "",
    syncAuto: map.get("sync_auto") === "true",
    syncRole: map.get("sync_role") ?? "",
  };
}

export async function saveSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void> {
  await execute(
    "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = $2",
    [KEY_MAP[key], String(value)],
  );
}

export function applyTheme(theme: ThemePreference): void {
  applyThemePreference(theme);
}

export function useSettings() {
  return useQuery({ queryKey: ["settings"], queryFn: loadSettings });
}

type SettingUpdate = { [K in keyof AppSettings]: { key: K; value: AppSettings[K] } }[keyof AppSettings];

export function useUpdateSetting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SettingUpdate) => {
      await saveSetting(input.key, input.value);
      if (input.key === "language") await switchLanguage(input.value);
      if (input.key === "theme") applyTheme(input.value);
      if (input.key === "fontScale") applyFontScale(input.value);
      if (input.key === "tableDensity") applyTableDensity(input.value);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["settings"] }),
  });
}
