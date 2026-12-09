// A scheduled health check that writes its result to the sync log (Technical's SyncHealthScheduler).
//
// Technical runs its health check every 6 hours and only writes a line to the log: nobody is mailed or
// paged, and the dashboard shows the report when someone opens it. This does the same. The report itself is
// unchanged (runHealthCheck in syncHealth.ts): it is still computed when the Sync page asks for it. What this
// adds is a line in the log every few hours, so a machine that nobody opens still leaves a trail:
//
//   HEALTH warning (ship): staleSync warning: The last finished sync was 52 hours ago.
//
// On an office it visits every company, one after another, each with a time limit.

import { forEachSyncDatabase } from "./tenantRunner";
import { runHealthCheck, type HealthReport } from "./syncHealth";
import { getEffectiveInstanceId } from "./syncRole";
import { syncDiag } from "./syncDiag";

const HOUR_MS = 3_600_000;
const DEFAULT_COMPANY_TIMEOUT_MS = 5 * 60_000; // the limit Technical uses for its health job

export function healthLine(report: HealthReport): string {
  const notOk = Object.entries(report.checks).filter(([, c]) => c.status !== "ok");
  if (notOk.length === 0) return `HEALTH ${report.status} (${report.role}): all checks ok`;
  return `HEALTH ${report.status} (${report.role}): ${notOk.map(([name, c]) => `${name} ${c.status}: ${c.message}`).join(" | ")}`;
}

// One database: run the report and write its line.
export async function logHealth(db: any): Promise<HealthReport> {
  const report = await runHealthCheck(db, await getEffectiveInstanceId(db));
  syncDiag(healthLine(report));
  return report;
}

function companyTimeoutMs(): number {
  const raw = process.env.SYNC_HEALTH_COMPANY_TIMEOUT_MS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_COMPANY_TIMEOUT_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_COMPANY_TIMEOUT_MS;
}

// Hours between log lines from SYNC_HEALTH_LOG_INTERVAL_HOURS (default 6). 0 switches them off.
export function healthLogIntervalMs(): number {
  const raw = process.env.SYNC_HEALTH_LOG_INTERVAL_HOURS;
  if (raw === undefined || raw.trim() === "") return 6 * HOUR_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n * HOUR_MS : 6 * HOUR_MS;
}

export class SyncHealthScheduler {
  private first: NodeJS.Timeout | null = null;
  private every: NodeJS.Timeout | null = null;
  private running = false;
  lastReports: HealthReport[] = [];
  lastError: string | null = null;

  private readonly busy = new Map<string, Promise<unknown>>();

  // `getDb` and `timeoutMs` are test seams. By default every company database is checked.
  constructor(private readonly getDb?: () => any, private readonly timeoutMs?: number) {}

  // One pass. Never throws: a failed check is logged and tried again at the next interval.
  async runOnce(): Promise<HealthReport[]> {
    if (this.running) return [];
    this.running = true;
    try {
      const reports: HealthReport[] = [];
      if (this.getDb) reports.push(await logHealth(this.getDb()));
      else await forEachSyncDatabase<any>(async (db) => { reports.push(await logHealth(db)); }, { timeoutMs: this.timeoutMs ?? companyTimeoutMs(), busy: this.busy });
      this.lastReports = reports;
      this.lastError = null;
      return reports;
    } catch (err: any) {
      this.lastError = err?.message ?? String(err);
      console.error(`[SyncHealth] Health check failed: ${this.lastError}`);
      return [];
    } finally {
      this.running = false;
    }
  }

  // First line 60 seconds after start (SYNC_HEALTH_FIRST_RUN_MS), then every 6 hours.
  start(): void {
    const every = healthLogIntervalMs();
    if (every <= 0 || this.first || this.every) return;
    const delay = Number(process.env.SYNC_HEALTH_FIRST_RUN_MS);
    this.first = setTimeout(() => {
      this.first = null;
      void this.runOnce();
      this.every = setInterval(() => void this.runOnce(), every);
      this.every.unref?.();
    }, Number.isFinite(delay) && delay >= 0 ? delay : 60_000);
    this.first.unref?.();
  }

  stop(): void {
    if (this.first) clearTimeout(this.first);
    if (this.every) clearInterval(this.every);
    this.first = null;
    this.every = null;
  }
}

export const syncHealthScheduler = new SyncHealthScheduler();
