import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { APPLY_ORDER, docs, SUPABASE_STUBS } from "./cloud-db";

/**
 * Cloud rules for quotations (docs/supabase-0026-quotations.sql, plan step D3).
 * Runs the real scripts in apply order in an embedded Postgres, then signs in as
 * each login: every login with a role may read quotations, only the finance
 * logins may write them, and no login may change what a sent revision or a
 * decided quotation says — except archiving it and renumbering it to settle a
 * sync number collision.
 */

const SCRIPT = "supabase-0026-quotations.sql";
const U = {
  admin: "a0000000-0000-4000-8000-000000000001",
  accountant: "a0000000-0000-4000-8000-000000000002",
  engineer: "a0000000-0000-4000-8000-000000000003",
  outsider: "a0000000-0000-4000-8000-000000000006", // a login with no role row
};
const CLIENT = "c0000000-0000-4000-8000-000000000001";
const PROJECT = "d0000000-0000-4000-8000-000000000001";
const CONTRACT = "e0000000-0000-4000-8000-000000000001";
const OPEN = "10000000-0000-4000-8000-000000000001";
const WON = "10000000-0000-4000-8000-000000000002";
const SENT_R00 = "20000000-0000-4000-8000-000000000001";
const DRAFT_R01 = "20000000-0000-4000-8000-000000000002";

type Outcome = { ok: true; rows: Record<string, unknown>[] } | { ok: false; error: string };
let db: PGlite;

async function as(user: string, sql: string, params: unknown[] = []): Promise<Outcome> {
  await db.exec("begin");
  try {
    await db.exec("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, role: "authenticated" })]);
    const result = await db.query<Record<string, unknown>>(sql, params);
    await db.exec("commit");
    return { ok: true, rows: result.rows };
  } catch (error) {
    await db.exec("rollback");
    return { ok: false, error: (error as Error).message };
  }
}

const root = async (sql: string, params: unknown[] = []) => (await db.query<Record<string, unknown>>(sql, params)).rows;

function expectAccepted(outcome: Outcome): asserts outcome is Extract<Outcome, { ok: true }> {
  expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);
}
function expectRejected(outcome: Outcome, reason: RegExp): void {
  expect(outcome.ok, outcome.ok ? "the write was accepted" : outcome.error).toBe(false);
  if (!outcome.ok) expect(outcome.error).toMatch(reason);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  for (const file of APPLY_ORDER) await db.exec(docs(file));
  await db.exec(docs(SCRIPT));
  for (const [name, id] of Object.entries(U)) await root("insert into auth.users (id, email) values ($1,$2)", [id, `${name}@office.test`]);
  for (const [user, role] of [[U.admin, "ADMIN"], [U.accountant, "ACCOUNTANT"], [U.engineer, "ENGINEER"]] as const) {
    await root("insert into user_roles (user_id, email, role) select id, email, $2 from auth.users where id=$1", [user, role]);
  }
  await root("insert into clients (uuid, name, updated_at) values ($1,'Client',now())", [CLIENT]);
  await root("insert into projects (uuid, code, name, client_id, updated_at) values ($1,'PRJ-2026-001','Villa',$2,now())", [PROJECT, CLIENT]);
  await root("insert into contracts (uuid, project_id, number, value_minor, updated_at) values ($1,$2,'CON-2026-0001',25000000,now())", [CONTRACT, PROJECT]);
  await root(
    `insert into quotations (uuid, number, client_id, title, outcome, outcome_date, project_id, contract_id, updated_at)
     values ($1,'QUO-2026-0001',$3,'Open one',null,null,null,null,'2026-12-01T00:00:00Z'),
            ($2,'QUO-2026-0002',$3,'Won one','WON','2026-12-05',$4,$5,'2026-12-05T00:00:00Z')`,
    [OPEN, WON, CLIENT, PROJECT, CONTRACT],
  );
  await root(
    `insert into quotation_revisions (uuid, quotation_id, revision_number, value_minor, vat_bp, currency, fx_rate_micro, valid_until, issued_at, change_reason, updated_at)
     values ($1,$3,0,25000000,1400,'EGP',1000000,'2026-12-31','2026-12-01',null,'2026-12-01T00:00:00Z'),
            ($2,$3,1,24000000,1400,'EGP',1000000,'2027-01-15',null,'Discount','2026-12-02T00:00:00Z')`,
    [SENT_R00, DRAFT_R01, OPEN],
  );
}, 120_000);

