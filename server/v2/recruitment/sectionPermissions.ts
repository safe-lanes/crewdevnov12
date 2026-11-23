import type { Request } from "express";
import { sql } from "drizzle-orm";
import { resolveRequestRole } from "../auth/roleResolutionService";
import { TAB_NAMES, effectiveSectionRights, noSectionRights, type SectionDenial } from "../../../shared/recruitment-section-permissions";
import { recruitmentTab } from "../../../shared/recruitment-screening-access.mjs";

export async function roleSectionPermissions(tx: any, roleId: string) {
  const grants = (await tx.execute(sql`SELECT m.name,a.canview,a.canedit FROM adm_roleaccess_ac a
    JOIN adm_menumaster_ac m ON m.muid=a.menu_id AND m.is_active AND NOT m.is_deleted
    JOIN adm_menumaster_ac p ON p.muid=m.parent_menu AND p.name='Recruitment' AND p.is_active AND NOT p.is_deleted
    WHERE a.role_id=${roleId} AND NOT a.is_deleted`)).rows;
  const denies: SectionDenial[] = (await tx.execute(sql`SELECT resource_key AS resource,action
    FROM adm_recruitment_section_overrides WHERE role_id=${roleId}`)).rows;
  const tabs = Object.fromEntries(TAB_NAMES.map(name => [name, {
    view:grants.some((g:any) => g.name === name && g.canview === true),
    edit:grants.some((g:any) => g.name === name && g.canedit === true),
  }]));
  return { tabs, denies };
}
export async function candidateSectionPermissions(tx: any, req: Request, candidate: string, status?: string) {
  const resolution = await resolveRequestRole(req, tx);
  if (!resolution.ok) return Array.from({length:8},noSectionRights);
  if (status === undefined) {
    const row = (await tx.execute(sql`SELECT status FROM recruitment_candidates_v2
      WHERE rec_can_uuid=${candidate} AND NOT coalesce(is_deleted,false)`)).rows[0];
    if (!row) return Array.from({length:8},noSectionRights);
    status = row.status;
  }
  const tab = recruitmentTab(status), state = await roleSectionPermissions(tx, resolution.role.roleId);
  const inherited = tab ? state.tabs[tab] : { view:false, edit:false };
  return Array.from({length:8},(_,i) => effectiveSectionRights(inherited,state.denies,i+1));
}
