import { pgTable, serial, text, boolean, timestamp, integer } from "drizzle-orm/pg-core";

export const auditColumns = {
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()),
  createdByUuid: text("created_by_uuid"),
  updatedByUuid: text("updated_by_uuid"),
  isDeleted: boolean("is_deleted").default(false),
  isSync: boolean("is_sync").default(false),
};

export const promoCriteriaMasterV2 = pgTable("promo_criteria_master_v2", {
  id: serial("id").primaryKey(),
  criteriaUuid: text("criteria_uuid").notNull().unique(),
  criteriaCode: text("criteria_code").notNull(),
  criteriaLabel: text("criteria_label").notNull(),
  section: text("section"),
  isParent: boolean("is_parent").default(false),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

export const promotionReviewsV2 = pgTable("promotion_reviews_v2", {
  id: serial("id").primaryKey(),
  reviewUuid: text("review_uuid").notNull().unique(),
  crewMemberId: text("crew_member_id").notNull(),
  promotionToRank: text("promotion_to_rank").notNull(),
  sourceRank: text("source_rank"),
  sourceRankUuid: text("source_rank_uuid"),
  targetRankUuid: text("target_rank_uuid"),
  selectedPosition: text("selected_position"),
  // Rank Master codes for the two names above; kept by database triggers (Rank ID conversion).
  promotionToRankCode: text("promotion_to_rank_code"),
  selectedPositionCode: text("selected_position_code"),
  selectedVesselTypeForA23b: text("selected_vessel_type_for_a2_3b"),
  promotionConfirmed: text("promotion_confirmed"),
  vesselAssigned: text("vessel_assigned"),
  promotionDate: text("promotion_date"),
  promotionTiming: text("promotion_timing"),
  partANotes: text("part_a_notes"),
  partBNotes: text("part_b_notes"),
  partCNotes: text("part_c_notes"),
  status: text("status").notNull().default("draft"),
  isLockForm: boolean("is_lock_form").notNull().default(false),
  formVersionId: integer("form_version_id"),
  formVersionUuid: text("form_version_uuid"),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

export const promoCriteriaStatusV2 = pgTable("promo_criteria_status_v2", {
  id: serial("id").primaryKey(),
  csUuid: text("cs_uuid").notNull().unique(),
  reviewUuid: text("review_uuid").notNull(),
  criteriaCode: text("criteria_code").notNull(),
  verifiedStatus: text("verified_status"),
  meetsStatus: text("meets_status"),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

export const promoCesTestsV2 = pgTable("promo_ces_tests_v2", {
  id: serial("id").primaryKey(),
  ctUuid: text("ct_uuid").notNull().unique(),
  reviewUuid: text("review_uuid").notNull(),
  testId: text("test_id"),
  description: text("description"),
  date: text("date"),
  minScore: text("min_score"),
  score: text("score"),
  result: text("result"),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

export const promoCriteriaCommentsV2 = pgTable("promo_criteria_comments_v2", {
  id: serial("id").primaryKey(),
  ccUuid: text("cc_uuid").notNull().unique(),
  reviewUuid: text("review_uuid").notNull(),
  criteriaCode: text("criteria_code").notNull(),
  commentId: text("comment_id"),
  commentUser: text("comment_user"),
  commentText: text("comment_text"),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

export const promoTrainingCommentsV2 = pgTable("promo_training_comments_v2", {
  id: serial("id").primaryKey(),
  tcUuid: text("tc_uuid").notNull().unique(),
  reviewUuid: text("review_uuid").notNull(),
  trainingRowId: text("training_row_id").notNull(),
  commentId: text("comment_id"),
  commentUser: text("comment_user"),
  commentText: text("comment_text"),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

export const promoTrainingNeedsV2 = pgTable("promo_training_needs_v2", {
  id: serial("id").primaryKey(),
  tnUuid: text("tn_uuid").notNull().unique(),
  reviewUuid: text("review_uuid").notNull(),
  trainingRowId: text("training_row_id"),
  training: text("training"),
  correspondingInDb: text("corresponding_in_db"),
  identifiedByUuid: text("identified_by_uuid"),
  category: text("category"),
  status: text("status"),
  completionDate: text("completion_date"),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

export const promoApprovalsV2 = pgTable("promo_approvals_v2", {
  id: serial("id").primaryKey(),
  apUuid: text("ap_uuid").notNull().unique(),
  reviewUuid: text("review_uuid").notNull(),
  approverId: text("approver_id"),
  date: text("date"),
  approver: text("approver"),
  status: text("status"),
  approval: text("approval"),
  comments: text("comments"),
  isFromPartA: boolean("is_from_part_a").default(false),
  isSelectedForSubmission: boolean("is_selected_for_submission").default(false),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

export const promoSuitabilityV2 = pgTable("promo_suitability_v2", {
  id: serial("id").primaryKey(),
  psUuid: text("ps_uuid").notNull().unique(),
  reviewUuid: text("review_uuid").notNull().unique(),
  vesselTypes: text("vessel_types").array().notNull().default([]),
  fleetGroups: text("fleet_groups").array().notNull().default([]),
  ...auditColumns,
});

// Execution ledger — durable, at-most-once record of an applied promotion.
// Keyed by review_uuid (unique) so the rank-propagation engine flips the rank
// exactly once per promotion and a future correction tool can reverse it.
export const promoExecutionLedgerV2 = pgTable("promo_execution_ledger_v2", {
  id: serial("id").primaryKey(),
  ledgerUuid: text("ledger_uuid").notNull().unique(),
  reviewUuid: text("review_uuid").notNull().unique(),
  crewMemberId: text("crew_member_id").notNull(),
  crewUuid: text("crew_uuid"),
  fromRank: text("from_rank"),
  toRank: text("to_rank").notNull(),
  // Rank Master codes for the two names above; kept by a database trigger (Rank ID conversion).
  fromRankCode: text("from_rank_code"),
  toRankCode: text("to_rank_code"),
  effectiveDate: text("effective_date"),
  promotionTiming: text("promotion_timing"),
  appliedByUuid: text("applied_by_uuid"),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

export const promoChecklistProgressV2 = pgTable("promo_checklist_progress_v2", {
  id: serial("id").primaryKey(),
  cpUuid: text("cp_uuid").notNull().unique(),
  reviewUuid: text("review_uuid").notNull(),
  sectionId: text("section_id").notNull(),
  assessmentPointId: text("assessment_point_id").notNull(),
  completed: boolean("completed").default(false),
  sectionTitle: text("section_title"),
  assessmentPointText: text("assessment_point_text"),
  verifierName: text("verifier_name"),
  verifierRank: text("verifier_rank"),
  // Rank Master code for the rank text beside it; kept by a database trigger (Rank ID conversion).
  verifierRankCode: text("verifier_rank_code"),
  date: text("date"),
  verificationsData: text("verifications_data"),
  commentsData: text("comments_data"),
  deprecatedAttachmentsData: text("deprecated_attachments_data"),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

// One verification of a checklist point (PRD-14). Replaces the JSON list in
// promo_checklist_progress_v2.verifications_data, so two sessions adding one
// each both keep theirs.
export const promoChecklistVerificationsV2 = pgTable("promo_checklist_verifications_v2", {
  id: serial("id").primaryKey(),
  cvUuid: text("cv_uuid").notNull().unique(),
  checklistProgressUuid: text("checklist_progress_uuid").notNull(),
  verifierName: text("verifier_name"),
  verifierRank: text("verifier_rank"),
  date: text("date"),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

// One comment of a checklist point (PRD-14). A verification also leaves an
// empty-text comment linked to it by verification_uuid.
export const promoChecklistCommentsV2 = pgTable("promo_checklist_comments_v2", {
  id: serial("id").primaryKey(),
  cmUuid: text("cm_uuid").notNull().unique(),
  checklistProgressUuid: text("checklist_progress_uuid").notNull(),
  verificationUuid: text("verification_uuid"),
  commentUser: text("comment_user"),
  commentRank: text("comment_rank"),
  commentText: text("comment_text"),
  date: text("date"),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});

export const promoChecklistAttachmentsV2 = pgTable("promo_checklist_attachments_v2", {
  id: serial("id").primaryKey(),
  attUuid: text("att_uuid").notNull().unique(),
  checklistProgressUuid: text("checklist_progress_uuid").notNull(),
  fileName: text("file_name").notNull(),
  filePath: text("file_path").notNull(),
  fileSize: text("file_size"),
  fileType: text("file_type"),
  sortOrder: integer("sort_order").default(0),
  ...auditColumns,
});
