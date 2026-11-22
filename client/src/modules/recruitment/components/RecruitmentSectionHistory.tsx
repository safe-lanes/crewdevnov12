import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock3, ExternalLink, FileText, Paperclip, RotateCw } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/utils/format";
import { SubmissionLine, type SubmissionStampFields } from "./SubmissionLine";
import {
  screeningHistoryKey,
  screeningRequest,
  type ScreeningHistory,
  type ScreeningSnapshot,
  type ScreeningSubmissionEntry,
} from "../lib/screeningApi";

type Props = {
  candidateUuid: string;
  section: number;
  stamp?: SubmissionStampFields;
  localChanged: boolean;
};

const ANSWER_LABELS: Record<string, string> = {
  ageMeetsCriteria: "Age meets criteria",
  b1AgeMeetsCriteria: "Age meets criteria",
  rankMeetsCriteria: "Rank meets criteria",
  b1RankMeetsCriteria: "Rank meets criteria",
  certificatesValid: "Certificates valid",
  b1CertificatesValid: "Certificates valid",
  shortlisted: "Shortlisted",
  b1Shortlisted: "Shortlisted",
  referencesCompleted: "References completed",
  b2ReferencesCompleted: "References completed",
  employerFeedback: "Employer feedback",
  b2EmployerFeedback: "Employer feedback",
  checksCompleted: "Checks completed",
  b3ChecksCompleted: "Checks completed",
  results: "Results",
  b3Results: "Results",
  certificatesAuthenticated: "Certificates authenticated",
  b4CertificatesAuthenticated: "Certificates authenticated",
  b4Results: "Results",
  testsCompleted: "Tests completed",
  b5TestsCompleted: "Tests completed",
  interviewCompleted: "Interview completed",
  b6InterviewCompleted: "Interview completed",
  b7TrainingNeeds: "Training needs",
  b8Shortlisted: "Shortlisted",
  selectedApproverUuids: "Selected approvers",
  selectedApproversForSubmission: "Selected approvers",
  sectionComment: "Section comment",
};

const FIELD_LABELS: Record<string, string> = {
  date: "Date",
  refDate: "Date",
  interviewDate: "Interview date",
  testDate: "Test date",
  authDate: "Date authenticated",
  checkDate: "Date checked",
  dueDate: "Due date",
  scheduledDate: "Scheduled date",
  nameDesignation: "Name and designation",
  contactInfo: "Contact information",
  contactPerson: "Contact person",
  contactNumber: "Contact number",
  employerName: "Employer",
  feedback: "Feedback",
  rating: "Rating",
  authority: "Authority",
  certificate: "Certificate",
  certificateName: "Certificate",
  issuingAuthority: "Issuing authority",
  verificationResult: "Verification result",
  subject: "Subject",
  score: "Score",
  result: "Result",
  testType: "Test",
  interviewType: "Interview type",
  interviewer: "Interviewer",
  interviewerName: "Interviewer",
  interviewerUuid: "Interviewer",
  status: "Status",
  comments: "Comments",
  remarks: "Remarks",
  training: "Training",
  trainingName: "Training",
  category: "Category",
  identifiedBy: "Identified by",
  identifiedByUuid: "Identified by",
  provider: "Provider",
  source: "Source",
  information: "Information",
  response: "Response",
  approverName: "Approver",
  approverRole: "Approver role",
  approvalDate: "Approval date",
  decision: "Decision",
  approval: "Approval",
  fieldKey: "For",
  commentText: "Comment",
  userUuid: "Commented by",
  submittedByName: "Submitted by",
  submittedByDesignation: "Designation",
  submittedAt: "Submitted on",
  fileName: "File",
  fileType: "File type",
  fileSize: "File size",
};

function humanLabel(value: string): string {
  if (FIELD_LABELS[value]) return FIELD_LABELS[value];
  if (ANSWER_LABELS[value]) return ANSWER_LABELS[value];
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b(uuid|id)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^./, letter => letter.toUpperCase()) || "Details";
}

function readableDate(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "Not recorded";
  const formatted = formatDate(value);
  if (formatted) return formatted;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString();
}
function readableTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return `${readableDate(value)} ${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")} UTC`;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function capturedLabel(uuid: string, labels: ScreeningSnapshot["labels"]): string {
  const label = labels?.[uuid];
  if (!label?.name) return "Not recorded";
  return [label.name, label.designation].filter(Boolean).join(", ");
}

