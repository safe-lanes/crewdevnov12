import { AsyncLocalStorage } from "node:async_hooks";
import type { Request, RequestHandler } from "express";
import { getTableColumns, sql, type SQL } from "drizzle-orm";
import { getDb } from "../db";
import { resolveRequestRole } from "../auth/roleResolutionService";

export type TravelIdReadState = {
  allowed: boolean;
  ship: boolean;
  roleId: string | null;
  roleName: string | null;
  roleType: string | null;
  masterUserId: string | number | null;
};

const DENIED_STATE: TravelIdReadState = {
  allowed: false,
  ship: false,
  roleId: null,
  roleName: null,
  roleType: null,
  masterUserId: null,
};

const TRAVEL_ID_LEGACY_FIELDS = new Set(["documents", "visas"]);

const scope = new AsyncLocalStorage<TravelIdReadState>();

export async function requestTravelIdReadAccess(req: Request, db?: any): Promise<TravelIdReadState> {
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
        AND lower(btrim(m.name)) IN ('crew database', 'cp travel id documents')`)
  ).rows as Array<{ menu_name: string; canview: boolean | null }>;

  const hasSingleView = (menuName: string) => {
    const matches = rows.filter((row) => row.menu_name === menuName);
    return matches.length === 1 && matches[0].canview === true;
  };

  return {
    allowed: hasSingleView("crew database") && hasSingleView("cp travel id documents"),
    ship,
    roleId: role.roleId,
    roleName: role.roleName,
    roleType: role.roleType,
    masterUserId: role.masterUserId,
  };
}

export const withTravelIdReadState = <T>(state: TravelIdReadState, fn: () => T): T =>
  scope.run(state, fn);

// No request scope means an internal job, never an authenticated public default.
export const travelIdVisible = (): boolean => scope.getStore()?.allowed ?? true;
export const travelIdReadState = (): "Allowed" | "Restricted" =>
  travelIdVisible() ? "Allowed" : "Restricted";
export const travelIdReadCondition = (): SQL => (travelIdVisible() ? sql`true` : sql`false`);
export const travelIdScopeState = (): TravelIdReadState | undefined => scope.getStore();

export function travelIdLegacyColumns<T extends Parameters<typeof getTableColumns>[0]>(
  table: T,
  existing?: any,
) {
  const raw = getTableColumns(table);
  const columns = existing ?? raw;
  if (travelIdVisible()) return columns as typeof raw;
  return {
    ...columns,
    ...Object.fromEntries(
      Object.entries(raw)
        .filter(([key]) => TRAVEL_ID_LEGACY_FIELDS.has(key))
        .map(([key, column]) => [key, sql`'Restricted'`.as(column.name)]),
    ),
  } as typeof raw;
}

const PART_C_PREFIXES = [
  "/api/v2/crew-pool",
  "/api/v2/alerts",
  "/api/crew-members",
  "/api/v2/reports",
];

export const travelIdReadScope: RequestHandler = async (req, res, next) => {
  if (!PART_C_PREFIXES.some((prefix) => req.path.startsWith(prefix))) return next();
  try {
    const state = await requestTravelIdReadAccess(req);
    res.set("Cache-Control", "private, no-store");
    res.set("X-Crew-Travel-Id", state.allowed ? "Allowed" : "Restricted");
    scope.run(state, next);
  } catch (error) {
    console.error("[TravelIdPermissions] Unable to establish Part C access", error);
    res.status(503).json({ error: "Restricted", message: "Part C access could not be verified." });
  }
};
