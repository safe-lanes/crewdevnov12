// Start-up work for the sync module that needs a database (G5, G23). Never stops the
// server from starting.
//
// - Blank ship: make the first admin (single-company only: a ship holds one company).
// - Office: encrypt any ship key still stored in clear text (G23), per company.
// - Multi-company office: write each company's ships (and keys) into the master table that
//   the sync front door reads (tenantInstances.ts).

import { runBootstrapAtStartup } from "./shipBootstrap";
import { encryptLegacyShipKeys } from "./syncRepository";
import { forEachSyncDatabase, type RunnerDeps } from "./tenantRunner";
import { tenantConnectionManager } from "../../utils/tenantConnectionManager";
import { SyncKeySecretError } from "./syncKeyCrypto";
import { publishAllShips, type RegistryGate } from "./tenantInstances";
import { getEffectiveInstanceId, SyncInstanceNotConfiguredError } from "./syncRole";
import { currentTenantKey } from "./tenantKey";

export async function runSyncStartupTasks(
  log: (m: string) => void = console.log,
  deps: RunnerDeps & { bootstrap?: typeof runBootstrapAtStartup; registry?: RegistryGate; logError?: (m: string) => void } = {},
): Promise<void> {
  const multi = (deps.manager ?? tenantConnectionManager).isMultiTenantEnabled;
  const bootstrap = deps.bootstrap ?? runBootstrapAtStartup;
  const logError = deps.logError ?? console.error;
  if (multi && (process.env.SYNC_INSTANCE_ID ?? "").trim()) {
    logError("[Sync] NOTE: SYNC_INSTANCE_ID is set, but a multi-company office does not use it. Each company's own sync_settings.instance_id (OFFICE-<name>) is its office id; a company without one is not logged.");
  }

  await forEachSyncDatabase<any>(async (db, tenant) => {
    if (!multi) await bootstrap(db, log);
    // Rule for a multi-company office: every company's sync_settings.instance_id is set, to OFFICE-<name>
    // (never SHIP-...). A company without one is not synced: its changes are not logged. Say so by name
    // at start-up, as an error, instead of leaving it for the first write to notice.
    if (multi) {
      try {
        const id = await getEffectiveInstanceId(db);
        if (id.toUpperCase().startsWith("SHIP-")) {
          logError(`[Sync] ERROR: company '${currentTenantKey()}' has the ship id '${id}' as its office instance id. Set sync_settings.instance_id to OFFICE-<name>.`);
        }
      } catch (err: any) {
        if (err instanceof SyncInstanceNotConfiguredError) {
          logError(`[Sync] ERROR: company '${currentTenantKey()}' has NO sync instance id, so its changes are NOT logged and its ships cannot sync. Set sync_settings.instance_id to OFFICE-<name> in that company's database (rule: one OFFICE- id per company). ${err.message}`);
        } else {
          logError(`[Sync] ERROR: could not read the instance id of company '${currentTenantKey()}': ${err?.message ?? err}`);
        }
      }
    }
    if (multi) {
      try {
        const r = await publishAllShips(db, tenant, deps.registry, log);
        if (r.published || r.withoutKey) log(`Sync: ships in the master table: ${r.published} written, ${r.withoutKey} without a kept key (they join at their next download).`);
      } catch (err: any) {
        log(`Sync: ships not written to the master table: ${err?.message ?? err}`);
      }
    }
    try {
      const n = await encryptLegacyShipKeys(db);
      if (n > 0) log(`Sync: encrypted ${n} ship key(s) that were stored in clear text.`);
    } catch (err: any) {
      // A missing secret must not stop the server; key hand-out will say so when it is needed.
      if (err instanceof SyncKeySecretError) log(`Sync: ship keys not encrypted: ${err.message}`);
      else log(`Sync: ship keys not encrypted: ${err?.message ?? err}`);
    }
  }, { ...deps, log: deps.log ?? ((m) => log(`Sync: ${m}`)) }).catch((err) => log(`Sync start-up tasks failed: ${err?.message ?? err}`));
}
