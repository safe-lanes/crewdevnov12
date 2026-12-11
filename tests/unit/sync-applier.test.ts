import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, pgError, withSchema, type FakeTable } from "../helpers/syncFakeDb";
import {
  applyFieldLogs,
  applyWholeRows,
  enableTriggerBypass,
  isSyncableField,
  PROTECTED_FIELDS,
  resetApplierCaches,
  saveRowAliases,
} from "../../server/v2/sync/syncApplier";
import { inApplyOrder } from "../../server/v2/sync/applyOrder";
import { resetSyncConfigCache, type TableSyncConfig } from "../../server/v2/sync/syncConfig";
import type { ApplyContext, WireFieldLog } from "../../server/v2/sync/syncTypes";

// The applier: whole rows (one-way and ship-only tables) and field logs (both-editable tables), against a
// scripted fake database. What is proven here is the decision logic and the SQL that is sent; what only
// Postgres can show is proven by npm run verify:sync:office.

vi.mock("../../server/v2/db", () => ({ getDb: () => ({}) }));

const RH = "rh_vessel_records_v2";
const RH_COLUMNS = [
  "id", "rh_vessel_uuid", "vessel_id", "month_value", "is_deleted", "is_sync", "updated_at",
  "total_hours", "vessel_review_status", "office_review_status", "is_locked",
];

const tables: Record<string, FakeTable> = {
  [RH]: {
    config: { category: "BOTH_EDITABLE", identity_column: "rh_vessel_uuid", scope_mode: "own", vessel_column: "vessel_id" },
    columns: RH_COLUMNS,
  },
  t_ref: {
    config: { category: "ONE_WAY_SHORE_TO_SHIP", identity_column: "t_uuid", scope_mode: "none", apply_order: 20 },
    columns: ["id", "t_uuid", "name", "is_deleted", "updated_at"],
  },
  t_own: {
    config: { category: "ONE_WAY_SHORE_TO_SHIP", identity_column: "t_uuid", scope_mode: "own", vessel_column: "vessel_uuid" },
    columns: ["id", "t_uuid", "vessel_uuid", "name", "updated_at"],
  },
  t_keep: {
    config: { category: "ONE_WAY_SHORE_TO_SHIP", identity_column: "t_uuid", scope_mode: "none", keep_id: true, apply_order: 10 },
    columns: ["id", "t_uuid", "name"],
  },
  t_plain: {
    config: { category: "ONE_WAY_SHORE_TO_SHIP", identity_column: "t_uuid", scope_mode: "none" },
    columns: ["id", "t_uuid"],
  },
  t_shiponly: {
    config: { category: "SHIP_ONLY", identity_column: "t_uuid", scope_mode: "none" },
    columns: ["id", "t_uuid", "name", "is_deleted"],
  },
};

const FROM_SHIP: ApplyContext = { receiverInstanceId: "OFFICE-A", senderInstanceId: "SHIP-GASMIA", batchId: "b1", vesselScope: "v1" };
const FROM_OFFICE: ApplyContext = { receiverInstanceId: "SHIP-GASMIA", senderInstanceId: "OFFICE-A", batchId: "b2" };

let db: FakeDb;

beforeEach(() => {
  resetSyncConfigCache();
  resetApplierCaches();
  db = withSchema(new FakeDb(), tables);
});

afterEach(() => vi.restoreAllMocks());

const asConfig = (over: Partial<TableSyncConfig>): TableSyncConfig => ({
  tableName: "t", category: "BOTH_EDITABLE", identityColumn: "t_uuid", scopeMode: "none", vesselColumn: null,
  skipColumns: [], rowFilter: null, parent: null, applyOrder: 100, keepId: false, ...over,
});

