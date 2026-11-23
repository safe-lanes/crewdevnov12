export interface ScreeningSubmissionEntry {
  submissionUuid: string;
  sequence: number;
  submittedByUuid: string;
  submittedByName: string;
  submittedByDesignation: string;
  submittedAt: string;
  origin: "SUBMISSION" | "VERIFIED_STAMP";
  hasSnapshot?: boolean;
  snapshotSha256?: string | null;
  snapshot?: ScreeningSnapshot | null;
}
export async function screeningCandidateRequest<T>(candidate:string,suffix:"access"|"export"):Promise<T>{
  const response=await fetch(`/api/v2/recruitment/candidates/${encodeURIComponent(candidate)}/screening/${suffix}`);
  if(!response.ok)throw Error("Screening access could not be checked. Reload the candidate and try again.");
  return response.json();
}
import type { ScreeningQuestionnaire } from "../../../../../shared/recruitment-screening-questions";

export interface ScreeningSnapshot {
  schemaVersion: number;
  section: number;
  answers: Record<string, unknown>;
  rows: Array<Record<string, unknown>>;
  comments: Array<Record<string, unknown>>;
  legacyApprovers: Array<Record<string, unknown>>;
  attachments: Array<{ attUuid: string; fileName: string; fileType: string; fileSize: number; sha256: string }>;
  labels: Record<string, { name: string; designation: string }>;
  questionnaire?: ScreeningQuestionnaire;
}
export interface ScreeningHistory {
  state: null | { changedSinceSubmitted: boolean; latestSubmissionUuid: string | null; contentRevision: string; submittedRevision: string | null };
  entries: ScreeningSubmissionEntry[];
}
export const screeningHistoryKey = (candidate: string, section: number) => ["recruitment-section-history", candidate, section];

/** Uses the application's existing authenticated fetch; never adds browser audit identity. */
export async function screeningRequest<T>(candidate: string, section: number, suffix: string,
  options?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(`/api/v2/recruitment/candidates/${encodeURIComponent(candidate)}/screening/b${section}${suffix}`, {
    method: options?.method || "GET",
    headers: options?.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: options?.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    const message = typeof result?.message === "string" ? result.message : "This section could not be loaded or saved. Try again, or ask your administrator to check your access.";
    throw Error(message);
  }
  return response.json();
}
