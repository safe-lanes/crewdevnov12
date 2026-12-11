import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import { applyWholeRows, resetApplierCaches } from "../../server/v2/sync/syncApplier";
import { resetSyncConfigCache } from "../../server/v2/sync/syncConfig";

// Vessel page on the ship: Training Matrix and Check Compliance (migration 0320, decision of 10 Dec 2026).
// Whole-row sync normally drops the serial id; the four tables other tables point at by id keep it.

const dialect = new PgDialect();
const repo = join(__dirname, "..", "..");
const migration = readFileSync(join(repo, "migrations", "0320_sync_vessel_training_compliance.sql"), "utf8");

// A transaction that answers the few queries applyWholeRows makes and records the INSERT it runs.
function fakeTx(table: string, keepId: boolean) {
  const inserts: { text: string; params: unknown[] }[] = [];
  const tx = {
    async execute(q: any) {
      const { sql: text, params } = dialect.sqlToQuery(q);
      if (text.includes("FROM sync_table_config")) {
        return { rows: [{
          table_name: table, category: "ONE_WAY_SHORE_TO_SHIP", identity_column: "tm_uuid", scope_mode: "none",
          vessel_column: null, skip_columns: ["id"], row_filter: null, parent_table: null, parent_fk_column: null,
          parent_identity_column: null, apply_order: 2, keep_id: keepId,
        }] };
      }
      if (text.includes("information_schema.columns")) {
        return { rows: ["id", "tm_uuid", "training_name", "updated_at"].map((column_name) => ({ column_name })) };
      }
      if (text.includes("INSERT INTO")) {
        inserts.push({ text, params });
        return { rows: [{ identity: "tm-1" }] };
      }
      throw new Error(`unexpected query: ${text}`);
    },
  };
  return { tx, inserts };
}

const row = { id: 7, tm_uuid: "tm-1", training_name: "Basic Safety", updated_at: "2026-12-10 10:00:00" };
const ctx = { receiverInstanceId: "SHIP-TEST", senderInstanceId: "OFFICE-TEST", batchId: null };