describe("isSyncableField", () => {
  const cfg = asConfig({ identityColumn: "t_uuid", skipColumns: ["secret"] });
  const cols = new Set(["id", "is_sync", "t_uuid", "secret", "name"]);

  it("accepts a real, ordinary column", () => {
    expect(isSyncableField(cfg, cols, "name")).toBe(true);
  });

  it("refuses protected fields, the identity column, skipped columns and columns the table does not have", () => {
    expect([...PROTECTED_FIELDS].sort()).toEqual(["id", "is_sync"]);
    expect(isSyncableField(cfg, cols, "id")).toBe(false);
    expect(isSyncableField(cfg, cols, "is_sync")).toBe(false);
    expect(isSyncableField(cfg, cols, "t_uuid")).toBe(false);
    expect(isSyncableField(cfg, cols, "secret")).toBe(false);
    expect(isSyncableField(cfg, cols, "no_such_column")).toBe(false);
  });
});

describe("helpers", () => {
  it("enableTriggerBypass sets the transaction-local flag the updated_at trigger reads", async () => {
    await enableTriggerBypass(db);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].text).toContain("set_config('sync.bypass_trigger', 'true', true)");
  });

  it("saveRowAliases stores each pair once and skips a row that is its own alias", async () => {
    await saveRowAliases(db, [
      { table: "t_ref", aliasUuid: "a", canonicalUuid: "b" },
      { table: "t_ref", aliasUuid: "same", canonicalUuid: "same" },
    ]);
    const inserts = db.where("INSERT INTO sync_row_aliases");
    expect(inserts).toHaveLength(1);
    expect(inserts[0].params).toEqual(["t_ref", "a", "b"]);
    expect(inserts[0].text).toContain("ON CONFLICT (table_name, alias_uuid) DO NOTHING");
  });

  it("the applier never logs what it receives (no captureChange, so no echo back to the sender)", () => {
    const source = readFileSync(join(__dirname, "../../server/v2/sync/syncApplier.ts"), "utf8");
    expect(source).not.toMatch(/import[^;]*captureChange|captureChange\s*\(/);
  });
});

describe("inApplyOrder", () => {
  it("sorts by apply_order, keeps arrival order for equal numbers and puts unconfigured tables last", async () => {
    const out = await inApplyOrder(db, [
      ["not_configured", 1],
      ["t_plain", 2], // 100
      ["t_ref", 3], // 20
      ["t_keep", 4], // 10
      ["t_own", 5], // 100, arrived after t_plain
    ]);
    expect(out.map(([t]) => t)).toEqual(["t_keep", "t_ref", "t_plain", "t_own", "not_configured"]);
    expect(out.map(([, v]) => v)).toEqual([4, 3, 2, 5, 1]);
  });

  it("loads the configuration once, not once per table", async () => {
    await inApplyOrder(db, [["t_ref", 1], ["t_keep", 2], ["t_plain", 3]]);
    expect(db.count("FROM sync_table_config")).toBe(1);
  });
});

