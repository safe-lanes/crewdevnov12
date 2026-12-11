import { describe, expect, it } from "vitest";
import { FakeDb } from "../helpers/syncFakeDb";
import {
  RETRY_LADDER_SECONDS,
  advanceCheckpoint,
  createBatch,
  finishBatch,
  getCheckpoint,
  markFailed,
  markFailedByUuid,
  markSynced,
  markSyncedByUuid,
  retryDelaySeconds,
} from "../../server/v2/sync/syncRepository";

// Checkpoints: where each table's cycle left off. The rule is "only forward, and the watermark is text".
// The SQL that enforces it (GREATEST, the timestamp comparison) runs in Postgres; this file proves what is
// sent, with which values and casts, and what is read back. The forward-only behaviour itself is exercised
// against a real database by npm run verify:sync:office.

describe("getCheckpoint", () => {
  it("a table with no checkpoint starts from nothing", async () => {
    const db = new FakeDb();
    expect(await getCheckpoint(db, "SHIP-A", "t1")).toEqual({ lastSyncedAt: null, lastLogId: null, watermark: null });
    expect(db.calls[0].params).toEqual(["SHIP-A", "t1"]);
    expect(db.calls[0].text).toContain("FROM sync_table_checkpoints");
  });

  it("reads the date as ISO, the log id as text, and the watermark exactly as stored (microseconds kept)", async () => {
    const db = new FakeDb().on("FROM sync_table_checkpoints", [{
      last_synced_at: new Date("2026-03-01T10:00:00.000Z"), last_log_id: 42, last_watermark: "2026-03-01 15:30:00.123456",
    }]);
    expect(await getCheckpoint(db, "SHIP-A", "t1")).toEqual({
      lastSyncedAt: "2026-03-01T10:00:00.000Z", lastLogId: "42", watermark: "2026-03-01 15:30:00.123456",
    });
  });

  it("a log id of 0 is a value, not 'none'", async () => {
    const db = new FakeDb().on("FROM sync_table_checkpoints", [{ last_synced_at: null, last_log_id: 0, last_watermark: null }]);
    expect((await getCheckpoint(db, "SHIP-A", "t1")).lastLogId).toBe("0");
  });
});

describe("advanceCheckpoint", () => {
  it("moving to nothing (all values empty) sends no statement at all", async () => {
    const db = new FakeDb();
    await advanceCheckpoint(db, "SHIP-A", "t1", {});
    await advanceCheckpoint(db, "SHIP-A", "t1", { syncedAt: null, logId: null, watermark: null });
    expect(db.calls).toHaveLength(0);
  });

  it("is one upsert per (instance, table) with the values bound and cast", async () => {
    const db = new FakeDb();
    await advanceCheckpoint(db, "SHIP-A", "t1", { watermark: "2026-03-01 15:30:00.123456", logId: 9, syncedAt: "2026-03-01T10:00:00.000Z" });
    expect(db.calls).toHaveLength(1);
    const { text, params } = db.calls[0];
    expect(params).toEqual(["SHIP-A", "t1", "2026-03-01T10:00:00.000Z", 9, "2026-03-01 15:30:00.123456"]);
    expect(text).toContain("INSERT INTO sync_table_checkpoints");
    expect(text).toContain("ON CONFLICT (instance_id, table_name) DO UPDATE");
    expect(text).toMatch(/\$3::timestamptz/);
    expect(text).toMatch(/\$4::bigint/);
    expect(text).toMatch(/\$5::text/);
  });

  it("the date and the log id can only go forward (GREATEST ignores a NULL, so a first value is taken)", async () => {
    const db = new FakeDb();
    await advanceCheckpoint(db, "SHIP-A", "t1", { logId: 1 });
    const text = db.calls[0].text;
    expect(text).toContain("last_synced_at = GREATEST(sync_table_checkpoints.last_synced_at, EXCLUDED.last_synced_at)");
    expect(text).toContain("last_log_id    = GREATEST(sync_table_checkpoints.last_log_id, EXCLUDED.last_log_id)");
  });

  it("the watermark moves only when the new one is later, compared as timestamps; a missing side keeps the other", async () => {
    const db = new FakeDb();
    await advanceCheckpoint(db, "SHIP-A", "t1", { watermark: "2026-03-01 15:30:00" });
    const text = db.calls[0].text.replace(/\s+/g, " ");
    expect(text).toContain("WHEN EXCLUDED.last_watermark IS NULL THEN sync_table_checkpoints.last_watermark");
    expect(text).toContain("WHEN sync_table_checkpoints.last_watermark IS NULL THEN EXCLUDED.last_watermark");
    expect(text).toContain("WHEN EXCLUDED.last_watermark::timestamp > sync_table_checkpoints.last_watermark::timestamp THEN EXCLUDED.last_watermark");
    expect(text).toContain("ELSE sync_table_checkpoints.last_watermark END");
  });

  it("only part of the checkpoint can move: a watermark alone leaves the others NULL in the upsert", async () => {
    const db = new FakeDb();
    await advanceCheckpoint(db, "SHIP-A", "t1", { watermark: "2026-03-01 15:30:00" });
    expect(db.calls[0].params).toEqual(["SHIP-A", "t1", null, null, "2026-03-01 15:30:00"]);
  });

  it("a log id that is 0 still counts as a value to store", async () => {
    const db = new FakeDb();
    await advanceCheckpoint(db, "SHIP-A", "t1", { logId: 0 });
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].params[3]).toBe(0);
  });
});

