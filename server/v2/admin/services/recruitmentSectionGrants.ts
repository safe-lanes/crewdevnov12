import { sql } from "drizzle-orm";
import { z } from "zod";
import { AccessControlError, appendAudit, type AuditActor } from "./accessControlManagement";
import { SECTION_ACTIONS, RECRUITMENT_PERMISSION_ROWS, sectionPermissionLabel } from "../../../../shared/recruitment-section-permissions";

export const sectionDenialsSchema = z.array(z.object({
  resource:z.string().refine(v=>RECRUITMENT_PERMISSION_ROWS.some(s=>s.key===v)),
  action:z.enum(SECTION_ACTIONS),
}).strict()).max(RECRUITMENT_PERMISSION_ROWS.length*SECTION_ACTIONS.length).refine(rows=>new Set(rows.map(r=>`${r.resource}:${r.action}`)).size===rows.length);
export async function writeSectionDenials(tx: any, actor: AuditActor, roleId: string, input: unknown) {
  const parsed = sectionDenialsSchema.safeParse(input);
  if (!parsed.success) throw new AccessControlError("Choose inherited permissions or deny a supported section action.",400);
  const role = (await tx.execute(sql`SELECT assigned_role FROM adm_rolemaster_ac
    WHERE ruid=${roleId} AND is_active AND NOT coalesce(is_deleted,false) FOR SHARE`)).rows[0];
  if (!role) throw new AccessControlError("Active role not found.",400);
  const old = (await tx.execute(sql`SELECT resource_key AS resource,action FROM adm_recruitment_section_overrides
    WHERE role_id=${roleId} ORDER BY resource_key,action FOR UPDATE`)).rows;
  for (const entry of [...old,...parsed.data]) {
    const before = old.some((r:any)=>r.resource===entry.resource&&r.action===entry.action);
    const after = parsed.data.some(r=>r.resource===entry.resource&&r.action===entry.action);
    if (before===after) continue;
    // A changed pair appears only in one side, so it is written/audited once.
    if (after) await tx.execute(sql`INSERT INTO adm_recruitment_section_overrides
      (role_id,resource_key,action,updated_by_uuid) VALUES
      (${roleId},${entry.resource},${entry.action},${String(actor.masterUserId)})`);
    else await tx.execute(sql`DELETE FROM adm_recruitment_section_overrides
      WHERE role_id=${roleId} AND resource_key=${entry.resource} AND action=${entry.action}`);
    const label = sectionPermissionLabel(entry.resource,entry.action)!;
    await appendAudit(tx,actor,"grant_change",roleId,entry.resource,entry.action,
      before ? "deny" : null,after ? "deny" : null,{},role.assigned_role,
      after ? label : `${label} — uses inherited permissions`);
  }
  return parsed.data;
}
