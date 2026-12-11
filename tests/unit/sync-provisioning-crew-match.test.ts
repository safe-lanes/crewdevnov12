import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  BUNDLE_KIND,
  BUNDLE_FORMAT_VERSION,
  PROVISION_TABLES,
  importTableReplacing,
  validateBundle,
} from "../../server/v2/sync/provisioning";

// Provisioning import, crew rows (found 11 Dec 2026 by verify:real-ship-multicompany).
// Migration 0145 seeds DEMO-CREW-PB-001..003 on every database with serial ids of their own: 171 on the office,
// a small id on a new ship. The file's row (id 171) then clashed with the ship's row on crew_members_v2_crew_uuid_key
// and the whole import rolled back. Crew rows are now matched on crew_uuid and keep the ship's own id.

// provisioning.ts reaches the database module through its imports; this test only runs the import SQL against a fake.
vi.mock("../../server/v2/db", () => ({ getDb: () => ({}) }));

const dialect = new PgDialect();

function fakeTx(columns: string[]) {
  const inserts: string[] = [];
  const all: string[] = [];
  const tx = {
    async execute(q: any) {
      const { sql: text } = dialect.sqlToQuery(q);
      all.push(text);
      if (text.includes("information_schema.columns")) return { rows: columns.map((column_name) => ({ column_name })) };
      if (text.includes("INSERT INTO")) {
        inserts.push(text);
        return { rows: [] };
      }
      if (text.includes("pg_get_serial_sequence")) return { rows: [{ seq: "public.t_id_seq" }] };
      return { rows: [] };
    },
  };
  return { tx, inserts, all };
}

const crewTable = PROVISION_TABLES.find((t) => t.table === "crew_members_v2")!;
const crewColumns = ["id", "crew_uuid", "emp_no", "first_name", "family_name"];
const crewRows = [{ id: 171, crew_uuid: "DEMO-CREW-PB-001", emp_no: "DEMO-001", first_name: "James", family_name: "Wilson" }];

describe("provisioning import: crew rows are matched on crew_uuid", () => {
  it("declares crew_members_v2 as matched on crew_uuid, and only that table", () => {
    expect(crewTable.matchOn).toBe("crew_uuid");
    expect(PROVISION_TABLES.filter((t) => t.matchOn).map((t) => t.table)).toEqual(["crew_members_v2"]);
  });

  it("conflicts on crew_uuid, does not write the office id, and does not update the ship's id", async () => {
    const { tx, inserts } = fakeTx(crewColumns);
    await importTableReplacing(tx as any, crewTable, crewRows);
    expect(inserts).toHaveLength(1);
    const text = inserts[0];
    expect(text).toMatch(/ON CONFLICT \("crew_uuid"\) DO UPDATE SET/);
    expect(text).not.toMatch(/ON CONFLICT \("id"\)/);
    // column list has no "id"; the update list has neither "id" nor the key itself
    expect(text).toMatch(/INSERT INTO "crew_members_v2" \("crew_uuid", "emp_no", "first_name", "family_name"\)/);
    expect(text).toMatch(/DO UPDATE SET "emp_no" = EXCLUDED\."emp_no", "first_name" = EXCLUDED\."first_name", "family_name" = EXCLUDED\."family_name"/);
  });

  it("does not move the id sequence (the ship assigned its own ids)", async () => {
    const { tx, all } = fakeTx(crewColumns);
    await importTableReplacing(tx as any, crewTable, crewRows);
    expect(all.some((t) => t.includes("setval"))).toBe(false);
  });

  it("keeps matching on id for every other table", async () => {
    const other = PROVISION_TABLES.find((t) => t.table === "master_countries")!;
    const { tx, inserts, all } = fakeTx(["id", "name"]);
    await importTableReplacing(tx as any, other, [{ id: 1, name: "India" }]);
    expect(inserts[0]).toMatch(/INSERT INTO "master_countries" \("id", "name"\)/);
    expect(inserts[0]).toMatch(/ON CONFLICT \("id"\) DO UPDATE SET "name" = EXCLUDED\."name"/);
    expect(all.some((t) => t.includes("pg_get_serial_sequence"))).toBe(true);
  });

  it("falls back to DO NOTHING when the file carries only the key", async () => {
    const { tx, inserts } = fakeTx(["id", "crew_uuid"]);
    await importTableReplacing(tx as any, crewTable, [{ id: 5, crew_uuid: "C-1" }]);
    expect(inserts[0]).toMatch(/ON CONFLICT \("crew_uuid"\) DO NOTHING/);
  });

  it("refuses a ship that has no crew_uuid column", async () => {
    const { tx } = fakeTx(["id", "emp_no"]);
    await expect(importTableReplacing(tx as any, crewTable, crewRows)).rejects.toThrow(/no column 'crew_uuid'/);
  });
});

describe("provisioning file check: crew rows need a crew_uuid", () => {
  const bundleWith = (crew: Record<string, unknown>[]) => ({
    manifest: {
      kind: BUNDLE_KIND,
      formatVersion: BUNDLE_FORMAT_VERSION,
      instanceId: "SHIP-TEST",
      vesselUuid: "v-1",
      apiKey: "k",
      shoreUrl: "http://office.test",
      tables: PROVISION_TABLES.map((t) => ({ table: t.table, rowCount: t.table === "crew_members_v2" ? crew.length : 0 })),
    },
    data: PROVISION_TABLES.map((t) => ({ table: t.table, rows: t.table === "crew_members_v2" ? crew : [] })),
  });

  it("accepts crew rows that carry crew_uuid", () => {
    expect(() => validateBundle(bundleWith(crewRows))).not.toThrow();
  });

  it("rejects a crew row without crew_uuid", () => {
    expect(() => validateBundle(bundleWith([{ id: 9, emp_no: "X" }]))).toThrow(/without crew_uuid/);
  });
});
