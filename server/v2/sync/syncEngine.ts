// The ship's sync engine (SYN-10). Runs on a ship only. The ship starts every
// exchange; the office never calls the ship.
//
// One cycle:
//   initiate  open a batch on the office
//   push      this ship's SHIP_ONLY rows after their checkpoint, and its unsent
//             BOTH_EDITABLE field logs (one chunk of each)
//   pull      the office's ONE_WAY rows after the office's checkpoint for this
//             ship, and the office's field logs for this vessel, applied with the
//             same applier the office uses
//   complete  tell the office what was applied, so it advances checkpoints and
//             acknowledges logs
//
// "Sync Now" (syncNow) repeats cycles until nothing is left to send or receive. It
// stops sooner when a cycle fails, when the backlog stops shrinking (a stuck item
// must not make it spin), at a cycle cap, or when its time budget is spent. It
// reports how much is still waiting on each side.
//
// Safety rules:
// - Nothing is marked synced unless the office accepted it; a log that was not
//   accepted stays pending and climbs the retry ladder. There is no give-up path.
// - A table's pull checkpoint advances (on the office) only when every row of
//   that table either applied or was recorded as failed (sync_failed_rows). A
//   recorded row no longer holds the checkpoint, and is asked for again by uuid at
//   the start of every cycle until it applies, so a row that cannot apply yet (a
//   plan pointing at a crew assignment this ship lacks) neither blocks the table
//   nor is dropped. A cycle that fails before `complete` advances nothing.
// - Own checkpoints for pushed rows advance per table, only for a table the office
//   reported with no failed and no rejected rows. Re-sending is harmless: the
//   office skips what it already has.
// - Never runs unless the DB clock and the app clock are both UTC and in step
//   (TZ-2): a wrong clock turns stored times into wrong instants.
// - One cycle at a time per vessel.

import { currentTenantKey } from "./tenantKey";
import { inApplyOrder } from "./applyOrder";
import { randomUUID } from "node:crypto";
import { applyFieldLogs, applyWholeRows, enableTriggerBypass, saveRowAliases } from "./syncApplier";
import { countRowsAfter, gatherRows, readRowsByUuid } from "./syncGather";
import { getTableSyncConfig, tablesByCategory } from "./syncConfig";
import { checkClock, type ClockReport } from "./syncClock";
import { clampTimeout, createShoreClient, type ShoreClient } from "./syncHttpClient";
import {
  advanceCheckpoint, clearFailedRow, countFailedRows, countUnsyncedFieldLogs, getCheckpoint, getSyncSettings,
  getUnsyncedFieldLogs, listFailedRows, markFailedByUuid, markSyncedByUuid, recordFailedRow, saveLocalBatch,
} from "./syncRepository";
import { getEffectiveInstanceId, isShipInstance } from "./syncRole";
import { toWireLog, type Db } from "./syncService";
import { syncDiag } from "./syncDiag";
import type { ApplyContext, WireRows } from "./syncTypes";

export type CycleStatus =
  | "ok" | "partial" | "failed" | "busy" | "not_a_ship" | "not_configured" | "clock_not_ok";

export interface CycleResult {
  status: CycleStatus;
  batchId: string | null;
  pushed: { rows: number; logs: number };
  pulled: { rows: number; logs: number };
  skipped: number;
  // More waiting on this side / that side after this cycle.
  morePush: boolean;
  morePull: boolean;
  // Exact backlog after this cycle: items still to send / still to receive. Items
  // that cannot move right now (a log waiting out its retry delay, a row recorded in
  // sync_failed_rows) are not counted: they would make a drain look endless.
  remaining: { push: number; pull: number };
  errors: string[];
  warnings: string[];
  durationMs: number;
}

export interface EngineDeps {
  db: Db;
  makeClient?: (c: { baseUrl: string; instanceId: string; apiKey: string; timeoutMs: number }) => ShoreClient;
  clock?: (db: Db) => Promise<ClockReport>;
  // Largest push body, in bytes (the office accepts 10 MB).
  maxPushBytes?: number;
}

export const MAX_DRAIN_CYCLES = 20;
const DEFAULT_MAX_PUSH_BYTES = 8 * 1024 * 1024;

