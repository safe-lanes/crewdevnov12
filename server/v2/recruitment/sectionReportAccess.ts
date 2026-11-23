import type { Request } from "express";
import { getDb } from "../db";
import { resolveRequestRole } from "../auth/roleResolutionService";
import { authorizeAttachmentMenu,AttachmentAccessError } from "../shared/attachmentAccess";
import { roleSectionPermissions } from "./sectionPermissions";
import { recruitmentStatusTabs } from "../../../shared/recruitment-screening-access.mjs";
export async function b5VisibleStatuses(req:Request):Promise<string[]> {
  try { await authorizeAttachmentMenu(req,"Recruitment"); }
  catch(error){if(error instanceof AttachmentAccessError&&error.status===403)return [];throw error;}
  const role=await resolveRequestRole(req);if(!role.ok)return [];
  const state=await roleSectionPermissions(getDb(),role.role.roleId);
  if(state.denies.some(d=>d.resource==="recruitment.part_b.b5"&&d.action==="view"))return [];
  return Object.entries(recruitmentStatusTabs as Record<string,string>).filter(([,tab])=>state.tabs[tab]?.view).map(([status])=>status);
}
