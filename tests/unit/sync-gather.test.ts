import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, withSchema } from "../helpers/syncFakeDb";
import { countRowsAfter, gatherRows, readRowsByUuid } from "../../server/v2/sync/syncGather";
import { resetSyncConfigCache, type TableSyncConfig } from "../../server/v2/sync/syncConfig";

// Gather: which whole rows are due to be sent for one vessel. The SQL is checked here (scope, filter,
// watermark, same-instant tail); the ordering and the comparison of timestamps are Postgres's, and
// are proven by npm run verify:sync:office.

vi.mock("../../server/v2/db", () => ({ getDb: () => ({}) }));

const cfg = (over: Partial<TableSyncConfig> = {}): TableSyncConfig => ({
  tableName: "t_rows", category: "ONE_WAY_SHORE_TO_SHIP", identityColumn: "t_uuid", scopeMode: "own", vesselColumn: "vessel_uuid",
  skipColumns: [], rowFilter: null, parent: null, applyOrder: 100, keepId: false, ...over,
});

const PARENT = {
  table: "t_parent", fkColumn: "parent_uuid", identityColumn: "p_uuid",
};

let db: FakeDb;

beforeEach(() => {
  resetSyncConfigCache();
  db = withSchema(new FakeDb(), {
    t_parent: {
      config: { category: "ONE_WAY_SHORE_TO_SHIP", identity_column: "p_uuid", scope_mode: "own", vessel_column: "vessel_uuid" },
      columns: ["p_uuid", "vessel_uuid"],
    },
    t_orphan_parent: {
      config: { category: "ONE_WAY_SHORE_TO_SHIP", identity_column: "p_uuid", scope_mode: "none" },
      columns: ["p_uuid"],
    },
  });
});

const row = (uuid: string, wm: string, extra: Record<string, unknown> = {}) => ({
  j: { t_uuid: uuid, updated_at: wm, ...extra }, wm, identity: uuid,
});

describe("scope", () => {
  const first = () => db.calls.find((c) => c.text.includes("ORDER BY t.updated_at"))!;

  it("a table with its own vessel column is limited to that vessel", async () => {
    await gatherRows(db, cfg(), { vesselUuid: "v1", watermark: null, limit: 10 });
    expect(first().text).toContain('t."vessel_uuid" = $1');
    expect(first().params[0]).toBe("v1");
  });

  it("a table scoped by its parent is limited to the rows whose parent is in the vessel", async () => {
    await gatherRows(db, cfg({ scopeMode: "parent", vesselColumn: null, parent: PARENT }), { vesselUuid: "v1", watermark: null, limit: 10 });
    const text = first().text;
    expect(text).toContain('FROM "t_parent" p');
    expect(text).toContain('p."p_uuid" = t."parent_uuid"');
    expect(text).toContain('p."vessel_uuid" = $1');
  });

  it("a parent that carries no vessel column is refused, not sent unscoped", async () => {
    await expect(
      gatherRows(db, cfg({ scopeMode: "parent", vesselColumn: null, parent: { ...PARENT, table: "t_orphan_parent" } }), { vesselUuid: "v1", watermark: null, limit: 10 }),
    ).rejects.toThrow("parent 't_orphan_parent' of 't_rows' has no vessel column");
    expect(db.count("ORDER BY t.updated_at")).toBe(0);
  });

  it("a global table (scope none) is sent whole to every ship", async () => {
    await gatherRows(db, cfg({ scopeMode: "none", vesselColumn: null }), { vesselUuid: "v1", watermark: null, limit: 10 });
    expect(first().text).toMatch(/WHERE TRUE/);
    expect(first().params).not.toContain("v1");
  });

  it("any other scope cannot be sent to a ship and is refused", async () => {
    await expect(gatherRows(db, cfg({ scopeMode: "all_vessels" }), { vesselUuid: "v1", watermark: null, limit: 10 }))
      .rejects.toThrow("scope 'all_vessels', which cannot be sent to a ship");
    await expect(gatherRows(db, cfg({ scopeMode: "own", vesselColumn: null }), { vesselUuid: "v1", watermark: null, limit: 10 }))
      .rejects.toThrow("cannot be sent to a ship");
    expect(db.count("ORDER BY t.updated_at")).toBe(0);
  });
});

describe("row_filter", () => {
  it("one predicate is added to the query", async () => {
    await gatherRows(db, cfg({ rowFilter: "t.status <> 'draft'" }), { vesselUuid: "v1", watermark: null, limit: 10 });
    expect(db.calls[0].text).toContain("AND (t.status <> 'draft')");
  });

  it.each([["a; DROP TABLE x"], ["1=1 -- all"], ["1=1 /* all */"]])("%s is refused before any query runs", async (filter) => {
    await expect(gatherRows(db, cfg({ rowFilter: filter }), { vesselUuid: "v1", watermark: null, limit: 10 }))
      .rejects.toThrow("row_filter of 't_rows' is not a single predicate");
    await expect(readRowsByUuid(db, cfg({ rowFilter: filter }), ["u1"], "v1")).rejects.toThrow("not a single predicate");
    await expect(countRowsAfter(db, cfg({ rowFilter: filter }), { vesselUuid: "v1", watermark: null })).rejects.toThrow("not a single predicate");
    expect(db.calls).toHaveLength(0);
  });
});

