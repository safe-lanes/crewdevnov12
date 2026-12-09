import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, RefreshCw } from "lucide-react";
import MainLayout from "@/components/main/MainLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { parseApiError } from "@/lib/syncUi";
import {
  CONFLICT_CSV_COLUMNS, RESOLUTION_OPTIONS, agoText, conflictCsvRow, formatUtc, resolutionLabel, type ConflictItem,
} from "@/lib/syncHistoryUi";
import {
  NOTE_MAX_CHARS, choiceCards, choiceConsequence, conflictSides, conflictStatusLabel, dateRangeError, fieldLabel,
  outcomeTone, recordTitle, settledText, statusTone, STATUS_FILTER_OPTIONS, summaryLine, tableTitle,
  type Choice, type ConflictDetail, type ConflictSide, type ConflictSummary, type SideTone,
} from "@/lib/syncConflictsUi";
import { BASE, ExportButton, ListState, Pager, getJson, toneClass, usePaged } from "./SyncParts";
import { SyncSubNav } from "./SyncSubNav";

// Conflict review. A conflict is a record of what sync did when a change arrived while the other
// side had a change of its own. Sync settles each one by the ownership rules; here a person can
// leave it, dismiss it ("seen"), or choose which of the two values the record should have. The
// chosen value is written to the record at once and sent to the other side at the next sync.
const SIDE_STYLE: Record<SideTone, string> = {
  kept: "border-green-200 bg-green-50",
  other: "border-red-200 bg-red-50",
  neutral: "border-gray-200 bg-gray-50",
};
const SIDE_TITLE: Record<SideTone, string> = { kept: "text-green-800", other: "text-red-800", neutral: "text-gray-700" };

const refresh = () => queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(BASE) });

function Side({ side, testId }: { side: ConflictSide; testId: string }) {
  return (
    <div className={`rounded-md border p-3 ${SIDE_STYLE[side.tone]}`} data-testid={testId}>
      <div className={`flex items-center justify-between text-xs font-semibold ${SIDE_TITLE[side.tone]}`}>
        <span>{side.title}</span>
        {side.chosen && <Badge variant="outline" className={toneClass.success} data-testid={`${testId}-chosen`}>Chosen</Badge>}
      </div>
      <div className="mt-1 break-words text-sm text-gray-900" data-testid={`${testId}-value`}>
        {side.value === null || side.value === "" ? <span className="text-gray-400">(empty)</span> : side.value}
      </div>
      <div className="mt-1 text-xs text-gray-500">
        Changed: {formatUtc(side.changedAt)}{side.changedBy ? ` by ${side.changedBy}` : ""}
      </div>
    </div>
  );
}

