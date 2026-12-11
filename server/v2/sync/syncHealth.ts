// Health of sync on this instance, and a few table counts (Phase A of the dashboard).
//
// Read-only. Every check answers ok / warning / critical with a plain message, and the
// overall status is the worst of them. Thresholds can be changed by env var without a
// code change. A ship and the office get the checks that make sense for each:
//
//   both     clock          sync refuses to run when the clock settings are wrong (critical)
//            logBacklog     field logs waiting to be sent (100 000 warning, 200 000 critical)
//            failedRows     rows that cannot be applied (any: warning; stuck 7 days: critical)
//   ship     connection     the ship knows the office address, a key and its vessel
//            staleSync      no finished sync for 48 hours (warning)
//   office   quietShips     an active ship has not called for 48 hours (warning)

import { sql } from "drizzle-orm";
import { checkClock, type ClockReport } from "./syncClock";
import { getSyncSettings, listShips, type Queryable } from "./syncRepository";
import { isShipInstance } from "./syncRole";

export type HealthLevel = "ok" | "warning" | "critical";
export type HealthStatus = "healthy" | "warning" | "critical";

export interface HealthCheck {
  status: HealthLevel;
  message: string;
  value: number | null;
  threshold: string | null;
}

export interface HealthReport {
  status: HealthStatus;
  role: "ship" | "shore";
  checks: Record<string, HealthCheck>;
  checkedAt: string;
}

const rowsOf = (res: any): any[] => res?.rows ?? res ?? [];
const HOUR_MS = 3_600_000;

const envNumber = (name: string, fallback: number): number => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const healthThresholds = () => ({
  staleHours: envNumber("SYNC_HEALTH_STALE_HOURS", 48),
  logWarn: envNumber("SYNC_HEALTH_LOG_WARN", 100_000),
  logCritical: envNumber("SYNC_HEALTH_LOG_CRITICAL", 200_000),
  failedStuckDays: envNumber("SYNC_HEALTH_FAILED_STUCK_DAYS", 7),
});

const ok = (message: string, value: number | null = null, threshold: string | null = null): HealthCheck =>
  ({ status: "ok", message, value, threshold });

export function overall(checks: Record<string, HealthCheck>): HealthStatus {
  const levels = Object.values(checks).map((c) => c.status);
  if (levels.includes("critical")) return "critical";
  if (levels.includes("warning")) return "warning";
  return "healthy";
}

export interface HealthDeps {
  now?: () => Date;
  clock?: (db: Queryable) => Promise<ClockReport>;
}

