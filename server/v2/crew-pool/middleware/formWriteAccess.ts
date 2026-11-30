import type { Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { getDb } from "../../db";
import { crewWriteTransaction, crewRow, requireCrewAction, CrewWriteError } from "./writeAccess";

export function crewFormWriteAccess(kind: "briefing" | "debriefing") {
  const boundary = crewWriteTransaction(async (req: Request) => {
    const parts = req.path.split("/").filter(Boolean);
    const action = req.method === "DELETE" ? "delete" :
      parts.length === 1 || parts[4] === "signature" ? "create" : "edit";
    await requireCrewAction(req, "Crew Database", action);
    const parent = parts.length === 1
      ? await crewRow(`crew_${kind}s`, `${kind}_uuid`, req.body?.[`${kind}Uuid`])
      : await crewRow(`crew_${kind}_submissions`, `${kind}_submission_uuid`, parts[1]);
    if (!parent || parent.is_deleted) throw new CrewWriteError(404, "Operational form not found.");
    const crew = (await getDb().execute(sql`SELECT crew_uuid FROM crew_members_v2
      WHERE crew_uuid=${parent.crew_uuid} AND NOT coalesce(is_deleted,false) FOR UPDATE`)).rows[0];
    if (!crew) throw new CrewWriteError(404, "Crew member not found.");
    if (req.method === "POST" && parts[4] === "signature") {
      const previous = (await getDb().execute(sql`SELECT sig.section_signature_uuid
        FROM frm_section_signatures sig JOIN frm_section_states state
          ON state.section_state_uuid=sig.section_state_uuid
        WHERE state.submission_uuid=${parts[1]} AND state.section_uuid=${parts[3]}
          AND sig.signature_type=${req.body?.type ?? ""}
          AND NOT coalesce(sig.is_deleted,false) AND NOT coalesce(state.is_deleted,false)`)).rows;
      if (previous.length) {
        await requireCrewAction(req, "Crew Database", "edit");
        await requireCrewAction(req, "Crew Database", "delete");
      }
    }
    // Form/section ownership and signer/witness responsibility remain enforced
    // by the existing locked form service, in addition to the menu action.
  });
  return (req: Request, res: Response, next: NextFunction) =>
    ["GET", "HEAD", "OPTIONS"].includes(req.method) ? next() : boundary(req, res, next);
}