// One cycle at a time per vessel, in this process. Kept per company (tenantKey.ts), like the other caches.
const running = new Set<string>();
const lastResults = new Map<string, CycleResult & { finishedAt: string }>();
const runKey = (vesselUuid: string) => `${currentTenantKey()}|${vesselUuid}`;
// What is known about each cycle that is running, so a stop in the middle can leave a record of it (syncStop.ts).
const inFlight = new Map<string, { vesselUuid: string; batchId: string | null; startedAt: number }>();
export const getInFlightCycles = () => {
  const prefix = `${currentTenantKey()}|`;
  return [...inFlight.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => ({ ...v }));
};

export const getEngineState = () => {
  const prefix = `${currentTenantKey()}|`;
  return { running: [...running].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)), last: lastResults.get(currentTenantKey()) ?? null };
};
export const resetEngineState = () => { running.clear(); inFlight.clear(); lastResults.clear(); };

const blank = (status: CycleStatus, errors: string[] = []): CycleResult => ({
  status, batchId: null, pushed: { rows: 0, logs: 0 }, pulled: { rows: 0, logs: 0 }, skipped: 0,
  morePush: false, morePull: false, remaining: { push: 0, pull: 0 }, errors, warnings: [], durationMs: 0,
});

const msg = (e: unknown) => String((e as any)?.message ?? e);

// ------------------------------------------------------------------- push

async function pushPhase(
  deps: EngineDeps, client: ShoreClient,
  s: { id: string; vesselUuid: string; batchId: string; chunk: number }, out: CycleResult,
): Promise<void> {
  const { db } = deps;
  const maxBytes = deps.maxPushBytes ?? DEFAULT_MAX_PUSH_BYTES;
  const shipTables = await tablesByCategory(db, "SHIP_ONLY");

  // Gather one chunk of each. If the body would be too big for the office, gather
  // again with a smaller chunk (never trim rows after the fact: the checkpoint is
  // the last row gathered and would then point past rows that were dropped).
  let limit = s.chunk;
  let rows: WireRows = {};
  let marks: Record<string, string> = {};
  let logs = [] as Awaited<ReturnType<typeof getUnsyncedFieldLogs>>;
  let more = false;
  for (;;) {
    rows = {}; marks = {}; more = false;
    for (const cfg of shipTables) {
      const cp = await getCheckpoint(db, s.id, cfg.tableName);
      const got = await gatherRows(db, cfg, { vesselUuid: s.vesselUuid, watermark: cp.watermark, limit });
      if (got.rows.length === 0) continue;
      rows[cfg.tableName] = got.rows;
      if (got.watermark) marks[cfg.tableName] = got.watermark;
      if (got.rows.length >= limit) more = true;
    }
    logs = await getUnsyncedFieldLogs(db, { instanceId: s.id, vesselId: s.vesselUuid, limit });
    if (logs.length >= limit) more = true;
    const size = Buffer.byteLength(JSON.stringify({ rows, fieldLogs: logs.map(toWireLog) }));
    if (size <= maxBytes || limit === 1) break;
    limit = Math.max(1, Math.floor(limit / 2));
  }
  void more; // the exact backlog is counted at the end of the cycle (pushBacklog)
  if (Object.keys(rows).length === 0 && logs.length === 0) return;

  const resp = await client.post("/api/sync/push", { batchId: s.batchId, rows, fieldLogs: logs.map(toWireLog) });
  const accepted = new Set<string>(resp.acceptedLogUuids ?? []);
  const aliases = [...(resp.rowAliases ?? [])];
  let warnings = resp.postApply?.recomputeFailed?.length ? [`office could not recompute ${resp.postApply.recomputeFailed.length} month(s)`] : [];

  // Rows the office does not have yet: send them whole, with their logs, once.
  const missing: Array<{ table: string; rowUuid: string }> = resp.missingRows ?? [];
  if (missing.length > 0) {
    const byTable = new Map<string, string[]>();
    for (const m of missing) (byTable.get(m.table) ?? byTable.set(m.table, []).get(m.table)!).push(m.rowUuid);
    const wholeRows: WireRows = {};
    for (const [table, uuids] of byTable) {
      const cfg = await getTableSyncConfig(db, table);
      if (cfg?.category !== "BOTH_EDITABLE") continue;
      const found = await readRowsByUuid(db, cfg, uuids, s.vesselUuid);
      if (found.length) wholeRows[table] = found;
    }
    const want = new Set(missing.map((m) => `${m.table}\u0000${m.rowUuid}`));
    const again = logs.filter((l) => !accepted.has(l.logUuid) && want.has(`${l.tableName}\u0000${l.rowUuid}`));
    if (Object.keys(wholeRows).length > 0 || again.length > 0) {
      const r2 = await client.post("/api/sync/push", { batchId: s.batchId, rows: wholeRows, fieldLogs: again.map(toWireLog) });
      for (const u of r2.acceptedLogUuids ?? []) accepted.add(u);
      aliases.push(...(r2.rowAliases ?? []));
      if (r2.postApply?.recomputeFailed?.length) warnings = [...warnings, `office could not recompute ${r2.postApply.recomputeFailed.length} month(s)`];
    }
  }
  out.warnings.push(...warnings);

  // The office merged some of our rows into its own: its uuid means our row.
  if (aliases.length > 0) {
    await db.transaction(async (tx) => saveRowAliases(tx, aliases.map((a: any) => ({
      table: a.table, aliasUuid: a.receiverUuid, canonicalUuid: a.senderUuid,
    }))));
  }

  // Whole-row tables: advance our own checkpoint only for a table the office took cleanly.
  for (const [table, wm] of Object.entries(marks)) {
    const r = resp.tables?.[table];
    if (r && r.failed === 0 && r.rejected === 0) {
      await advanceCheckpoint(db, s.id, table, { watermark: wm });
      out.pushed.rows += (r.applied ?? 0);
      out.skipped += (r.skipped ?? 0);
    } else {
      out.errors.push(`push ${table}: the office did not take every row (${r ? `${r.failed} failed, ${r.rejected} rejected` : "no answer for this table"})`);
    }
  }

  // Logs: only what the office accepted is synced. The rest stays pending and
  // moves up the retry ladder.
  const sentUuids = logs.map((l) => l.logUuid);
  const ok = sentUuids.filter((u) => accepted.has(u));
  const notOk = sentUuids.filter((u) => !accepted.has(u));
  await markSyncedByUuid(db, ok, s.batchId);
  await markFailedByUuid(db, notOk, s.batchId);
  out.pushed.logs += ok.length;
  if (notOk.length > 0) out.warnings.push(`${notOk.length} log(s) were not accepted and will be retried later`);
}

