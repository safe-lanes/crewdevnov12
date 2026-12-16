import { z } from "zod";
import type {
  CrewListName,
  CrewSectionDefinition,
  CrewSectionKey,
  CrewSubmissionAction,
  CrewSubmissionStatus,
} from "./sections";

export type CrewFieldValues = Record<string, string | null>;
export interface CrewListOption { value: string; label: string }

/** GET /crew-mobile/forms: everything the app needs to draw the edit forms. */
export interface CrewForms {
  sections: Record<CrewSectionKey, CrewSectionDefinition>;
  lists: Record<CrewListName, CrewListOption[]>;
}

export const MAX_SUBMISSION_FILES = 3;

export const submitCrewChangeSchema = z.object({
  operationUuid: z.string().uuid(),
  section: z.string().max(50),
  action: z.enum(["create", "update", "delete"]),
  targetUuid: z.string().max(100).nullish(),
  values: z.record(z.string().max(50), z.string().max(2000).nullable()).default({}),
  files: z
    .array(z.object({ fileName: z.string().trim().min(1).max(200), data: z.string().min(1) }).strict())
    .max(MAX_SUBMISSION_FILES)
    .default([]),
}).strict();
export type SubmitCrewChange = z.infer<typeof submitCrewChangeSchema>;

export const listSubmissionsQuerySchema = z.object({
  status: z.enum(["pending", "approved", "rejected", "withdrawn"]).default("pending"),
  section: z.string().max(50).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type ListSubmissionsQuery = z.infer<typeof listSubmissionsQuerySchema>;

export const approveSubmissionSchema = z.object({ overwriteOfficeChanges: z.boolean().default(false) }).strict();
export const rejectSubmissionSchema = z.object({
  reason: z.string().trim().min(3, "Please give a reason.").max(500),
}).strict();

export interface CrewSubmissionStoredFile {
  fileUuid: string;
  fileName: string;
  filePath: string;
  fileType: string;
  fileSize: string;
}

export interface CrewSubmissionChange {
  label: string;
  from: string | null;
  to: string | null;
  /** Set when the office changed this field after the crew member sent the change. */
  officeValue?: { value: string | null };
}

/** One submission, ready to show: labels and names are already resolved. */
export interface CrewSubmission {
  pendingUuid: string;
  section: string;
  sectionTitle: string;
  action: CrewSubmissionAction;
  targetUuid: string | null;
  /** Which record, e.g. "Passport". */
  recordLabel: string | null;
  status: CrewSubmissionStatus;
  changes: CrewSubmissionChange[];
  files: Array<{ fileUuid: string; fileName: string; fileType: string }>;
  submittedAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
}

export interface OfficeCrewSubmission extends CrewSubmission {
  crewUuid: string;
  crewName: string;
  empNo: string | null;
  reviewedByName: string | null;
}

export interface OfficeCrewSubmissionList {
  data: OfficeCrewSubmission[];
  total: number;
  page: number;
  pageSize: number;
}

/** Name and email changes, so the page can also update the crew member's SAIL login. */
export interface ApproveSubmissionResult {
  crewUuid: string;
  profile: { email?: string | null };
}