function displayValue(value: unknown, labels: ScreeningSnapshot["labels"]): string {
  if (value === null || value === undefined || value === "") return "Not recorded";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    if (isUuid(value)) return capturedLabel(value, labels);
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(item => displayValue(item, labels)).filter(Boolean).join(", ") || "Not recorded";
  }
  return "See recorded details";
}

function isApproverAnswer(key: string): boolean {
  return key === "selectedApproverUuids" || key === "selectedApproversForSubmission";
}

function isDateField(key: string): boolean {
  return /(^date$|date$|At$|_at$)/i.test(key);
}

function DetailRows({
  values,
  labels,
  omit = [],
}: {
  values: Record<string, unknown>;
  labels: ScreeningSnapshot["labels"];
  omit?: string[];
}) {
  const actorFields = new Set(["userUuid", "interviewerUuid", "identifiedByUuid", "approverUuid"]);
  const rows = Object.entries(values).filter(([key]) =>
    !omit.includes(key) && !["id", "serverId", "sortOrder", "_sectionLabel"].includes(key)
    && (!key.endsWith("Uuid") || actorFields.has(key)));
  if (!rows.length) return <p className="text-sm text-muted-foreground">No details recorded.</p>;
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {rows.map(([key, value]) => {
        const approverValues = isApproverAnswer(key) && Array.isArray(value) ? value : null;
        return (
          <div key={key} className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{humanLabel(key)}</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground">
              {approverValues
                ? approverValues.map(item => typeof item === "string" ? capturedLabel(item, labels) : "Not recorded").join(", ") || "Not recorded"
                : isDateField(key) && typeof value === "string"
                  ? readableDate(value)
                  : displayValue(value, labels)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function FrozenSnapshot({ snapshot, candidateUuid, section, submissionUuid }: {
  snapshot: ScreeningSnapshot;
  candidateUuid: string;
  section: number;
  submissionUuid: string;
}) {
  const [attachmentError, setAttachmentError] = useState("");
  const labels = snapshot.labels || {};

  async function openAttachment(attUuid: string) {
    const popup = window.open("", "_blank");
    if (!popup) {
      setAttachmentError("Allow pop-ups to open this attachment.");
      return;
    }
    popup.opener = null;
    popup.document.title = "Opening attachment";
    popup.document.body.textContent = "Opening attachment…";
    setAttachmentError("");
    try {
      const url = `/api/v2/recruitment/candidates/${encodeURIComponent(candidateUuid)}/screening/b${section}/history/${encodeURIComponent(submissionUuid)}/attachments/${encodeURIComponent(attUuid)}`;
      const response = await fetch(url);
      if (!response.ok) throw new Error("Attachment could not be opened. Try again.");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      popup.location.href = objectUrl;
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch {
      popup.close();
      setAttachmentError("Attachment could not be opened. Try again, or ask your administrator to check your access.");
    }
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="snapshot-answers-heading">
        <h3 id="snapshot-answers-heading" className="mb-3 text-sm font-semibold">Recorded answers</h3>
        <DetailRows values={snapshot.answers || {}} labels={labels} />
      </section>

      {snapshot.rows?.map((row, index) => (
        <section key={index} aria-label={`Recorded details ${index + 1}`}>
          <h3 className="mb-3 text-sm font-semibold">{row._sectionLabel ? String(row._sectionLabel) : `Recorded details ${index + 1}`}</h3>
          <DetailRows values={row} labels={labels} omit={["_sectionLabel", "id", "serverId", "sortOrder"]} />
        </section>
      ))}

      {snapshot.comments?.length > 0 && (
        <section aria-labelledby="snapshot-comments-heading">
          <h3 id="snapshot-comments-heading" className="mb-3 text-sm font-semibold">Comments</h3>
          <ul className="space-y-2">
            {snapshot.comments.map((comment, index) => (
              <li key={index} className="rounded-md border bg-muted/30 px-3 py-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    {comment.fieldKey ? humanLabel(String(comment.fieldKey)) : "Section comment"}
                  </span>
                  {typeof comment.userUuid === "string" && (
                    <span className="text-xs text-muted-foreground">{isUuid(comment.userUuid) ? capturedLabel(comment.userUuid, labels) : comment.userUuid}</span>
                  )}
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm">{displayValue(comment.commentText ?? comment.comment, labels)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {snapshot.legacyApprovers?.length > 0 && (
        <section aria-labelledby="snapshot-approvers-heading">
          <h3 id="snapshot-approvers-heading" className="mb-3 text-sm font-semibold">Approvals</h3>
          <div className="space-y-3">
            {snapshot.legacyApprovers.map((approver, index) => (
              <div key={index} className="rounded-md border px-3 py-3">
                <DetailRows values={approver} labels={labels} omit={["id", "serverId", "sortOrder", "appUuid"]} />
              </div>
            ))}
          </div>
        </section>
      )}

      {snapshot.attachments?.length > 0 && (
        <section aria-labelledby="snapshot-attachments-heading">
          <h3 id="snapshot-attachments-heading" className="mb-3 text-sm font-semibold">Attachments</h3>
          <ul className="space-y-2">
            {snapshot.attachments.map(attachment => (
              <li key={attachment.attUuid} className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2">
                <span className="flex min-w-0 items-center gap-2 text-sm">
                  <Paperclip aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{attachment.fileName || "Attachment"}</span>
                  {attachment.fileSize > 0 && <span className="shrink-0 text-xs text-muted-foreground">{Math.ceil(attachment.fileSize / 1024)} KB</span>}
                </span>
                  <Button type="button" variant="outline" size="sm" onClick={() => void openAttachment(attachment.attUuid)}>
                  <ExternalLink aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
                  Open
                </Button>
              </li>
            ))}
          </ul>
          {attachmentError && <p role="alert" className="mt-2 text-sm text-destructive">{attachmentError}</p>}
        </section>
      )}
    </div>
  );
}

export function RecruitmentSectionHistory({ candidateUuid, section, stamp, localChanged }: Props) {
  const [open, setOpen] = useState(false);
  const [selectedUuid, setSelectedUuid] = useState<string | null>(null);
  const history = useQuery({
    queryKey: screeningHistoryKey(candidateUuid, section),
    queryFn: () => screeningRequest<ScreeningHistory>(candidateUuid, section, "/history"),
    enabled: Boolean(candidateUuid),
    staleTime: 15000,
  });
  const entries = history.data?.entries || [];

  useEffect(() => {
    if (open && entries.length && (!selectedUuid || !entries.some(entry => entry.submissionUuid === selectedUuid))) {
      setSelectedUuid(entries[0].submissionUuid);
    }
    if (!open) setSelectedUuid(null);
  }, [open, entries, selectedUuid]);

  const detail = useQuery({
    queryKey: ["recruitment-section-history-entry", candidateUuid, section, selectedUuid],
    queryFn: () => screeningRequest<ScreeningSubmissionEntry>(
      candidateUuid,
      section,
      `/history/${encodeURIComponent(selectedUuid!)}`,
    ),
    enabled: Boolean(open && candidateUuid && selectedUuid),
  });

  const latest = entries[0];
  const latestVerified = Boolean(
    latest?.submittedByUuid &&
    latest.submittedByName &&
    latest.submittedByDesignation &&
    latest.submittedAt,
  );
  const showChanged = Boolean((history.data?.state?.changedSinceSubmitted || localChanged) && latestVerified);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <SubmissionLine stamp={stamp} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button type="button" variant="ghost" size="sm" data-testid={`button-b${section}-history`} className="h-7 gap-1.5 px-2 text-xs text-muted-foreground">
            <Clock3 aria-hidden="true" className="h-3.5 w-3.5" />
            History
          </Button>
        </DialogTrigger>
        <DialogContent className="flex max-h-[88dvh] max-w-3xl flex-col overflow-hidden p-0">
          <DialogHeader className="border-b px-5 py-4 pr-12 sm:px-6">
            <DialogTitle>Submission history · B{section}</DialogTitle>
            <DialogDescription>Each record preserves the content and names as they were at submission.</DialogDescription>
          </DialogHeader>
          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[230px_minmax(0,1fr)]">
            <aside aria-label="Submission records" className="max-h-44 overflow-y-auto border-b bg-muted/20 p-3 md:max-h-none md:border-b-0 md:border-r">
              {history.isLoading && (
                <div aria-label="Loading history" className="space-y-2 py-1">
                  <div className="h-12 animate-pulse rounded-md bg-muted" />
                  <div className="h-12 animate-pulse rounded-md bg-muted" />
                </div>
              )}
              {history.isError && (
                <div className="space-y-2 py-2">
                  <p role="alert" className="text-sm text-destructive">History could not be loaded.</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => void history.refetch()}>
                    <RotateCw aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" /> Retry
                  </Button>
                </div>
              )}
              {!history.isLoading && !history.isError && entries.length === 0 && (
                <p className="px-1 py-3 text-sm text-muted-foreground">No submission history is available.</p>
              )}
              {!history.isLoading && !history.isError && entries.length > 0 && (
                <ul className="space-y-1" aria-label="Available submissions">
                  {entries.map((entry, index) => (
                    <li key={entry.submissionUuid}>
                      <button
                        type="button"
                        aria-pressed={selectedUuid === entry.submissionUuid}
                        onClick={() => setSelectedUuid(entry.submissionUuid)}
                        className={`w-full rounded-md border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selectedUuid === entry.submissionUuid ? "border-primary/50 bg-primary/5" : "border-transparent hover:bg-muted"}`}
                      >
                        <span className="block text-sm font-medium">Submission {entry.sequence || entries.length - index}</span>
                        <span className="mt-1 block text-xs text-muted-foreground">{entry.submittedByName || "Not recorded"}</span>
                        <span className="block text-xs text-muted-foreground">{readableTime(entry.submittedAt)}</span>
                        {!entry.hasSnapshot && <span className="mt-1 block text-xs font-medium text-amber-700">Content snapshot not recorded</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
            <main aria-label="Selected submission content" className="min-h-0 overflow-y-auto px-5 py-5 sm:px-6">
              {selectedUuid && detail.isLoading && (
                <div aria-label="Loading submission content" className="space-y-4">
                  <div className="h-5 w-2/5 animate-pulse rounded bg-muted" />
                  <div className="h-20 animate-pulse rounded-md bg-muted" />
                  <div className="h-28 animate-pulse rounded-md bg-muted" />
                </div>
              )}
              {selectedUuid && detail.isError && (
                <div className="space-y-2">
                  <p role="alert" className="text-sm text-destructive">This submission could not be opened.</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => void detail.refetch()}>
                    <RotateCw aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" /> Retry
                  </Button>
                </div>
              )}
              {!selectedUuid && !history.isLoading && !history.isError && entries.length > 0 && (
                <p className="text-sm text-muted-foreground">Choose a submission to view its preserved record.</p>
              )}
              {detail.data && (
                <article className="space-y-5">
                  <header className="border-b pb-4">
                    <div className="flex items-start gap-3">
                      <span className="rounded-md bg-muted p-2 text-muted-foreground"><FileText aria-hidden="true" className="h-4 w-4" /></span>
                      <div className="min-w-0">
                        <h2 className="font-semibold">{detail.data.submittedByName || "Not recorded"}</h2>
                        <p className="text-sm text-muted-foreground">{detail.data.submittedByDesignation || "Not recorded"}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Submitted {readableTime(detail.data.submittedAt)}</p>
                      </div>
                    </div>
                  </header>
                  {detail.data.snapshot ? (
                    detail.data.snapshot.schemaVersion === 1 ? (
                      <FrozenSnapshot snapshot={detail.data.snapshot} candidateUuid={candidateUuid} section={section} submissionUuid={detail.data.submissionUuid} />
                    ) : (
                      <p className="text-sm text-muted-foreground">This content snapshot version cannot be displayed.</p>
                    )
                  ) : (
                    <p className="rounded-md border border-dashed px-4 py-5 text-sm text-muted-foreground">Content snapshot not recorded</p>
                  )}
                </article>
              )}
            </main>
          </div>
        </DialogContent>
      </Dialog>
      {showChanged && (
        <span data-testid={`b${section}-changed-since-submission`} className="basis-full text-xs text-amber-800">
          Changed since submitted by {latest!.submittedByName} on {readableDate(latest!.submittedAt)}
        </span>
      )}
    </div>
  );
}