// What is still waiting to go up, counted from the database after the cycle: field
// logs that can be sent now, and SHIP_ONLY rows after each table's checkpoint.
async function pushBacklog(deps: EngineDeps, s: { id: string; vesselUuid: string }): Promise<number> {
  const { db } = deps;
  let n = await countUnsyncedFieldLogs(db, { instanceId: s.id, vesselId: s.vesselUuid });
  for (const cfg of await tablesByCategory(db, "SHIP_ONLY")) {
    const cp = await getCheckpoint(db, s.id, cfg.tableName);
    n += await countRowsAfter(db, cfg, { vesselUuid: s.vesselUuid, watermark: cp.watermark });
  }
  return n;
}

// ------------------------------------------------------------------- pull

interface PullOutcome { watermarks: Record<string, string>; applied: string[]; failed: string[] }

// Rows this ship could not apply earlier: ask the office for exactly those rows,
// apply them, and forget each one that now applies. One that fails again stays on
// the list (attempts + 1). A row the office no longer returns stays too, and shows
// in the status.
async function retryFailedRows(
  deps: EngineDeps, client: ShoreClient,
  s: { id: string; batchId: string; chunk: number; shoreId: string; vesselUuid: string }, out: CycleResult,
): Promise<void> {
  const { db } = deps;
  const failed = await listFailedRows(db, s.chunk);
  if (failed.length === 0) return;
  const resp = await client.post("/api/sync/pull", {
    batchId: s.batchId, rowsOnly: true, wantRows: failed.map((f) => ({ table: f.tableName, rowUuid: f.rowUuid })),
  });
  const ctx: ApplyContext = { receiverInstanceId: s.id, senderInstanceId: s.shoreId, batchId: s.batchId, vesselScope: s.vesselUuid };
  await db.transaction(async (tx) => {
    await enableTriggerBypass(tx);
    for (const [table, list] of await inApplyOrder(tx, Object.entries<any[]>(resp.rows ?? {}))) {
      const cfg = await getTableSyncConfig(tx, table);
      if (!cfg || cfg.category === "SHIP_ONLY") continue;
      const r = await applyWholeRows(tx, table, list, ctx, { insertOnly: cfg.category === "BOTH_EDITABLE" });
      out.pulled.rows += r.counts.applied;
      const stillFailing = new Set(r.errors.map((e) => e.rowUuid));
      for (const row of list) {
        const uuid = String(row?.[cfg.identityColumn] ?? "");
        if (!uuid) continue;
        if (stillFailing.has(uuid)) {
          await recordFailedRow(tx, { table, rowUuid: uuid, error: r.errors.find((e) => e.rowUuid === uuid)?.error });
        } else {
          await clearFailedRow(tx, table, uuid);
        }
      }
    }
  });
}

