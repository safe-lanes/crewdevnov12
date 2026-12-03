import { sql } from "drizzle-orm";
import { z } from "zod";
import { AccessControlError, appendAudit, type AuditActor } from "./accessControlManagement";
import { MEDICAL_ACTIONS, MEDICAL_PARTS } from "../../../../shared/crew-medical-permissions";

export const medicalDenialsSchema = z.array(z.object({
  resource: z.enum([MEDICAL_PARTS[0].key, MEDICAL_PARTS[1].key, MEDICAL_PARTS[2].key]),
  action: z.enum(MEDICAL_ACTIONS),
}).strict()).max(12).refine(rows =>
  new Set(rows.map(row => `${row.resource}:${row.action}`)).size === rows.length);

/** Called in the existing combined Save transaction; never seeds source grants. */
export async function writeMedicalDenials(tx: any, actor: AuditActor, roleId: string, input: unknown) {
  const parsed = medicalDenialsSchema.safeParse(input);
  if (!parsed.success) throw new AccessControlError("Choose inherited permissions or deny a supported Medical action.", 400);
  const role = (await tx.execute(sql`SELECT assigned_role FROM adm_rolemaster_ac
    WHERE ruid=${roleId} AND is_active AND NOT coalesce(is_deleted,false) FOR SHARE`)).rows[0];
  if (!role) throw new AccessControlError("Active role not found.", 400);
  const before = (await tx.execute(sql`SELECT resource_key AS resource,action
    FROM adm_crew_medical_overrides WHERE role_id=${roleId} ORDER BY resource_key,action FOR UPDATE`)).rows;
  for (const resource of MEDICAL_PARTS) for (const action of MEDICAL_ACTIONS) {
    const wasDenied = before.some((row: any) => row.resource === resource.key && row.action === action);
    const isDenied = parsed.data.some(row => row.resource === resource.key && row.action === action);
    if (wasDenied === isDenied) continue;
    if (isDenied) await tx.execute(sql`INSERT INTO adm_crew_medical_overrides
      (role_id,resource_key,action,updated_by_uuid) VALUES
      (${roleId},${resource.key},${action},${String(actor.masterUserId)})`);
    else await tx.execute(sql`DELETE FROM adm_crew_medical_overrides
      WHERE role_id=${roleId} AND resource_key=${resource.key} AND action=${action}`);
    await appendAudit(tx, actor, "grant_change", roleId, resource.key, action,
      wasDenied ? "deny" : null, isDenied ? "deny" : null,
      { sentence: `${isDenied ? "Denied" : "Restored inheritance for"} ${action} on F — Medical / ${resource.label} for ${role.assigned_role}.` },
      role.assigned_role,
      `Crew Database — F — Medical — ${resource.label} — ${action}${isDenied ? " — denied" : " — uses inherited permissions"}`);
  }
  return parsed.data;
}