describe("gatherRows", () => {
  it("nothing due: no rows and no watermark (the checkpoint is not moved)", async () => {
    expect(await gatherRows(db, cfg(), { vesselUuid: "v1", watermark: "2026-01-01 00:00:00", limit: 10 })).toEqual({ rows: [], watermark: null });
  });

  it("first run takes everything; later runs take only rows after the checkpoint, exclusive, as text", async () => {
    await gatherRows(db, cfg(), { vesselUuid: "v1", watermark: null, limit: 10 });
    expect(db.calls[0].text).not.toContain("t.updated_at >");

    db.clear();
    const wm = "2026-03-01 10:00:00.123456";
    await gatherRows(db, cfg(), { vesselUuid: "v1", watermark: wm, limit: 10 });
    expect(db.calls[0].text).toContain("AND t.updated_at > $2");
    expect(db.calls[0].params[1]).toBe(wm); // the exact text, never a Date (a Date drops microseconds)
  });

  it("orders by updated_at, then identity, and asks for the limit", async () => {
    await gatherRows(db, cfg(), { vesselUuid: "v1", watermark: null, limit: 25 });
    expect(db.calls[0].text).toMatch(/ORDER BY t\.updated_at ASC, t\."t_uuid" ASC LIMIT \$2/);
    expect(db.calls[0].params[1]).toBe(25);
  });

  it("returns whole rows and the last row's updated_at as text, with its microseconds", async () => {
    db.on("ORDER BY t.updated_at ASC", [row("u1", "2026-03-01 10:00:00.000001"), row("u2", "2026-03-01 10:00:00.000002", { name: "n" })]);
    const out = await gatherRows(db, cfg(), { vesselUuid: "v1", watermark: null, limit: 10 });
    expect(out.rows.map((r) => r.t_uuid)).toEqual(["u1", "u2"]);
    expect(out.watermark).toBe("2026-03-01 10:00:00.000002");
    expect(db.count("NOT IN")).toBe(0); // under the limit: no tail query
  });

  it("parses a row that the driver returned as a JSON string", async () => {
    db.on("ORDER BY t.updated_at ASC", [{ j: JSON.stringify({ t_uuid: "u1" }), wm: "2026-03-01 10:00:00", identity: "u1" }]);
    const out = await gatherRows(db, cfg(), { vesselUuid: "v1", watermark: null, limit: 10 });
    expect(out.rows).toEqual([{ t_uuid: "u1" }]);
  });

  it("when the limit cuts in the middle of rows that share one updated_at, every row of that instant is taken", async () => {
    const t = "2026-03-01 10:00:00";
    db.on("ORDER BY t.updated_at ASC", [row("u1", t), row("u2", t)]);
    db.on("NOT IN", [row("u3", t), row("u4", t)]);
    const out = await gatherRows(db, cfg(), { vesselUuid: "v1", watermark: null, limit: 2 });
    expect(out.rows.map((r) => r.t_uuid)).toEqual(["u1", "u2", "u3", "u4"]);
    expect(out.watermark).toBe(t);
    const tail = db.where("NOT IN")[0];
    expect(tail.text).toContain("t.updated_at = $");
    expect(tail.params).toEqual(expect.arrayContaining(["v1", t, "u1", "u2"]));
  });

  it("the tail query keeps the scope and the filter (it must not pull in another vessel's rows)", async () => {
    const t = "2026-03-01 10:00:00";
    db.on("ORDER BY t.updated_at ASC", [row("u1", t)]);
    await gatherRows(db, cfg({ rowFilter: "t.status <> 'draft'" }), { vesselUuid: "v1", watermark: null, limit: 1 });
    const tail = db.where("NOT IN")[0];
    expect(tail.text).toContain('t."vessel_uuid" = $1');
    expect(tail.text).toContain("AND (t.status <> 'draft')");
  });
});

describe("readRowsByUuid", () => {
  it("asks nothing for an empty list", async () => {
    expect(await readRowsByUuid(db, cfg(), [], "v1")).toEqual([]);
    expect(db.calls).toHaveLength(0);
  });

  it("reads the named rows only inside the vessel's scope and the table's filter", async () => {
    db.on("WHERE t.\"t_uuid\" IN", [{ j: { t_uuid: "u1" } }, { j: JSON.stringify({ t_uuid: "u2" }) }]);
    const rows = await readRowsByUuid(db, cfg({ rowFilter: "t.status <> 'draft'" }), ["u1", "u2"], "v1");
    expect(rows).toEqual([{ t_uuid: "u1" }, { t_uuid: "u2" }]);
    const q = db.calls[0];
    expect(q.text).toContain('t."t_uuid" IN ($1, $2)');
    expect(q.text).toContain('t."vessel_uuid" = $3');
    expect(q.text).toContain("AND (t.status <> 'draft')");
    expect(q.params).toEqual(["u1", "u2", "v1"]);
  });
});

describe("countRowsAfter", () => {
  it("counts in the same scope and after the same watermark as gatherRows", async () => {
    db.on("count(*)", [{ n: 7 }]);
    const n = await countRowsAfter(db, cfg(), { vesselUuid: "v1", watermark: "2026-03-01 10:00:00.5" });
    expect(n).toBe(7);
    expect(db.calls[0].text).toContain('t."vessel_uuid" = $1');
    expect(db.calls[0].text).toContain("t.updated_at > $2");
    expect(db.calls[0].params).toEqual(["v1", "2026-03-01 10:00:00.5"]);
  });

  it("no watermark counts everything; no answer counts zero", async () => {
    expect(await countRowsAfter(db, cfg(), { vesselUuid: "v1", watermark: null })).toBe(0);
    expect(db.calls[0].text).not.toContain("t.updated_at >");
  });
});
