import type { Request, RequestHandler } from "express";
import { requirePermission, type PermissionAction } from "../../../middleware/requirePermission";
import { resolveRequestRole } from "../../auth/roleResolutionService";
import { AttachmentAccessError, authorizeAttachmentSubject } from "../../shared/attachmentAccess";

/** Bulk creation cannot be vessel-scoped: it creates previously unassigned crew. */
export function requireCrewBulkAccess(action: PermissionAction, officeOnly = false): RequestHandler {
  const grant = requirePermission("Crew Database", action);
  return async (req, res, next) => {
    const resolution = await resolveRequestRole(req);
    const role = resolution.ok ? resolution.role : null;
    const category = role?.roleType.trim().toLowerCase();
    const actor = role?.masterUserType.trim().toLowerCase();
    const office = ["office", "sail admin"].includes(category ?? "") && ["office", "sail admin"].includes(actor ?? "");
    const ship = ["ship", "vessel"].includes(category ?? "") && ["ship", "vessel"].includes(actor ?? "");
    if (!role || (!office && !ship) || (officeOnly && !office)) {
      res.status(403).json({ error: "You do not have permission to use this crew import operation." });
      return;
    }
    await grant(req, res, next);
  };
}

/** Cached per request; never trust a browser's role, vessel or crew selection. */
export function readableImportCrew(req: Request): (crewUuid: string) => Promise<boolean> {
  const checked = new Map<string, Promise<boolean>>();
  return (crewUuid) => {
    if (!checked.has(crewUuid)) checked.set(crewUuid, (async () => {
      try {
        await authorizeAttachmentSubject(req, "Crew Database", crewUuid);
        return true;
      } catch (error) {
        if (error instanceof AttachmentAccessError) return false;
        throw error;
      }
    })());
    return checked.get(crewUuid)!;
  };
}
