import type { NextFunction, Request, Response } from "express";
import { getActor } from "../../accounts/controllers/_auth";

export const CREW_OFFICE_OWNED_ERROR = "Crew data is owned by the office. A ship cannot change it; the office changes it and it reaches the ship at the next sync.";

// Crew members, crew assignments and (since 0320) the person's training certificates, personal details and
// sea service are office-owned and go one way, office to ship (sync_table_config).
// A ship user who changed one would see it overwritten at the next sync, so the routes that write
// crew_members_v2, crew_assignments, crew_training_courses, crew_personal_details or crew_sea_service answer
// 403 for ship users. Same pattern as VS-04 for planning.
export function denyShipCrewWrites(req: Request, res: Response, next: NextFunction) {
  if (getActor(req).vesselUser) {
    return res.status(403).json({ error: CREW_OFFICE_OWNED_ERROR });
  }
  next();
}
