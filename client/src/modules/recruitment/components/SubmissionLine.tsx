import { useId, useState } from "react";
import { Info } from "lucide-react";
import { formatDate } from "@/utils/format";

export interface SubmissionStampFields {
  submittedByUuid?: string | null;
  legacySubmittedBy?: string | null;
  submittedByName?: string | null;
  submittedByDesignation?: string | null;
  submittedAt?: string | null;
  submittedDate?: string | null;
  submitSection?: boolean;
}
export const legacySubmissionExplanation = "Recorded before submissions were verified by sign-in.";
export function submissionDisplay(stamp?: SubmissionStampFields) {
  const verified = !!(stamp?.submittedByUuid && stamp.submittedByName && stamp.submittedByDesignation && stamp.submittedAt);
  return {
    by: verified ? `${stamp!.submittedByName}, ${stamp!.submittedByDesignation}` : stamp?.legacySubmittedBy || "",
    date: (verified ? stamp!.submittedAt : stamp?.submittedDate) || "",
    legacy: !verified && !!(stamp?.legacySubmittedBy || stamp?.submittedDate),
  };
}
export function SubmissionLine({ stamp }: { stamp?: SubmissionStampFields }) {
  const { by, date, legacy } = submissionDisplay(stamp);
  const [open,setOpen] = useState(false);
  const id = useId();
  if (!by && !date) return <span className="text-gray-400">Not yet submitted</span>;
  return <span className="inline-flex items-center gap-1" data-testid="submission-line">
    <span><span className="font-medium">Submitted by:</span> {by}
      {date && ` on ${formatDate(date) || date}`}</span>
    {legacy && <span className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-label="About this legacy submission" aria-describedby={open ? id : undefined}
        className="inline-flex rounded p-0.5 text-gray-400 hover:text-gray-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
        data-testid="legacy-submission-info" onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)} onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); } }}>
        <Info aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
      {open && <span id={id} role="tooltip" className="absolute bottom-full left-0 z-50 mb-1 w-64 rounded border bg-white px-3 py-2 text-xs font-normal text-gray-700 shadow-md">
        {legacySubmissionExplanation}
      </span>}
    </span>}
  </span>;
}
