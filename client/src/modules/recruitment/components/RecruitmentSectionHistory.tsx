import { useEffect, useState } from "react";
import { CommentAuthorship } from "./CommentAuthorship";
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
import { screeningQuestionnaires, type ScreeningQuestionnaire } from "../../../../../shared/recruitment-screening-questions";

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
function unanswered(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === "string" && !value.trim())
    || (Array.isArray(value) && value.length === 0);
}

function isInternalIdField(key: string): boolean {
  return ["id", "serverId", "sortOrder", "_sectionLabel", "b1Uuid", "b2Uuid", "b3Uuid", "b4Uuid", "b5Uuid", "b6Uuid", "b7Uuid", "b8Uuid", "recCanUuid", "intUuid", "appUuid", "attUuid",
    "refUuid", "authUuid", "certUuid", "testUuid", "trainItemUuid", "commentUuid"].includes(key);
}

function capturedLabel(uuid: string, labels: ScreeningSnapshot["labels"]): string {
  const label = labels?.[uuid];
  if (!label?.name) return "Not recorded";
  return [label.name, label.designation].filter(Boolean).join(", ");
}

function capturedActorValue(value: unknown, labels: ScreeningSnapshot["labels"]): string {
  if (typeof value === "string") return isUuid(value) ? capturedLabel(value, labels) : "Not recorded";
  if (Array.isArray(value)) return value.map(item => typeof item === "string" && isUuid(item) ? capturedLabel(item, labels) : "Not recorded").join(", ") || "Not recorded";
  return "Not recorded";
}

const ACTOR_NAME_FIELDS: Record<string, string> = {
  approverName: "approverUuid",
  approverRole: "approverUuid",
  interviewer: "interviewerUuid",
  interviewerName: "interviewerUuid",
  identifiedBy: "identifiedByUuid",
  userName: "userUuid",
  userDesignation: "userUuid",
  submittedByName: "submittedByUuid",
  submittedByDesignation: "submittedByUuid",
  createdBy: "createdByUuid",
  createdByName: "createdByUuid",
};

function capturedActorFieldValue(key: string, value: unknown, record: Record<string, unknown>, labels: ScreeningSnapshot["labels"]): string | null {
  if (key.endsWith("Uuid")) return capturedActorValue(value, labels);
  const uuidKey = ACTOR_NAME_FIELDS[key];
  return uuidKey ? capturedActorValue(record[uuidKey], labels) : null;
}

function frozenDisplayValue(value: unknown, labels: ScreeningSnapshot["labels"], valueLabels: ScreeningQuestionnaire["valueLabels"]): string {
  if (value === null || value === undefined || value === "") return "Not recorded";
  if (typeof value === "boolean") return valueLabels[value ? "yes" : "no"] || (value ? "Yes" : "No");
  if (typeof value === "string") {
    if (Object.prototype.hasOwnProperty.call(valueLabels, value)) return valueLabels[value];
    if (isUuid(value)) return capturedLabel(value, labels);
    return value;
  }
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(item => frozenDisplayValue(item, labels, valueLabels)).join(", ") || "Not recorded";
  if (typeof value === "object") {
    const details = Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !isInternalIdField(key))
      .map(([key, nested]) => `${humanLabel(key)}: ${key.endsWith("Uuid")
        ? capturedActorValue(nested, labels)
        : frozenDisplayValue(nested, labels, valueLabels)}`);
    return details.join("; ") || "See recorded details";
  }
  return "See recorded details";
}

function keyLabel(questionnaire: ScreeningQuestionnaire, key: string): string | undefined {
  const question = questionnaire.questions.find(item =>
    item.key === key || item.commentKeys?.includes(key) || item.columns?.some(column => column.key === key));
  if (!question) return undefined;
  if (question.commentKeys?.includes(key)) return question.label;
  return question.columns?.find(column => column.key === key)?.label || question.label;
}

const LEGACY_ANSWER_ALIASES: Record<number, Record<string, string[]>> = {
  1: { ageMeetsCriteria: ["b1AgeMeetsCriteria"], rankMeetsCriteria: ["b1RankMeetsCriteria"], certificatesValid: ["b1CertificatesValid"], shortlisted: ["b1Shortlisted"] },
  2: { referencesCompleted: ["b2ReferencesCompleted"], employerFeedback: ["b2EmployerFeedback"] },
  3: { checksCompleted: ["b3ChecksCompleted"], results: ["b3Results"] },
  4: { certificatesAuthenticated: ["b4CertificatesAuthenticated"], results: ["b4Results"] },
  5: { testsCompleted: ["b5TestsCompleted"] },
  6: { interviewCompleted: ["b6InterviewCompleted"] },
  7: { trainingNeeds: ["b7TrainingNeeds"] },
  8: { shortlisted: ["b8Shortlisted"], selectedApproverUuids: ["selectedApproversForSubmission"] },
};

