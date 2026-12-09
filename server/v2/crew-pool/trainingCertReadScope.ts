import { AsyncLocalStorage } from "node:async_hooks";
import type { Request, RequestHandler } from "express";
import { sql, type SQL } from "drizzle-orm";
import { getDb } from "../db";
import { resolveRequestRole } from "../auth/roleResolutionService";

export type TrainingCertReadState = {
  allowed: boolean;
  appraisalsAllowed: boolean;
  ship: boolean;
  roleId: string | null;
  roleName: string | null;
  roleType: string | null;
  masterUserId: string | number | null;
};

const DENIED_STATE: TrainingCertReadState = {
  allowed: false,
  appraisalsAllowed: false,
  ship: false,
  roleId: null,
  roleName: null,
  roleType: null,
  masterUserId: null,
};

const scope = new AsyncLocalStorage<TrainingCertReadState>();

export async function requestTrainingCertReadAccess(req: Request, db?: any): Promise<TrainingCertReadState> {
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
        AND lower(btrim(m.name)) IN ('crew database', 'cp training certificates', 'appraisals')`)
  ).rows as Array<{ menu_name: string; canview: boolean | null }>;

  const hasSingleView = (menuName: string) => {
    const matches = rows.filter((row) => row.menu_name === menuName);
    return matches.length === 1 && matches[0].canview === true;
  };

  const hasCrewDatabase = hasSingleView("crew database");

  return {
    allowed: hasCrewDatabase && hasSingleView("cp training certificates"),
    appraisalsAllowed: hasCrewDatabase && hasSingleView("appraisals"),
    ship,
    roleId: role.roleId,
    roleName: role.roleName,
    roleType: role.roleType,
    masterUserId: role.masterUserId,
  };
}

export const withTrainingCertReadState = <T>(state: TrainingCertReadState, fn: () => T): T =>
  scope.run(state, fn);

// No request scope means an internal job, never an authenticated public default.
export const trainingCertVisible = (): boolean => scope.getStore()?.allowed ?? true;
export const trainingCourseListVisible = (): boolean => {
  const store = scope.getStore();
  if (!store) return true;
  return store.allowed || store.appraisalsAllowed;
};
export const trainingCertReadState = (): "Allowed" | "Restricted" =>
  trainingCertVisible() ? "Allowed" : "Restricted";
export const trainingCertReadCondition = (): SQL => (trainingCertVisible() ? sql`true` : sql`false`);
export const trainingCertScopeState = (): TrainingCertReadState | undefined => scope.getStore();

export const trainingCertReadScope: RequestHandler = async (req, res, next) => {
  if (!req.path.startsWith("/api/v2/crew-pool")) return next();
  try {
    const state = await requestTrainingCertReadAccess(req);
    res.set("Cache-Control", "private, no-store");
    res.set("X-Crew-Training-Cert", state.allowed ? "Allowed" : "Restricted");
    scope.run(state, next);
  } catch (error) {
    console.error("[TrainingCertPermissions] Unable to establish Part D access", error);
    res.status(503).json({ error: "Restricted", message: "Part D access could not be verified." });
  }
};
