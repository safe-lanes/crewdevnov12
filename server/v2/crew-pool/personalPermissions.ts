import type {Request} from "express";
import {sql} from "drizzle-orm";
import {getDb} from "../db";
import {resolveRequestRole} from "../auth/roleResolutionService";
import {PERSONAL_ACTIONS,PERSONAL_RESOURCE,effectivePersonalRights,noPersonalRights,
  type PersonalDenial,type PersonalRights} from "../../../shared/crew-personal-permissions";
import {vesselClassified} from "../../../shared/crew-write-policy.mjs";

export async function rolePersonalPermissions(db:any,roleId:string) {
  const rows=(await db.execute(sql`SELECT a.canview,a.cancreate,a.canedit,a.candelete
    FROM adm_roleaccess_ac a
    JOIN adm_menumaster_ac m ON m.muid=a.menu_id AND m.is_active AND NOT coalesce(m.is_deleted,false)
    JOIN adm_rolemaster_ac r ON r.ruid=a.role_id AND r.is_active AND NOT coalesce(r.is_deleted,false)
    WHERE a.role_id=${roleId} AND m.name='Crew Database' AND NOT coalesce(a.is_deleted,false)`)).rows;
  const denies=(await db.execute(sql`SELECT resource_key AS resource,action FROM adm_crew_section_overrides
    WHERE role_id=${roleId} AND resource_key=${PERSONAL_RESOURCE} AND NOT is_deleted ORDER BY action`)).rows as PersonalDenial[];
  const source=Object.fromEntries(PERSONAL_ACTIONS.map(a=>[a,rows.length===1&&rows[0][`can${a}`]===true])) as PersonalRights;
  return {source,denies,effective:effectivePersonalRights(source,denies)};
}
export async function requestPersonalPermissions(req:Request) {
  const role=await resolveRequestRole(req);
  if(!role.ok)return {source:noPersonalRights(),denies:[] as PersonalDenial[],effective:noPersonalRights()};
  const state=await rolePersonalPermissions(getDb(),role.role.roleId);
  if(vesselClassified(role.role.roleType,role.role.masterUserType))
    for(const action of ["create","edit","delete"] as const)state.effective[action]=false;
  return state;
}
