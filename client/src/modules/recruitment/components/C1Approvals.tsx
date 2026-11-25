import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Clock3, Info, Plus, RotateCw, Trash2 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { SectionRights } from "@shared/recruitment-section-permissions";

type Approval = {
  id: number | string; approvalUuid: string; approverUuid: string | null;
  assignedName: string | null; assignedDesignation: string | null; assignedAt: string | null;
  approvalDate: string | null; status: string | null; approvalResult: string | null; comments: string | null;
  decisionByName: string | null; decisionByDesignation: string | null; decidedAt: string | null;
  decisionSequence: number | null; replacesApprovalUuid: string | null; replacementReason: string | null;
};
type EligibleUser = { uuid: string; name: string; designation: string };
type HistoryEntry = {
  sequenceNumber: number; actorName: string; actorDesignation: string; submittedAt: string;
  previousDecision: { approvalDate?: string | null; status?: string | null; approvalResult?: string | null; comments?: string | null } | null;
  newDecision: { approvalDate?: string | null; status?: string | null; approvalResult?: string | null; comments?: string | null } | null;
};
type NominationPreview = {
  additions: Array<{ uuid: string; name: string }>;
  removals: Approval[];
  retainedDecisions: Approval[];
  legacyRows: Approval[];
};
type Decision = { approvalResult: string; status: string; comments: string };
type Props = {
  candidate: string; rights: SectionRights; actorUuid: string | null; onChanged?: () => void;
  canUseNoAssigneeFallback?: boolean;
  canPreviewNominations?: boolean;
  sectionLabel?: string;
  permissionScope?: string;
};
const base = (candidate: string) => `/api/v2/recruitment/candidates/${encodeURIComponent(candidate)}/approvals`;
const approvalKey = (candidate: string, scope: string) => ["recruitment-c1-approvals", candidate, scope];
const usersKey = (candidate: string, scope: string) => ["recruitment-c1-eligible-users", candidate, scope];
const blankDecision = (): Decision => ({ approvalResult: "", status: "", comments: "" });

async function requestJson<T>(method: string, url: string, body?: unknown): Promise<T> {
  try {
    const response = await apiRequest(method, url, body === undefined ? undefined : body);
    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  } catch (failure) {
    const raw = failure instanceof Error ? failure.message.replace(/^\d{3}:\s*/, "") : "";
    let message = "The request could not be completed. Try again.";
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed.message === "string") message = parsed.message;
    } catch {
      if (raw && !raw.startsWith("{")) message = raw;
    }
    throw new Error(message);
  }
}
function dateLabel(value: string | null | undefined) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })
    .format(date).replace(/ /g, "-");
}
function dateTimeLabel(value: string | null | undefined) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return `${dateLabel(value)} ${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")} UTC`;
}
function identity(name: string | null, designation: string | null) {
  return [name, designation].filter(value => Boolean(value?.trim())).join(" · ") || "Not recorded";
}
function legacyIdentity(storedText: string | null) {
  const raw = storedText?.trim();
  if (!raw) return "Name not recorded";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw)
    ? `Unverified identity · ${raw}`
    : raw;
}
function LegacyInfo() {
  const [open, setOpen] = useState(false);
  return <TooltipProvider delayDuration={150}><Tooltip open={open} onOpenChange={setOpen}>
    <TooltipTrigger asChild><button type="button" aria-label="Recorded before approvers were verified by sign-in"
      onClick={event => { event.preventDefault(); event.stopPropagation(); setOpen(current => !current); }}
      onKeyDown={event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault(); event.stopPropagation(); setOpen(current => !current);
        }
      }}
      className="rounded-full p-0.5 text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Info aria-hidden="true" className="h-3.5 w-3.5" />
    </button></TooltipTrigger>
    <TooltipContent className="max-w-xs text-xs">Recorded before approvers were verified by sign-in.</TooltipContent>
  </Tooltip></TooltipProvider>;
}
function summary(decision: HistoryEntry["newDecision"], emptyLabel = "No decision recorded") {
  if (!decision) return "No decision recorded";
  const content = [decision.approvalResult, decision.status, decision.comments].filter(Boolean).join(" · ") || emptyLabel;
  return [content, decision.approvalDate ? `Decision date ${dateLabel(decision.approvalDate)}` : ""].filter(Boolean).join(" · ");
}

