import type { NextFunction, Request, Response } from "express";
import { getActor } from "../../accounts/controllers/_auth";

export const CREW_OFFICE_OWNED_ERROR = "Crew data is owned by the office. A ship cannot change it; the office changes it and it reaches the ship at the next sync.";

// Crew members and crew assignments are office-owned and go one way, office to ship (sync_table_config).
// A ship user who changed one would see it overwritten at the next sync, so the routes that write
// crew_members_v2 or crew_assignments answer 403 for ship users. Same pattern as VS-04 for planning.
export function denyShipCrewWrites(req: Request, res: Response, next: NextFunction) {
  if (getActor(req).vesselUser) {
    return res.status(403).json({ error: CREW_OFFICE_OWNED_ERROR });
  }
  next();
}