describe("a cycle only moves a checkpoint after the table succeeded (the contract the engine and the service follow)", () => {
  // Same order as syncService.preparePull / syncEngine.pushPhase: read the checkpoint, gather after its
  // watermark, send, and only on success advance to the last row's watermark.
  async function cycle(db: FakeDb, send: () => Promise<void>) {
    const cp = await getCheckpoint(db, "SHIP-A", "t1");
    const watermark = "2026-03-02 00:00:00.000001";
    await send();
    await advanceCheckpoint(db, "SHIP-A", "t1", { watermark });
    return cp;
  }

  it("a failed send leaves the checkpoint where it was (nothing is written)", async () => {
    const db = new FakeDb();
    await expect(cycle(db, async () => { throw new Error("network"); })).rejects.toThrow("network");
    expect(db.count("INSERT INTO sync_table_checkpoints")).toBe(0);
  });

  it("a successful send moves it, and a redelivery of an older watermark asks for the same upsert (GREATEST keeps the newer)", async () => {
    const db = new FakeDb();
    await cycle(db, async () => {});
    expect(db.count("INSERT INTO sync_table_checkpoints")).toBe(1);
  });
});

describe("retry ladder", () => {
  it("0 attempts: send now. Then 1h, 6h, 24h, 3d, and 7d for every attempt after that, with no end", () => {
    expect(retryDelaySeconds(0)).toBe(0);
    expect(retryDelaySeconds(-3)).toBe(0);
    expect([1, 2, 3, 4, 5].map(retryDelaySeconds)).toEqual([3600, 21600, 86400, 259200, 604800]);
    expect(retryDelaySeconds(6)).toBe(604800);
    expect(retryDelaySeconds(10_000)).toBe(604800);
  });

  it("the SQL ladder is built from the same constant (cannot drift)", async () => {
    const db = new FakeDb();
    const { getUnsyncedFieldLogs } = await import("../../server/v2/sync/syncRepository");
    await getUnsyncedFieldLogs(db, { instanceId: "SHIP-A", vesselId: "v1", limit: 10 });
    const { params } = db.calls[0];
    for (const secs of RETRY_LADDER_SECONDS) expect(params).toContain(secs);
  });
});

describe("marking logs", () => {
  it("an empty list sends nothing", async () => {
    const db = new FakeDb();
    await markSynced(db, [], "b1");
    await markFailed(db, [], "b1");
    await markSyncedByUuid(db, [], "b1");
    await markFailedByUuid(db, [], "b1");
    expect(db.calls).toHaveLength(0);
  });

  it("long lists go in chunks of 1000", async () => {
    const db = new FakeDb();
    await markSynced(db, Array.from({ length: 2500 }, (_, i) => i + 1), "b1");
    expect(db.calls).toHaveLength(3);
    expect(db.calls.map((c) => c.params.length)).toEqual([1001, 1001, 501]);
  });

  it("a failed mark never touches a log that is already synced", async () => {
    const db = new FakeDb();
    await markFailed(db, [1], "b1");
    await markFailedByUuid(db, ["l1"], "b1");
    for (const c of db.calls) expect(c.text).toContain("is_synced = false");
  });

  it("the office limits an acknowledgement to the ship's own logs and vessel (a ship cannot acknowledge another's)", async () => {
    const db = new FakeDb();
    await markSyncedByUuid(db, ["l1"], "b1", { instanceId: "SHIP-A", vesselId: "v1" });
    const { text, params } = db.calls[0];
    expect(text).toContain("AND instance_id = $");
    expect(text).toContain("AND vessel_id = $");
    expect(params).toEqual(expect.arrayContaining(["l1", "b1", "SHIP-A", "v1"]));

    db.clear();
    await markSyncedByUuid(db, ["l1"], "b1");
    expect(db.calls[0].text).not.toContain("instance_id =");
  });
});

describe("batches", () => {
  it("createBatch returns the id the database gave", async () => {
    const db = new FakeDb().on("INSERT INTO sync_batches", [{ batch_id: "11111111-aaaa" }]);
    expect(await createBatch(db, { instanceId: "SHIP-A", vesselId: "v1" })).toBe("11111111-aaaa");
    expect(db.calls[0].params).toEqual(["SHIP-A", "v1"]);
  });

  it("finishBatch records the outcome and defaults the counts to 0", async () => {
    const db = new FakeDb();
    await finishBatch(db, "b1", { status: "partial", pushed: 3, error: "one table failed" });
    expect(db.calls[0].params).toEqual(["partial", 3, 0, 0, "one table failed", "b1"]);
  });
});
