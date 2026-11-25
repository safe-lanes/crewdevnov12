import type { Request } from "express";
import { getDb } from "../db";
import { authorizeAttachmentMenu,AttachmentAccessError } from "../shared/attachmentAccess";
import { roleSectionPermissions } from "./sectionPermissions";
import { recruitmentStatusTabs } from "../../../shared/recruitment-screening-access.mjs";
export async function b5VisibleStatuses(req:Request):Promise<string[]> {
  let role;
  try {const access=await authorizeAttachmentMenu(req,"Recruitment");if(access.ship)return [];role=access.role;}
  catch(error){if(error instanceof AttachmentAccessError&&error.status===403)return [];throw error;}
  const state=await roleSectionPermissions(getDb(),role.roleId);
  if(state.denies.some(d=>d.resource==="recruitment.part_b.b5"&&d.action==="view"))return [];
  return Object.entries(recruitmentStatusTabs as Record<string,readonly string[]>)
    .filter(([tab])=>state.tabs[tab]?.view).flatMap(([,statuses])=>statuses);
}
export async function c3VisibleStatuses(req:Request):Promise<string[]> {
  let role;
  try {const access=await authorizeAttachmentMenu(req,"Recruitment");if(access.ship)return [];role=access.role;}
  catch(error){if(error instanceof AttachmentAccessError&&error.status===403)return [];throw error;}
  const state=await roleSectionPermissions(getDb(),role.roleId);
  if(state.denies.some(d=>d.resource==="recruitment.part_c.c3"&&d.action==="view"))return [];
  return Object.entries(recruitmentStatusTabs as Record<string,readonly string[]>)
    .filter(([tab])=>state.tabs[tab]?.view).flatMap(([,statuses])=>statuses);
}