export async function runHealthCheck(db: Queryable, instanceId: string, deps: HealthDeps = {}): Promise<HealthReport> {
  const now = (deps.now ?? (() => new Date()))();
  const t = healthThresholds();
  const ship = isShipInstance(instanceId);
  const checks: Record<string, HealthCheck> = {};

  // Clock: the engine will not run on a wrong clock, so this is critical.
  try {
    const report = await (deps.clock ?? checkClock)(db);
    checks.clock = report.ok
      ? ok("The clock settings are correct (UTC).")
      : { status: "critical", message: `Sync is blocked: ${report.problems[0] ?? "the clock settings are wrong."}`, value: Math.round(report.driftMs), threshold: "UTC, drift under 5 s" };
  } catch (err: any) {
    checks.clock = { status: "warning", message: `The clock could not be checked: ${err?.message ?? err}`, value: null, threshold: null };
  }

  // Backlog of changes waiting to be sent.
  const waiting = Number(rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM sync_field_log WHERE is_synced = false`))[0]?.n ?? 0);
  checks.logBacklog = waiting >= t.logCritical
    ? { status: "critical", message: `${waiting} changes are waiting to be sent.`, value: waiting, threshold: `${t.logCritical}` }
    : waiting >= t.logWarn
      ? { status: "warning", message: `${waiting} changes are waiting to be sent.`, value: waiting, threshold: `${t.logWarn}` }
      : ok(waiting === 0 ? "Nothing is waiting to be sent." : `${waiting} change${waiting === 1 ? " is" : "s are"} waiting to be sent.`, waiting, `${t.logWarn}`);

  // Rows that cannot be applied yet.
  const failed = rowsOf(await db.execute(sql`SELECT count(*)::int AS n, min(first_failed_at) AS oldest FROM sync_failed_rows`))[0];
  const failedCount = Number(failed?.n ?? 0);
  if (failedCount === 0) {
    checks.failedRows = ok("No rows are stuck.", 0);
  } else {
    const ageDays = failed?.oldest ? (now.getTime() - new Date(failed.oldest).getTime()) / (24 * HOUR_MS) : 0;
    checks.failedRows = ageDays >= t.failedStuckDays
      ? { status: "critical", message: `${failedCount} row${failedCount === 1 ? "" : "s"} could not be applied for ${Math.floor(ageDays)} days.`, value: failedCount, threshold: `${t.failedStuckDays} days` }
      : { status: "warning", message: `${failedCount} row${failedCount === 1 ? "" : "s"} cannot be applied yet; they are retried at every sync.`, value: failedCount, threshold: "0" };
  }

  if (ship) {
    const s = await getSyncSettings(db);
    const missing = [!s.shoreUrl && "the office address", !s.apiKey && "the API key", !s.vesselUuid && "the vessel"].filter(Boolean);
    checks.connection = missing.length === 0
      ? ok("Connected to the office.")
      : { status: "warning", message: `Not connected: ${missing.join(", ")} not set. Import the provisioning file.`, value: null, threshold: null };

    const last = rowsOf(await db.execute(sql`
      SELECT max(completed_at) AS at FROM sync_batches WHERE instance_id = ${instanceId} AND status IN ('completed', 'partial')
    `))[0]?.at;
    if (!last) {
      checks.staleSync = ok("This ship has not finished a sync yet.");
    } else {
      const hours = (now.getTime() - new Date(last).getTime()) / HOUR_MS;
      checks.staleSync = hours > t.staleHours
        ? { status: "warning", message: `The last finished sync was ${Math.floor(hours)} hours ago.`, value: Math.floor(hours), threshold: `${t.staleHours} hours` }
        : ok("Synced recently.", Math.floor(hours), `${t.staleHours} hours`);
    }
  } else {
    const ships = (await listShips(db)).filter((s) => s.isActive);
    const quiet = ships.filter((s) => !s.lastSeenAt || now.getTime() - new Date(s.lastSeenAt).getTime() > t.staleHours * HOUR_MS);
    checks.quietShips = quiet.length === 0
      ? ok(ships.length === 0 ? "No ships are registered." : "Every ship has called recently.", 0, `${t.staleHours} hours`)
      : { status: "warning", message: `${quiet.length} ship${quiet.length === 1 ? " has" : "s have"} not called for ${t.staleHours} hours: ${quiet.map((q) => q.instanceId).join(", ")}.`, value: quiet.length, threshold: `${t.staleHours} hours` };
  }

  return { status: overall(checks), role: ship ? "ship" : "shore", checks, checkedAt: now.toISOString() };
}

// --------------------------------------------------------------- table stats

export interface TableStats {
  fieldLog: { total: number; waiting: number };
  batches: { total: number; running: number };
  // open: conflicts nobody has resolved or dismissed yet (migration 0316).
  conflicts: { total: number; open: number };
  failedRows: { total: number };
}

export async function getTableStats(db: Queryable): Promise<TableStats> {
  const one = async (q: any): Promise<any> => rowsOf(await db.execute(q))[0] ?? {};
  const fl = await one(sql`SELECT count(*)::int AS total, count(*) FILTER (WHERE is_synced = false)::int AS waiting FROM sync_field_log`);
  const b = await one(sql`SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'started')::int AS running FROM sync_batches`);
  const c = await one(sql`SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'open')::int AS open_n FROM sync_conflict_log`);
  const f = await one(sql`SELECT count(*)::int AS total FROM sync_failed_rows`);
  return {
    fieldLog: { total: Number(fl.total ?? 0), waiting: Number(fl.waiting ?? 0) },
    batches: { total: Number(b.total ?? 0), running: Number(b.running ?? 0) },
    conflicts: { total: Number(c.total ?? 0), open: Number(c.open_n ?? 0) },
    failedRows: { total: Number(f.total ?? 0) },
  };
}
