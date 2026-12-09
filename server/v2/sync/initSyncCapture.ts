// Start-up wiring for change capture (SYN-01). Called once after migrations.
// Resolves the instance id, loads the table classification and sets the sink.
// If the instance id is not configured the sink stays unset and a loud error is
// logged: logging with a placeholder id would produce rows that never sync.

import { setChangeSink } from "./changeCapture";
import { fieldLogSink } from "./fieldLogSink";
import { getEffectiveInstanceId } from "./syncRole";
import { refreshSyncConfig } from "./syncConfig";
import { checkClock, describeClock } from "./syncClock";
import { SyncInstanceNotConfiguredError } from "./syncRole";
import { currentTenantKey } from "./tenantKey";
import { tenantConnectionManager } from "../../utils/tenantConnectionManager";

// Multi-company office: the sink is the same for every company (it logs on the executor the
// writing request passes, which is that company's transaction), but a company with no
// instance id must not have its writes fail, so it is skipped with one warning per company.
const warnedCompanies = new Set<string>();
export const tenantTolerantSink: typeof fieldLogSink = async (executor, change) => {
  try {
    await fieldLogSink(executor, change);
  } catch (err) {
    if (!(err instanceof SyncInstanceNotConfiguredError)) throw err;
    const key = currentTenantKey();
    if (!warnedCompanies.has(key)) {
      warnedCompanies.add(key);
      console.error(`[Sync] ⚠️ Change capture skipped for company '${key.slice(0, 8)}...': ${err.message}`);
    }
  }
};

export async function initSyncCapture(
  getDb: () => { execute: (q: any) => Promise<any> },
): Promise<boolean> {
  if (tenantConnectionManager.isMultiTenantEnabled) {
    // No tenant at start-up, so nothing to resolve here: the instance id and the table config are
    // read per company on the first write (caches are keyed by company, see tenantKey.ts).
    setChangeSink(tenantTolerantSink);
    console.log("[Sync] Change capture on (multi-company): instance id and table config are resolved per company.");
    return true;
  }
  try {
    const db = getDb();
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
