import type { RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { getDb } from "../db";

/**
 * Resolve a clinical-only handle to its persisted parent before the existing
 * subject lock/action/ownership guard. A handle is never an authorization.
 */
export const medicalClinicalReference: RequestHandler = async (req, res, next) => {
  const match = req.path.match(/^\/crew\/([^/]+)\/medicals\/((?:clinical:|clinical%3a)[a-f0-9]{32})(?=\/|$)/i);
  if (!match) return next();
  try {
    const rows = (await getDb().execute(sql`SELECT med_uuid FROM crew_pre_joining_medicals
      WHERE crew_uuid=${decodeURIComponent(match[1])}
      AND 'clinical:' || md5('crew-medical-clinical:' || med_uuid)=${decodeURIComponent(match[2])}
      AND NOT coalesce(is_deleted,false)`)).rows;
    if (rows.length !== 1) return res.status(404).json({ error: "Medical record not found." });
    req.url = req.url.replace(match[2], encodeURIComponent(rows[0].med_uuid));
    if (req.body?.medUuid === decodeURIComponent(match[2])) req.body.medUuid = rows[0].med_uuid;
    next();
  } catch (error) {
    console.error("[MedicalReference]", error);
    res.status(500).json({ error: "Unable to resolve this Medical record." });
  }
};
