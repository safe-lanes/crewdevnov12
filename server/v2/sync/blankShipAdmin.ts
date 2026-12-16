// First sign-in on a blank ship, without a bootstrap user (SYN-prov).
//
// Permission checks find the caller in master_users by the id in the parent app's token.
// A new ship has no users until its first provisioning file is imported, so nobody could
// open Sync. The parent (SAIL) app already puts the caller's role in the signed token, so
// while the ship is still blank we accept an admin role from the token and treat the caller
// as the seeded "Vessel Admin" role (which has Sync view and edit).
//
// All of these must hold, otherwise the caller is not resolved here and the normal
// "user not found" answer stands:
//   - this server is a ship (SYNC instance id SHIP-...), not an office;
//   - the ship is blank: no API key and no real users (isShipBlank rules);
//   - the token's role is one of BLANK_SHIP_ADMIN_ROLES;
//   - the Vessel Admin role exists exactly once in Access Control.
// Any error answers "not resolved" (fail closed). Once the starter file is imported the
// ship has users and this path never fires again.

import { and, eq, sql } from "drizzle-orm";
import { admRoleMasterAc } from "../../../shared/v2/admin/schema";
import { getEffectiveInstanceId, isShipInstance } from "./syncRole";
import { getSyncSettings } from "./syncRepository";
import { countRealUsers } from "./shipBootstrap";

// Token roles allowed to sign in to a blank ship. Compared case-insensitively.
export const BLANK_SHIP_ADMIN_ROLES = ["Sail Admin", "Vessel Admin"] as const;
// The Access Control role these callers are given on the blank ship.
export const BLANK_SHIP_ROLE_NAME = "Vessel Admin";

const norm = (v: unknown): string => String(v ?? "").trim().toLocaleLowerCase();

export function isBlankShipAdminRole(role: unknown): boolean {
  const n = norm(role);
  return n !== "" && BLANK_SHIP_ADMIN_ROLES.some((r) => norm(r) === n);
}

export type BlankShipAdmin = {
  roleId: string;
  roleName: string;
  roleType: string;
};

/**
 * Returns the Access Control role to use for this token, or null when the caller is not
 * covered by the blank-ship rule. Never throws.
 */
export async function resolveBlankShipAdmin(
  tokenRole: unknown,
  db: any,
): Promise<BlankShipAdmin | null> {
  // Cheapest check first: a token without an admin role never touches the database here.
  if (!isBlankShipAdminRole(tokenRole)) return null;
  try {
    let instanceId: string;
    try {
      instanceId = await getEffectiveInstanceId(db);
    } catch {
      return null; // no instance id configured: not a ship we can vouch for
    }
    if (!isShipInstance(instanceId)) return null;

    if ((await getSyncSettings(db)).apiKey) return null;
    if ((await countRealUsers(db)) > 0) return null;

    const roles = await db
      .select({
        roleId: admRoleMasterAc.ruid,
        roleName: admRoleMasterAc.assignedRole,
        roleType: admRoleMasterAc.roletype,
      })
      .from(admRoleMasterAc)
      .where(
        and(
          eq(admRoleMasterAc.isDeleted, false),
          eq(admRoleMasterAc.isActive, true),
          sql`lower(btrim(${admRoleMasterAc.assignedRole})) = ${norm(BLANK_SHIP_ROLE_NAME)}`,
        ),
      );
    if (roles.length !== 1) return null;
    return roles[0];
  } catch (error: unknown) {
    console.error("[BlankShipAdmin] not resolved", { error });
    return null;
  }
}