async function pullPhase(
  deps: EngineDeps, client: ShoreClient,
  s: { id: string; vesselUuid: string; batchId: string; chunk: number; shoreId: string }, out: CycleResult,
): Promise<PullOutcome> {
  const { db } = deps;
  await retryFailedRows(deps, client, s, out);
  const resp = await client.post("/api/sync/pull", { batchId: s.batchId, limit: s.chunk });
  const ctx: ApplyContext = { receiverInstanceId: s.id, senderInstanceId: s.shoreId, batchId: s.batchId, vesselScope: s.vesselUuid };

  const tableOk: Record<string, boolean> = {};
  const applied = await db.transaction(async (tx) => {
    await enableTriggerBypass(tx); // keep the office's updated_at
    for (const [table, list] of await inApplyOrder(tx, Object.entries<any[]>(resp.rows ?? {}))) {
      const cfg = await getTableSyncConfig(tx, table);
      // The office may send ONE_WAY rows, and whole rows of shared tables. It must
      // never overwrite what only this ship writes.
      if (!cfg || cfg.category === "SHIP_ONLY") {
        tableOk[table] = false;
        out.errors.push(`pull ${table}: not a table the office may send`);
        continue;
      }
      const r = await applyWholeRows(tx, table, list, ctx, { insertOnly: cfg.category === "BOTH_EDITABLE" });
      out.pulled.rows += r.counts.applied;
      out.skipped += r.counts.skipped;
      if (r.errors.length === 0 && r.counts.failed === 0) {
        tableOk[table] = true;
      } else if (cfg.category === "ONE_WAY_SHORE_TO_SHIP" && r.errors.every((e) => e.rowUuid)) {
        // Every failure is a row we can name: record each, so the checkpoint can move
        // past them and they are retried by uuid. (A failure with no uuid cannot be.)
        for (const e of r.errors) await recordFailedRow(tx, { table, rowUuid: e.rowUuid, error: e.error });
        tableOk[table] = true;
        out.warnings.push(`pull ${table}: ${r.errors.length} row(s) cannot be applied yet and will be retried (${r.errors[0].error})`);
      } else {
        tableOk[table] = false;
        out.errors.push(`pull ${table}: ${r.counts.failed} row(s) failed (${r.errors[0]?.error ?? "unknown"})`);
      }
    }
    return applyFieldLogs(tx, resp.fieldLogs ?? [], ctx);
  });
  out.pulled.logs += applied.acceptedLogUuids.length;

  // The office has logs for rows this ship lacks: ask for those rows whole. Their
  // logs were not acknowledged, so the office sends them again next cycle.
  if (applied.missingRows.length > 0) {
    const r2 = await client.post("/api/sync/pull", { batchId: s.batchId, wantRows: applied.missingRows, rowsOnly: true });
    await db.transaction(async (tx) => {
      await enableTriggerBypass(tx);
      for (const [table, list] of Object.entries<any[]>(r2.rows ?? {})) {
        const cfg = await getTableSyncConfig(tx, table);
        if (cfg?.category !== "BOTH_EDITABLE") continue;
        const r = await applyWholeRows(tx, table, list, ctx, { insertOnly: true });
        out.pulled.rows += r.counts.applied;
        if (r.counts.failed > 0) out.errors.push(`pull ${table}: ${r.counts.failed} requested row(s) failed`);
      }
    });
  }
  // What the office still has for this ship (it counts it exactly), plus office logs
  // delivered now but not yet applied because their row had to be fetched first.
  // Logs that failed to apply wait on the retry ladder and are not counted.
  const officeLeft = resp.remaining
    ? Number(resp.remaining.rows ?? 0) + Number(resp.remaining.logs ?? 0)
    : resp.hasMore ? 1 : 0; // an older office that only says "more"
  const unapplied = Math.max(0, (resp.fieldLogs?.length ?? 0) - applied.acceptedLogUuids.length - applied.failed.length);
  out.remaining.pull = officeLeft + unapplied;
  out.morePull = out.remaining.pull > 0;
  const stuck = await countFailedRows(db);
  if (stuck > 0) out.warnings.push(`${stuck} row(s) from the office cannot be applied yet (see sync status); retried every cycle`);
  if (applied.failed.length > 0) out.warnings.push(`${applied.failed.length} office log(s) failed to apply and will be retried`);

  const watermarks: Record<string, string> = {};
  for (const [table, wm] of Object.entries<string>(resp.watermarks ?? {})) if (tableOk[table] !== false) watermarks[table] = wm;
  return { watermarks, applied: applied.acceptedLogUuids, failed: applied.failed.map((f) => f.logUuid) };
}

