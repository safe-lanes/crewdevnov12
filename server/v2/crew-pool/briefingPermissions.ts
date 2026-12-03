import {sql} from "drizzle-orm";
import type {Request} from "express";
import {BRIEFING_ACTIONS,BRIEFING_RESOURCE,effectiveBriefingRights,noBriefingRights,
  type BriefingDenial,type BriefingRights} from "../../../shared/crew-briefing-permissions";
import {getDb} from "../db";
import {resolveRequestRole} from "../auth/roleResolutionService";

export async function roleBriefingPermissions(db:any,roleId:string) {
  const rows=(await db.execute(sql`SELECT a.canview,a.cancreate,a.canedit,a.candelete
    FROM adm_roleaccess_ac a
    JOIN adm_menumaster_ac m ON m.muid=a.menu_id AND m.is_active AND NOT coalesce(m.is_deleted,false)
    JOIN adm_rolemaster_ac r ON r.ruid=a.role_id AND r.is_active AND NOT coalesce(r.is_deleted,false)
    WHERE a.role_id=${roleId} AND m.name='Crew Database' AND NOT coalesce(a.is_deleted,false)`)).rows;
  const denies=(await db.execute(sql`SELECT resource_key AS resource,action FROM adm_crew_section_overrides
    WHERE role_id=${roleId} AND resource_key=${BRIEFING_RESOURCE} AND NOT is_deleted ORDER BY action`)).rows as BriefingDenial[];
  const source=Object.fromEntries(BRIEFING_ACTIONS.map(a=>[a,rows.length===1&&rows[0][`can${a}`]===true])) as BriefingRights;
  return {source,denies,effective:effectiveBriefingRights(source,denies)};
}
export async function requestBriefingPermissions(req:Request,db:any=getDb()) {
  const role=await resolveRequestRole(req,db);
  if(!role.ok)return {source:noBriefingRights(),denies:[] as BriefingDenial[],effective:noBriefingRights()};
  return roleBriefingPermissions(db,role.role.roleId);
}
