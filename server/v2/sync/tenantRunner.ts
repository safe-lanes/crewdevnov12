// Runs a job against every company database the sync module serves (G5).
//
// Single-company install: once, on the one database. Multi-company office: once
// per active company, inside that company's tenant context, so getBaseDb() and
// every cache keyed by tenant (tenantKey.ts) resolve to the right company. One
// company failing is logged and does not stop the others.
//
// Time limit (opt in, used by the daily prune; Technical's maintenance orchestrator
// does the same): with `timeoutMs` the loop stops WAITING for a company that has not
// finished in time, counts it as failed and goes on with the next one. A running
// query cannot be cancelled, so that run keeps going in the background; with a `busy`
// map (owned by the caller and kept between passes) the same company is not started
// again until that run has really ended. Without these two options the runner waits
// as long as it takes, which the start-up tasks rely on.

import { getBaseDb } from "../db";
import { tenantConnectionManager } from "../../utils/tenantConnectionManager";

export interface TenantSource {
  isMultiTenantEnabled: boolean;
  getActiveTenants(): Promise<string[]>;
  runInTenantContext<T>(tuid: string, callback: () => T | Promise<T>): Promise<T>;
}

export interface RunnerDeps {
  manager?: TenantSource;
  getDb?: () => unknown;
  log?: (m: string) => void;
  /** Stop waiting for one company after this many milliseconds (0 or unset: wait as long as it takes). */
  timeoutMs?: number;
  /** Runs still in progress, by company. The caller keeps it between passes; a company listed here is skipped. */
  busy?: Map<string, Promise<unknown>>;
}

const SINGLE_KEY = "__single__";

const describeLimit = (ms: number): string => (ms >= 1000 ? `${Math.round(ms / 1000)} s` : `${ms} ms`);

export async function forEachSyncDatabase<Db = any>(
  job: (db: Db, tenantId: string | null) => Promise<void>,
  deps: RunnerDeps = {},
): Promise<{ ran: number; failed: number }> {
  const manager = deps.manager ?? tenantConnectionManager;
  const getDb = deps.getDb ?? getBaseDb;
  const log = deps.log ?? ((m: string) => console.error(`[Sync] ${m}`));
  const timeoutMs = deps.timeoutMs && deps.timeoutMs > 0 ? deps.timeoutMs : 0;
  const busy = deps.busy;

  // One company (or the one database). "done": it finished; "skipped": its previous run is still going;
  // "timeout": we stopped waiting for it. An error of the job itself is thrown to the caller.
  async function runOne(key: string, label: string, start: () => Promise<unknown>): Promise<"done" | "skipped" | "timeout"> {
    if (busy?.has(key)) {
      log(`${label}: the previous run has not ended yet, skipped this time.`);
      return "skipped";
    }
    const real = Promise.resolve().then(start);
    let abandoned = false;
    // Never rejects: it keeps the run's error from being lost when nobody is waiting for it any more.
    const ended = real.then(
      () => undefined,
      (err: any) => { if (abandoned) log(`${label}: ended with an error after the time limit: ${err?.message ?? err}`); },
    );
    if (busy) busy.set(key, ended.finally(() => { busy.delete(key); }));

    if (!timeoutMs) {
      await real;
      return "done";
    }
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => { abandoned = true; resolve("timeout"); }, timeoutMs);
      timer.unref?.();
    });
    try {
      const outcome = await Promise.race([real.then(() => "done" as const), limit]);
      if (outcome === "timeout") {
        log(`${label}: still running after ${describeLimit(timeoutMs)}; not waiting any longer (it keeps running and is not started again until it ends).`);
      }
      return outcome;
    } finally {
      clearTimeout(timer);
    }
  }

  if (!manager.isMultiTenantEnabled) {
    const outcome = await runOne(SINGLE_KEY, "the database", () => job(getDb() as Db, null));
    if (outcome === "timeout") throw new Error(`did not finish within ${describeLimit(timeoutMs)} (it keeps running in the background)`);
    return { ran: outcome === "done" ? 1 : 0, failed: 0 };
  }

  let ran = 0;
  let failed = 0;
  for (const tuid of await manager.getActiveTenants()) {
    const label = `company ${tuid.slice(0, 8)}...`;
    try {
      const outcome = await runOne(tuid, label, () => manager.runInTenantContext(tuid, () => job(getDb() as Db, tuid)));
      if (outcome === "done") ran++;
      else if (outcome === "timeout") failed++;
    } catch (err: any) {
      failed++;
      log(`${label}: ${err?.message ?? err}`);
    }
  }
  return { ran, failed };
}
