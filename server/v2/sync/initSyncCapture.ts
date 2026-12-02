// Start-up wiring for change capture (SYN-01). Called once after migrations.
// Resolves the instance id, loads the table classification and sets the sink.
// If the instance id is not configured the sink stays unset and a loud error is
// logged: logging with a placeholder id would produce rows that never sync.

import { setChangeSink } from "./changeCapture";
import { fieldLogSink } from "./fieldLogSink";
import { getEffectiveInstanceId } from "./syncRole";
import { refreshSyncConfig } from "./syncConfig";
import { checkClock, describeClock } from "./syncClock";

export async function initSyncCapture(
  getDb: () => { execute: (q: any) => Promise<any> },
): Promise<boolean> {
  try {
    const db = getDb(); // throws in multi-tenant mode: no tenant at start-up
    const instanceId = await getEffectiveInstanceId(db);
    const config = await refreshSyncConfig(db);
    setChangeSink(fieldLogSink);
    const logged = [...config.values()].filter((c) => c.category === "BOTH_EDITABLE").length;
    console.log(`[Sync] Change capture on: instance '${instanceId}', ${logged} table(s) logged.`);
    // TZ-2: sync needs the DB and the app both on UTC and in step. Capture is not
    // affected, so a wrong clock never blocks writes: it only stops the engine.
    try {
      const report = await checkClock(db);
      if (report.ok) console.log(`[Sync] ${describeClock(report)}`);
      else console.error(`[Sync] ⚠️ ${describeClock(report)} Sync will not run until this is fixed; change capture is still on.`);
    } catch (clockErr: any) {
      console.error(`[Sync] ⚠️ Could not check the clock: ${clockErr?.message || clockErr}. Sync will not run until it can.`);
    }
    return true;
  } catch (err: any) {
    setChangeSink(null);
    console.error(`[Sync] ⚠️ Change capture is OFF: ${err?.message || err}`);
    return false;
  }
}
