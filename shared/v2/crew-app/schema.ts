import { pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { auditColumns } from "../crew-pool/schema";

/** Changes sent from the crew mobile app; they reach the crew tables only when the office approves. */
export const appCrewPendingChanges = pgTable("app_crew_pending_changes", {
  id: serial("id").primaryKey(),
  pendingUuid: text("pending_uuid").notNull().unique(),
  /** Made by the app; the same submission sent twice is saved once. */
  operationUuid: text("operation_uuid").notNull(),
  domain: varchar("domain", { length: 255 }).notNull().default(""),
  crewUuid: text("crew_uuid").notNull(),
  section: text("section").notNull(),
  action: text("action").notNull(),
  /** The record being changed; null for a new record and for one-per-crew sections. */
  targetUuid: text("target_uuid"),
  targetLabel: text("target_label"),
  /** JSON: the changed fields only. */
  payload: text("payload").notNull().default("{}"),
  /** JSON: what those fields held when the change was sent. */
  previousValues: text("previous_values").notNull().default("{}"),
  /** JSON: CrewSubmissionStoredFile[]. */
  stagedAttachments: text("staged_attachments").notNull().default("[]"),
  status: text("status").notNull().default("pending"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  reviewedByUuid: text("reviewed_by_uuid"),
  reviewedByName: text("reviewed_by_name"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  rejectionReason: text("rejection_reason"),
  ...auditColumns,
});

export type CrewPendingChange = typeof appCrewPendingChanges.$inferSelect;
export type InsertCrewPendingChange = typeof appCrewPendingChanges.$inferInsert;
