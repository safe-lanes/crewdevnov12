import type { Request } from "express";
import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { resolveRequestRole } from "../auth/roleResolutionService";

export type DashboardReadState = {
  allowed: boolean;
  ship: boolean;
  roleId: string | null;
  roleName: string | null;
  roleType: string | null;
  masterUserId: string | number | null;
};

const DENIED_STATE: DashboardReadState = {
  allowed: false,
  ship: false,
  roleId: null,
  roleName: null,
  roleType: null,
  masterUserId: null,
};

export async function requestDashboardReadAccess(req: Request, db?: any): Promise<DashboardReadState> {
  const resolution = await resolveRequestRole(req, db);
  if (!resolution.ok) return DENIED_STATE;

  const role = resolution.role;
  const category = role.roleType.trim().toLowerCase();
  const actorType = role.masterUserType.trim().toLowerCase();
  const ship = ["ship", "vessel"].includes(category) && ["ship", "vessel"].includes(actorType);
  const office = ["office", "sail admin"].includes(category) && ["office", "sail admin"].includes(actorType);
  if (!ship && !office) return DENIED_STATE;

  const conn = db ?? getDb();
  const rows = (
    await conn.execute(sql`SELECT lower(btrim(m.name)) AS menu_name, a.canview
      FROM adm_roleaccess_ac a
      JOIN adm_menumaster_ac m ON m.muid = a.menu_id AND m.is_active = true AND NOT coalesce(m.is_deleted, false)
      JOIN adm_rolemaster_ac r ON r.ruid = a.role_id AND r.is_active = true AND NOT coalesce(r.is_deleted, false)
      WHERE a.role_id = ${role.roleId}
        AND NOT coalesce(a.is_deleted, false)
        AND lower(btrim(m.name)) IN ('crew database', 'cp dashboard')`)
  ).rows as Array<{ menu_name: string; canview: boolean | null }>;

  const hasSingleView = (menuName: string) => {
    const matches = rows.filter((row) => row.menu_name === menuName);
    return matches.length === 1 && matches[0].canview === true;
  };

  return {
    allowed: hasSingleView("crew database") && hasSingleView("cp dashboard"),
    ship,
    roleId: role.roleId,
    roleName: role.roleName,
    roleType: role.roleType,
    masterUserId: role.masterUserId,
  };
}
