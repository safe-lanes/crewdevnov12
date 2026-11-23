import type { Request } from "express";
import { sql } from "drizzle-orm";
import { resolveRequestRole } from "../auth/roleResolutionService";
import { TAB_NAMES, effectiveSectionRights, noSectionRights, type SectionDenial } from "../../../shared/recruitment-section-permissions";
import { recruitmentTab } from "../../../shared/recruitment-screening-access.mjs";

export async function roleSectionPermissions(tx: any, roleId: string) {
  const grants = (await tx.execute(sql`SELECT m.name,a.canview,a.cancreate,a.canedit,a.candelete FROM adm_roleaccess_ac a
    JOIN adm_menumaster_ac m ON m.muid=a.menu_id AND m.is_active AND NOT m.is_deleted
    JOIN adm_menumaster_ac p ON p.muid=m.parent_menu AND p.name='Recruitment' AND p.is_active AND NOT p.is_deleted
    WHERE a.role_id=${roleId} AND NOT a.is_deleted`)).rows;
  const denies: SectionDenial[] = (await tx.execute(sql`SELECT resource_key AS resource,action
    FROM adm_recruitment_section_overrides WHERE role_id=${roleId}`)).rows;
  const tabs = Object.fromEntries(TAB_NAMES.map(name => [name, {
    view:grants.some((g:any) => g.name === name && g.canview === true),
    create:grants.some((g:any) => g.name === name && g.cancreate === true),
    edit:grants.some((g:any) => g.name === name && g.canedit === true),
    delete:grants.some((g:any) => g.name === name && g.candelete === true),
  }]));
  return { tabs, denies };
}
export async function candidateSectionPermissions(tx: any, req: Request, candidate: string, status?: string,requireModuleView=true) {
  const resolution = await resolveRequestRole(req, tx);
  if (!resolution.ok) return Array.from({length:8},noSectionRights);
  if (status === undefined) {
    const row = (await tx.execute(sql`SELECT status FROM recruitment_candidates_v2
      WHERE rec_can_uuid=${candidate} AND NOT coalesce(is_deleted,false)`)).rows[0];
    if (!row) return Array.from({length:8},noSectionRights);
    status = row.status;
  }
  const tab = recruitmentTab(status), state = await roleSectionPermissions(tx, resolution.role.roleId);
  const inherited = tab ? state.tabs[tab] : noSectionRights();
  // Same candidate read boundary as attachmentAccess, using THIS transaction:
  // never borrow a second pool connection while holding a candidate row lock.
  const role=resolution.role;
  const office=["office","sail admin"].includes(role.roleType.trim().toLowerCase())&&
    ["office","sail admin"].includes(role.masterUserType.trim().toLowerCase());
  const moduleGrants=(await tx.execute(sql`SELECT g.canview FROM adm_roleaccess_ac g
    JOIN adm_menumaster_ac m ON m.muid=g.menu_id WHERE g.role_id=${role.roleId}
    AND NOT coalesce(g.is_deleted,false) AND m.is_active AND NOT coalesce(m.is_deleted,false)
    AND lower(btrim(m.name))='recruitment'`)).rows;
  // Legacy mutation replies did not require module View. Preserve that route's
  // authority for tab-View holders; ordinary reads retain the module boundary.
  const viewBoundary=office&&(!requireModuleView||(moduleGrants.length===1&&moduleGrants[0].canview===true));
  return Array.from({length:8},(_,i) => effectiveSectionRights({...inherited,view:inherited.view&&viewBoundary},state.denies,i+1));
}