function UserPicker({ users, value, onChange, label }: {
  users: EligibleUser[]; value: string; onChange: (value: string) => void; label: string;
}) {
  return <label className="block space-y-1.5 text-sm font-medium">
    <span>{label}</span>
    <select value={value} onChange={event => onChange(event.target.value)} required
      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <option value="">Choose an eligible Office user</option>
      {users.map(user => <option key={user.uuid} value={user.uuid}>{user.name} — {user.designation}</option>)}
    </select>
    <span className="block text-xs font-normal text-muted-foreground">Selection is stored by verified user identity.</span>
  </label>;
}

export function C1Approvals({
  candidate, rights, actorUuid, onChanged, canUseNoAssigneeFallback = false, canPreviewNominations = false,
  sectionLabel = "C1 · Approval", permissionScope = "",
}: Props) {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [replaceTarget, setReplaceTarget] = useState<Approval | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Approval | null>(null);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [userUuid, setUserUuid] = useState("");
  const [replacementReason, setReplacementReason] = useState("");
  const [decisionDrafts, setDecisionDrafts] = useState<Record<string, Decision>>({});
  const [fallbackDraft, setFallbackDraft] = useState<Decision>(blankDecision);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [error, setError] = useState("");
  const canManage = rights.create || rights.edit || rights.delete;
  const approvals = useQuery({
    queryKey: approvalKey(candidate, permissionScope),
    queryFn: () => requestJson<Approval[]>("GET", base(candidate)),
    enabled: Boolean(candidate && rights.view),
  });
  const eligibleUsers = useQuery({
    queryKey: usersKey(candidate, permissionScope),
    queryFn: () => requestJson<EligibleUser[]>("GET", `${base(candidate)}/eligible-users`),
    enabled: Boolean(candidate && rights.view && canManage),
  });
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: approvalKey(candidate, permissionScope) });
    onChanged?.();
  };
  const create = useMutation({
    mutationFn: (input: { approverUuid: string; replacesApprovalUuid?: string; replacementReason?: string }) =>
      requestJson<Approval>("POST", base(candidate), input),
    onSuccess: async () => { setError(""); setDialogOpen(false); setReplaceTarget(null); setUserUuid(""); setReplacementReason(""); await invalidate(); },
    onError: failure => setError(failure instanceof Error ? failure.message : "Approver could not be assigned."),
  });
  const reassign = useMutation({
    mutationFn: ({ id, approverUuid }: { id: Approval["id"]; approverUuid: string }) =>
      requestJson<Approval>("PATCH", `/api/v2/recruitment/approvals/${encodeURIComponent(String(id))}`, { approverUuid }),
    onSuccess: invalidate,
    onError: failure => setError(failure instanceof Error ? failure.message : "Approver could not be reassigned."),
  });
  const remove = useMutation({
    mutationFn: (id: Approval["id"]) => requestJson("DELETE", `/api/v2/recruitment/approvals/${encodeURIComponent(String(id))}`),
    onSuccess: async () => { setDeleteTarget(null); await invalidate(); },
    onError: failure => setError(failure instanceof Error ? failure.message : "Pending assignment could not be removed."),
  });
  const saveDecision = useMutation({
    mutationFn: ({ id, decision }: { id: Approval["id"]; decision: Decision }) =>
      requestJson<Approval>("PATCH", `/api/v2/recruitment/approvals/${encodeURIComponent(String(id))}/decision`, {
        approvalResult: decision.approvalResult || null, status: decision.status || null, comments: decision.comments || null,
      }),
    onSuccess: async (_row, variables) => {
      setDecisionDrafts(current => { const next = { ...current }; delete next[String(variables.id)]; return next; });
      await invalidate();
      await queryClient.invalidateQueries({ queryKey: ["recruitment-c1-approval-history", candidate, permissionScope, String(variables.id)] });
    },
    onError: failure => setError(failure instanceof Error ? failure.message : "Decision could not be saved."),
  });
  const saveFallbackDecision = useMutation({
    mutationFn: (decision: Decision) => requestJson<Approval>("POST", `${base(candidate)}/no-assignee-decision`, {
      approvalResult: decision.approvalResult || null, status: decision.status || null, comments: decision.comments || null,
    }),
    onSuccess: async () => {
      setFallbackDraft(blankDecision());
      setError("");
      await invalidate();
    },
    onError: failure => setError(failure instanceof Error ? failure.message : "Administrator decision could not be saved."),
  });
  const reconcile = useMutation({
    mutationFn: () => requestJson("POST", `${base(candidate)}/reconcile-nominations`, { confirm: true }),
    onSuccess: async () => { setError(""); setReconcileOpen(false); await invalidate(); },
    onError: failure => setError(failure instanceof Error ? failure.message : "Nominations could not be reconciled."),
  });
  const history = useQuery({
    queryKey: ["recruitment-c1-approval-history", candidate, permissionScope, openHistory],
    queryFn: () => requestJson<HistoryEntry[]>("GET", `${base(candidate)}/${encodeURIComponent(openHistory!)}/history`),
    enabled: Boolean(candidate && rights.view && openHistory),
  });
  const nominationPreview = useQuery({
    queryKey: ["recruitment-c1-nomination-preview", candidate, permissionScope],
    queryFn: () => requestJson<NominationPreview>("GET", `${base(candidate)}/nomination-preview`),
    enabled: Boolean(candidate && rights.view && canPreviewNominations && reconcileOpen),
  });
  const previewHasChanges = Boolean(nominationPreview.data
    && (nominationPreview.data.additions.length || nominationPreview.data.removals.length));
  const previewHasC1Rights = Boolean(nominationPreview.data
    && (!nominationPreview.data.additions.length || rights.create)
    && (!nominationPreview.data.removals.length || rights.delete));

  if (!rights.view) return <p className="rounded-md border border-dashed px-4 py-3 text-sm text-muted-foreground">You do not have permission to view C1 approvals.</p>;
  if (approvals.isLoading) return <div role="status" aria-label="Loading C1 approvals" className="space-y-3 rounded-md border p-4">
    <div className="h-4 w-40 animate-pulse rounded bg-muted" /><div className="h-16 animate-pulse rounded bg-muted" />
  </div>;
  if (approvals.isError) return <div className="rounded-md border p-4">
    <p role="alert" className="text-sm text-destructive">C1 approvals could not be loaded.</p>
    <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void approvals.refetch()}><RotateCw className="mr-2 h-4 w-4" />Retry</Button>
  </div>;
  const rows = approvals.data || [];
  const openCreate = (legacy?: Approval) => {
    setError(""); setUserUuid(""); setReplacementReason(""); setReplaceTarget(legacy || null); setDialogOpen(true);
  };
  return <section aria-labelledby="c1-approvals-heading" className="space-y-4">
    <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
      <div><h2 id="c1-approvals-heading" className="text-base font-semibold">{sectionLabel}</h2>
        <p className="mt-1 text-sm text-muted-foreground">Each assigned approver records their own decision. Assignment is not a decision.</p></div>
      <div className="flex flex-wrap gap-2">
        {rights.view && canPreviewNominations && (rights.create || rights.delete) && <Button type="button" variant="outline" size="sm"
          disabled={reconcile.isPending} onClick={() => { setError(""); setReconcileOpen(true); }}>
          Reconcile B8 nominations
        </Button>}
        {rights.create && <Button type="button" size="sm" onClick={() => openCreate()}><Plus className="mr-1.5 h-4 w-4" />Add approver</Button>}
      </div>
    </header>
    {rights.view && canPreviewNominations && (rights.create || rights.delete) && <p className="text-xs text-muted-foreground">
      B8 nominations are not C1 decisions. Reconciliation explicitly syncs eligible nominees and does not replace recorded decisions.
    </p>}
    {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
    {eligibleUsers.isError && canManage && <div role="alert" className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
      <span>Eligible approvers could not be loaded.</span><Button type="button" size="sm" variant="outline" onClick={() => void eligibleUsers.refetch()}>Retry</Button>
    </div>}
    {!rows.length ? <div className="rounded-md border border-dashed bg-muted/20 px-4 py-5">
      {canUseNoAssigneeFallback ? <div className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold">Admin decision — no approver assigned</h3>
          <p className="mt-1 text-xs text-muted-foreground">No C1 approval rows exist. Your verified administrator identity and decision date will be recorded by the server.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">Approval result
            <select value={fallbackDraft.approvalResult} onChange={event => setFallbackDraft(current => ({ ...current, approvalResult: event.target.value }))}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <option value="">Not selected</option><option>Yes</option><option>Yes, Conditional</option><option>No</option>
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">Review status
            <select value={fallbackDraft.status} onChange={event => setFallbackDraft(current => ({ ...current, status: event.target.value }))}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <option value="">Not selected</option><option>Review Pending</option><option>Review Completed</option>
            </select>
          </label>
        </div>
        <label className="block space-y-1 text-sm font-medium">Comments
          <textarea value={fallbackDraft.comments} maxLength={500} rows={3}
            onChange={event => setFallbackDraft(current => ({ ...current, comments: event.target.value }))}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          <span className="block text-right text-xs font-normal text-muted-foreground">{fallbackDraft.comments.length}/500</span>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">Fallback is available only while no C1 approval row exists.</p>
          <div className="flex flex-wrap gap-2">
            {rights.create && <Button type="button" size="sm" variant="outline" onClick={() => openCreate()}><Plus className="mr-1.5 h-4 w-4" />Assign an approver</Button>}
            <Button type="button" size="sm" disabled={saveFallbackDecision.isPending
              || !(fallbackDraft.approvalResult || fallbackDraft.status || fallbackDraft.comments.trim())}
              onClick={() => saveFallbackDecision.mutate(fallbackDraft)}>
              {saveFallbackDecision.isPending ? "Saving…" : "Save administrator decision"}
            </Button>
          </div>
        </div>
      </div> : <div className="py-2 text-center">
        <p className="text-sm font-medium">No approver assignments</p><p className="mt-1 text-xs text-muted-foreground">Verified assignments appear here once an eligible Office user is selected.</p>
        {rights.create && <Button type="button" size="sm" variant="outline" className="mt-4" onClick={() => openCreate()}><Plus className="mr-1.5 h-4 w-4" />Assign an approver</Button>}
      </div>}
    </div> : <ol className="space-y-3">
      {rows.map(row => {
        const id = String(row.id);
        const legacy = !row.assignedAt;
        const decided = Boolean(row.decisionSequence || row.status === "Review Completed" || row.approvalResult);
        const ownDecision = !legacy && Boolean(actorUuid && row.approverUuid === actorUuid);
        const draft = decisionDrafts[id] || { approvalResult: row.approvalResult || "", status: row.status || "", comments: row.comments || "" };
        const pendingAdminEdit = !legacy && !decided;
        return <li key={id} className="rounded-md border bg-card p-4 shadow-sm shadow-black/[0.025]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="font-medium">{legacy ? legacyIdentity(row.approverUuid) : identity(row.assignedName, row.assignedDesignation)}</h3>
                {legacy && <LegacyInfo />}
                {decided && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-900">{!row.approvalResult && !row.status && !row.comments ? "Decision cleared" : "Decision recorded"}</span>}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Assigned {dateLabel(row.assignedAt)}{row.replacesApprovalUuid ? " · verified replacement" : ""}</p>
              {row.replacementReason && <p className="mt-2 text-sm"><span className="font-medium">Replacement reason:</span> {row.replacementReason}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {legacy && !decided && rights.create && rights.edit && <Button type="button" variant="outline" size="sm" onClick={() => openCreate(row)}>Replace legacy assignment</Button>}
              {pendingAdminEdit && rights.edit && <ReassignmentControl id={`c1-reassign-${id}`} users={eligibleUsers.data || []}
                onReassign={uuid => reassign.mutate({ id: row.id, approverUuid: uuid })} pending={reassign.isPending} />}
              {pendingAdminEdit && rights.delete && <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive"
                aria-label="Remove pending approver" onClick={() => setDeleteTarget(row)}><Trash2 className="mr-1.5 h-4 w-4" />Remove</Button>}
            </div>
          </div>
          {row.replacesApprovalUuid && <p className="mt-3 rounded bg-muted/40 px-3 py-2 text-xs text-muted-foreground">This assignment is a verified replacement for a legacy record. The prior record remains preserved.</p>}
          {ownDecision && <div className="mt-4 space-y-3 border-t pt-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your decision</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm font-medium">Approval result
                <select value={draft.approvalResult} onChange={e => setDecisionDrafts(current => ({ ...current, [id]: { ...draft, approvalResult: e.target.value } }))}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="">Not selected</option><option>Yes</option><option>Yes, Conditional</option><option>No</option>
                </select>
              </label>
              <label className="space-y-1 text-sm font-medium">Review status
                <select value={draft.status} onChange={e => setDecisionDrafts(current => ({ ...current, [id]: { ...draft, status: e.target.value } }))}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="">Not selected</option><option>Review Pending</option><option>Review Completed</option>
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-sm font-medium">Comments
              <textarea value={draft.comments} maxLength={500} rows={3} onChange={e => setDecisionDrafts(current => ({ ...current, [id]: { ...draft, comments: e.target.value } }))}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              <span className="block text-right text-xs font-normal text-muted-foreground">{draft.comments.length}/500</span>
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Saving records your verified identity and the server date.</p>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" disabled={saveDecision.isPending}
                  onClick={() => saveDecision.mutate({ id: row.id, decision: blankDecision() })}>Clear decision</Button>
                <Button type="button" size="sm" disabled={saveDecision.isPending || !(draft.approvalResult || draft.status || draft.comments.trim())}
                  onClick={() => saveDecision.mutate({ id: row.id, decision: draft })}>{saveDecision.isPending ? "Saving…" : "Save decision"}</Button>
              </div>
            </div>
            {decided && <p className="text-xs text-muted-foreground">Last recorded by {identity(row.decisionByName, row.decisionByDesignation)} · {dateTimeLabel(row.decidedAt)} · decision date {dateLabel(row.approvalDate)}</p>}
          </div>}
          {!ownDecision && decided && <div className="mt-4 grid gap-2 border-t pt-3 text-sm sm:grid-cols-2">
            <p><span className="text-xs text-muted-foreground">Decision</span><br />{row.approvalResult || "Not selected"}{row.status ? ` · ${row.status}` : ""}</p>
            <p><span className="text-xs text-muted-foreground">Recorded by</span><br />{identity(row.decisionByName, row.decisionByDesignation)} · {dateTimeLabel(row.decidedAt)}</p>
            {row.comments && <p className="whitespace-pre-wrap sm:col-span-2"><span className="text-xs text-muted-foreground">Comments</span><br />{row.comments}</p>}
          </div>}
          <div className="mt-3 border-t pt-2">
            <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground"
              aria-expanded={openHistory === id} onClick={() => setOpenHistory(openHistory === id ? null : id)}>
              <Clock3 className="mr-1.5 h-3.5 w-3.5" />{openHistory === id ? "Hide decision history" : "Decision history"}
            </Button>
            {openHistory === id && <div className="mt-2 rounded-md bg-muted/30 p-3">
              {history.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading decision history…</p>}
              {history.isError && <div className="flex items-center justify-between gap-2"><p role="alert" className="text-sm text-destructive">Decision history could not be loaded.</p><Button type="button" size="sm" variant="outline" onClick={() => void history.refetch()}>Retry</Button></div>}
              {!history.isLoading && !history.isError && !history.data?.length && <p className="text-sm text-muted-foreground">No decisions have been recorded.</p>}
              {history.data?.length ? <ol className="space-y-3">{history.data.map((entry, index) => <li key={entry.sequenceNumber} className="border-l-2 border-border pl-3">
                <p className="text-xs font-semibold">Decision {entry.sequenceNumber}{index === 0 ? " · Latest" : ""} · {identity(entry.actorName, entry.actorDesignation)} · {dateTimeLabel(entry.submittedAt)}</p>
                <p className="mt-1 text-sm"><span className="text-muted-foreground">Previous:</span> {summary(entry.previousDecision)}</p>
                <p className="text-sm"><span className="text-muted-foreground">Recorded:</span> {summary(entry.newDecision, "Decision cleared")}</p>
              </li>)}</ol> : null}
            </div>}
          </div>
        </li>;
      })}
    </ol>}
    <Dialog open={dialogOpen} onOpenChange={open => { if (!create.isPending) setDialogOpen(open); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>{replaceTarget ? "Replace legacy assignment" : "Assign C1 approver"}</DialogTitle>
          <DialogDescription>{replaceTarget
            ? "This legacy record has no verified assignment identity. Create a separate, verified pending assignment; the legacy record will remain unchanged."
            : "Choose an Office user who currently has C1 View. Assignment does not record an approval decision."}</DialogDescription></DialogHeader>
        {eligibleUsers.isLoading ? <div role="status" className="space-y-2"><div className="h-4 w-44 animate-pulse rounded bg-muted" /><div className="h-10 animate-pulse rounded bg-muted" /></div>
          : eligibleUsers.isError ? <div role="alert" className="space-y-2 text-sm"><p>Eligible Office users could not be loaded.</p><Button type="button" variant="outline" size="sm" onClick={() => void eligibleUsers.refetch()}>Retry</Button></div>
          : <div className="space-y-4"><UserPicker users={eligibleUsers.data || []} value={userUuid} onChange={setUserUuid} label="Approver" />
            {replaceTarget && <label className="block space-y-1.5 text-sm font-medium">Reason for replacement
              <textarea value={replacementReason} onChange={event => setReplacementReason(event.target.value)} required maxLength={500} rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </label>}
            {replaceTarget && <p className="flex items-start gap-2 text-xs text-muted-foreground"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />The existing legacy row remains read-only and is never treated as a verified person.</p>}
          </div>}
        {create.isError && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
          <Button type="button" disabled={!userUuid || eligibleUsers.isLoading || eligibleUsers.isError || create.isPending || Boolean(replaceTarget && !replacementReason.trim())}
            onClick={() => create.mutate({ approverUuid: userUuid, ...(replaceTarget ? { replacesApprovalUuid: replaceTarget.approvalUuid, replacementReason: replacementReason.trim() } : {}) })}>
            {create.isPending ? "Assigning…" : "Confirm assignment"}
          </Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <AlertDialog open={Boolean(deleteTarget)} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove pending approver?</AlertDialogTitle>
        <AlertDialogDescription>This removes the pending assignment only. Recorded decisions cannot be removed or reassigned.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction disabled={remove.isPending}
          onClick={event => { event.preventDefault(); if (deleteTarget) remove.mutate(deleteTarget.id); }}>
          {remove.isPending ? "Removing…" : "Remove assignment"}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={reconcileOpen} onOpenChange={open => { if (!reconcile.isPending) setReconcileOpen(open); }}>
      <AlertDialogContent className="max-h-[88dvh] overflow-y-auto">
        <AlertDialogHeader><AlertDialogTitle>Reconcile B8 nominations?</AlertDialogTitle>
          <AlertDialogDescription>B8 nominations are not C1 decisions. Review the server preview before confirming. Legacy rows and recorded decisions are retained.</AlertDialogDescription>
        </AlertDialogHeader>
        {nominationPreview.isLoading && <div role="status" className="space-y-2"><div className="h-4 w-40 animate-pulse rounded bg-muted" /><div className="h-14 animate-pulse rounded bg-muted" /></div>}
        {nominationPreview.isError && <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>Nominations could not be previewed. No reconciliation has been made.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void nominationPreview.refetch()}>Retry preview</Button>
        </div>}
        {nominationPreview.data && <div className="space-y-3 text-sm">
          <PreviewGroup title="Will be added" empty="No additions" items={nominationPreview.data.additions}
            render={entry => entry.name || "Name not recorded"} />
          <PreviewGroup title="Pending assignments to remove" empty="No pending assignments to remove" items={nominationPreview.data.removals}
            render={row => `${identity(row.assignedName, row.assignedDesignation)} · assigned ${dateLabel(row.assignedAt)}`} />
          <PreviewGroup title="Recorded decisions retained" empty="No recorded decisions to retain" items={nominationPreview.data.retainedDecisions}
            render={row => `${identity(row.assignedName, row.assignedDesignation)} · ${row.approvalResult || "Decision recorded"} · ${identity(row.decisionByName, row.decisionByDesignation)} · ${dateTimeLabel(row.decidedAt)}${row.comments ? ` · ${row.comments}` : ""}`} />
          <PreviewGroup title="Legacy rows retained" empty="No legacy rows" items={nominationPreview.data.legacyRows}
            render={row => `${legacyIdentity(row.approverUuid)} · identity remains unverified`} />
          {!nominationPreview.data.additions.length && !nominationPreview.data.removals.length
            && <p className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">The preview has no nomination changes. Retained decision and legacy rows will not be changed.</p>}
          {previewHasChanges && !previewHasC1Rights && <p role="status" className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            C1 Create is required for additions and C1 Delete is required for pending removals.
          </p>}
        </div>}
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={reconcile.isPending || nominationPreview.isLoading || nominationPreview.isError
            || !previewHasChanges || !previewHasC1Rights}
            onClick={event => { event.preventDefault(); reconcile.mutate(); }}>
            {reconcile.isPending ? "Reconciling…" : "Confirm reconciliation"}
          </AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}

function PreviewGroup<T>({ title, empty, items, render }: { title: string; empty: string; items: T[]; render: (item: T) => string }) {
  return <section className="rounded-md border px-3 py-2">
    <h3 className="text-xs font-semibold">{title} <span className="font-normal text-muted-foreground">({items.length})</span></h3>
    {items.length ? <ul className="mt-1 list-inside list-disc space-y-1 text-xs text-muted-foreground">
      {items.map((item, index) => <li key={index} className="break-words">{render(item)}</li>)}
    </ul> : <p className="mt-1 text-xs text-muted-foreground">{empty}</p>}
  </section>;
}

function ReassignmentControl({ id, users, onReassign, pending }: { id: string; users: EligibleUser[]; onReassign: (uuid: string) => void; pending: boolean }) {
  const [uuid, setUuid] = useState("");
  return <div className="flex flex-wrap gap-2">
    <label className="sr-only" htmlFor={id}>Reassign pending approver</label>
    <select id={id} value={uuid} onChange={event => setUuid(event.target.value)}
      className="h-9 max-w-56 rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <option value="">Reassign to…</option>{users.map(user => <option key={user.uuid} value={user.uuid}>{user.name} — {user.designation}</option>)}
    </select>
    <Button type="button" size="sm" variant="outline" disabled={!uuid || pending} onClick={() => onReassign(uuid)}>{pending ? "Saving…" : "Reassign"}</Button>
  </div>;
}