describe("keep_id on a whole-row table", () => {
  beforeEach(() => {
    resetSyncConfigCache();
    resetApplierCaches();
  });

  it("keeps the office id when the table has keep_id", async () => {
    const { tx, inserts } = fakeTx("adm_training_master_v2", true);
    const res = await applyWholeRows(tx as any, "adm_training_master_v2", [row], ctx);
    expect(res.counts.applied).toBe(1);
    expect(inserts).toHaveLength(1);
    expect(inserts[0].text).toMatch(/\("id", "tm_uuid"/);
    expect(JSON.stringify(inserts[0].params)).toContain('\\"id\\":7');
  });

  it("still drops the id for every other table", async () => {
    const { tx, inserts } = fakeTx("adm_training_master_v2", false);
    const res = await applyWholeRows(tx as any, "adm_training_master_v2", [row], ctx);
    expect(res.counts.applied).toBe(1);
    expect(inserts[0].text).not.toMatch(/"id"/);
    expect(JSON.stringify(inserts[0].params)).not.toContain('\\"id\\"');
  });
});

describe("migration 0320 registers the tables for the Training Matrix on the ship", () => {
  // table -> [identity, scope, keep_id, apply_order]
  const expected: Record<string, [string, string, boolean, number]> = {
    adm_training_master_v2: ["tm_uuid", "none", true, 2],
    adm_company_training_groups_v2: ["ctg_uuid", "none", false, 2],
    adm_available_ranks_v2: ["ar_uuid", "none", true, 2],
    adm_company_trainings_v2: ["ct_uuid", "none", true, 3],
    adm_company_training_requirements_v2: ["ctr_uuid", "none", true, 4],
    adm_training_matrix_vessel_revisions_v2: ["tmvr_uuid", "own", false, 5],
    adm_training_matrix_equivalents_v2: ["link_uuid", "own", false, 6],
    crew_assignment_rule_context: ["assign_uuid", "parent", false, 25],
    crew_training_courses: ["train_uuid", "parent", false, 25],
    crew_personal_details: ["cpd_uuid", "parent", false, 25],
    crew_sea_service: ["sea_uuid", "parent", false, 25],
  };

  // One registration row per line start: ('table', 'CATEGORY', 'identity', 'scope', ..., keep_id, apply_order, 'notes')
  const rows = new Map<string, string>();
  for (const m of migration.matchAll(/^\s*\('(\w+)',\s*'ONE_WAY_SHORE_TO_SHIP',\s*'(\w+)',\s*'(\w+)',([^\n]*)/gm)) {
    rows.set(m[1], `${m[2]}|${m[3]}|${m[4]}`);
  }

  it("registers exactly the 11 tables", () => {
    expect([...rows.keys()].sort()).toEqual(Object.keys(expected).sort());
  });

  for (const [table, [identity, scope]] of Object.entries(expected)) {
    it(`${table}: identity ${identity}, scope ${scope}`, () => {
      const got = rows.get(table)!;
      expect(got.startsWith(`${identity}|${scope}|`)).toBe(true);
    });
  }

  it("sets keep_id on the four tables other tables point at by id, and no other", () => {
    const withKeepId = Object.entries(expected).filter(([, v]) => v[2]).map(([t]) => t).sort();
    expect(withKeepId).toEqual([
      "adm_available_ranks_v2", "adm_company_training_requirements_v2", "adm_company_trainings_v2", "adm_training_master_v2",
    ]);
    // The INSERT rows end "..., NULL, <keep_id>, <apply_order>, '<notes>'" (row_filter, keep_id, apply_order).
    for (const [table, [, , keep, order]] of Object.entries(expected)) {
      const line = migration.split("\n").find((l) => l.trimStart().startsWith(`('${table}'`))!;
      const joined = migration.slice(migration.indexOf(line)).split(/\n  \('|\nON CONFLICT/)[0];
      expect(joined, table).toMatch(new RegExp(`,\\s*${keep},\\s*${order},\\s*\\n?\\s*'`));
    }
  });

  it("applies parents before children and the crew tables after the assignments (20)", () => {
    const order = (t: string) => expected[t][3];
    expect(order("adm_training_master_v2")).toBeLessThan(order("adm_company_trainings_v2"));
    expect(order("adm_company_trainings_v2")).toBeLessThan(order("adm_company_training_requirements_v2"));
    expect(order("adm_training_matrix_vessel_revisions_v2")).toBeLessThan(order("adm_training_matrix_equivalents_v2"));
    expect(order("adm_training_master_v2")).toBeLessThan(order("adm_training_matrix_equivalents_v2"));
    for (const t of ["crew_assignment_rule_context", "crew_training_courses", "crew_personal_details", "crew_sea_service"]) {
      expect(order(t)).toBeGreaterThan(20);
    }
  });

  it("sends only saved revisions' equivalents, never drafts", () => {
    expect(migration).toContain("'revision_uuid IS NOT NULL'");
  });

  it("does not run a backfill UPDATE on the two tables whose triggers refuse updates", () => {
    expect(migration).not.toMatch(/UPDATE\s+(public\.)?(adm_training_matrix_equivalents_v2|crew_assignment_rule_context)\s+SET/i);
  });
});

describe("a person who is moved to a vessel has everything the ship needs resent (0320 + 0321)", () => {
  // The last migration that defines the trigger function wins.
  const fnBody = (file: string) => {
    const sql = readFileSync(join(repo, "migrations", file), "utf8");
    const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.touch_crew_member_for_assignment");
    return start < 0 ? "" : sql.slice(start, sql.indexOf("LANGUAGE plpgsql", start));
  };
  const final = fnBody("0321_sync_touch_assignment_rule_context.sql");

  it("touches the person, certificates, personal details, sea service and the assignment's own rule context", () => {
    for (const t of ["crew_members_v2", "crew_training_courses", "crew_personal_details", "crew_sea_service"]) {
      expect(final, t).toMatch(new RegExp(`UPDATE public\\.${t} SET updated_at = now\\(\\) WHERE crew_uuid = NEW\\.crew_uuid`));
    }
    expect(final).toMatch(/UPDATE public\.crew_assignment_rule_context SET updated_at = now\(\) WHERE assign_uuid = NEW\.assign_uuid/);
  });

  it("stays quiet while a sync replays a received row", () => {
    expect(final).toContain("current_setting('sync.bypass_trigger', true) = 'true'");
  });

  it("0320 alone did not cover the rule context (the reason 0321 exists)", () => {
    expect(fnBody("0320_sync_vessel_training_compliance.sql")).not.toContain("crew_assignment_rule_context");
  });
});

describe("provisioning file carries the id-linked config tables", () => {
  // provisioning.ts pulls in the database layer when imported, so its table list is read from the source.
  const provisioningSrc = readFileSync(join(repo, "server", "v2", "sync", "provisioning.ts"), "utf8");
  const list = provisioningSrc.slice(
    provisioningSrc.indexOf("export const PROVISION_TABLES"),
    provisioningSrc.indexOf("];", provisioningSrc.indexOf("export const PROVISION_TABLES")),
  );
  const PROVISION_TABLES = [...list.matchAll(/^\s*\{\s*table:\s*"(\w+)",\s*scope:\s*"(\w+)"\s*[,}]/gm)]
    .map((m) => ({ table: m[1], scope: m[2] }));
  const names = PROVISION_TABLES.map((t) => t.table);

  it("reads the whole list", () => {
    expect(names).toContain("master_vessels");
    expect(names).toContain("crew_assignments");
    expect(names.length).toBeGreaterThanOrEqual(31);
  });

  it("holds the five lists and oil_major_rules, all as shared lists", () => {
    for (const t of [
      "adm_training_master_v2", "adm_company_training_groups_v2", "adm_available_ranks_v2",
      "adm_company_trainings_v2", "adm_company_training_requirements_v2", "oil_major_rules",
    ]) {
      expect(names, t).toContain(t);
      expect(PROVISION_TABLES.find((x) => x.table === t)!.scope).toBe("all");
    }
  });

  it("loads parents before children (the import goes in this order)", () => {
    const at = (t: string) => names.indexOf(t);
    expect(at("adm_training_master_v2")).toBeLessThan(at("adm_company_trainings_v2"));
    expect(at("adm_company_trainings_v2")).toBeLessThan(at("adm_company_training_requirements_v2"));
  });

  it("does not provision the tables that arrive by sync (uuid keys, no serial ids to keep)", () => {
    for (const t of [
      "adm_training_matrix_vessel_revisions_v2", "adm_training_matrix_equivalents_v2",
      "crew_assignment_rule_context", "crew_training_courses", "crew_personal_details", "crew_sea_service",
    ]) expect(names, t).not.toContain(t);
  });
});

describe("ship cannot change what the office owns", () => {
  const routes = readFileSync(join(repo, "server", "v2", "crew-pool", "routes.ts"), "utf8");

  it("crew-pool write routes of the three synced crew tables use denyShipCrewWrites", () => {
    for (const re of [
      /router\.put\("\/crew\/:crewUuid\/personal", denyShipCrewWrites/,
      /router\.post\("\/crew\/:crewUuid\/training", denyShipCrewWrites/,
      /router\.patch\("\/crew\/:crewUuid\/training\/:trainUuid", denyShipCrewWrites/,
      /router\.delete\("\/crew\/:crewUuid\/training\/:trainUuid", denyShipCrewWrites/,
      /router\.post\("\/crew\/:crewUuid\/sea-service", denyShipCrewWrites/,
      /router\.patch\("\/crew\/:crewUuid\/sea-service\/:seaUuid", denyShipCrewWrites/,
      /router\.delete\("\/crew\/:crewUuid\/sea-service\/:seaUuid", denyShipCrewWrites/,
    ]) expect(routes).toMatch(re);
  });

  it("admin routes put the training and rank lists behind denyShipConfigWrites", () => {
    const admin = readFileSync(join(repo, "server", "v2", "admin", "routes.ts"), "utf8");
    const use = admin.slice(admin.indexOf("router.use("), admin.indexOf("denyShipConfigWrites,"));
    for (const p of [
      "/available-ranks", "/training-master", "/company-training-groups", "/company-trainings",
      "/company-training-requirements", "/training-matrix-vessel-drafts", "/training-matrix-vessel-revisions",
      "/training-matrix-equivalents",
    ]) expect(use, p).toContain(`"${p}"`);
  });
});
