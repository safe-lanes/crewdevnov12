import { AsyncLocalStorage } from "node:async_hooks";
import type { Request, RequestHandler } from "express";
import { sql, type SQL } from "drizzle-orm";
import { resolveRequestRole } from "../auth/roleResolutionService";
import { loadCrewSectionMenuRows } from "./crewSectionMenuCache";

export type SeaServiceReadState = {
  allowed: boolean;
  ship: boolean;
  roleId: string | null;
  roleName: string | null;
  roleType: string | null;
  masterUserId: string | number | null;
};

const DENIED_STATE: SeaServiceReadState = {
  allowed: false,
  ship: false,
  roleId: null,
  roleName: null,
  roleType: null,
  masterUserId: null,
};

const scope = new AsyncLocalStorage<SeaServiceReadState>();

export async function requestSeaServiceReadAccess(req: Request, db?: any): Promise<SeaServiceReadState> {
  const resolution = await resolveRequestRole(req, db);
  if (!resolution.ok) return DENIED_STATE;

  const role = resolution.role;
  const category = role.roleType.trim().toLowerCase();
  const actorType = role.masterUserType.trim().toLowerCase();
  const ship = ["ship", "vessel"].includes(category) && ["ship", "vessel"].includes(actorType);
  const office = ["office", "sail admin"].includes(category) && ["office", "sail admin"].includes(actorType);
  if (!ship && !office) return DENIED_STATE;

  const rows = await loadCrewSectionMenuRows(req, role.roleId, db);

  const hasSingleView = (menuName: string) => {
    const matches = rows.filter((row) => row.menu_name === menuName);
    return matches.length === 1 && matches[0].canview === true;
  };

  return {
    allowed: hasSingleView("crew database") && hasSingleView("cp sea service"),
    ship,
    roleId: role.roleId,
    roleName: role.roleName,
    roleType: role.roleType,
    masterUserId: role.masterUserId,
  };
}

export const withSeaServiceReadState = <T>(state: SeaServiceReadState, fn: () => T): T =>
  scope.run(state, fn);

// No request scope means an internal job, never an authenticated public default.
export const seaServiceVisible = (): boolean => scope.getStore()?.allowed ?? true;
export const seaServiceReadState = (): "Allowed" | "Restricted" =>
  seaServiceVisible() ? "Allowed" : "Restricted";
export const seaServiceReadCondition = (): SQL => (seaServiceVisible() ? sql`true` : sql`false`);
export const seaServiceScopeState = (): SeaServiceReadState | undefined => scope.getStore();

export const seaServiceReadScope: RequestHandler = async (req, res, next) => {
  if (!req.path.startsWith("/api/v2/crew-pool")) return next();
  try {
    const state = await requestSeaServiceReadAccess(req);
    res.set("Cache-Control", "private, no-store");
    res.set("X-Crew-Sea-Service", state.allowed ? "Allowed" : "Restricted");
    scope.run(state, next);
  } catch (error) {
    console.error("[SeaServicePermissions] Unable to establish Part E access", error);
    res.status(503).json({ error: "Restricted", message: "Part E access could not be verified." });
  }
};
