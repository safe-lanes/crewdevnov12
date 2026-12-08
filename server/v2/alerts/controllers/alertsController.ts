import { Request, Response } from "express";
import { sql } from "drizzle-orm";
import { getDb } from "../../db";
import { AlertsService } from "../services/alertsService";
import { resolveRequestRole } from "../../auth/roleResolutionService";
import { resolveTrustedVesselScope } from "../../company-forms/trustedPrincipalService";
import { travelIdVisible } from "../../crew-pool/travelIdReadScope";

const service = new AlertsService();
const PART_C_ALERT_TYPES = new Set(["document_expiration", "visa_expiration"]);

function isShipCategory(roleType: string, masterUserType: string): boolean {
  const category = roleType.trim().toLowerCase();
  const actorType = masterUserType.trim().toLowerCase();
  return ["ship", "vessel"].includes(category) || ["ship", "vessel"].includes(actorType);
}

export class AlertsController {
  async getUnacknowledgedEventsForCurrentUser(req: Request, res: Response) {
    try {
      const resolution = await resolveRequestRole(req);
      if (!resolution.ok) {
        return res.status(403).json({ error: "Restricted" });
      }
      const role = resolution.role;
      const ship = isShipCategory(role.roleType, role.masterUserType);
      const partCAllowed = travelIdVisible();
      const shipVesselUuids =
        partCAllowed && ship
          ? ((await resolveTrustedVesselScope(role.masterUserId)) ?? [])
          : null;

      // Never trust req.query.roleName; always use server-resolved roleType & roleName.
      const events = await service.getUnacknowledgedAlertEventsForRole(
        role.roleType,
        role.roleName,
        { partCAllowed, shipVesselUuids },
      );
      res.json(events);
    } catch (error) {
      console.error("[AlertsController] Failed to fetch alerts for current user:", error);
      res.status(500).json({ error: "Failed to fetch alerts" });
    }
  }

  async acknowledgeEvent(req: Request, res: Response) {
    try {
      const resolution = await resolveRequestRole(req);
      if (!resolution.ok) {
        return res.status(403).json({ error: "Restricted" });
      }
      const role = resolution.role;
      const { aeuuid } = req.params;
      const event = await service.getAlertEvent(aeuuid);
      if (!event) {
        return res.status(404).json({ error: "Alert event not found" });
      }

      if (PART_C_ALERT_TYPES.has(event.alertType)) {
        if (!travelIdVisible()) {
          return res.status(403).json({ error: "Restricted" });
        }
        if (isShipCategory(role.roleType, role.masterUserType)) {
          const vessels = (await resolveTrustedVesselScope(role.masterUserId)) ?? [];
          if (!vessels.length || !event.objectId) {
            return res.status(403).json({ error: "Restricted" });
          }
          const allowed = (
            await getDb().execute(sql`SELECT 1 FROM crew_assignments
              WHERE crew_uuid = ${event.objectId}
                AND vessel_uuid IN (${sql.join(vessels.map((v) => sql`${v}`), sql`, `)})
                AND NOT coalesce(is_deleted, false)
                AND is_current = true
                AND assignment_type = 'OnBoard'
                AND (sign_off_date IS NULL OR sign_off_date = '')
              LIMIT 1`)
          ).rows;
          if (!allowed.length) {
            return res.status(403).json({ error: "Restricted" });
          }
        }
      }

      const userId = String(role.masterUserId);
      const updated = await service.acknowledgeAlertEvent(aeuuid, userId);
      res.json(updated);
    } catch (error) {
      console.error("[AlertsController] Failed to acknowledge alert event:", error);
      res.status(500).json({ error: "Failed to acknowledge alert" });
    }
  }

  async runScan(req: Request, res: Response) {
    try {
      const resolution = await resolveRequestRole(req);
      if (!resolution.ok) {
        return res.status(403).json({ error: "Restricted" });
      }
      const role = resolution.role;
      const ship = isShipCategory(role.roleType, role.masterUserType);
      const results = await service.runScan();
      if (!travelIdVisible() || ship) {
        return res.json({
          visaAlerts: "Restricted",
          docAlerts: "Restricted",
          reliefAlerts: results.reliefAlerts,
          totalCreated: results.reliefAlerts,
        });
      }
      res.json(results);
    } catch (error) {
      console.error("[AlertsController] Failed to run alert scan:", error);
      res.status(500).json({ error: "Failed to run alert scan" });
    }
  }
}
