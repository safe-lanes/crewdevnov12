import type { Request } from "express";
import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { authorizeAttachmentMenu, AttachmentAccessError } from "../shared/attachmentAccess";
import { roleSectionPermissions } from "./sectionPermissions";
import { recruitmentStatusTabs } from "../../../shared/recruitment-screening-access.mjs";

/** Resolve once, then pass the scope into SQL. This never grants another module. */
export async function recruitmentSectionReadScope(req: Request, resource: string) {
  try {
    const { role, ship } = await authorizeAttachmentMenu(req, "Recruitment");
    if (ship) return { statuses: [] as string[], partA: false };
    const state = await roleSectionPermissions(getDb(), role.roleId);
    const denied = (key: string) => state.denies.some(d => d.resource === key && d.action === "view");
    return {
      statuses: denied(resource) ? [] : Object.entries(recruitmentStatusTabs)
        .filter(([tab]) => state.tabs[tab]?.view).flatMap(([, statuses]) => [...statuses]),
      partA: !denied("recruitment.part_a"),
    };
  } catch (error) {
    // An unavailable Recruitment source must not hide unrelated Training sources.
    if (error instanceof AttachmentAccessError && error.status === 403)
      return { statuses: [] as string[], partA: false };
    throw error;
  }
}

/** An EXISTS predicate prevents materialising submissions for a hidden candidate. */
export function interviewCandidatePredicate(statuses: string[]) {
  return sql`EXISTS (SELECT 1 FROM recruitment_candidates_v2 rc
    WHERE rc.rec_can_uuid=crew_interview_submissions.rec_can_uuid
      AND NOT coalesce(rc.is_deleted,false)
      AND rc.status=ANY(${sql.param(statuses)}::text[]))`;
}
