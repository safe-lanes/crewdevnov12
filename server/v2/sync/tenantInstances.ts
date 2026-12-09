// Keeps the master table tenant_instances (ship -> company, key) in step with each company's
// own sync_ships (G5). The company database stays the source of the ship; the master row is the
// front door's copy, so the key can be checked before any company database is opened.
//
// Single-company install: every function does nothing.
import { sql } from "drizzle-orm";
import { tenantConnectionManager, TenantInstanceTakenError } from "../../utils/tenantConnectionManager";
import { encryptApiKey } from "./syncKeyCrypto";
import { findShipWithHash, type Queryable } from "./syncRepository";
import { SyncRequestError } from "./syncService";

export interface RegistryGate {
  isMultiTenantEnabled: boolean;
  getCurrentTenantId(): string | null;
  getCurrentDomain(): string | null;
  domainOfTenant(tuid: string): Promise<string | null>;
  resolveInstanceDomain(instanceId: string): Promise<{ domain: string; syncApiKey: string | null } | null>;
  upsertTenantInstance(instanceId: string, vesselId: string | null, domain: string, syncApiKey?: string | null): Promise<void>;
}

// The company of the request being served (set by the tenant middleware for people, by the
// sync front door for ships).
async function currentDomain(gate: RegistryGate): Promise<string> {
  const known = gate.getCurrentDomain();
  if (known) return known;
  const tuid = gate.getCurrentTenantId();
  const domain = tuid ? await gate.domainOfTenant(tuid) : null;
  if (!domain) throw new SyncRequestError(500, "The company of this request is not known, so the ship cannot be registered for it.");
  return domain;
}

const asSyncError = (err: unknown): never => {
  if (err instanceof TenantInstanceTakenError) throw new SyncRequestError(409, err.message);
  throw err;
};

// Before a ship is created: refuse an id that another company already holds, so nothing is
// written in this company for it.
export async function assertInstanceAvailable(instanceId: string, gate: RegistryGate = tenantConnectionManager): Promise<void> {
  if (!gate.isMultiTenantEnabled) return;
  const domain = await currentDomain(gate);
  const existing = await gate.resolveInstanceDomain(instanceId);
  if (existing && existing.domain !== domain) throw new SyncRequestError(409, `Ship id '${instanceId}' is already registered for another company.`);
}

// After a ship (or a new key) is stored in this company: write the master row.
export async function publishShipToMaster(
  ship: { instanceId: string; vesselUuid: string | null; apiKey: string },
  gate: RegistryGate = tenantConnectionManager,
): Promise<void> {
  if (!gate.isMultiTenantEnabled) return;
  const domain = await currentDomain(gate);
  try {
    await gate.upsertTenantInstance(ship.instanceId, ship.vesselUuid, domain, encryptApiKey(ship.apiKey));
  } catch (err) {
    asSyncError(err);
  }
}

// Start-up, per company: ships registered before the master table existed. A ship whose key
// was never kept (registered before migration 0290) has nothing to publish and stays unknown to
// the front door until its next provisioning download makes a key.
export async function publishAllShips(
  db: Queryable,
  tuid: string | null,
  gate: RegistryGate = tenantConnectionManager,
  log: (m: string) => void = console.log,
): Promise<{ published: number; withoutKey: number; refused: number }> {
  const out = { published: 0, withoutKey: 0, refused: 0 };
  if (!gate.isMultiTenantEnabled || !tuid) return out;
  const domain = await gate.domainOfTenant(tuid);
  if (!domain) return out;
  const res: any = await db.execute(sql`SELECT instance_id FROM sync_ships`);
  for (const r of (res?.rows ?? res ?? []) as Array<{ instance_id: string }>) {
    const ship = await findShipWithHash(db, r.instance_id);
    if (!ship || !ship.apiKey) { out.withoutKey++; continue; }
    try {
      await gate.upsertTenantInstance(ship.instanceId, ship.vesselUuid, domain, encryptApiKey(ship.apiKey));
      out.published++;
    } catch (err) {
      if (err instanceof TenantInstanceTakenError) { out.refused++; log(`Sync: ship '${ship.instanceId}' not published: it belongs to another company.`); }
      else throw err;
    }
  }
  return out;
}
