import type { NextFunction, Request, Response } from "express";
import { getActor } from "../../accounts/controllers/_auth";

export const TRAINING_CONFIG_OFFICE_OWNED_ERROR =
  "The Training Matrix and rank lists are owned by the office. A ship cannot change them; the office changes them and they reach the ship at the next sync.";

// Rank Master, the training lists and the saved Training Matrix of a vessel go one way, office to ship
// (sync_table_config, migration 0320). A ship edit would not be overwritten while it is newer than the
// office row, so the two copies would drift. Reads are not blocked. Same pattern as denyShipCrewWrites.
export function denyShipConfigWrites(req: Request, res: Response, next: NextFunction) {
  if ((req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") || !getActor(req).vesselUser) {
    return next();
  }
  return res.status(403).json({ error: TRAINING_CONFIG_OFFICE_OWNED_ERROR });
}
