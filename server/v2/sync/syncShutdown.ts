// Stopping the server while a sync cycle is running (correction guide Step 9).
//
// Before: the stop signal cancelled the auto-sync timer, but a cycle that was already running was cut off
// when the process exited. A ship writes its own record of a cycle only when the cycle ends, so an
// interrupted cycle left no trace on the ship at all (and the office kept a batch 'started' for ever; the
// daily housekeeping in syncPrune.ts closes such batches).
//
// Now the stop waits for the running cycle, for at most SYNC_SHUTDOWN_WAIT_MS (default 10 seconds). If it
// has not finished by then, the ship records the cycle in its own history as 'failed' with the message
// "Interrupted ..." (under the batch id the office gave it, when it had one), and the stop goes on.
//
// The office never starts a cycle, so nothing is done there.

import { randomUUID } from "node:crypto";
import { saveLocalBatch } from "./syncRepository";

export const DEFAULT_SHUTDOWN_WAIT_MS = 10_000;

export function shutdownWaitMs(): number {
  const raw = process.env.SYNC_SHUTDOWN_WAIT_MS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_SHUTDOWN_WAIT_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_SHUTDOWN_WAIT_MS;
}

export interface DrainDeps {
  isRunning: () => boolean | Promise<boolean>;
  /** Records the cycles still running as interrupted and returns how many. */
  markInterrupted: () => Promise<number>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (message: string) => void;
}

export interface DrainResult {
  waitedMs: number;
  finished: boolean; // false: it was still running when the wait ended
  interrupted: number;
}

export async function drainSyncOnShutdown(deps: DrainDeps, maxMs: number = shutdownWaitMs(), pollMs = 250): Promise<DrainResult> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m: string) => console.log(`[Sync] ${m}`));
  const started = now();
  const waited = () => now() - started;

  if (!(await deps.isRunning())) return { waitedMs: 0, finished: true, interrupted: 0 };

  if (maxMs > 0) {
    log(`A sync is running; waiting up to ${Math.round(maxMs / 1000)} s for it to finish before stopping.`);
    while (waited() < maxMs) {
      await sleep(Math.min(pollMs, Math.max(1, maxMs - waited())));
      if (!(await deps.isRunning())) {
        log(`The running sync finished after ${waited()} ms.`);
        return { waitedMs: waited(), finished: true, interrupted: 0 };
      }
    }
  }

  let interrupted = 0;
  try {
    interrupted = await deps.markInterrupted();
  } catch (err: any) {
    log(`Could not record the unfinished sync as interrupted: ${err?.message ?? err}`);
  }
  log(`The sync was still running; ${interrupted} cycle${interrupted === 1 ? "" : "s"} recorded as interrupted.`);
  return { waitedMs: waited(), finished: false, interrupted };
}

export const INTERRUPTED_AT_STOP = "Interrupted: the server was stopped while this sync was running.";

export interface InFlightCycle {
  vesselUuid: string;
  /** The id the office gave the cycle; null when the stop came before the office answered. */
  batchId: string | null;
  startedAt: number;
}

// The ship's own record of a cycle that was cut off: one 'failed' row per cycle, so the history says
// "tried, interrupted". How much had moved is not known, so the counts are 0. Returns how many were written.
export async function recordInterruptedCycles(
  db: { execute: (q: any) => Promise<any> }, instanceId: string, cycles: InFlightCycle[],
): Promise<number> {
  let n = 0;
  for (const c of cycles) {
    await saveLocalBatch(db, {
      batchId: c.batchId ?? randomUUID(), instanceId, vesselId: c.vesselUuid, status: "failed",
      pushed: 0, pulled: 0, skipped: 0, error: INTERRUPTED_AT_STOP, startedAt: new Date(c.startedAt),
    });
    n++;
  }
  return n;
}
