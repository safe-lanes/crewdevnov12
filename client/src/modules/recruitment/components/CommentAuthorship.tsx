import { useId, useState } from "react";
import { Info } from "lucide-react";
import { formatDate } from "@/utils/format";

export const legacyCommentExplanation = "Recorded before authorship was verified by sign-in.";
export function LegacyCommentInfo() {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <span className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
    <button type="button" aria-label="About this legacy comment" aria-describedby={open ? id : undefined}
      className="inline-flex rounded p-0.5 text-gray-400 hover:text-gray-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
      onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onClick={() => setOpen(true)}
      onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); } }}>
      <Info aria-hidden="true" className="h-3.5 w-3.5" />
    </button>
    {open && <span id={id} role="tooltip" className="absolute bottom-full left-0 z-50 mb-1 w-64 rounded border bg-white px-3 py-2 text-xs font-normal text-gray-700 shadow-md">
      {legacyCommentExplanation}
    </span>}
  </span>;
}
function recordedTime(value: unknown) {
  if (!value) return "";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return `${formatDate(String(value))} ${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")} UTC`;
}
export function CommentAuthorship({ comment }: { comment: Record<string, any> }) {
  const verified = Boolean(comment.authorUuid && comment.authorName && comment.authorDesignation && comment.authoredAt);
  const saved = Boolean(comment.commentUuid || comment.authorshipRecorded || "userUuid" in comment);
  return <span className="inline-flex flex-wrap items-center gap-1">
    <span>{verified ? `${comment.authorName}, ${comment.authorDesignation}` : saved ? comment.legacyDisplay ?? comment.userUuid ?? comment.user ?? "Not recorded" : "Author recorded when saved"}</span>
    {verified ? <span>on {recordedTime(comment.authoredAt)}</span>
      : saved ? <LegacyCommentInfo /> : null}
    {comment.editedAt && <span className="basis-full text-xs text-muted-foreground">
      Edited by {comment.editorName || "Not recorded"}, {comment.editorDesignation || "designation not recorded"} on {recordedTime(comment.editedAt)}
    </span>}
  </span>;
}
