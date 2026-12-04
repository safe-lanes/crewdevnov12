import type { Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { getDb } from "../../db";
import { resolveRequestRole } from "../../auth/roleResolutionService";
import { requirePermission, type PermissionAction } from "../../../middleware/requirePermission";
import { crewWriteFamilies, crewSingletons, crewReadOnlyRequest, vesselClassified } from "../../../../shared/crew-write-policy.mjs";
import { withCrewWriteDb } from "./writeDbScope";
import { medicalPayloadGroups, medicalWriteAllowed } from "../medicalWritePermissions";
import {briefingActionAllowed,isBriefingWrite} from "../briefingReadScope";
import {personalActionAllowed} from "../personalReadScope";
import {changesPrivateParticulars} from "../personalWritePolicy";

export class CrewWriteError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export async function requireCrewAction(req: Request, menu: string, action: PermissionAction) {
  if(menu==="Crew Database"&&!personalActionAllowed(action)&&await changesPrivateParticulars(req))
    throw new CrewWriteError(403,"Restricted: the required Personal details action is denied.");
  if(menu==="Crew Database"&&isBriefingWrite(req)&&
    (!briefingActionAllowed("view")||!briefingActionAllowed(action)))
    throw new CrewWriteError(403,"Restricted");
  const role = await resolveRequestRole(req);
  if (!role.ok || vesselClassified(role.role.roleType, role.role.masterUserType))
    throw new CrewWriteError(403, "Crew Database writes are not available to vessel users or unresolved identities.");
  let allowed = false;
  const response = { status: () => response, json: () => response } as unknown as Response;
  await requirePermission(menu, action)(req, response, () => { allowed = true; });
  if (!allowed) throw new CrewWriteError(403, `You do not have ${action} permission on ${menu}.`);
}
const identifier = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error("Invalid internal identifier");
  return sql.raw(`"${name}"`);
};
export async function crewRow(table: string, column: string, value: string) {
  if (typeof value !== "string" || !value) throw new CrewWriteError(400, "A record identifier is required.");
  return (await getDb().execute(sql`SELECT * FROM ${identifier(table)}
    WHERE ${identifier(column)}=${value} LIMIT 1`)).rows[0] as Record<string, any> | undefined;
}
const camel = (value: string) => value.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

function immutableOwner(body: any, column: string, value: string) {
  for (const key of [column, camel(column)]) {
    if (Object.hasOwn(body ?? {}, key) && body[key] !== value)
      throw new CrewWriteError(403, "A record's identity or owner cannot be changed.");
  }
}
function softDeleteActions(body: any, row: any, action: PermissionAction): PermissionAction[] {
  const actions = new Set<PermissionAction>([action]);
  if (body?.isDeleted === true && !row?.is_deleted) actions.add("delete");
  if (body?.archivedAt && !row?.archived_at) actions.add("delete");
  if (body?.isDeleted === false && row?.is_deleted) actions.add("edit");
  return [...actions];
}
async function checks(req: Request, menu: string, actions: PermissionAction[]) {
  for (const action of [...new Set(actions)]) await requireCrewAction(req, menu, action);
}