// ------------------------------------------------------------------ cycle

// One line in the sync log for a finished cycle (not for "busy", which did nothing).
export function cycleLine(r: CycleResult): string {
  const first = r.errors[0] ? `: ${r.errors[0].slice(0, 200)}` : "";
  return `SYNC CYCLE ${r.status}: pushed ${r.pushed.rows} rows + ${r.pushed.logs} logs, pulled ${r.pulled.rows} rows + ${r.pulled.logs} logs, `
    + `${r.errors.length} error(s) in ${r.durationMs} ms${r.batchId ? `, batch ${r.batchId}` : ""}${first}`;
}

export async function runCycle(deps: EngineDeps): Promise<CycleResult> {
  const t0 = Date.now();
  const { db } = deps;
  const finish = (r: CycleResult): CycleResult => {
    r.durationMs = Date.now() - t0;
    // "Busy" means another cycle is running: it must not replace the result of the last real one.
    if (r.status !== "busy") {
      lastResults.set(currentTenantKey(), { ...r, finishedAt: new Date().toISOString() });
      syncDiag(cycleLine(r));
    }
    return r;
  };

  const id = await getEffectiveInstanceId(db);
  if (!isShipInstance(id)) return finish(blank("not_a_ship", ["This instance is the office, not a ship."]));

  const settings = await getSyncSettings(db);
  const missing = [
    !settings.shoreUrl && "shore_url", !settings.apiKey && "sync_api_key", !settings.vesselUuid && "vessel_uuid",
  ].filter(Boolean) as string[];
  if (missing.length > 0) return finish(blank("not_configured", [`Sync is not configured: set ${missing.join(", ")}.`]));

  // TZ-2: a clock that is not UTC, or that disagrees with the app's, makes stored
  // times wrong. Do not sync until it is fixed. (Capture keeps running.)
  let clock: ClockReport;
  try {
    clock = await (deps.clock ?? ((d: Db) => checkClock(d)))(db);
  } catch (e) {
    return finish(blank("clock_not_ok", [`Clock check failed: ${msg(e)}`]));
  }
  if (!clock.ok) return finish(blank("clock_not_ok", clock.problems));

  if (running.has(runKey(settings.vesselUuid))) return finish(blank("busy", ["A sync is already running for this vessel."]));
  running.add(runKey(settings.vesselUuid));
  inFlight.set(runKey(settings.vesselUuid), { vesselUuid: settings.vesselUuid, batchId: null, startedAt: t0 });

  const out = blank("ok");
  const client = (deps.makeClient ?? ((c) => createShoreClient(c)))({
    baseUrl: settings.shoreUrl, instanceId: id, apiKey: settings.apiKey, timeoutMs: clampTimeout(settings.requestTimeoutMs),
  });
  let batchId: string | null = null;
  try {
    const init = await client.post("/api/sync/initiate", {});
    batchId = String(init.batchId);
    const flight = inFlight.get(runKey(settings.vesselUuid));
    if (flight) flight.batchId = batchId;
    out.batchId = batchId;
    const base = { id, vesselUuid: settings.vesselUuid, batchId, chunk: settings.chunkSize };

    await pushPhase(deps, client, base, out);
    const pulled = await pullPhase(deps, client, { ...base, shoreId: String(init.shoreInstanceId) }, out);

    await client.post("/api/sync/complete", {
      batchId,
      tableWatermarks: pulled.watermarks,
      appliedLogUuids: pulled.applied,
      failedLogUuids: pulled.failed,
      pushed: out.pushed.rows + out.pushed.logs,
      pulled: out.pulled.rows + out.pulled.logs,
      skipped: out.skipped,
      error: out.errors.length > 0 ? out.errors.join("; ").slice(0, 500) : null,
    });

    // Exactly what is still waiting to go up.
    out.remaining.push = await pushBacklog(deps, { id, vesselUuid: settings.vesselUuid });
    out.morePush = out.remaining.push > 0;
    out.status = out.errors.length > 0 ? "partial" : "ok";
  } catch (e) {
    out.status = "failed";
    out.errors.push(msg(e));
    if (batchId) {
      // Tell the office it failed, so the batch is closed as failed. Best effort.
      try { await client.post("/api/sync/complete", { batchId, error: msg(e).slice(0, 500) }); } catch { /* the original error stands */ }
    }
  } finally {
    running.delete(runKey(settings.vesselUuid));
    inFlight.delete(runKey(settings.vesselUuid));
  }

  // The ship's own record of this cycle (the office keeps its own). It is written
  // even when the office could not be reached, so the crew can see "tried, link
  // down". A failure to write it never fails the cycle.
  try {
    await saveLocalBatch(db, {
      batchId: batchId ?? randomUUID(),
      instanceId: id,
      vesselId: settings.vesselUuid,
      status: out.status === "ok" ? "completed" : out.status === "partial" ? "partial" : "failed",
      pushed: out.pushed.rows + out.pushed.logs,
      pulled: out.pulled.rows + out.pulled.logs,
      skipped: out.skipped,
      error: out.errors.length > 0 ? out.errors.join("; ") : null,
      startedAt: new Date(t0),
    });
  } catch (e) {
    console.error("[Sync] could not record this cycle in sync_batches:", msg(e));
  }
  return finish(out);
}

