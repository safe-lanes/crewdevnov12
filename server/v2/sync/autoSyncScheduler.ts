// The automatic sync timer (SYN-15). Ships only: the office never starts a sync, it
// answers ships (so start() does nothing there).
//
// Rules, in the order they matter:
// - The interval and the on/off switch are read from sync_settings at EVERY tick, so a
//   change made in the settings card applies without a restart. Interval 0, or the
//   switch off, means manual only: the timer just looks again in a minute.
// - A tick runs Sync Now (the same drain a person starts). The engine allows one
//   cycle at a time per vessel, so a manual sync and an automatic one never overlap.
// - After a run the next one is planned from the OUTCOME:
//     ok / partial     one interval from now
//     failed           backoff 15, 30, 60 ... minutes, never longer than the interval,
//                      and back to the interval after a success (a ship whose link was
//                      down at 02:00 must not wait six hours for the next try)
//     clock / setup    5 minutes (so a fix takes effect soon)
//     busy             1 minute
// - The first run after boot waits a short while (default 60 s) plus jitter of up to 10 %
//   of the interval, and never more than 5 minutes (10 % of a 6 hour interval would be
//   36 minutes, too long for a ship that restarted with changes waiting), so a fleet
//   that restarts together does not call the office at the same second.
// - Nothing thrown inside a tick may kill the timer: the loop always plans the next one.
// - stop() cancels the timer and makes a tick that is already running plan nothing.

import { tenantConnectionManager } from "../../utils/tenantConnectionManager";
import { getBaseDb } from "../db";
import { syncNow, type DrainResult } from "./syncEngine";
import { getSyncSettings } from "./syncRepository";
import { getEffectiveInstanceId, isShipInstance } from "./syncRole";
import { SyncRequestError, type Db } from "./syncService";
import { syncDiag } from "./syncDiag";

export const MIN_INTERVAL_MINUTES = 5;
export const MAX_INTERVAL_MINUTES = 10_080; // one week

export const DISABLED_POLL_MS = 60_000;
export const BUSY_RETRY_MS = 60_000;
export const BLOCKED_RETRY_MS = 5 * 60_000;
export const FAILURE_BACKOFF_BASE_MS = 15 * 60_000;
export const DEFAULT_FIRST_RUN_DELAY_MS = 60_000;
export const JITTER_FRACTION = 0.1;
export const JITTER_MAX_MS = 5 * 60_000;

// ---------------------------------------------------------- settings input

export interface SchedulerSettingsInput { autoSyncEnabled?: boolean; intervalMinutes?: number }

// What the settings card may send. Anything else is refused, never ignored: a
// misspelt key must not look like a saved setting.
export function parseSchedulerSettings(body: unknown): SchedulerSettingsInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new SyncRequestError(400, "Body must be an object.");
  const b = body as Record<string, unknown>;
  const unknown = Object.keys(b).filter((k) => k !== "autoSyncEnabled" && k !== "intervalMinutes");
  if (unknown.length > 0) throw new SyncRequestError(400, `Unknown setting: ${unknown.join(", ")}.`);
  const out: SchedulerSettingsInput = {};
  if (b.autoSyncEnabled !== undefined) {
    if (typeof b.autoSyncEnabled !== "boolean") throw new SyncRequestError(400, "autoSyncEnabled must be true or false.");
    out.autoSyncEnabled = b.autoSyncEnabled;
  }
  if (b.intervalMinutes !== undefined) {
    const n = b.intervalMinutes;
    if (typeof n !== "number" || !Number.isInteger(n) || (n !== 0 && (n < MIN_INTERVAL_MINUTES || n > MAX_INTERVAL_MINUTES))) {
      throw new SyncRequestError(400, `intervalMinutes must be 0 (manual only) or a whole number from ${MIN_INTERVAL_MINUTES} to ${MAX_INTERVAL_MINUTES}.`);
    }
    out.intervalMinutes = n;
  }
  if (out.autoSyncEnabled === undefined && out.intervalMinutes === undefined) {
    throw new SyncRequestError(400, "Send autoSyncEnabled, intervalMinutes, or both.");
  }
  return out;
}

// ---------------------------------------------------------------- scheduler

export interface SchedulerState {
  // The timer is on (this is a ship and it was started).
  running: boolean;
  // What the settings said at the last tick.
  enabled: boolean;
  intervalMinutes: number;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: string | null;
  consecutiveFailures: number;
  runningNow: boolean;
}

export interface SchedulerDeps {
  getDb?: () => Db;
  run?: () => Promise<Pick<DrainResult, "status">>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  random?: () => number;
  firstRunDelayMs?: number;
  log?: (message: string) => void;
}

// How long to wait after a run, from what happened.
export function delayAfterRun(status: string, failures: number, intervalMs: number): number {
  switch (status) {
    case "busy": return Math.min(BUSY_RETRY_MS, intervalMs);
    case "clock_not_ok":
    case "not_configured": return Math.min(BLOCKED_RETRY_MS, intervalMs);
    case "failed": return Math.min(intervalMs, FAILURE_BACKOFF_BASE_MS * 2 ** Math.max(0, failures - 1));
    default: return intervalMs; // ok, partial
  }
}

