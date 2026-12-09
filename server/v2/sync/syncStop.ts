// What the server does with a sync cycle when it is told to stop (correction guide Step 9). The logic is in
// syncShutdown.ts; this connects it to the engine and the database. Used by server/index.ts and
// server/production.ts before the HTTP server is closed.

import { tenantConnectionManager } from "../../utils/tenantConnectionManager";
import { getBaseDb } from "../db";
import { getEngineState, getInFlightCycles } from "./syncEngine";
import { getEffectiveInstanceId, isShipInstance } from "./syncRole";
import { drainSyncOnShutdown, recordInterruptedCycles, shutdownWaitMs, type DrainResult } from "./syncShutdown";
import { syncDiag } from "./syncDiag";

// On a ship: wait for a running cycle (at most `maxMs`, default SYNC_SHUTDOWN_WAIT_MS), then record it as
// interrupted in the ship's history if it is still running. The office never starts a cycle, so nothing is
// done there. Never throws.
export async function stopRunningSync(
  log: (message: string) => void = console.log, maxMs?: number,
): Promise<DrainResult | null> {
  try {
    if (tenantConnectionManager.isMultiTenantEnabled) return null;
    const db = getBaseDb() as unknown as { execute: (q: any) => Promise<any> };
    const id = await getEffectiveInstanceId(db);
    if (!isShipInstance(id)) return null;
    return await drainSyncOnShutdown({
      isRunning: () => getEngineState().running.length > 0,
      markInterrupted: () => recordInterruptedCycles(db, id, getInFlightCycles()),
      // What the stop did goes to the console and into the sync log, so the day's file tells the story.
      log: (m) => { log(`Sync: ${m}`); syncDiag(`STOP: ${m}`); },
    }, maxMs ?? shutdownWaitMs());
  } catch (err: any) {
    log(`Sync: could not check for a running sync at stop: ${err?.message ?? err}`);
    return null;
  }
}