// ------------------------------------------------------------- Sync Now

export type StopReason =
  | "done"         // nothing left on either side
  | "no_progress"  // the backlog did not shrink: stopped rather than spin
  | "cap"          // hit the cycle cap with work still waiting
  | "time"         // spent the time budget with work still waiting
  | "failed"       // a cycle failed
  | "blocked";     // could not start (not configured, clock, busy, not a ship)

export interface DrainResult {
  cycles: number;
  status: CycleStatus;
  stoppedBy: StopReason;
  pushed: { rows: number; logs: number };
  pulled: { rows: number; logs: number };
  // Still waiting after the last cycle: items to send, items to receive.
  remaining: { push: number; pull: number };
  // True when it stopped (cap or time) with work still waiting: run it again.
  capped: boolean;
  durationMs: number;
  errors: string[];
  warnings: string[];
}

// The time a single Sync Now may spend starting new cycles (one request must not
// run for ever). A cycle that has started is allowed to finish.
export const DEFAULT_DRAIN_MAX_MS = 90_000;

const drainBudgetMs = (): number => {
  const fromEnv = Number(process.env.SYNC_DRAIN_MAX_MS);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_DRAIN_MAX_MS;
};

export async function syncNow(
  deps: EngineDeps,
  opts: number | { maxCycles?: number; maxMs?: number } = {},
): Promise<DrainResult> {
  const o = typeof opts === "number" ? { maxCycles: opts } : opts;
  const cap = Math.min(Math.max(Math.trunc(o.maxCycles ?? MAX_DRAIN_CYCLES) || MAX_DRAIN_CYCLES, 1), MAX_DRAIN_CYCLES);
  const budget = o.maxMs ?? drainBudgetMs();
  const t0 = Date.now();

  const total: DrainResult = {
    cycles: 0, status: "ok", stoppedBy: "done", pushed: { rows: 0, logs: 0 }, pulled: { rows: 0, logs: 0 },
    remaining: { push: 0, pull: 0 }, capped: false, durationMs: 0, errors: [], warnings: [],
  };
  const finish = (by: StopReason): DrainResult => {
    total.stoppedBy = by;
    total.capped = by === "cap" || by === "time";
    total.durationMs = Date.now() - t0;
    return total;
  };

  let previous = Number.POSITIVE_INFINITY;
  for (let i = 0; i < cap; i++) {
    if (i > 0 && Date.now() - t0 >= budget) return finish("time");

    const r = await runCycle(deps);
    if (r.status === "busy" || r.status === "not_a_ship" || r.status === "not_configured" || r.status === "clock_not_ok") {
      total.status = r.status;
      total.errors.push(...r.errors);
      return finish("blocked");
    }
    total.cycles++;
    total.status = r.status;
    total.pushed.rows += r.pushed.rows; total.pushed.logs += r.pushed.logs;
    total.pulled.rows += r.pulled.rows; total.pulled.logs += r.pulled.logs;
    total.remaining = r.remaining;
    total.errors.push(...r.errors);
    total.warnings.push(...r.warnings);
    if (r.status === "failed") return finish("failed");

    const left = r.remaining.push + r.remaining.pull;
    if (left === 0) return finish("done");
    // The backlog did not shrink (an item that cannot move). Stop rather than spin.
    if (left >= previous) return finish("no_progress");
    previous = left;
  }
  return finish("cap");
}