describe("who can read and write quotations", () => {
  it("lets every login with a role read them, and hides them from a login with none", async () => {
    for (const user of [U.admin, U.accountant, U.engineer]) {
      const outcome = await as(user, "select number from quotations order by number");
      expect(outcome.ok && outcome.rows.map((r) => r.number)).toEqual(["QUO-2026-0001", "QUO-2026-0002"]);
      const revisions = await as(user, "select revision_number from quotation_revisions");
      expect(revisions.ok && revisions.rows).toHaveLength(2);
    }
    const outsider = await as(U.outsider, "select number from quotations");
    expect(outsider.ok && outsider.rows).toEqual([]);
  });

  it("lets the finance logins write, and refuses an engineer or a login with no role", async () => {
    const insert = (user: string, uuid: string, number: string) =>
      as(user, "insert into quotations (uuid, number, client_id, title, updated_at) values ($1,$2,$3,'New',now())", [uuid, number, CLIENT]);
    expectAccepted(await insert(U.admin, "10000000-0000-4000-8000-000000000010", "QUO-2026-0010"));
    expectAccepted(await insert(U.accountant, "10000000-0000-4000-8000-000000000011", "QUO-2026-0011"));
    expectRejected(await insert(U.engineer, "10000000-0000-4000-8000-000000000012", "QUO-2026-0012"), /row-level security/);
    expectRejected(await insert(U.outsider, "10000000-0000-4000-8000-000000000013", "QUO-2026-0013"), /row-level security/);
    const update = await as(U.engineer, "update quotations set title='Hijacked', updated_at=now() where uuid=$1 returning uuid", [OPEN]);
    expect(update.ok && update.rows).toEqual([]);
    expect((await root("select title from quotations where uuid=$1", [OPEN]))[0]!.title).toBe("Open one");
  });
});

describe("evidence", () => {
  it("lets a draft revision change, but not one that was sent", async () => {
    expectAccepted(await as(U.accountant, "update quotation_revisions set value_minor=23000000, updated_at='2026-12-03T00:00:00Z' where uuid=$1", [DRAFT_R01]));
    expectRejected(
      await as(U.accountant, "update quotation_revisions set value_minor=1, updated_at='2026-12-04T00:00:00Z' where uuid=$1", [SENT_R00]),
      /ISSUED_QUOTATION_REVISION_IMMUTABLE/,
    );
    expect((await root("select value_minor::int as v from quotation_revisions where uuid=$1", [SENT_R00]))[0]!.v).toBe(25000000);
  });

  it("freezes a decided quotation, but still lets it be archived or renumbered", async () => {
    expectRejected(
      await as(U.admin, "update quotations set title='Renamed', updated_at='2026-12-06T00:00:00Z' where uuid=$1", [WON]),
      /QUOTATION_DECIDED_IMMUTABLE/,
    );
    expectRejected(
      await as(U.admin, "update quotations set outcome='LOST', outcome_reason='x', project_id=null, contract_id=null, updated_at='2026-12-06T00:00:00Z' where uuid=$1", [WON]),
      /QUOTATION_DECIDED_IMMUTABLE/,
    );
    expectAccepted(await as(U.admin, "update quotations set number='QUO-2026-0003', updated_at='2026-12-06T00:00:00Z' where uuid=$1", [WON]));
    expectAccepted(await as(U.admin, "update quotations set archived_at='2026-12-07', archive_reason='Old', updated_at='2026-12-07T00:00:00Z' where uuid=$1", [WON]));
    // An open quotation is still editable.
    expectAccepted(await as(U.admin, "update quotations set title='Open, renamed', updated_at='2026-12-06T00:00:00Z' where uuid=$1", [OPEN]));
  });

  it("holds the same shape rules as the desktop", async () => {
    const insert = (values: string) =>
      as(U.admin, `insert into quotations (uuid, number, client_id, title, outcome, outcome_date, outcome_reason, project_id, contract_id, updated_at) values ${values}`);
    // Lost without a reason; won without the project and contract; open with an outcome date.
    expectRejected(await insert(`('10000000-0000-4000-8000-000000000020','QUO-X-1','${CLIENT}','t','LOST','2026-12-01',null,null,null,now())`), /quotations_outcome_reason/);
    expectRejected(await insert(`('10000000-0000-4000-8000-000000000021','QUO-X-2','${CLIENT}','t','WON','2026-12-01',null,null,null,now())`), /quotations_won_links/);
    expectRejected(await insert(`('10000000-0000-4000-8000-000000000022','QUO-X-3','${CLIENT}','t',null,'2026-12-01',null,null,null,now())`), /quotations_outcome_shape/);
    // R01 without a reason for the change.
    expectRejected(
      await as(U.admin, `insert into quotation_revisions (uuid, quotation_id, revision_number, value_minor, vat_bp, currency, fx_rate_micro, valid_until, updated_at)
                         values ('20000000-0000-4000-8000-000000000020','${OPEN}',2,1,1400,'EGP',1000000,'2027-01-01',now())`),
      /quotation_revisions_change_reason/,
    );
  });

  it("keeps a newer row when an older copy arrives from another PC", async () => {
    const stale = await as(U.admin, "update quotations set title='Stale', updated_at='2026-11-01T00:00:00Z' where uuid=$1 returning uuid", [OPEN]);
    expect(stale.ok && stale.rows).toEqual([]);
    expect((await root("select title from quotations where uuid=$1", [OPEN]))[0]!.title).toBe("Open, renamed");
  });
});

describe("the script", () => {
  it("can be applied twice without losing a quotation", async () => {
    await db.exec(docs(SCRIPT));
    expect(await root("select count(*)::int as n from quotations")).toEqual([{ n: 4 }]);
    expect(await root("select count(*)::int as n from quotation_revisions")).toEqual([{ n: 2 }]);
  });

  it("refuses to run on a database without the base schema", async () => {
    const bare = new PGlite();
    await bare.exec(SUPABASE_STUBS);
    await expect(bare.exec(docs(SCRIPT))).rejects.toThrow(/PREREQUISITE_MISSING/);
  });
});
