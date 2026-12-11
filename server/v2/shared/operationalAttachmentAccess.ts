import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { attachmentGuard, authorizeAttachment, AttachmentAccessError, type AttachmentOwner } from "./attachmentAccess";
import {
  hasCrewListArchivedView,
  hasHandoverPermission,
  hasVesselScopeForPlanning,
  isFullyArchivedPlanningRow,
} from "../vessel/utils/archivedAccess";

export const planningAttachmentOwner: AttachmentOwner = {
  table: "vessel_planning_attachments_v2", key: "plan_uuid",
  parent: "vessel_planning_v2", parentKey: "plan_uuid",
  menu: "Handover", subject: "vessel", subjectColumn: "vessel_uuid",
};
export const planningAttachmentAccess = attachmentGuard(async req => {
  if (!["GET", "HEAD"].includes(req.method)) return;
  const raw = req.path.match(/^\/planning\/attachments\/([^/]+)\/raw\/?$/i);
  if (raw) {
    if (!(await hasHandoverPermission(req, "view"))) {
      throw new AttachmentAccessError(403);
    }
    const attUuid = decodeURIComponent(raw[1]);
    const rows = (await getDb().execute(sql`
      SELECT p.vessel_uuid AS "vesselUuid", p.is_archived AS "isArchived", p.reliever_crew_uuid AS "relieverCrewUuid", p.is_reliever_archived AS "isRelieverArchived"
      FROM vessel_planning_attachments_v2 a
      JOIN vessel_planning_v2 p ON p.plan_uuid = a.plan_uuid
      WHERE a.att_uuid = ${attUuid} AND NOT coalesce(a.is_deleted, false) AND NOT coalesce(p.is_deleted, false)
      LIMIT 1
    `)).rows as Array<{ vesselUuid: string; isArchived: boolean | null; relieverCrewUuid: string | null; isRelieverArchived: boolean | null }>;
    if (!rows[0]) throw new AttachmentAccessError(404);
    if (!(await hasVesselScopeForPlanning(req, rows[0].vesselUuid))) {
      throw new AttachmentAccessError(403);
    }
    if (isFullyArchivedPlanningRow(rows[0]) && !(await hasCrewListArchivedView(req))) {
      throw new AttachmentAccessError(403);
    }
    return;
  }
  const list = req.path.match(/^\/planning\/([^/]+)\/attachments\/?$/i);
  if (list) {
    if (!(await hasHandoverPermission(req, "view"))) {
      throw new AttachmentAccessError(403);
    }
    const planUuid = decodeURIComponent(list[1]);
    const rows = (await getDb().execute(sql`
      SELECT vessel_uuid AS "vesselUuid", is_archived AS "isArchived", reliever_crew_uuid AS "relieverCrewUuid", is_reliever_archived AS "isRelieverArchived"
      FROM vessel_planning_v2
      WHERE plan_uuid = ${planUuid} AND NOT coalesce(is_deleted, false)
      LIMIT 1
    `)).rows as Array<{ vesselUuid: string; isArchived: boolean | null; relieverCrewUuid: string | null; isRelieverArchived: boolean | null }>;
    if (!rows[0]) throw new AttachmentAccessError(404);
    if (!(await hasVesselScopeForPlanning(req, rows[0].vesselUuid))) {
      throw new AttachmentAccessError(403);
    }
    if (isFullyArchivedPlanningRow(rows[0]) && !(await hasCrewListArchivedView(req))) {
      throw new AttachmentAccessError(403);
    }
  }
});

export const drugAlcoholAttachmentOwner: AttachmentOwner = {
  table: "da_attachments_v2", key: "test_record_uuid",
  parent: "da_test_records_v2", parentKey: "da_uuid",
  menu: "Drugs Alcohol", subject: "vessel", subjectColumn: "vessel_id",
};
export const drugAlcoholAttachmentAccess = attachmentGuard(async req => {
  if (!["GET", "HEAD"].includes(req.method)) return;
  const raw = req.path.match(/^\/attachments\/([^/]+)\/raw\/?$/i);
  if (raw) { await authorizeAttachment(req, drugAlcoholAttachmentOwner, decodeURIComponent(raw[1])); return; }
  const list = req.path.match(/^\/attachments\/([^/]+)\/?$/i);
  if (list) await authorizeAttachment(req, drugAlcoholAttachmentOwner, decodeURIComponent(list[1]), true);
});

export const promotionAttachmentOwner: AttachmentOwner = {
  table: "promo_checklist_attachments_v2", key: "checklist_progress_uuid",
  via: { table: "promo_checklist_progress_v2", key: "cp_uuid", parentKey: "review_uuid" },
  parent: "promotion_reviews_v2", parentKey: "review_uuid",
  menu: "Promotions", subjectColumn: "crew_member_id", crewKey: "emp_no",
};
export const promotionAttachmentAccess = attachmentGuard(async req => {
  if (!["GET", "HEAD"].includes(req.method)) return;
  const raw = req.path.match(/^\/attachments\/([^/]+)\/raw\/?$/i);
  if (raw) await authorizeAttachment(req, promotionAttachmentOwner, decodeURIComponent(raw[1]));
});
