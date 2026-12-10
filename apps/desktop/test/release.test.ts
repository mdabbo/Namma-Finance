import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const database = vi.hoisted(() => ({ appVersion: "0.6.0", schemaVersion: 24 }));
vi.mock("../src/lib/db", () => ({
  getRuntimeReleaseInfo: async () => ({ ...database }),
}));

import { loadReleaseInfo } from "../src/lib/release";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const release = JSON.parse(readFileSync(join(root, "release/release.json"), "utf8")) as {
  version: string;
  channel: string;
  schemaVersion: number;
};

describe("Milestone 6 release integrity", () => {
  it("keeps every application and installer version synchronized with the release manifest", () => {
    for (const relative of ["package.json", "apps/desktop/package.json", "apps/mobile/package.json", "packages/core/package.json"]) {
      expect(JSON.parse(readFileSync(join(root, relative), "utf8")).version, relative).toBe(release.version);
    }
    expect(JSON.parse(readFileSync(join(root, "apps/desktop/src-tauri/tauri.conf.json"), "utf8")).version).toBe(release.version);
    expect(JSON.parse(readFileSync(join(root, "apps/mobile/app.json"), "utf8")).expo.version).toBe(release.version);
    expect(readFileSync(join(root, "apps/desktop/src-tauri/Cargo.toml"), "utf8")).toMatch(
      new RegExp(`\\[package\\][\\s\\S]*?version = "${release.version.replaceAll(".", "\\.")}"`),
    );
    expect(readFileSync(join(root, "apps/desktop/src-tauri/Cargo.lock"), "utf8")).toMatch(
      new RegExp(`name = "mep-finance-desktop"\\r?\\nversion = "${release.version.replaceAll(".", "\\.")}"`),
    );
    expect(readFileSync(join(root, "apps/desktop/src-tauri/src/lib.rs"), "utf8")).toContain(
      'const CURRENT_APP_VERSION: &str = env!("CARGO_PKG_VERSION");',
    );
    expect(readFileSync(join(root, "apps/desktop/src-tauri/src/lib.rs"), "utf8")).toContain(
      `const CURRENT_SCHEMA_VERSION: i64 = ${release.schemaVersion};`,
    );
    const syncConflictSource = readFileSync(join(root, "apps/desktop/src/repositories/syncConflicts.ts"), "utf8");
    expect(syncConflictSource).toContain('import { APP_VERSION } from "../generated/release"');
    expect(syncConflictSource).not.toMatch(/application_version[^\n]+['"]0\.6\.\d+['"]/);
  });

  it("ties generated UI metadata and the latest forward migration to the release manifest", () => {
    const generated = readFileSync(join(root, "apps/desktop/src/generated/release.ts"), "utf8");
    expect(generated).toContain(`APP_VERSION = ${JSON.stringify(release.version)}`);
    expect(generated).toContain(`RELEASE_CHANNEL = ${JSON.stringify(release.channel)}`);
    expect(generated).toContain(`EXPECTED_SCHEMA_VERSION = ${release.schemaVersion}`);
    expect(readFileSync(join(root, "apps/mobile/src/generated/release.ts"), "utf8")).toBe(generated);

    // Since the v0.7.0 rebase the migration file number is a sequence position,
    // not the schema identity: two baseline files recreate schema 24. The
    // manifest is therefore tied to the user_version the chain actually stamps.
    const migrationNames = readdirSync(join(root, "apps/desktop/src-tauri/migrations"))
      .filter((name) => /^\d{4}_.+\.sql$/.test(name))
      .sort();
    expect(migrationNames).toEqual([
      "0001_baseline.sql",
      "0002_seed_reference_data.sql",
      "0003_assignment_lifecycle.sql",
      "0004_cancellation_evidence_integrity.sql",
      "0005_audit_version_baseline.sql",
      "0006_sync_domain_conflict_kind.sql",
      "0007_special_person_payments.sql",
      "0008_stage_progress_log.sql",
      "0009_assignment_contract_fees.sql",
      "0010_expense_claims.sql",
      "0011_quotations.sql",
    ]);
    const stamped = migrationNames.flatMap((name) => [
      ...readFileSync(join(root, "apps/desktop/src-tauri/migrations", name), "utf8")
        .matchAll(/PRAGMA\s+user_version\s*=\s*(\d+)/gi),
    ].map((match) => Number(match[1])));
    expect(stamped.at(-1)).toBe(release.schemaVersion);
    // Whichever migration stamps last must also record the same version in
    // app_metadata, so the pragma and the metadata row cannot disagree.
    const lastStamping = migrationNames
      .filter((name) =>
        /PRAGMA\s+user_version/i.test(
          readFileSync(join(root, "apps/desktop/src-tauri/migrations", name), "utf8"),
        ))
      .at(-1);
    expect(lastStamping).toBeTruthy();
    expect(readFileSync(join(root, "apps/desktop/src-tauri/migrations", lastStamping!), "utf8"))
      .toMatch(new RegExp(`schema_version['"]?\\s*,\\s*['"]${release.schemaVersion}['"]`, "i"));
  });

  it("returns fail-visible runtime release and database schema information", async () => {
    database.appVersion = release.version;
    database.schemaVersion = release.schemaVersion;
    await expect(loadReleaseInfo()).resolves.toEqual({
      appVersion: release.version,
      channel: release.channel,
      schemaVersion: release.schemaVersion,
      expectedSchemaVersion: release.schemaVersion,
    });
    database.schemaVersion = Number.NaN;
    await expect(loadReleaseInfo()).rejects.toThrow("SCHEMA_VERSION_UNAVAILABLE");
    database.schemaVersion = release.schemaVersion;
    database.appVersion = "9.9.9";
    await expect(loadReleaseInfo()).rejects.toThrow("APPLICATION_VERSION_MISMATCH");
  });

  it("ships the complete released Beta evidence set", () => {
    expect(readFileSync(join(root, "CHANGELOG.md"), "utf8")).toContain(`## [${release.version}]`);
    if (release.version === "0.7.1") {
      expect(readFileSync(join(root, "CHANGELOG.md"), "utf8")).toContain("## [0.7.1] - Unreleased");
      return;
    }
    for (const name of [
      "RELEASE-CHECKLIST.md", "MIGRATION-NOTES.md", "ROLLBACK.md", "KNOWN-LIMITATIONS.md",
      "TEST-SUMMARY.md", "WINDOWS-CODE-SIGNING.md",
    ]) {
      expect(readFileSync(join(root, `docs/releases/${release.version}/${name}`), "utf8").trim().length, name)
        .toBeGreaterThan(100);
    }
  });
});