function QuestionnaireSnapshot({ snapshot, questionnaire, candidateUuid, section, submissionUuid, legacy = false }: {
  snapshot: ScreeningSnapshot;
  questionnaire: ScreeningQuestionnaire;
  candidateUuid: string;
  section: number;
  submissionUuid: string;
  legacy?: boolean;
}) {
  const labels = snapshot.labels || {};
  const answers = snapshot.answers || {};
  const comments = snapshot.comments || [];
  const rows = snapshot.rows || [];
  const renderedAnswers = new Set<string>();

  const answerKeyFor = (key: string) => {
    if (Object.prototype.hasOwnProperty.call(answers, key)) return key;
    if (!legacy) return key;
    return (LEGACY_ANSWER_ALIASES[snapshot.section]?.[key] || []).find(alias => Object.prototype.hasOwnProperty.call(answers, alias)) || key;
  };
  const answerContent = (key: string) => {
    const effectiveKey = answerKeyFor(key);
    renderedAnswers.add(effectiveKey);
    const value = answers[effectiveKey];
    const approvers = (key === "selectedApproverUuids" || effectiveKey === "selectedApproversForSubmission") && Array.isArray(value);
    return approvers
      ? value.map(item => typeof item === "string" ? capturedLabel(item, labels) : "Not recorded").join(", ") || "Not recorded"
      : frozenDisplayValue(value, labels, questionnaire.valueLabels || {});
  };

  const renderRowValue = (value: unknown, key: string) => {
    if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return "Not answered";
    if (typeof value === "string" && isDateField(key)) return readableDate(value);
    if (key === "status" || key === "result") return frozenDisplayValue(value, labels, questionnaire.valueLabels || {});
    // Course names, contact details and comments are literal recorded text,
    // not answer codes (a comment containing "yes" must stay "yes").
    return typeof value === "string" ? value || "Not recorded" : frozenDisplayValue(value, labels, {});
  };

  return (
    <div className="space-y-6">
      <section aria-labelledby="snapshot-answers-heading">
        <h3 id="snapshot-answers-heading" className="mb-3 text-sm font-semibold">Recorded answers</h3>
        <p className="mb-3 text-sm text-muted-foreground">{questionnaire.title}</p>
        <div className="space-y-3">
          {questionnaire.questions.map((question, index) => {
            const key = question.key;
            const effectiveKey = key ? answerKeyFor(key) : undefined;
            const hasAnswer = Boolean(effectiveKey && Object.prototype.hasOwnProperty.call(answers, effectiveKey)
              && !unanswered(answers[effectiveKey]));
            if (effectiveKey) renderedAnswers.add(effectiveKey);
            const value = hasAnswer ? answerContent(key!) : null;
            return (
              <div key={`${question.number}-${index}`} className="rounded-md border bg-muted/20 px-3 py-3">
                <h4 className="text-sm font-medium leading-snug">
                  {question.number && <span className="mr-2 font-semibold text-muted-foreground">{question.number} </span>}
                  {question.label}
                </h4>
                {key && (
                  <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-foreground">
                    {hasAnswer ? value : "Not answered"}
                  </p>
                )}
              </div>
            );
          })}
          {Object.entries(answers).filter(([key]) => !renderedAnswers.has(key) && !isInternalIdField(key)).map(([key, value]) => (
            <div key={key} className="min-w-0">
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{humanLabel(key)}</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-sm">{unanswered(value) ? "Not answered"
                : capturedActorFieldValue(key, value, answers, labels)
                  ?? frozenDisplayValue(value, labels, questionnaire.valueLabels || {})}</dd>
            </div>
          ))}
        </div>
      </section>

      {rows.map((row, index) => {
        const tableQuestion = questionnaire.questions.find(question => question.columns?.some(column => Object.prototype.hasOwnProperty.call(row, column.key)));
        const columns = tableQuestion?.columns || [];
        const tableRows = tableQuestion
          ? rows.filter(candidateRow => tableQuestion.columns!.some(column => Object.prototype.hasOwnProperty.call(candidateRow, column.key)))
          : [row];
        const firstTableRowIndex = tableQuestion
          ? rows.findIndex(candidateRow => tableQuestion.columns!.some(column => Object.prototype.hasOwnProperty.call(candidateRow, column.key)))
          : index;
        if (tableQuestion && firstTableRowIndex !== index) return null;
        const rowsWithExtras = tableRows.map(tableRow => Object.fromEntries(Object.entries(tableRow)
          .filter(([key]) => !columns.some(column => column.key === key) && !isInternalIdField(key))));
        const title = row._sectionLabel ? String(row._sectionLabel) : tableQuestion
          ? `${tableQuestion.number ? `${tableQuestion.number} ` : ""}${tableQuestion.label}`
          : `Recorded details ${index + 1}`;
        return (
          <section key={index} aria-label={title}>
            <h3 className="mb-3 text-sm font-semibold">{title}</h3>
            {columns.length > 0 && (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full min-w-[32rem] text-left text-sm">
                  <thead className="bg-muted/40 text-xs text-muted-foreground">
                    <tr>{columns.map(column => <th key={column.key} className="px-3 py-2 font-medium">{column.label}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y">
                    {tableRows.map((tableRow, rowIndex) => (
                      <tr key={rowIndex}>{columns.map(column => (
                        <td key={column.key} className="px-3 py-2 align-top whitespace-pre-wrap">
                          {Object.prototype.hasOwnProperty.call(tableRow, column.key) && !unanswered(tableRow[column.key])
                            ? capturedActorFieldValue(column.key, tableRow[column.key], tableRow, labels)
                              ?? renderRowValue(tableRow[column.key], column.key)
                            : "Not answered"}
                        </td>
                      ))}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {rowsWithExtras.some(extra => Object.keys(extra).length > 0) && (
              <div className="mt-3 space-y-3">
                {rowsWithExtras.filter(extra => Object.keys(extra).length > 0).map((extra, extraIndex) => (
                  <DetailRows key={extraIndex} values={extra} labels={labels} valueLabels={questionnaire.valueLabels} />
                ))}
              </div>
            )}
            {!columns.length && !rowsWithExtras.some(extra => Object.keys(extra).length > 0) && <p className="text-sm text-muted-foreground">No details recorded.</p>}
          </section>
        );
      })}

      {comments.length > 0 && (
        <section aria-labelledby="snapshot-comments-heading">
          <h3 id="snapshot-comments-heading" className="mb-3 text-sm font-semibold">Comments</h3>
          <ul className="space-y-2">
            {comments.map((comment, index) => {
              const fieldKey = comment.fieldKey ? String(comment.fieldKey) : "";
              return (
                <li key={index} className="rounded-md border bg-muted/30 px-3 py-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="text-xs font-medium text-muted-foreground">{fieldKey
                      ? keyLabel(questionnaire, fieldKey) || (isUuid(fieldKey) ? "Recorded question" : humanLabel(fieldKey))
                      : "Section comment"}</span>
                    <span className="text-xs text-muted-foreground"><CommentAuthorship comment={{ ...comment,
                      // Old snapshots may already contain frozen labels. Never
                      // replace them with a lookup against today's user master.
                      legacyDisplay: typeof comment.userUuid === "string" && isUuid(comment.userUuid)
                        ? capturedLabel(comment.userUuid, labels) : comment.userUuid }} /></span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-sm">{typeof (comment.commentText ?? comment.comment) === "string"
                    ? String(comment.commentText ?? comment.comment) : frozenDisplayValue(comment.commentText ?? comment.comment, labels, {})}</p>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {snapshot.legacyApprovers?.length > 0 && (
        <section aria-labelledby="snapshot-approvers-heading">
          <h3 id="snapshot-approvers-heading" className="mb-3 text-sm font-semibold">Approvals</h3>
          <div className="space-y-3">{snapshot.legacyApprovers.map((approver, index) => (
            <div key={index} className="rounded-md border px-3 py-3"><DetailRows values={approver} labels={labels} valueLabels={questionnaire.valueLabels} omit={["id", "serverId", "sortOrder", "appUuid"]} /></div>
          ))}</div>
        </section>
      )}

      {snapshot.attachments?.length > 0 && (
        <AttachmentList snapshot={snapshot} candidateUuid={candidateUuid} section={section} submissionUuid={submissionUuid} />
      )}
    </div>
  );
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
  valueLabels,
  omit = [],
}: {
  values: Record<string, unknown>;
  labels: ScreeningSnapshot["labels"];
  valueLabels?: ScreeningQuestionnaire["valueLabels"];
  omit?: string[];
}) {
  const rows = Object.entries(values).filter(([key]) => !omit.includes(key) && !isInternalIdField(key));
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
                  : capturedActorFieldValue(key, value, values, labels)
                    ?? (isDateField(key) && typeof value === "string"
                      ? readableDate(value)
                      : typeof value === "string" && ["comments", "commentText", "comment", "remarks", "training", "contactInfo", "nameDesignation", "authority", "certificate", "subject"].includes(key)
                      ? value || "Not answered"
                        : frozenDisplayValue(value, labels, valueLabels || {}))}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function AttachmentList({ snapshot, candidateUuid, section, submissionUuid }: {
  snapshot: ScreeningSnapshot;
  candidateUuid: string;
  section: number;
  submissionUuid: string;
}) {
  const [attachmentError, setAttachmentError] = useState("");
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
  if (!snapshot.attachments?.length) return null;
  return (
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
                    detail.data.snapshot.schemaVersion === 1 && detail.data.snapshot.questionnaire ? (
                      <QuestionnaireSnapshot snapshot={detail.data.snapshot} questionnaire={detail.data.snapshot.questionnaire}
                        candidateUuid={candidateUuid} section={section} submissionUuid={detail.data.submissionUuid} />
                    ) : detail.data.snapshot.schemaVersion === 1 && screeningQuestionnaires[section] ? (
                      <>
                        <p className="rounded-md border border-amber-300/60 bg-amber-50/60 px-3 py-2.5 text-sm text-amber-950">
                          Original question wording was not recorded. Current question labels are shown; recorded answers are unchanged.
                        </p>
                        <QuestionnaireSnapshot snapshot={detail.data.snapshot} questionnaire={screeningQuestionnaires[section]}
                          candidateUuid={candidateUuid} section={section} submissionUuid={detail.data.submissionUuid} legacy />
                      </>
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