export function createAutoSyncScheduler(deps: SchedulerDeps = {}) {
  const getDb = deps.getDb ?? (() => getBaseDb() as unknown as Db);
  const run = deps.run ?? (() => syncNow({ db: getDb() }));
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));
  const random = deps.random ?? Math.random;
  const log = deps.log ?? ((m: string) => console.log(`[Sync] ${m}`));
  const firstDelay = () => {
    const fromEnv = Number(process.env.SYNC_FIRST_RUN_DELAY_MS);
    return deps.firstRunDelayMs ?? (Number.isFinite(fromEnv) && fromEnv >= 0 && process.env.SYNC_FIRST_RUN_DELAY_MS !== undefined ? fromEnv : DEFAULT_FIRST_RUN_DELAY_MS);
  };

  let timer: unknown = null;
  let on = false;
  let nextRunAt: number | null = null; // when the timer will fire (for display)
  let retryAt: number | null = null;   // set only after a failed, blocked or busy run: when to try again
  let lastRunAt: number | null = null;
  let lastStatus: string | null = null;
  let failures = 0;
  let runningNow = false;
  let enabled = false;
  let intervalMinutes = 0;
  let epoch = 0; // bumped by stop() and reschedule(): a tick from an older epoch plans nothing

  const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());

  function plan(ms: number, myEpoch: number) {
    if (!on || myEpoch !== epoch) return;
    if (timer !== null) clearTimer(timer);
    nextRunAt = now() + ms;
    timer = setTimer(() => void tick(myEpoch), ms);
  }

  async function tick(myEpoch: number) {
    timer = null;
    if (!on || myEpoch !== epoch) return;
    try {
      const s = await getSyncSettings(getDb());
      enabled = s.autoSyncEnabled;
      intervalMinutes = s.intervalMinutes;
      if (!enabled || intervalMinutes <= 0) {
        // Manual only: look again in a minute, but no sync is planned, so there is no "next run".
        plan(DISABLED_POLL_MS, myEpoch);
        nextRunAt = null;
        return;
      }
      const intervalMs = intervalMinutes * 60_000;
      // Due when a retry time has come, or (no retry pending) when one interval, as it
      // is NOW, has passed since the last run. So a changed interval applies at once and
      // a run that just happened is not repeated.
      const dueAt = retryAt ?? (lastRunAt === null ? 0 : lastRunAt + intervalMs);
      if (now() < dueAt) return plan(dueAt - now(), myEpoch);

      runningNow = true;
      let status = "failed";
      try {
        status = (await run()).status;
      } catch (err) {
        log(`Automatic sync threw: ${(err as Error)?.message ?? err}`);
      } finally {
        runningNow = false;
      }
      lastRunAt = now();
      lastStatus = status;
      failures = status === "failed" ? failures + 1 : status === "ok" || status === "partial" ? 0 : failures;
      const wait = delayAfterRun(status, failures, intervalMs);
      syncDiag(`AUTO SYNC ${status}; next run in ${Math.max(1, Math.round(wait / 60_000))} min`);
      retryAt = status === "ok" || status === "partial" ? null : lastRunAt + wait;
      plan(wait, myEpoch);
    } catch (err) {
      // Reading settings failed (database trouble). Look again soon; never stop.
      log(`Automatic sync could not read its settings: ${(err as Error)?.message ?? err}`);
      plan(DISABLED_POLL_MS, myEpoch);
    }
  }

  return {
    // Starts the timer on a ship; does nothing on the office. Returns whether it started.
    async start(): Promise<boolean> {
      if (on) return true;
      // A multi-company installation is an office (a ship holds one company): it answers ships.
      if (!deps.getDb && tenantConnectionManager.isMultiTenantEnabled) {
        log("Automatic sync not started: this is a multi-company office. Ships start every sync.");
        return false;
      }
      try {
        const id = await getEffectiveInstanceId(getDb());
        if (!isShipInstance(id)) {
          log(`Automatic sync not started: '${id}' is the office. Ships start every sync.`);
          return false;
        }
      } catch (err) {
        log(`Automatic sync not started: ${(err as Error)?.message ?? err}`);
        return false;
      }
      on = true;
      epoch++;
      const s = await getSyncSettings(getDb()).catch(() => null);
      const interval = s ? s.intervalMinutes : 0;
      const jitter = Math.floor(random() * Math.min(JITTER_FRACTION * interval * 60_000, JITTER_MAX_MS));
      plan(firstDelay() + jitter, epoch);
      log(`Automatic sync timer started (first check in ${Math.round((firstDelay() + jitter) / 1000)} s; interval and on/off are read at every tick).`);
      return true;
    },

    stop(): void {
      on = false;
      epoch++;
      if (timer !== null) clearTimer(timer);
      timer = null;
      nextRunAt = null;
      retryAt = null;
    },

    // The settings changed: look at them again in a moment. Whether a run is due is
    // worked out from the last run and the NEW interval, so nothing repeats at once.
    reschedule(): void {
      if (!on) return;
      epoch++;
      plan(2_000, epoch);
    },

    state(): SchedulerState {
      return {
        running: on, enabled, intervalMinutes, nextRunAt: iso(nextRunAt), lastRunAt: iso(lastRunAt),
        lastStatus, consecutiveFailures: failures, runningNow,
      };
    },
  };
}

export type AutoSyncScheduler = ReturnType<typeof createAutoSyncScheduler>;

// The one the server uses.
export const autoSyncScheduler: AutoSyncScheduler = createAutoSyncScheduler();
