// First admin of a blank ship (SYN-prov).
//
// Permission checks find the caller in master_users by the id in the parent app's
// token. A blank ship has no users, so nobody could open Sync to import the
// provisioning file. Each ship names its first admin in .env:
//
//   SHIP_BOOTSTRAP_ADMIN_ID=<that person's user id in the parent SAIL app>
//
// While the ship is blank (no API key, no other users), startup makes ONE
// master_users row for that id, with the Vessel Admin role (which already has Sync
// view and edit). The person logs in through the parent app, opens Sync and imports
// the file. The import replaces master_users with the office's list, so the row
// goes away unless that id is a real office user.
//
// Ships only. Nothing is created on the office, on a set-up ship, or when the
// variable is missing or not a positive whole number. The row is marked in
// sync_settings so "is this ship still blank" can ignore it.

import { sql } from "drizzle-orm";
import { getEffectiveInstanceId, isShipInstance } from "./syncRole";
import { getSetting, getSyncSettings, setSetting, type Queryable } from "./syncRepository";

export const BOOTSTRAP_ADMIN_KEY = "bootstrap_admin_id";
export const BOOTSTRAP_ADMIN_ROLE = "Vessel Admin";
export const BOOTSTRAP_ADMIN_USER_TYPE = "Ship";

const rowsOf = (r: any): any[] => (Array.isArray(r) ? r : (r?.rows ?? []));

// A positive whole number, as text. Anything else is not an id.
export function parseBootstrapAdminId(raw: unknown): number | null {
  const text = String(raw ?? "").trim();
  if (!/^[1-9]\d{0,9}$/.test(text)) return null;
  const n = Number(text);
  return n <= 2_147_483_647 ? n : null;
}

// Users on the ship other than the bootstrap row.
export async function countRealUsers(db: Queryable): Promise<number> {
  const marked = await getSetting(db, BOOTSTRAP_ADMIN_KEY);
  const rows = rowsOf(await db.execute(sql`
    SELECT count(*)::int AS c FROM master_users WHERE id::text <> ${marked ?? ""}`));
  return Number(rows[0]?.c ?? 0);
}

export type BootstrapOutcome =
  | { created: true; id: number }
  | { created: false; reason: "not_configured" | "invalid_id" | "not_a_ship" | "already_set_up" | "already_present" };

export async function ensureBootstrapAdmin(db: Queryable, env: Record<string, string | undefined> = process.env): Promise<BootstrapOutcome> {
  const raw = env.SHIP_BOOTSTRAP_ADMIN_ID;
  if (raw === undefined || raw.trim() === "") return { created: false, reason: "not_configured" };
  const id = parseBootstrapAdminId(raw);
  if (id === null) return { created: false, reason: "invalid_id" };

  let instanceId: string;
  try {
    instanceId = await getEffectiveInstanceId(db as any);
  } catch {
    return { created: false, reason: "not_a_ship" };
  }
  if (!isShipInstance(instanceId)) return { created: false, reason: "not_a_ship" };

  // A ship that has been provisioned, or that already has its own users, is left alone.
  if ((await getSyncSettings(db)).apiKey) return { created: false, reason: "already_set_up" };
  if ((await countRealUsers(db)) > 0) return { created: false, reason: "already_set_up" };

  const present = rowsOf(await db.execute(sql`SELECT 1 FROM master_users WHERE id = ${id} LIMIT 1`));
  if (present.length > 0) return { created: false, reason: "already_present" };

  await db.execute(sql`
    INSERT INTO master_users (id, fullname, firstname, display_name, user_type, role, designation)
    VALUES (${id}, 'Ship setup admin', 'Ship', 'Ship setup admin', ${BOOTSTRAP_ADMIN_USER_TYPE}, ${BOOTSTRAP_ADMIN_ROLE}, 'Ship setup')`);
  await setSetting(db, BOOTSTRAP_ADMIN_KEY, String(id));
  return { created: true, id };
}

// Startup hook: never stops the server from starting.
export async function runBootstrapAtStartup(db: Queryable, log: (m: string) => void = console.log): Promise<void> {
  try {
    const out = await ensureBootstrapAdmin(db);
    if (out.created) log(`Ship setup: created first admin (parent app user id ${out.id}). Sign in, open Sync and import the provisioning file.`);
    else if (out.reason === "invalid_id") log("Ship setup: SHIP_BOOTSTRAP_ADMIN_ID must be a positive whole number. No first admin was created.");
  } catch (err: any) {
    log(`Ship setup: first admin not created: ${err?.message ?? err}`);
  }
}
