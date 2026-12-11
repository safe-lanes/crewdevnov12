import type { Request } from "express";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { admMenuMasterAc, admRoleAccessAc } from "../../../../shared/v2/admin/schema";
import { resolveRequestRole } from "../../auth/roleResolutionService";
import { resolveTrustedVesselScope } from "../../company-forms/trustedPrincipalService";

export const CREW_LIST_ARCHIVED_ROUTE = "/vessel/crew-list/archived";
export const CREW_LIST_HANDOVER_ROUTE = "/vessel/crew-list/handover";

export type HandoverAction = "view" | "create" | "delete";

/**
 * Checks whether the authenticated caller's resolved role holds the requested
 * Handover permission on /vessel/crew-list/handover. Fails closed on any
 * unresolved role, missing/ambiguous menu, missing grant, or error.
 */
export async function hasHandoverPermission(
  req: Request,
  action: HandoverAction,
): Promise<boolean> {
  const roleResolution = await resolveRequestRole(req);
  if (!roleResolution.ok) return false;

  try {
    const db = getDb();
    const menus = await db
      .select({ menuId: admMenuMasterAc.muid })
      .from(admMenuMasterAc)
      .where(
        and(
          eq(admMenuMasterAc.isDeleted, false),
          eq(admMenuMasterAc.isActive, true),
          sql`lower(btrim(${admMenuMasterAc.route})) = ${CREW_LIST_HANDOVER_ROUTE}`,
        ),
      );
    if (menus.length !== 1) return false;

    const grants = await db
      .select({
        canview: admRoleAccessAc.canview,
        cancreate: admRoleAccessAc.cancreate,
        candelete: admRoleAccessAc.candelete,
      })
      .from(admRoleAccessAc)
      .where(
        and(
          eq(admRoleAccessAc.roleId, roleResolution.role.roleId),
          eq(admRoleAccessAc.menuId, menus[0].menuId),
          eq(admRoleAccessAc.isDeleted, false),
        ),
      );
    if (grants.length !== 1) return false;
    if (action === "view") return grants[0].canview === true;
    if (action === "create") return grants[0].cancreate === true;
    return grants[0].candelete === true;
  } catch (error) {
    console.error("[HandoverAccess] permission_check_error", error);
    return false;
  }
}

/**
 * A half-archived row (incumbent signed off while a reliever is still Planned,
 * Confirmed, or In Transit — i.e. relieverCrewUuid is set and isRelieverArchived
 * is not true) remains part of the active Crew List / Planning view regardless of
 * the Crew List archived permission. Only fully archived rows are gated.
 */
export function isFullyArchivedPlanningRow(row: {
  isArchived?: boolean | null;
  relieverCrewUuid?: string | null;
  isRelieverArchived?: boolean | null;
}): boolean {
  if (row.isArchived !== true) return false;
  const hasActiveReliever = Boolean(row.relieverCrewUuid) && row.isRelieverArchived !== true;
  return !hasActiveReliever;
}

/**
 * Checks whether the authenticated caller's resolved role has View permission on
 * Vessel -> Crew List archived (/vessel/crew-list/archived). Fails closed on any
 * unresolved role, missing/ambiguous menu, missing grant, or error.
 */
export async function hasCrewListArchivedView(req: Request): Promise<boolean> {
  const roleResolution = await resolveRequestRole(req);
  if (!roleResolution.ok) return false;

  try {
    const db = getDb();
    const menus = await db
      .select({ menuId: admMenuMasterAc.muid })
      .from(admMenuMasterAc)
      .where(
        and(
          eq(admMenuMasterAc.isDeleted, false),
          eq(admMenuMasterAc.isActive, true),
          sql`lower(btrim(${admMenuMasterAc.route})) = ${CREW_LIST_ARCHIVED_ROUTE}`,
        ),
      );
    if (menus.length !== 1) return false;

    const grants = await db
      .select({ canview: admRoleAccessAc.canview })
      .from(admRoleAccessAc)
      .where(
        and(
          eq(admRoleAccessAc.roleId, roleResolution.role.roleId),
          eq(admRoleAccessAc.menuId, menus[0].menuId),
          eq(admRoleAccessAc.isDeleted, false),
        ),
      );
    return grants.length === 1 && grants[0].canview === true;
  } catch (error) {
    console.error("[ArchivedAccess] permission_check_error", error);
    return false;
  }
}

/**
 * Enforces vessel scope for Ship/Vessel actors on planning endpoints.
 * Office and SAIL Admin actors are not vessel-scoped here; Ship/Vessel actors
 * must have vesselUuid in their trusted vessel scope (fail closed).
 */
export async function hasVesselScopeForPlanning(
  req: Request,
  vesselUuid: string,
): Promise<boolean> {
  const roleResolution = await resolveRequestRole(req);
  if (!roleResolution.ok) return false;

  const role = roleResolution.role;
  const category = role.roleType.trim().toLowerCase();
  const actorType = role.masterUserType.trim().toLowerCase();
  const isShip = ["ship", "vessel"].includes(category) || ["ship", "vessel"].includes(actorType);
  if (!isShip) return true;

  const vessels = await resolveTrustedVesselScope(role.masterUserId);
  if (!vessels || vessels.length === 0) return false;
  return vessels.includes(vesselUuid);
}