describe("applyWholeRows", () => {
  const applyOne = (rows: Record<string, unknown>[], table = "t_ref", ctx = FROM_OFFICE, opts = {}) =>
    applyWholeRows(db, table, rows, ctx, opts);
  const payloadOf = (call: { params: unknown[] }) => JSON.parse(String(call.params[0]));

  it("refuses a table that is not configured", async () => {
    await expect(applyOne([{ t_uuid: "u1" }], "nope")).rejects.toThrow("'nope' is not a synced table");
  });

  it("throws when the table does not exist on this side", async () => {
    const ghostDb = withSchema(new FakeDb(), {
      ghost: { config: { category: "ONE_WAY_SHORE_TO_SHIP", identity_column: "g", scope_mode: "none" }, columns: [] },
    });
    await expect(applyWholeRows(ghostDb, "ghost", [{ g: "1" }], FROM_OFFICE)).rejects.toThrow("table 'ghost' does not exist here");
  });

  it("rejects a row without an identity and does not touch the database for it", async () => {
    const res = await applyOne([{ name: "x" }, { t_uuid: "", name: "y" }]);
    expect(res.counts).toEqual({ applied: 0, skipped: 0, rejected: 2, failed: 0 });
    expect(res.errors[0].error).toBe("missing t_uuid");
    expect(db.count("INSERT INTO")).toBe(0);
  });

  it("applies a row: upsert by identity, only newer-or-equal and only when something differs", async () => {
    db.on('INSERT INTO "t_ref"', [{ identity: "u1" }]);
    const res = await applyOne([{ t_uuid: "u1", name: "India", updated_at: "2026-01-01 10:00:00" }]);
    expect(res.counts).toEqual({ applied: 1, skipped: 0, rejected: 0, failed: 0 });
    expect(res.changed).toEqual([{ table: "t_ref", rowUuid: "u1" }]);
    const text = db.where('INSERT INTO "t_ref"')[0].text;
    expect(text).toMatch(/ON CONFLICT \("t_uuid"\) DO UPDATE SET "name" = EXCLUDED\."name", "updated_at" = EXCLUDED\."updated_at"/);
    expect(text).toMatch(/updated_at <= EXCLUDED\.updated_at/);
    expect(text).toMatch(/IS DISTINCT FROM ROW\(/);
    expect(text).toContain("jsonb_populate_record");
  });

  it("counts a statement that returns no row as skipped (identical or older), not applied", async () => {
    const res = await applyOne([{ t_uuid: "u1", name: "India" }]);
    expect(res.counts).toEqual({ applied: 0, skipped: 1, rejected: 0, failed: 0 });
    expect(res.changed).toEqual([]);
  });

  it("writes only the columns this database has, and not the serial id unless the table keeps ids", async () => {
    db.on("INSERT INTO", [{ identity: "u1" }]);
    await applyOne([{ id: 77, t_uuid: "u1", name: "n", bogus: "zzz" }]);
    const call = db.where('INSERT INTO "t_ref"')[0];
    expect(call.text).toContain('("t_uuid", "name")');
    expect(payloadOf(call)).toEqual({ t_uuid: "u1", name: "n" });

    db.clear();
    await applyWholeRows(db, "t_keep", [{ id: 77, t_uuid: "k1", name: "n" }], FROM_OFFICE);
    expect(payloadOf(db.where('INSERT INTO "t_keep"')[0])).toEqual({ id: 77, t_uuid: "k1", name: "n" });
  });

  it("insertOnly (a self-heal row of a both-edit table) fills a gap and never overwrites", async () => {
    db.on("INSERT INTO", [{ identity: "u1" }]);
    await applyOne([{ t_uuid: "u1", name: "n" }], "t_ref", FROM_OFFICE, { insertOnly: true });
    const text = db.where('INSERT INTO "t_ref"')[0].text;
    expect(text).toContain('ON CONFLICT ("t_uuid") DO NOTHING');
    expect(text).not.toContain("DO UPDATE");
  });

  it("a row with only its identity has nothing to update: DO NOTHING", async () => {
    await applyWholeRows(db, "t_plain", [{ t_uuid: "u1" }], FROM_OFFICE);
    expect(db.where('INSERT INTO "t_plain"')[0].text).toContain("DO NOTHING");
  });

  it("an existing row never changes vessel (the guard is part of the UPDATE condition)", async () => {
    db.on("INSERT INTO", [{ identity: "u1" }]);
    await applyWholeRows(db, "t_own", [{ t_uuid: "u1", vessel_uuid: "v1", name: "n" }], FROM_OFFICE);
    expect(db.where('INSERT INTO "t_own"')[0].text).toMatch(/WHERE "t_own"\."vessel_uuid" = EXCLUDED\."vessel_uuid" AND/);
  });

  it("each row has its own savepoint: one bad row fails alone and the next still applies", async () => {
    db.on('INSERT INTO "t_ref"', (c) => {
      if (String(c.params[0]).includes("bad")) throw new Error("value too long");
      return [{ identity: "good" }];
    });
    const res = await applyOne([{ t_uuid: "bad", name: "bad" }, { t_uuid: "good", name: "ok" }]);
    expect(res.counts).toEqual({ applied: 1, skipped: 0, rejected: 0, failed: 1 });
    expect(res.errors).toEqual([{ rowUuid: "bad", error: "value too long" }]);
    expect(res.changed).toEqual([{ table: "t_ref", rowUuid: "good" }]);
    expect(db.rollbacks).toBe(1);
  });

  it("a row already merged under another uuid (alias) is skipped, not inserted again", async () => {
    db.on("FROM sync_row_aliases", [{ alias_uuid: "sender-uuid", canonical_uuid: "kept" }]);
    const res = await applyWholeRows(db, RH, [{ rh_vessel_uuid: "sender-uuid", vessel_id: "v1", month_value: "2026-01" }], FROM_SHIP);
    expect(res.counts.skipped).toBe(1);
    expect(db.count(`INSERT INTO "${RH}"`)).toBe(0);
  });

  describe("a natural-key clash (23505 on a unique index other than the identity)", () => {
    const clash = pgError("23505", "Key (name)=(India) already exists.");

    it("both-edit table: merges into the row kept here, takes the sender's own fields, records the alias", async () => {
      const incoming = {
        rh_vessel_uuid: "sender-uuid", vessel_id: "v1", month_value: "2026-01",
        vessel_review_status: "Submitted", office_review_status: "Approved", updated_at: "2026-01-02 00:00:00",
      };
      const local = { rh_vessel_uuid: "kept", vessel_id: "v1", month_value: "2026-01", vessel_review_status: "Draft", office_review_status: "Pending" };
      db.failOnce(`INSERT INTO "${RH}"`, pgError("23505", "Key (vessel_id, month_value)=(v1, 2026-01) already exists."));
      db.on(/<> \$\d+ FOR UPDATE/, [{ j: local }]);
      db.on(`UPDATE "${RH}"`, [{ identity: "kept" }]);

      const res = await applyWholeRows(db, RH, [incoming], FROM_SHIP);

      expect(res.aliases).toEqual([{ table: RH, aliasUuid: "sender-uuid", canonicalUuid: "kept" }]);
      expect(res.counts).toMatchObject({ applied: 1, skipped: 0, failed: 0 });
      expect(res.changed).toEqual([{ table: RH, rowUuid: "kept" }]);
      // the SHIP owns vessel_review_status: taken. The OFFICE owns office_review_status: the local value stays.
      const update = db.where(`UPDATE "${RH}"`)[0];
      expect(update.text).toContain('SET "vessel_review_status" = $1');
      expect(update.text).not.toContain("office_review_status");
      expect(update.params[0]).toBe("Submitted");
      expect(db.where("INSERT INTO sync_row_aliases")[0].params).toEqual([RH, "sender-uuid", "kept"]);
      expect(db.where("INSERT INTO sync_conflict_log")[0].params).toContain("merged");
    });

    it("both-edit table: nothing the sender owns differs, so the merge changes nothing but still records the alias", async () => {
      const same = { rh_vessel_uuid: "kept", vessel_id: "v1", month_value: "2026-01", vessel_review_status: "Draft" };
      db.failOnce(`INSERT INTO "${RH}"`, pgError("23505", "Key (vessel_id, month_value)=(v1, 2026-01) already exists."));
      db.on(/<> \$\d+ FOR UPDATE/, [{ j: same }]);
      const res = await applyWholeRows(db, RH, [{ ...same, rh_vessel_uuid: "sender-uuid" }], FROM_SHIP);
      expect(res.counts).toMatchObject({ applied: 0, skipped: 1 });
      expect(db.count(`UPDATE "${RH}"`)).toBe(0);
      expect(res.aliases).toHaveLength(1);
    });

    it("both-edit table: no local row holds the key -> the original error, the row fails", async () => {
      db.on(`INSERT INTO "${RH}"`, () => { throw pgError("23505", "Key (vessel_id, month_value)=(v1, 2026-01) already exists."); });
      const res = await applyWholeRows(db, RH, [{ rh_vessel_uuid: "u", vessel_id: "v1", month_value: "2026-01" }], FROM_SHIP);
      expect(res.counts.failed).toBe(1);
      expect(res.aliases).toEqual([]);
    });

    it("receiver does not own the table: the clash is recorded as unique_key and the row is skipped", async () => {
      // a ship-only table received from the SHIP is owned by the sender, so use the office as sender of a ship-only table
      db.failOnce('INSERT INTO "t_shiponly"', clash);
      const res = await applyWholeRows(db, "t_shiponly", [{ t_uuid: "u1", name: "India" }], FROM_OFFICE);
      expect(res.counts).toMatchObject({ skipped: 1, failed: 0 });
      expect(db.where("INSERT INTO sync_conflict_log")[0].params).toContain("unique_key");
      expect(db.count("is_deleted = true")).toBe(0); // the other side's row is not replaced
    });

    it("sender owns the table: the old holder is soft-deleted and the incoming row inserted, as one step", async () => {
      db.failOnce('INSERT INTO "t_ref"', clash);
      db.on("is_deleted = true", [{ identity: "old-uuid" }]);
      db.on('INSERT INTO "t_ref"', [{ identity: "u1" }]);
      const res = await applyOne([{ t_uuid: "u1", name: "India" }]);
      expect(res.counts).toMatchObject({ applied: 1, failed: 0 });
      expect(res.changed).toEqual([{ table: "t_ref", rowUuid: "u1" }]);
      expect(db.where("is_deleted = true")[0].text).toMatch(/"t_uuid"|<> \$/);
      const log = db.where("INSERT INTO sync_conflict_log")[0];
      expect(log.params).toEqual(expect.arrayContaining(["old-uuid", "u1", "unique_key"]));
    });

    it("sender owns the table but nothing holds the key: a real failure, nothing is logged as replaced", async () => {
      db.on('INSERT INTO "t_ref"', () => { throw clash; });
      const res = await applyOne([{ t_uuid: "u1", name: "India" }]);
      expect(res.counts.failed).toBe(1);
      expect(db.count("INSERT INTO sync_conflict_log")).toBe(0);
    });

    it("if the incoming row still cannot be stored, the old holder comes back (rollback), the row fails and is retried", async () => {
      db.on('INSERT INTO "t_ref"', () => { throw clash; });
      db.on("is_deleted = true", [{ identity: "old-uuid" }]);
      const res = await applyOne([{ t_uuid: "u1", name: "India" }]);
      expect(res.counts).toMatchObject({ applied: 0, failed: 1 });
      expect(db.rollbacks).toBeGreaterThanOrEqual(2); // the first insert and the replace-and-insert step
      expect(db.count("INSERT INTO sync_conflict_log")).toBe(0);
    });

    it("a 23505 whose key columns this table does not have is not treated as a natural-key clash", async () => {
      db.on('INSERT INTO "t_ref"', () => { throw pgError("23505", "Key (other_col)=(x) already exists."); });
      const res = await applyOne([{ t_uuid: "u1", name: "n" }]);
      expect(res.counts.failed).toBe(1);
      expect(db.count("is_deleted = true")).toBe(0);
    });
  });
});

describe("applyFieldLogs", () => {
  let n = 0;
  const log = (over: Partial<WireFieldLog> = {}): WireFieldLog => ({
    logUuid: `log-${++n}`, instanceId: "SHIP-GASMIA", tableName: RH, rowUuid: "r1", fieldName: "vessel_review_status",
    op: "U", oldValue: "Draft", newValue: "Submitted", vesselId: "v1", changedAt: "2026-02-01T10:00:00.000Z", changedBy: "u1", ...over,
  });
  const state = (over: Record<string, unknown> = {}) => ({
    rh_vessel_uuid: "r1", vessel_id: "v1", month_value: "2026-02", vessel_review_status: "Draft", ...over,
  });
  // The row read by readRowState (WHERE identity = $1 FOR UPDATE), by uuid.
  const rowIs = (rows: Record<string, Record<string, unknown>>) =>
    db.on(/"rh_vessel_uuid" = \$1 FOR UPDATE/, (c) => (rows[String(c.params[0])] ? [{ j: rows[String(c.params[0])] }] : []));
  const updates = () => db.where(new RegExp(`UPDATE "${RH}"\\s+SET`));

  it("applies a field of a row that exists, and acknowledges it", async () => {
    rowIs({ r1: state() });
    db.on(`UPDATE "${RH}"`, [{ identity: "r1" }]);
    const l = log();
    const res = await applyFieldLogs(db, [l], FROM_SHIP);
    expect(res.applied).toBe(1);
    expect(res.acceptedLogUuids).toEqual([l.logUuid]);
    expect(res.changed).toEqual([{ table: RH, rowUuid: "r1" }]);
    expect(updates()[0].params.slice(0, 3)).toEqual(["Submitted", l.changedAt, "r1"]);
    expect(db.count("INSERT INTO sync_field_log")).toBe(0);
  });

  it("rejects, for good, a log of a table that is not both-editable (and acknowledges it, so it is not retried)", async () => {
    const l = log({ tableName: "t_ref", rowUuid: "x" });
    const res = await applyFieldLogs(db, [l], FROM_SHIP);
    expect(res.rejected).toEqual([{ logUuid: l.logUuid, reason: "table_not_both_editable" }]);
    expect(res.acceptedLogUuids).toEqual([l.logUuid]);
    expect(res.applied).toBe(0);
  });

  it("a log for a row of another vessel than the sender's is rejected as out_of_scope and writes nothing", async () => {
    rowIs({ r1: state({ vessel_id: "other-vessel" }) });
    const res = await applyFieldLogs(db, [log()], FROM_SHIP);
    expect(res.rejected.map((r) => r.reason)).toEqual(["out_of_scope"]);
    expect(updates()).toHaveLength(0);
  });

  it("a field that is not syncable (identity, protected, unknown column) is rejected, not written", async () => {
    rowIs({ r1: state() });
    const logs = [log({ fieldName: "rh_vessel_uuid" }), log({ fieldName: "id" }), log({ fieldName: "no_such_column" })];
    const res = await applyFieldLogs(db, logs, FROM_SHIP);
    expect(res.rejected.map((r) => r.reason)).toEqual(["field_not_syncable", "field_not_syncable", "field_not_syncable"]);
    expect(updates()).toHaveLength(0);
  });

  describe("insert-origin guard", () => {
    it("an 'I' log for a row that already exists is acknowledged and writes nothing", async () => {
      rowIs({ r1: state() });
      const l = log({ op: "I", fieldName: "vessel_id", oldValue: null, newValue: "v1" });
      const res = await applyFieldLogs(db, [l], FROM_SHIP);
      expect(res.acceptedLogUuids).toEqual([l.logUuid]);
      expect(res.applied).toBe(0);
      expect(updates()).toHaveLength(0);
      expect(db.count(`INSERT INTO "${RH}"`)).toBe(0);
    });

    it("'I' logs for a row that is missing build the row from the logs (insert only, never an overwrite)", async () => {
      rowIs({});
      db.on(`INSERT INTO "${RH}"`, [{ identity: "r1" }]);
      const logs = [
        log({ op: "I", fieldName: "vessel_id", oldValue: null, newValue: "v1" }),
        log({ op: "I", fieldName: "month_value", oldValue: null, newValue: "2026-02" }),
        log({ op: "I", fieldName: "id", oldValue: null, newValue: "999" }), // protected: not copied
      ];
      const res = await applyFieldLogs(db, logs, FROM_SHIP);
      expect(res.applied).toBe(1);
      expect(res.acceptedLogUuids.sort()).toEqual(logs.map((l) => l.logUuid).sort());
      const call = db.where(`INSERT INTO "${RH}"`)[0];
      expect(call.text).toContain("DO NOTHING");
      expect(JSON.parse(String(call.params[0]))).toEqual({ rh_vessel_uuid: "r1", vessel_id: "v1", month_value: "2026-02" });
    });

    it("a row built from insert logs must sit in the sender's vessel", async () => {
      rowIs({});
      const logs = [log({ op: "I", fieldName: "vessel_id", oldValue: null, newValue: "someone-elses-vessel" })];
      const res = await applyFieldLogs(db, logs, FROM_SHIP);
      expect(res.rejected.map((r) => r.reason)).toEqual(["out_of_scope"]);
      expect(db.count(`INSERT INTO "${RH}"`)).toBe(0);
    });

    it("an insert log whose row lacks a required field (23502) asks for the whole row instead", async () => {
      rowIs({});
      db.on(`INSERT INTO "${RH}"`, () => { throw pgError("23502", "", "null value in column"); });
      const res = await applyFieldLogs(db, [log({ op: "I", fieldName: "vessel_id", oldValue: null, newValue: "v1" })], FROM_SHIP);
      expect(res.missingRows).toEqual([{ table: RH, rowUuid: "r1" }]);
      expect(res.acceptedLogUuids).toEqual([]);
    });

    it("insert logs that clash on the vessel+month key merge into the kept row and the rest of the logs apply to it", async () => {
      // r-new does not exist here; the kept row "kept" holds the same vessel and month
      rowIs({ kept: state({ rh_vessel_uuid: "kept" }) });
      db.failOnce(`INSERT INTO "${RH}"`, pgError("23505", "Key (vessel_id, month_value)=(v1, 2026-02) already exists."));
      db.on(/<> \$\d+ FOR UPDATE/, [{ j: state({ rh_vessel_uuid: "kept" }) }]);
      db.on(`UPDATE "${RH}"`, [{ identity: "kept" }]);
      const logs = [
        log({ rowUuid: "r-new", op: "I", fieldName: "vessel_id", oldValue: null, newValue: "v1" }),
        log({ rowUuid: "r-new", op: "I", fieldName: "month_value", oldValue: null, newValue: "2026-02" }),
        log({ rowUuid: "r-new", op: "U", fieldName: "vessel_review_status", newValue: "Submitted", changedAt: "2026-02-02T00:00:00.000Z" }),
      ];
      const res = await applyFieldLogs(db, logs, FROM_SHIP);
      expect(res.aliases).toEqual([{ table: RH, aliasUuid: "r-new", canonicalUuid: "kept" }]);
      expect(res.acceptedLogUuids).toHaveLength(3);
      expect(res.changed).toEqual([{ table: RH, rowUuid: "kept" }]);
    });
  });

  describe("self-heal", () => {
    it("an update for a row this side does not have is NOT acknowledged: the sender is told to send the row", async () => {
      rowIs({});
      const res = await applyFieldLogs(db, [log(), log({ fieldName: "total_hours", newValue: "5" })], FROM_SHIP);
      expect(res.missingRows).toEqual([{ table: RH, rowUuid: "r1" }]);
      expect(res.acceptedLogUuids).toEqual([]);
      expect(updates()).toHaveLength(0);
    });

    it("an update that matches no row (the row vanished) is missing too, not a silent success", async () => {
      rowIs({ r1: state() });
      db.on(`UPDATE "${RH}"`, []);
      const res = await applyFieldLogs(db, [log()], FROM_SHIP);
      expect(res.missingRows).toEqual([{ table: RH, rowUuid: "r1" }]);
      expect(res.acceptedLogUuids).toEqual([]);
      expect(res.applied).toBe(0);
    });
  });

  describe("two sides changed the same field", () => {
    const own = (over: Record<string, unknown> = {}) =>
      db.on("FROM sync_field_log", [{ changed_at: new Date("2026-02-01T12:00:00Z"), new_value: "Local", changed_by_user_id: "u-local", ...over }]);

    beforeEach(() => {
      rowIs({ r1: state() });
      db.on(`UPDATE "${RH}"`, [{ identity: "r1" }]);
    });

    it("looks only for the receiver's own change that is strictly newer (a tie goes to the incoming change)", async () => {
      await applyFieldLogs(db, [log()], FROM_SHIP);
      const q = db.where("FROM sync_field_log")[0];
      expect(q.text).toMatch(/changed_at > \$\d+::timestamptz/);
      expect(q.text).not.toMatch(/changed_at >=/);
      expect(q.params).toEqual([RH, "r1", "vessel_review_status", "OFFICE-A", "2026-02-01T10:00:00.000Z"]);
      expect(updates()).toHaveLength(1); // no newer own log -> applied
    });

    it("the receiver's newer change wins on a field the receiver owns; the rejection is acknowledged and recorded", async () => {
      own();
      const l = log({ fieldName: "office_review_status", newValue: "Rejected-by-ship" }); // office owns it; sender is the ship
      const res = await applyFieldLogs(db, [l], FROM_SHIP);
      expect(res.rejected).toEqual([{ logUuid: l.logUuid, reason: "receiver_newer" }]);
      expect(res.acceptedLogUuids).toEqual([l.logUuid]);
      expect(res.conflicts).toBe(1);
      expect(res.applied).toBe(0);
      expect(updates()).toHaveLength(0);
      const c = db.where("INSERT INTO sync_conflict_log")[0];
      expect(c.params).toEqual(expect.arrayContaining(["office_review_status", "Local", "Rejected-by-ship", "u-local", "u1", "local_kept"]));
    });

    it("a field the SENDER owns is applied even though the receiver changed it later (owner wins, not the clock)", async () => {
      own();
      const res = await applyFieldLogs(db, [log({ fieldName: "vessel_review_status" })], FROM_SHIP);
      expect(res.applied).toBe(1);
      expect(res.conflicts).toBe(1);
      expect(res.rejected).toEqual([]);
      expect(db.where("INSERT INTO sync_conflict_log")[0].params).toContain("incoming_applied");
      expect(updates()).toHaveLength(1);
    });

    it("a field with no owner falls back to: the receiver's newer change is kept", async () => {
      own();
      const res = await applyFieldLogs(db, [log({ fieldName: "total_hours", newValue: "9" })], FROM_SHIP);
      expect(res.rejected.map((r) => r.reason)).toEqual(["receiver_newer"]);
    });

    it("the decision stands even if the conflict log cannot be written", async () => {
      own();
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      db.on("INSERT INTO sync_conflict_log", () => { throw new Error("disk full"); });
      const res = await applyFieldLogs(db, [log({ fieldName: "office_review_status" })], FROM_SHIP);
      expect(res.rejected.map((r) => r.reason)).toEqual(["receiver_newer"]);
      expect(res.failed).toEqual([]);
      expect(spy).toHaveBeenCalled();
    });
  });

  it("applies one row's logs oldest first, whatever order they arrived in", async () => {
    rowIs({ r1: state() });
    db.on(`UPDATE "${RH}"`, [{ identity: "r1" }]);
    const late = log({ fieldName: "total_hours", newValue: "late", changedAt: "2026-02-03T00:00:00.000Z" });
    const early = log({ fieldName: "total_hours", newValue: "early", changedAt: "2026-02-01T00:00:00.000Z" });
    await applyFieldLogs(db, [late, early], FROM_SHIP);
    expect(updates().map((u) => u.params[0])).toEqual(["early", "late"]);
  });

  it("logs for a row that was merged earlier (alias) go to the row that was kept", async () => {
    db.on("FROM sync_row_aliases", [{ alias_uuid: "sender-uuid", canonical_uuid: "kept" }]);
    rowIs({ kept: state({ rh_vessel_uuid: "kept" }) });
    db.on(`UPDATE "${RH}"`, [{ identity: "kept" }]);
    const res = await applyFieldLogs(db, [log({ rowUuid: "sender-uuid" })], FROM_SHIP);
    expect(res.changed).toEqual([{ table: RH, rowUuid: "kept" }]);
    expect(updates()[0].params[2]).toBe("kept");
  });

  it("an error reading or writing a row fails that row's logs (not acknowledged, retried) and the other rows go on", async () => {
    db.on(/"rh_vessel_uuid" = \$1 FOR UPDATE/, (c) => {
      if (c.params[0] === "r1") throw new Error("deadlock detected");
      return [{ j: state({ rh_vessel_uuid: "r2" }) }];
    });
    db.on(`UPDATE "${RH}"`, [{ identity: "r2" }]);
    const bad = log({ rowUuid: "r1" });
    const good = log({ rowUuid: "r2" });
    const res = await applyFieldLogs(db, [bad, good], FROM_SHIP);
    expect(res.failed).toEqual([{ logUuid: bad.logUuid, error: "deadlock detected" }]);
    expect(res.acceptedLogUuids).toEqual([good.logUuid]);
  });
});