/** No read routing or read permissions are changed here. */
export async function authorizeCrewWrite(req: Request) {
  const path = req.path.replace(/\/+$/, "") || "/";
  const method = req.method;
  const role = await resolveRequestRole(req);
  if (!role.ok || vesselClassified(role.role.roleType, role.role.masterUserType))
    throw new CrewWriteError(403, "Crew Database writes are not available to vessel users or unresolved identities.");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (path === "/import/attachments") {
    // Per-family and replacement actions are preflighted after ZIP inspection,
    // before any file is persisted. Existing bulk View/Edit checks remain.
    return;
  }
  if (path === "/import/execute") {
    await requireCrewAction(req, "Crew Database", "create");
    return;
  }
  if (path === "/transfer/recruitment") {
    // Copied families are preflighted by the transfer controller.
    await requireCrewAction(req, "Crew Database", "create");
    return;
  }
  if (parts[0] !== "crew") throw new CrewWriteError(403, "Unclassified Crew Database write.");
  if (parts.length === 1 || path === "/crew/with-data") {
    await requireCrewAction(req, "Crew Database", "create");
    return;
  }
  const crewUuid = parts[1];
  // All ordinary writes lock the same persisted parent before reading child
  // ownership/upsert existence. The transaction lasts through the handler.
  const crew = (await getDb().execute(sql`SELECT * FROM crew_members_v2
    WHERE crew_uuid=${crewUuid} FOR UPDATE`)).rows[0] as any;
  if (!crew) throw new CrewWriteError(404, "Crew member not found.");
  immutableOwner(req.body, "crew_uuid", crewUuid);
  const family = parts[2];
  if (crew.is_deleted && family !== "unarchive") throw new CrewWriteError(404, "Crew member not found.");
  if ((!family || family === "protected") && method === "PATCH") {
    const dashboard = new Set(["status", "isActive", "nextAvailability", "availability", "presentRank"]);
    const ignored = new Set(["crewUuid", "crew_uuid", "auditUserUuid", "allowVesselClear"]);
    const changed = Object.entries(req.body ?? {}).filter(([key, value]) => {
      if (ignored.has(key)) return false;
      const column = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
      return JSON.stringify(value ?? null) !== JSON.stringify(crew[column] ?? null);
    });
    if (changed.some(([key]) => dashboard.has(key)))
      await requireCrewAction(req, "CP Dashboard", "edit");
    const photo = changed.find(([key]) => key === "uploadedPhoto");
    if (photo) await requireCrewAction(req, "Crew Database",
      photo[1] ? crew.uploaded_photo ? "edit" : "create" : "delete");
    if (changed.some(([key]) => !dashboard.has(key) && key !== "uploadedPhoto") || !changed.length)
      await checks(req, "Crew Database", softDeleteActions(req.body, crew, "edit"));
    return;
  }
  if (!family || ["protected", "unarchive", "terminations", "reactivate", "sign-off", "vessel-types"].includes(family)) {
    if (crew.is_deleted && family !== "unarchive") throw new CrewWriteError(404, "Crew member not found.");
    const menu = family === "reactivate" ? "Terminated" :
      ["terminations", "sign-off"].includes(family) ? "CP Dashboard" : "Crew Database";
    const actions: PermissionAction[] = softDeleteActions(req.body, crew, method === "DELETE" ? "delete" : "edit");
    if (family === "vessel-types") {
      const existing = (await getDb().execute(sql`SELECT vessel_type_uuid FROM crew_vessel_types_applied
        WHERE crew_uuid=${crewUuid} AND NOT coalesce(is_deleted,false)`)).rows as any[];
      const desired: string[] = req.body?.vesselTypeUuids;
      if (!Array.isArray(desired)) throw new CrewWriteError(400, "vesselTypeUuids must be an array.");
      actions.splice(0);
      if (desired.some(value => !existing.some(row => row.vessel_type_uuid === value))) actions.push("create");
      if (existing.some(row => !desired.includes(row.vessel_type_uuid))) actions.push("delete");
      if (!actions.length) actions.push("edit");
    }
    if (family === "sign-off") {
      const planning = await crewRow("vessel_planning_v2", "plan_uuid", req.body?.planUuid);
      if (!planning || planning.crew_uuid !== crewUuid || planning.is_deleted)
        throw new CrewWriteError(404, "Crew planning record not found.");
    }
    await checks(req, menu, actions);
    return;
  }
  if (crew.is_deleted) throw new CrewWriteError(404, "Crew member not found.");
  const singleton = (crewSingletons as Record<string, string>)[family];
  if (singleton) {
    const old = await crewRow(singleton, "crew_uuid", crewUuid);
    await checks(req, "Crew Database", softDeleteActions(req.body, old, old && !old.is_deleted ? "edit" : "create"));
    return;
  }
  const config = (crewWriteFamilies as Record<string, {menu: string; table: string; key: string; attachment?: string}>)[family];
  if (!config) throw new CrewWriteError(403, "Unclassified crew record write.");
  let old: Record<string, any> | undefined;
  if (parts[3]) {
    old = await crewRow(config.table, config.key, parts[3]);
    if (!old || old.crew_uuid !== crewUuid || old.is_deleted) throw new CrewWriteError(404, "Crew record not found.");
    immutableOwner(req.body, config.key, parts[3]);
    if (parts[4] === "attachments" && parts[5]) {
      const attachment = config.attachment && await crewRow(config.attachment, "att_uuid", parts[5]);
      if (!attachment || attachment[config.key] !== parts[3] || attachment.is_deleted)
        throw new CrewWriteError(404, "Attachment not found.");
      immutableOwner(req.body, "att_uuid", parts[5]);
    }
  }
  let action: PermissionAction = method === "DELETE" ? "delete" : method === "POST" ? "create" : "edit";
  if (parts[4] === "archive") action = "delete";
  if (parts[4] === "unarchive") action = "edit";
  // Reject owner/key injection even when the downstream partial schema accepts it.
  if (parts[4] === "attachments") immutableOwner(req.body, config.key, parts[3]);
  const actions = softDeleteActions(req.body, old, action);
  await checks(req, config.menu, actions);
  if (family === "medicals" || family === "doctor-visits") {
    let groups: Array<"fitness" | "clinical" | "doctorVisits">;
    try {
      groups = family === "doctor-visits" ? ["doctorVisits"] : parts[4] === "attachments" ? ["clinical"] :
        actions.includes("delete") ? ["fitness", "clinical"] : medicalPayloadGroups(req.body ?? {}, old);
    } catch (error: any) {
      throw new CrewWriteError(400, error.message);
    }
    if (!groups.length) groups = family === "medicals" ? ["fitness"] : ["doctorVisits"];
    if (!await medicalWriteAllowed(req, actions, groups))
      throw new CrewWriteError(403, "Restricted: a required Medical part action is denied.");
  }
}

