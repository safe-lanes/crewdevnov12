// Which sync instance this server is (SYN-01). Stamped on every field log.
//
// Precedence, same as Technical's field logger:
//   1. sync_settings.instance_id in the database
//   2. env SYNC_INSTANCE_ID, on a single-company install only. A multi-company office serves
//      every company from one process, so a process-wide variable cannot be any one company's
//      id: each company carries its own OFFICE-<name> in sync_settings, and one that does not
//      is not logged (guide 2.3: do not copy Technical's use of the variable as the office id).
//   3. neither: throw. A log is never stamped with a placeholder, because the
//      engine reads only its own instance id and would never send it.
// Resolved once and cached; the sink runs on every write.

import { sql } from "drizzle-orm";
import { currentTenantKey } from "./tenantKey";
import { tenantConnectionManager } from "../../utils/tenantConnectionManager";

const PLACEHOLDERS = new Set(["UNKNOWN", "SHIP-VESSELNAME", "CHANGEME"]);

// One entry per company database (see tenantKey.ts).
const cached = new Map<string, string>();

type Queryable = { execute: (q: any) => Promise<any> };

// Thrown when no real instance id is configured. A multi-company office lets writes
// through for a company that has none (nothing is logged for it) instead of failing them.
export class SyncInstanceNotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncInstanceNotConfiguredError";
  }
}

async function readDbInstanceId(db: Queryable): Promise<string> {
  try {
    const res = await db.execute(sql`SELECT value FROM sync_settings WHERE key = 'instance_id'`);
    const rows = (res as any)?.rows ?? res;
    return String(rows?.[0]?.value ?? "").trim();
  } catch {
    return ""; // table missing or DB unavailable: fall back to env
  }
}

export async function getEffectiveInstanceId(db: Queryable): Promise<string> {
  const tenantKey = currentTenantKey();
  const hit = cached.get(tenantKey);
  if (hit) return hit;
  const dbId = await readDbInstanceId(db);
  const multi = tenantConnectionManager.isMultiTenantEnabled;
  const envId = multi ? "" : (process.env.SYNC_INSTANCE_ID || "").trim();
  const resolved = dbId || envId;
  if (!resolved || PLACEHOLDERS.has(resolved.toUpperCase())) {
    throw new SyncInstanceNotConfiguredError(
      `Sync instance id is ${resolved ? `a placeholder ('${resolved}')` : "NOT configured"}. ` +
        (multi
          ? "Set sync_settings.instance_id in this company's database to OFFICE-<name> (the SYNC_INSTANCE_ID variable is not used on a multi-company office)."
          : "Set sync_settings.instance_id or the SYNC_INSTANCE_ID env var to a real id (for example SHIP-GASMIA or OFFICE-HQ)."),
    );
  }
  if (dbId && envId && dbId !== envId) {
    console.warn(
      `[Sync] DB sync_settings.instance_id ('${dbId}') and env SYNC_INSTANCE_ID ('${envId}') differ; the DB value is used.`,
    );
  }
  cached.set(tenantKey, resolved);
  return resolved;
}

export function isShipInstance(instanceId: string): boolean {
  return instanceId.toUpperCase().startsWith("SHIP-");
}

// For tests.
export function resetInstanceIdCache(): void {
  cached.clear();
}