function ConflictCard({ c, busy, onChoose, onDismiss, onReopen }: {
  c: ConflictItem; busy: boolean; onChoose: (id: string) => void; onDismiss: (id: string) => void; onReopen: (id: string) => void;
}) {
  const { left, right } = conflictSides(c);
  const tone = outcomeTone(c.resolution);
  const settled = settledText(c);
  return (
    <Card data-testid="conflict-card">
      <CardContent className="space-y-3 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={toneClass.neutral}>{tableTitle(c.table)}</Badge>
            <span className="text-sm font-medium text-gray-900" title={c.rowUuid} data-testid="conflict-record">{recordTitle(c)}</span>
          </div>
          <span className="text-xs text-gray-500" title={formatUtc(c.createdAt)}>{agoText(c.createdAt)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-500">Field:</span>
          <span className="font-medium text-gray-900" data-testid="conflict-field">{fieldLabel(c.field)}</span>
          <Badge variant="outline" className={toneClass[tone]} data-testid="conflict-outcome">{resolutionLabel(c.resolution)}</Badge>
          <Badge variant="outline" className={toneClass[statusTone(c.status)]} data-testid="conflict-status">{conflictStatusLabel(c.status)}</Badge>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Side side={left} testId="side-left" />
          <Side side={right} testId="side-right" />
        </div>
        {settled && <div className="text-sm text-gray-700" data-testid="conflict-settled">{settled}</div>}
        {c.note && <div className="text-sm text-gray-600" data-testid="conflict-note-text">Note: {c.note}</div>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-gray-400">
            Recorded {formatUtc(c.createdAt)} on {c.receiver}{c.sender ? `, received from ${c.sender}` : ""}.
          </div>
          <div className="flex gap-2">
            {c.status === "open" && c.canChoose && (
              <Button size="sm" className="bg-[#16569e] hover:bg-[#124a88]" disabled={busy} onClick={() => onChoose(c.id)} data-testid="conflict-choose">
                Choose a value…
              </Button>
            )}
            {c.status === "open" && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onDismiss(c.id)} data-testid="conflict-dismiss">Dismiss</Button>
            )}
            {c.status === "dismissed" && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onReopen(c.id)} data-testid="conflict-reopen">Open again</Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// The dialog that settles one conflict. It asks the server for the full values and for what can be
// done now (the record may be gone, or the other side may own the field), and sends only the choice.
function ResolveDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { toast } = useToast();
  const [choice, setChoice] = useState<Choice | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const detail = useQuery<ConflictDetail>({
    queryKey: [BASE, "/conflicts", id], queryFn: () => getJson<ConflictDetail>(`/conflicts/${id}`, {}), retry: false,
  });
  const save = useMutation<{ conflict: ConflictItem; closedTogether: number }, Error, void>({
    mutationFn: async () =>
      (await apiRequest("POST", `${BASE}/conflicts/${id}/resolve`, { choice, note: note.trim() || undefined })).json(),
    onSuccess: (r) => {
      toast({
        title: "Value chosen",
        description: r.closedTogether > 0
          ? `Sent to the other side at the next sync. ${r.closedTogether} older conflict${r.closedTogether === 1 ? "" : "s"} about the same field closed too.`
          : "Sent to the other side at the next sync.",
      });
      refresh();
      onClose();
    },
    onError: (e) => setError(parseApiError(e)),
  });
  const d = detail.data;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose(); }}>
      <DialogContent className="max-w-2xl" data-testid="resolve-dialog">
        <DialogHeader>
          <DialogTitle>Choose a value</DialogTitle>
          <DialogDescription>
            {d ? `${tableTitle(d.table)} · ${recordTitle(d)} · ${fieldLabel(d.field)}` : "Loading the conflict…"}
          </DialogDescription>
        </DialogHeader>

        {detail.isLoading && <div className="flex items-center gap-2 py-4 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading…</div>}
        {detail.isError && <div className="py-2 text-sm text-red-600" data-testid="resolve-load-error">Could not load this conflict: {parseApiError(detail.error)}</div>}

        {d && !d.canResolve && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="resolve-blocked">
            {d.cannotResolveReason}
          </div>
        )}

        {d && d.canResolve && (
          <div className="space-y-4">
            <div className="text-sm text-gray-700">
              The record has now:{" "}
              <span className="font-medium text-gray-900" data-testid="resolve-current">
                {d.currentValue === null || d.currentValue === "" ? "(empty)" : d.currentValue}
              </span>
            </div>
            <div className="grid gap-3 md:grid-cols-2" role="group" aria-label="Value to use">
              {choiceCards(d).map((card) => {
                const picked = choice === card.choice;
                return (
                  <button
                    key={card.choice} type="button" disabled={!card.allowed} aria-pressed={picked}
                    onClick={() => { setChoice(card.choice); setError(""); }}
                    className={`rounded-md border p-3 text-left transition ${picked ? "border-[#16569e] ring-2 ring-[#16569e]/30" : "border-gray-200"} ${card.allowed ? "hover:border-gray-400" : "cursor-not-allowed opacity-60"}`}
                    data-testid={`choice-${card.choice}`}
                  >
                    <div className="text-xs font-semibold text-gray-700">{card.title}</div>
                    <div className="mt-1 break-words text-sm text-gray-900" data-testid={`choice-${card.choice}-value`}>
                      {card.value === null || card.value === "" ? <span className="text-gray-400">(empty)</span> : card.value}
                    </div>
                    <div className="mt-1 text-xs text-gray-500">
                      Changed: {formatUtc(card.changedAt)}{card.changedBy ? ` by ${card.changedBy}` : ""}
                    </div>
                    {card.reason && <div className="mt-1 text-xs text-amber-700" data-testid={`choice-${card.choice}-reason`}>{card.reason}</div>}
                  </button>
                );
              })}
            </div>
            <div>
              <label className="mb-1 block text-xs text-gray-500" htmlFor="resolve-note">Note (optional)</label>
              <Textarea id="resolve-note" rows={2} maxLength={NOTE_MAX_CHARS} value={note} onChange={(e) => setNote(e.target.value)} data-testid="resolve-note" />
            </div>
            {choice && <p className="text-xs text-gray-600" data-testid="resolve-consequence">{choiceConsequence(d, choice)}</p>}
          </div>
        )}

        {error && <div className="text-sm text-red-600" data-testid="resolve-error">{error}</div>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending} data-testid="resolve-cancel">{d && !d.canResolve ? "Close" : "Cancel"}</Button>
          {d?.canResolve && (
            <Button className="bg-[#16569e] hover:bg-[#124a88]" disabled={!choice || save.isPending} onClick={() => save.mutate()} data-testid="resolve-confirm">
              {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Use this value
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Tile({ label, value, tone, testId }: { label: string; value: ReactNode; tone?: "warning"; testId: string }) {
  return (
    <Card data-testid={testId}><CardContent className="pt-4 pb-3">
      <div className="text-xs text-gray-500">{label}</div>
      <div className={`mt-1 text-lg font-semibold ${tone === "warning" ? "text-amber-700" : "text-gray-900"}`}>{value}</div>
    </CardContent></Card>
  );
}

export default function SyncConflictReviewPage() {
  const { toast } = useToast();
  const [status, setStatus] = useState("open");
  const [resolution, setResolution] = useState("all"), [table, setTable] = useState("all");
  const [from, setFrom] = useState(""), [to, setTo] = useState(""), [page, setPage] = useState(1);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const rangeError = dateRangeError(from, to);
  const filters = {
    status: status === "all" ? undefined : status,
    resolution: resolution === "all" ? undefined : resolution,
    table: table === "all" ? undefined : table,
    from: from || undefined, to: to || undefined,
  };
  const summary = useQuery<ConflictSummary>({
    queryKey: [BASE, "/conflicts/summary"], queryFn: () => getJson<ConflictSummary>("/conflicts/summary", {}), retry: false, refetchInterval: 30_000,
  });
  const list = usePaged<ConflictItem>("/conflicts", filters, page, !rangeError);

  const dismiss = useMutation<{ dismissed: number; skipped: number }, Error, string[]>({
    mutationFn: async (ids) => (await apiRequest("POST", `${BASE}/conflicts/dismiss`, { ids: ids.map(Number) })).json(),
    onSuccess: (r) => {
      toast({
        title: r.dismissed === 1 ? "Conflict dismissed" : `${r.dismissed} conflicts dismissed`,
        description: r.skipped > 0 ? `${r.skipped} ${r.skipped === 1 ? "was" : "were"} not open any more.` : "They can be opened again from the Dismissed list.",
      });
      refresh();
    },
    onError: (e) => toast({ title: "Could not dismiss", description: parseApiError(e), variant: "destructive" }),
  });
  const reopen = useMutation<ConflictItem, Error, string>({
    mutationFn: async (id) => (await apiRequest("POST", `${BASE}/conflicts/${id}/reopen`)).json(),
    onSuccess: () => { toast({ title: "Conflict opened again" }); refresh(); },
    onError: (e) => toast({ title: "Could not open it again", description: parseApiError(e), variant: "destructive" }),
  });

  const reset = () => { setStatus("open"); setResolution("all"); setTable("all"); setFrom(""); setTo(""); setPage(1); };
  const filtered = status !== "open" || resolution !== "all" || table !== "all" || from !== "" || to !== "";
  const s = summary.data;
  const openOnPage = (list.data?.items ?? []).filter((c) => c.status === "open");
  const busy = dismiss.isPending || reopen.isPending;
  const n = (v: number | undefined) => (v === undefined ? "—" : v.toLocaleString("en-US"));

  return (
    <MainLayout>
      <div className="space-y-5 pb-8" data-testid="sync-conflict-review-page">
        <div>
          <h1 className="text-2xl font-bold text-gray-900" data-testid="page-title-conflicts">Sync conflict review</h1>
          <p className="text-sm text-gray-500">What sync did when the same item was changed on both sides. All times are UTC.</p>
        </div>
        <SyncSubNav />

        <p className="rounded-md border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900" data-testid="conflict-note">
          Sync settles each conflict by the ownership rules and records what it did here. You can leave a conflict as it is, dismiss it
          once you have looked at it, or choose which of the two values the record should have. A chosen value is written to the record
          now and sent to the other side at the next sync, so both sides end up the same. A side cannot replace a value on a field the
          other side owns; it can accept the owner's value.
        </p>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Open" tone={(s?.open ?? 0) > 0 ? "warning" : undefined} value={n(s?.open)} testId="conflict-open" />
          <Tile label="Resolved" value={n(s ? s.byStatus?.resolved ?? 0 : undefined)} testId="conflict-resolved" />
          <Tile label="Dismissed" value={n(s ? s.byStatus?.dismissed ?? 0 : undefined)} testId="conflict-dismissed" />
          <Tile label="Recorded in the last 7 days" value={n(s?.last7Days)} testId="conflict-recent" />
        </div>
        {summary.isError && <div className="text-xs text-red-600">Summary not available: {parseApiError(summary.error)}</div>}

        <div className="flex flex-wrap items-end gap-3" data-testid="conflict-filters">
          <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
            <SelectTrigger className="w-[160px]" data-testid="filter-status"><SelectValue placeholder="Open" /></SelectTrigger>
            <SelectContent>
              {STATUS_FILTER_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={resolution} onValueChange={(v) => { setResolution(v); setPage(1); }}>
            <SelectTrigger className="w-[300px]" data-testid="filter-resolution"><SelectValue placeholder="All outcomes" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All outcomes</SelectItem>
              {RESOLUTION_OPTIONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={table} onValueChange={(v) => { setTable(v); setPage(1); }}>
            <SelectTrigger className="w-[260px]" data-testid="filter-table"><SelectValue placeholder="All data" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All data</SelectItem>
              {(s?.tables ?? []).map((t) => <SelectItem key={t.table} value={t.table}>{tableTitle(t.table)} ({t.count})</SelectItem>)}
            </SelectContent>
          </Select>
          <div>
            <label className="mb-1 block text-xs text-gray-500" htmlFor="conflict-from">From</label>
            <Input id="conflict-from" type="date" className="w-[160px]" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} data-testid="filter-from" />
          </div>
          <div>
            <label className="mb-1 block text-xs text-gray-500" htmlFor="conflict-to">To</label>
            <Input id="conflict-to" type="date" className="w-[160px]" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} data-testid="filter-to" />
          </div>
          {filtered && <Button variant="ghost" size="sm" onClick={reset} data-testid="filter-clear">Clear filters</Button>}
          <Button variant="outline" size="sm" onClick={() => { summary.refetch(); list.refetch(); }} disabled={list.isFetching} data-testid="conflict-refresh">
            {list.isFetching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}Refresh
          </Button>
          <div className="ml-auto flex items-center gap-2">
            {openOnPage.length > 1 && (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirmAll(true)} data-testid="conflict-dismiss-all">
                Dismiss all {openOnPage.length} on this page
              </Button>
            )}
            <ExportButton<ConflictItem> path="/conflicts" filters={filters} columns={CONFLICT_CSV_COLUMNS} mapRow={conflictCsvRow} name="sync-conflicts" disabled={!list.data?.total || !!rangeError} />
          </div>
        </div>
        {rangeError && <div className="text-xs text-red-600" data-testid="range-error">{rangeError}</div>}
        {!rangeError && s && <p className="text-xs text-gray-500" data-testid="conflict-summary-line">{summaryLine(s)}</p>}

        <ListState q={list} empty={filtered ? "No conflicts match these filters." : "Nothing to review: no open conflicts."} />
        <div className="space-y-3">
          {list.data?.items.map((c) => (
            <ConflictCard key={c.id} c={c} busy={busy} onChoose={setChoosing} onDismiss={(id) => dismiss.mutate([id])} onReopen={(id) => reopen.mutate(id)} />
          ))}
        </div>
        <Pager data={list.data} page={page} onPage={setPage} />
      </div>

      {choosing && <ResolveDialog key={choosing} id={choosing} onClose={() => setChoosing(null)} />}

      <AlertDialog open={confirmAll} onOpenChange={setConfirmAll}>
        <AlertDialogContent data-testid="dismiss-all-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Dismiss {openOnPage.length} conflicts?</AlertDialogTitle>
            <AlertDialogDescription>
              They are marked as seen. No record is changed and nothing is sent. You can open them again from the Dismissed list.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => dismiss.mutate(openOnPage.map((c) => c.id))} data-testid="dismiss-all-confirm">Dismiss them</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </MainLayout>
  );
}