/**
 * Keep the parent lock and permission/existence classification valid through
 * the actual handler, including nested service transactions. Buffer end until
 * commit; error responses roll back. No timer/retry or suite serialization.
 */
export function crewWriteTransaction(authorize: (req: Request) => Promise<void>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const base = getDb();
    const end = res.end;
    let args: any[] | undefined;
    try {
      await base.transaction(async (tx: any) => withCrewWriteDb(base, tx, async () => {
        await authorize(req);
        await new Promise<void>((resolve, reject) => {
          const closed = () => reject(new Error("Crew write connection closed before completion"));
          res.once("close", closed);
          res.end = function (...values: any[]) {
            args = values;
            res.off("close", closed);
            res.end = end;
            resolve();
            return res;
          } as typeof res.end;
          next();
        });
        if (res.statusCode >= 400) throw new CrewWriteError(res.statusCode, "Handler refused the write.");
      }));
      if (args) (end as any).apply(res, args);
    } catch (error: any) {
      res.end = end;
      if (args && res.statusCode >= 400) { (end as any).apply(res, args); return; }
      res.removeHeader("Content-Length");
      if (!res.headersSent) res.status(error instanceof CrewWriteError ? error.status : 500)
        .json({ error: error instanceof CrewWriteError ? error.message : "Crew write authorization failed." });
    }
  };
}
const boundary = crewWriteTransaction(authorizeCrewWrite);
export function crewWriteAccess(req: Request, res: Response, next: NextFunction) {
  // Permanently retired endpoint: preserve its 404 without ever reaching a
  // handler, even if a later router accidentally registers the old spelling.
  if (req.method === "POST" && /^\/crew\/[^/]+\/assign\/?$/.test(req.path))
    return res.status(404).json({ error: "Crew assignment endpoint not found." });
  // Reactivation already authorises before opening its own parent-locked
  // transaction and records a server-resolved actor. Do not double-wrap it.
  if (req.method === "POST" && /^\/crew\/[^/]+\/reactivate\/?$/.test(req.path)) return next();
  if (crewReadOnlyRequest(req.method, req.path.replace(/\/+$/, ""))) return next();
  if (req.method === "POST" && req.path.replace(/\/+$/, "") === "/import/attachments" &&
      (req.query.preview === "1" || req.query.preview === "true")) return next();
  return boundary(req, res, next);
}
