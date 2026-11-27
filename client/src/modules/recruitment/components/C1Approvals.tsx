import { Fragment, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Clock3, Info, MoreHorizontal, Plus, RotateCw, Trash2 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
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
    <TooltipContent className="max-w-xs text-xs">Recorded before sign-in verification.</TooltipContent>
  </Tooltip></TooltipProvider>;
}
function PendingDecision({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  return <TooltipProvider delayDuration={150}><Tooltip open={open} onOpenChange={setOpen}>
    <TooltipTrigger asChild><button type="button" aria-label={`Awaiting decision. Only ${name} can record this decision.`}
      onClick={() => setOpen(true)}
      className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      Awaiting decision
    </button></TooltipTrigger>
    <TooltipContent className="max-w-xs text-xs">Only {name} can record this decision.</TooltipContent>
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
  const [withdrawTarget, setWithdrawTarget] = useState<Approval | null>(null);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [reassignTarget, setReassignTarget] = useState<Approval | null>(null);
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
    await queryClient.invalidateQueries({ queryKey: ["recruitment-c1-nomination-preview", candidate, permissionScope] });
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
    onSuccess: async () => { setReassignTarget(null); await invalidate(); },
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
        approvalResult: decision.approvalResult || null, comments: decision.comments || null,
      }),
    onSuccess: async (_row, variables) => {
      setError("");
      setWithdrawTarget(null);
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
      setFallbackOpen(false);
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
    enabled: Boolean(candidate && rights.view && canPreviewNominations
      && (reconcileOpen || approvals.data !== undefined)),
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
  const decidedCount = rows.filter(row => Boolean(row.status === "Review Completed" || row.approvalResult)).length;
  const openCreate = (legacy?: Approval) => {
    setError(""); setUserUuid(""); setReplacementReason(""); setReplaceTarget(legacy || null); setDialogOpen(true);
  };
  const openFallback = () => { setFallbackDraft(blankDecision()); setError(""); setFallbackOpen(true); };
  return <section aria-labelledby="c1-approvals-heading" className="space-y-3">
    <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
      <div><h2 id="c1-approvals-heading" className="text-base font-semibold">{sectionLabel}</h2>
        <p className="mt-1 text-sm text-muted-foreground">Each approver records their own decision.</p></div>
      <div className="flex flex-wrap gap-2">
        {canPreviewNominations && (rights.create || rights.delete)
          && (rows.length > 0 || nominationPreview.isLoading || nominationPreview.isFetching || nominationPreview.isError || Boolean(nominationPreview.data?.additions.length))
          && <Button type="button" variant="outline" size="sm" disabled={reconcile.isPending}
            onClick={() => { setError(""); setReconcileOpen(true); }}>
            Add approvers from B8{nominationPreview.data && !nominationPreview.isFetching ? ` (${nominationPreview.data.additions.length})` : ""}
          </Button>}
        {rights.create && <Button type="button" size="sm" onClick={() => openCreate()}><Plus className="mr-1.5 h-4 w-4" />Add approver</Button>}
      </div>
    </header>
    {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
    {eligibleUsers.isError && canManage && <div role="alert" className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
      <span>Eligible approvers could not be loaded.</span><Button type="button" size="sm" variant="outline" onClick={() => void eligibleUsers.refetch()}>Retry</Button>
    </div>}
    <p className="text-xs font-medium text-muted-foreground">{rows.length} approvers · {decidedCount} decided.</p>
    {!rows.length ? <div className="rounded-md border border-dashed bg-muted/20 px-4 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm font-medium">No approver assignments</p>
          <p className="mt-1 text-xs text-muted-foreground">Verified assignments appear here once an eligible Office user is selected.</p></div>
        <div className="flex flex-wrap items-center gap-3">
          {canUseNoAssigneeFallback && <button type="button" className="text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={openFallback}>Record a decision without an approver</button>}
        </div>
      </div>
    </div> : <>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[980px] border-collapse text-left text-sm">
          <thead className="bg-muted/40 text-xs font-semibold text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2.5">Approver</th>
              <th scope="col" className="px-3 py-2.5">Status</th>
              <th scope="col" className="px-3 py-2.5">Decision</th>
              <th scope="col" className="px-3 py-2.5">Review status</th>
              <th scope="col" className="px-3 py-2.5">Decided on</th>
              <th scope="col" className="w-12 px-2 py-2.5"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map(row => {
              const id = String(row.id);
              const legacy = !row.assignedAt;
              const decided = Boolean(row.decisionSequence || row.status === "Review Completed" || row.approvalResult);
              const hasDecision = Boolean(row.status === "Review Completed" || row.approvalResult);
              const ownDecision = !legacy && Boolean(actorUuid && row.approverUuid === actorUuid);
              const draft = decisionDrafts[id] || { approvalResult: row.approvalResult || "", status: row.status || "", comments: row.comments || "" };
              const pendingAdminEdit = !legacy && !decided;
              const setDraft = (change: Partial<Decision>) => setDecisionDrafts(current => ({ ...current, [id]: { ...draft, ...change } }));
              const record = row.approvalResult || row.status || row.comments;
              const resultButton = (value: string) => <Button type="button" size="sm"
                variant={draft.approvalResult === value ? "default" : "outline"}
                aria-pressed={draft.approvalResult === value} aria-label={value}
                className="h-7 px-2 text-xs" onClick={() => setDraft({ approvalResult: value })}>{value}</Button>;
              return <Fragment key={id}>
                <tr className="align-top">
                  <td className="max-w-[230px] px-3 py-3">
                    <div className="flex items-center gap-1.5 font-medium">
                      <span>{legacy ? legacyIdentity(row.approverUuid) : identity(row.assignedName, row.assignedDesignation)}</span>
                      {legacy && <LegacyInfo />}
                    </div>
                    {legacy && <p className="mt-0.5 text-xs text-muted-foreground">Recorded before sign-in verification.</p>}
                    {row.replacementReason && <p className="mt-1 text-xs text-muted-foreground">Replacement reason: {row.replacementReason}</p>}
                    {row.replacesApprovalUuid && <p className="mt-1 text-xs text-muted-foreground">Verified replacement; prior record retained.</p>}
                    <Button type="button" variant="ghost" size="sm" className="mt-1 h-6 px-0 text-[11px] text-muted-foreground"
                      aria-expanded={openHistory === id} onClick={() => setOpenHistory(openHistory === id ? null : id)}>
                      <Clock3 className="mr-1 h-3 w-3" />{openHistory === id ? "Hide decision history" : "Decision history"}
                    </Button>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    {hasDecision
                      ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-900"><Check aria-hidden="true" className="h-3 w-3" />{record ? "Decided" : "Decision cleared"}</span>
                      : <PendingDecision name={legacy ? legacyIdentity(row.approverUuid) : row.assignedName || "the assigned approver"} />}
                  </td>
                  <td className="min-w-[220px] px-3 py-2.5">
                    {ownDecision ? <div className="space-y-2">
                      <p className="font-medium">{row.approvalResult || "—"}</p>
                      <div className="text-[11px] font-medium text-muted-foreground">Your decision</div>
                      <div className="flex flex-wrap gap-1" role="group" aria-label="Your decision">
                        {resultButton("Yes")}{resultButton("Yes, Conditional")}{resultButton("No")}
                      </div>
                      {decided && <p className="text-[11px] text-muted-foreground">Last recorded by {identity(row.decisionByName, row.decisionByDesignation)}</p>}
                    </div> : hasDecision
                      ? <div className="space-y-1">
                        <p className="font-medium">{row.approvalResult || (row.comments ? "Decision recorded" : "Decision cleared")}</p>
                        {row.comments && <p className="max-w-[270px] whitespace-pre-wrap text-xs text-muted-foreground">{row.comments}</p>}
                        {(!legacy || row.decisionByName || row.decisionByDesignation) && <p className="text-[11px] text-muted-foreground">Recorded by {identity(row.decisionByName, row.decisionByDesignation)}</p>}
                      </div>
                      : <span>—</span>}
                  </td>
                  <td className="min-w-[235px] px-3 py-2.5">
                    {ownDecision ? <div className="space-y-1.5">
                      <p>{row.status || "—"}</p>
                      <label className="sr-only" htmlFor={`c1-comment-${id}`}>Comment</label>
                      <textarea id={`c1-comment-${id}`} value={draft.comments} maxLength={500} rows={1} placeholder="Add a comment"
                        aria-required={["Yes, Conditional", "No"].includes(draft.approvalResult)}
                        onChange={event => setDraft({ comments: event.target.value })}
                        className="min-h-8 w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button type="button" size="sm" className="h-7 px-2 text-xs" disabled={saveDecision.isPending || !draft.approvalResult}
                          onClick={() => saveDecision.mutate({ id: row.id, decision: draft })}>{saveDecision.isPending ? "Submitting…" : "Submit"}</Button>
                        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={saveDecision.isPending}
                          onClick={() => { setError(""); setWithdrawTarget(row); }}>Withdraw decision</Button>
                      </div>
                    </div> : row.status || (legacy ? "" : "—")}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-foreground">
                    {row.decidedAt ? dateTimeLabel(row.decidedAt) : row.approvalDate ? dateLabel(row.approvalDate) : "—"}
                  </td>
                  <td className="px-2 py-2">
                    {(pendingAdminEdit && (rights.edit || rights.delete) || (legacy && !decided && rights.create && rights.edit))
                      ? <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="sm" aria-label="Approver actions"
                          className="h-8 w-8 p-0 text-muted-foreground">
                          <MoreHorizontal aria-hidden="true" className="h-4 w-4" />
                        </Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {pendingAdminEdit && rights.edit && <DropdownMenuItem onSelect={() => { setError(""); setReassignTarget(row); }}>Reassign</DropdownMenuItem>}
                          {pendingAdminEdit && rights.delete && <DropdownMenuItem className="text-destructive focus:text-destructive"
                            aria-label="Remove pending approver" onSelect={() => setDeleteTarget(row)}><Trash2 className="mr-1.5 h-4 w-4" />Remove</DropdownMenuItem>}
                          {legacy && !decided && rights.create && rights.edit && <DropdownMenuItem
                            onSelect={() => openCreate(row)}>Replace legacy assignment</DropdownMenuItem>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      : null}
                  </td>
                </tr>
                {openHistory === id && <tr className="bg-muted/10">
                  <td colSpan={6} className="px-3 py-1.5">
                    {openHistory === id && <div className="mt-1 rounded-md bg-muted/30 p-3">
                      {history.isLoading && <p role="status" className="text-xs text-muted-foreground">Loading decision history…</p>}
                      {history.isError && <div className="flex items-center gap-2"><p role="alert" className="text-xs text-destructive">Decision history could not be loaded.</p><Button type="button" size="sm" variant="outline" onClick={() => void history.refetch()}>Retry</Button></div>}
                      {!history.isLoading && !history.isError && !history.data?.length && <p className="text-xs text-muted-foreground">No decisions have been recorded.</p>}
                      {history.data?.length ? <ol className="space-y-2">{history.data.map((entry, index) => <li key={entry.sequenceNumber} className="border-l-2 border-border pl-3">
                        <p className="text-xs font-semibold">Decision {entry.sequenceNumber}{index === 0 ? " · Latest" : ""} · {identity(entry.actorName, entry.actorDesignation)} · {dateTimeLabel(entry.submittedAt)}</p>
                        <p className="mt-1 text-xs"><span className="text-muted-foreground">Previous:</span> {summary(entry.previousDecision)}</p>
                        <p className="text-xs"><span className="text-muted-foreground">Recorded:</span> {summary(entry.newDecision, "Decision cleared")}</p>
                      </li>)}</ol> : null}
                    </div>}
                  </td>
                </tr>}
              </Fragment>;
            })}
          </tbody>
        </table>
      </div>
    </>}
    <Dialog open={Boolean(reassignTarget)} onOpenChange={open => { if (!open && !reassign.isPending) setReassignTarget(null); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Reassign pending approver</DialogTitle>
          <DialogDescription>Choose an eligible Office user for this pending assignment.</DialogDescription></DialogHeader>
        {reassignTarget && <ReassignmentControl key={String(reassignTarget.id)} id={`c1-reassign-${reassignTarget.id}`}
          users={eligibleUsers.data || []} onReassign={uuid => reassign.mutate({ id: reassignTarget.id, approverUuid: uuid })}
          pending={reassign.isPending} />}
        {reassign.isError && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" onClick={() => setReassignTarget(null)}>Cancel</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={fallbackOpen} onOpenChange={open => { if (!saveFallbackDecision.isPending) setFallbackOpen(open); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Record a decision without an approver</DialogTitle>
          <DialogDescription>No C1 approval rows exist. Your verified administrator identity and decision date will be recorded by the server.</DialogDescription></DialogHeader>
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
        {saveFallbackDecision.isError && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" onClick={() => setFallbackOpen(false)}>Cancel</Button>
          <Button type="button" disabled={saveFallbackDecision.isPending
            || !(fallbackDraft.approvalResult || fallbackDraft.status || fallbackDraft.comments.trim())}
            onClick={() => saveFallbackDecision.mutate(fallbackDraft)}>
            {saveFallbackDecision.isPending ? "Saving…" : "Save administrator decision"}
          </Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={dialogOpen} onOpenChange={open => { if (!create.isPending) setDialogOpen(open); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>{replaceTarget ? "Replace legacy assignment" : "Assign C1 approver"}</DialogTitle>
        <DialogDescription>{replaceTarget
            ? "This legacy record has no verified assignment identity. Create a separate, verified pending assignment; the legacy record will remain unchanged."
          : "Choose an Office user who currently has C1 View."}</DialogDescription></DialogHeader>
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
    <AlertDialog open={Boolean(withdrawTarget)} onOpenChange={open => { if (!open) setWithdrawTarget(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Withdraw decision?</AlertDialogTitle>
          <AlertDialogDescription>
            Withdraw {withdrawTarget?.approvalResult ? `the “${withdrawTarget.approvalResult}” decision` : "the recorded decision"} for {withdrawTarget ? identity(withdrawTarget.assignedName, withdrawTarget.assignedDesignation) : ""}?
            {" "}The review will be recorded as Review Pending. The previous decision and comment remain in decision history.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={saveDecision.isPending} onClick={() => {
            if (withdrawTarget) saveDecision.mutate({ id: withdrawTarget.id, decision: blankDecision() });
          }}>Withdraw decision</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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
        <AlertDialogHeader><AlertDialogTitle>Add approvers from B8?</AlertDialogTitle>
          <AlertDialogDescription>Review the proposed changes before confirming. Legacy rows and recorded decisions are retained.</AlertDialogDescription>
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
            {reconcile.isPending ? "Adding approvers…" : "Confirm additions"}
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
  return <div role="group" aria-label="Reassign pending approver" className="flex flex-wrap gap-2">
    <label className="sr-only" htmlFor={id}>Reassign pending approver</label>
    <select id={id} value={uuid} onChange={event => setUuid(event.target.value)}
      className="h-9 max-w-56 rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <option value="">Reassign to…</option>{users.map(user => <option key={user.uuid} value={user.uuid}>{user.name} — {user.designation}</option>)}
    </select>
    <Button type="button" size="sm" variant="outline" disabled={!uuid || pending} onClick={() => onReassign(uuid)}>{pending ? "Saving…" : "Reassign"}</Button>
  </div>;
}
