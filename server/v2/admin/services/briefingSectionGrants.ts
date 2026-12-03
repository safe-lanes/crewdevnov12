import {sql} from "drizzle-orm";
import {z} from "zod";
import {BRIEFING_ACTIONS,BRIEFING_LABEL,BRIEFING_RESOURCE} from "../../../../shared/crew-briefing-permissions";
import {AccessControlError,appendAudit,type AuditActor} from "./accessControlManagement";

export const briefingDenialsSchema=z.array(z.object({
  resource:z.literal(BRIEFING_RESOURCE),action:z.enum(BRIEFING_ACTIONS),
}).strict()).max(4).refine(rows=>new Set(rows.map(r=>r.action)).size===rows.length);
/** Same transaction, actor, advisory lock and audit pattern as Medical. */
export async function writeBriefingDenials(tx:any,actor:AuditActor,roleId:string,input:unknown) {
  const parsed=briefingDenialsSchema.safeParse(input);
  if(!parsed.success)throw new AccessControlError("Choose inherited permissions or deny a supported G action.",400);
  const role=(await tx.execute(sql`SELECT assigned_role FROM adm_rolemaster_ac
    WHERE ruid=${roleId} AND is_active AND NOT coalesce(is_deleted,false) FOR SHARE`)).rows[0];
  if(!role)throw new AccessControlError("Active role not found.",400);
  const before=(await tx.execute(sql`SELECT action FROM adm_crew_section_overrides
    WHERE role_id=${roleId} AND resource_key=${BRIEFING_RESOURCE} AND NOT is_deleted FOR UPDATE`)).rows as {action:string}[];
  for(const action of BRIEFING_ACTIONS) {
    const was=before.some(d=>d.action===action),denied=parsed.data.some(d=>d.action===action);
    if(was===denied)continue;
    if(denied)await tx.execute(sql`INSERT INTO adm_crew_section_overrides
      (role_id,resource_key,action,created_by_uuid,updated_by_uuid)
      VALUES(${roleId},${BRIEFING_RESOURCE},${action},${String(actor.masterUserId)},${String(actor.masterUserId)})`);
    else await tx.execute(sql`DELETE FROM adm_crew_section_overrides
      WHERE role_id=${roleId} AND resource_key=${BRIEFING_RESOURCE} AND action=${action}`);
    await appendAudit(tx,actor,"grant_change",roleId,BRIEFING_RESOURCE,action,
      was?"deny":null,denied?"deny":null,
      {sentence:`${denied?"Denied":"Restored inheritance for"} ${action} on ${BRIEFING_LABEL} for ${role.assigned_role}.`},
      role.assigned_role,`Crew Database — ${BRIEFING_LABEL} — ${action}`);
  }
  return parsed.data;
}
