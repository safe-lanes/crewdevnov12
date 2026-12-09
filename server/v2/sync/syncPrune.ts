// Pruning of old sync bookkeeping (Phase A of the dashboard).
//
// Without this, sync_field_log, sync_batches and sync_conflict_log only ever grow. The rules
// are written so that nothing still needed can go:
//
//   sync_field_log     only rows already ACCEPTED by the other side (is_synced = true) and older
//                      than the retention. A change that is still waiting is never deleted.
//   sync_batches       finished batches (completed, partial, failed) older than the retention.
//                      A batch still marked 'started' is left alone.
//   sync_conflict_log  recorded conflicts older than the retention, unless still OPEN: a
//                      conflict nobody has resolved or dismissed is kept until someone does.
//   sync_failed_rows   never pruned: each one is a live problem, retried at every sync.
//
// Retention is in days, per table group, kept in sync_settings (keys below). 0 means "keep
// for ever" for that group. Defaults: 90 / 365 / 180. A dry run counts and deletes nothing.
// The scheduler runs once a day on a ship and on the office. On an office it visits the companies one
// after another and gives each a time limit (SYNC_PRUNE_COMPANY_TIMEOUT_MS), so one that hangs does
// not hold up the others.

import { forEachSyncDatabase } from "./tenantRunner";
import { sql } from "drizzle-orm";
import { getSetting, type Queryable } from "./syncRepository";
import { syncDiag } from "./syncDiag";

export interface Retention {
  fieldLogDays: number;
  batchDays: number;
  conflictDays: number;
}

export const RETENTION_DEFAULTS: Retention = { fieldLogDays: 90, batchDays: 365, conflictDays: 180 };
export const RETENTION_KEYS: Record<keyof Retention, string> = {
  fieldLogDays: "retention_field_log_days",
  batchDays: "retention_batch_days",
  conflictDays: "retention_conflict_days",
};
export const MAX_RETENTION_DAYS = 3650;

const rowsOf = (res: any): any[] => res?.rows ?? res ?? [];

// A stored value that is not a whole number from 0 to 3650 falls back to the default.
function parseDays(raw: string | null, fallback: number): number {
  if (raw === null || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= MAX_RETENTION_DAYS ? n : fallback;
}

export async function getRetention(db: Queryable): Promise<Retention> {
  const out = { ...RETENTION_DEFAULTS };
  for (const k of Object.keys(RETENTION_KEYS) as Array<keyof Retention>) {
    out[k] = parseDays(await getSetting(db, RETENTION_KEYS[k]), RETENTION_DEFAULTS[k]);
  }
  return out;
}

export interface PruneResult {
  dryRun: boolean;
  fieldLogs: number;
  batches: number;
  conflicts: number;
  total: number;
  retention: Retention;
  durationMs: number;
  at: string;
}

// Deletes (or counts) in one statement per table. days = 0 skips the table.
async function run(db: Queryable, dryRun: boolean, table: string, days: number, condition: any): Promise<number> {
  if (days <= 0) return 0;
  const cutoff = sql`now() - (${days}::int * interval '1 day')`;
  if (dryRun) {
    return Number(rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM ${sql.raw(table)} WHERE ${condition(cutoff)}`))[0]?.n ?? 0);
  }
  return Number(rowsOf(await db.execute(sql`
    WITH gone AS (DELETE FROM ${sql.raw(table)} WHERE ${condition(cutoff)} RETURNING 1)
    SELECT count(*)::int AS n FROM gone
  `))[0]?.n ?? 0);
}

export async function pruneSyncData(
  db: Queryable, opts: { dryRun?: boolean; retention?: Partial<Retention> } = {},
): Promise<PruneResult> {
  const started = Date.now();
  const dryRun = opts.dryRun === true;
  const retention = { ...(await getRetention(db)), ...(opts.retention ?? {}) };

  const fieldLogs = await run(db, dryRun, "sync_field_log", retention.fieldLogDays,
    (cut: any) => sql`is_synced = true AND changed_at < ${cut}`);
  const batches = await run(db, dryRun, "sync_batches", retention.batchDays,
    (cut: any) => sql`status IN ('completed', 'partial', 'failed') AND started_at < ${cut}`);
  const conflicts = await run(db, dryRun, "sync_conflict_log", retention.conflictDays,
    (cut: any) => sql`created_at < ${cut} AND status <> 'open'`);

  const result: PruneResult = {
    dryRun, fieldLogs, batches, conflicts, total: fieldLogs + batches + conflicts,
    retention, durationMs: Date.now() - started, at: new Date().toISOString(),
  };
  if (!dryRun) syncDiag(`PRUNE: removed ${fieldLogs} field logs, ${batches} batches, ${conflicts} conflicts in ${result.durationMs} ms`);
  return result;
}

// ------------------------------------------------------- batches that never ended

// A batch the office opened for a ship that never got its "complete" (the ship lost power or the link in the
// middle of a cycle) stays 'started' for ever, and the dashboard counts it as running. The daily housekeeping
// closes such a batch as 'failed' once it is older than SYNC_STALE_BATCH_HOURS (default 6; a cycle takes
// minutes). 0 = never.
export const DEFAULT_STALE_BATCH_HOURS = 6;
export const STALE_BATCH_MESSAGE = "Interrupted: no completion arrived (the ship stopped or lost the link during this sync).";

export function staleBatchHours(): number {
  const raw = process.env.SYNC_STALE_BATCH_HOURS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_STALE_BATCH_HOURS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_STALE_BATCH_HOURS;
}

export async function closeStaleBatches(db: Queryable, hours: number = staleBatchHours()): Promise<number> {
  if (hours <= 0) return 0;
  const n = Number(rowsOf(await db.execute(sql`
    WITH gone AS (
      UPDATE sync_batches SET status = 'failed', error_message = ${STALE_BATCH_MESSAGE}, completed_at = now()
       WHERE status = 'started' AND started_at < now() - (${hours}::numeric * interval '1 hour')
      RETURNING 1
    ) SELECT count(*)::int AS n FROM gone
  `))[0]?.n ?? 0);
  if (n > 0) syncDiag(`STALE BATCHES: ${n} batch${n === 1 ? "" : "es"} still 'started' after ${hours} h closed as failed (interrupted)`);
  return n;
}

// ---------------------------------------------------------------- scheduler

const DAY_MS = 24 * 3_600_000;

// One company must not hold up the others: the loop stops waiting for a company's prune after this long
// (default 30 minutes, the limit Technical uses for its pruning; 0 = wait as long as it takes).
const DEFAULT_COMPANY_TIMEOUT_MS = 30 * 60_000;
function companyTimeoutMs(): number {
  const raw = process.env.SYNC_PRUNE_COMPANY_TIMEOUT_MS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_COMPANY_TIMEOUT_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_COMPANY_TIMEOUT_MS;
}

export class SyncPruneScheduler {
  private first: NodeJS.Timeout | null = null;
  private every: NodeJS.Timeout | null = null;
  private running = false;
  lastResult: PruneResult | null = null;
  lastError: string | null = null;

  // Prunes that passed the time limit and are still running, by company. The next pass leaves such a
  // company alone until its run has really ended (a running query cannot be cancelled).
  private readonly busy = new Map<string, Promise<unknown>>();

  // `getDb` and `timeoutMs` are test seams. By default every company database is pruned (one on a
  // single-company install), each with the time limit above.
  constructor(private readonly getDb?: () => Queryable, private readonly timeoutMs?: number) {}

  private async pruneEveryCompany(): Promise<PruneResult | null> {
    const results: PruneResult[] = [];
    await forEachSyncDatabase<Queryable>(async (db) => {
      results.push(await pruneSyncData(db));
      await closeStaleBatches(db);
    }, { timeoutMs: this.timeoutMs ?? companyTimeoutMs(), busy: this.busy });
    if (results.length === 0) return null;
    const sum = (k: "fieldLogs" | "batches" | "conflicts" | "total") => results.reduce((n, r) => n + r[k], 0);
    return { ...results[0], fieldLogs: sum("fieldLogs"), batches: sum("batches"), conflicts: sum("conflicts"), total: sum("total") };
  }

  // One pass. Never throws: a failed prune is logged and tried again tomorrow.
  async runOnce(): Promise<PruneResult | null> {
    if (this.running) return null;
    this.running = true;
    try {
      const r = this.getDb ? await pruneSyncData(this.getDb()) : await this.pruneEveryCompany();
      if (!r) return null;
      this.lastResult = r;
      this.lastError = null;
      if (r.total > 0) console.log(`[Sync] Pruned old sync data: ${r.fieldLogs} field logs, ${r.batches} batches, ${r.conflicts} conflicts.`);
      return r;
    } catch (err: any) {
      this.lastError = err?.message ?? String(err);
      console.error(`[Sync] Pruning failed: ${this.lastError}`);
      return null;
    } finally {
      this.running = false;
    }
  }

  // First run 10 minutes after start (SYNC_PRUNE_FIRST_RUN_MS), then every 24 hours.
  start(): void {
    if (this.first || this.every) return;
    const delay = Number(process.env.SYNC_PRUNE_FIRST_RUN_MS);
    this.first = setTimeout(() => {
      this.first = null;
      void this.runOnce();
      this.every = setInterval(() => void this.runOnce(), DAY_MS);
      this.every.unref?.();
    }, Number.isFinite(delay) && delay >= 0 ? delay : 10 * 60_000);
    this.first.unref?.();
  }

  stop(): void {
    if (this.first) clearTimeout(this.first);
    if (this.every) clearInterval(this.every);
    this.first = null;
    this.every = null;
  }
}

export const syncPruneScheduler = new SyncPruneScheduler();
