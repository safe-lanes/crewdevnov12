import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, RefreshCw } from "lucide-react";
import MainLayout from "@/components/main/MainLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parseApiError } from "@/lib/syncUi";
import {
  CONFLICT_CSV_COLUMNS, RESOLUTION_OPTIONS, agoText, conflictCsvRow, formatUtc, resolutionLabel, type ConflictItem,
} from "@/lib/syncHistoryUi";
import {
  conflictSides, dateRangeError, fieldLabel, outcomeTone, recordTitle, summaryLine, tableTitle,
  type ConflictSide, type ConflictSummary, type SideTone,
} from "@/lib/syncConflictsUi";
import { BASE, ExportButton, ListState, Pager, getJson, toneClass, usePaged } from "./SyncParts";
import { SyncSubNav } from "./SyncSubNav";

// Conflict review (read-only). A conflict is a record of what sync did when a change arrived while
// the other side had a change of its own. Sync settles each one by the ownership rules; this page
// shows what was kept and what was not. Resolving by hand is not offered yet.
const SIDE_STYLE: Record<SideTone, string> = {
  kept: "border-green-200 bg-green-50",
  other: "border-red-200 bg-red-50",
  neutral: "border-gray-200 bg-gray-50",
};
const SIDE_TITLE: Record<SideTone, string> = { kept: "text-green-800", other: "text-red-800", neutral: "text-gray-700" };

function Side({ side, testId }: { side: ConflictSide; testId: string }) {
  return (
    <div className={`rounded-md border p-3 ${SIDE_STYLE[side.tone]}`} data-testid={testId}>
      <div className={`text-xs font-semibold ${SIDE_TITLE[side.tone]}`}>{side.title}</div>
      <div className="mt-1 break-words text-sm text-gray-900" data-testid={`${testId}-value`}>
        {side.value === null || side.value === "" ? <span className="text-gray-400">(empty)</span> : side.value}
      </div>
      <div className="mt-1 text-xs text-gray-500">Changed: {formatUtc(side.changedAt)}</div>
    </div>
  );
}

function ConflictCard({ c }: { c: ConflictItem }) {
  const { left, right } = conflictSides(c);
  const tone = outcomeTone(c.resolution);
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
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Side side={left} testId="side-left" />
          <Side side={right} testId="side-right" />
        </div>
        <div className="text-xs text-gray-400">
          Recorded {formatUtc(c.createdAt)} on {c.receiver}{c.sender ? `, received from ${c.sender}` : ""}.
        </div>
      </CardContent>
    </Card>
  );
}

function Tile({ label, value, testId }: { label: string; value: ReactNode; testId: string }) {
  return (
    <Card data-testid={testId}><CardContent className="pt-4 pb-3">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="mt-1 text-lg font-semibold text-gray-900">{value}</div>
    </CardContent></Card>
  );
}

export default function SyncConflictReviewPage() {
  const [resolution, setResolution] = useState("all"), [table, setTable] = useState("all");
  const [from, setFrom] = useState(""), [to, setTo] = useState(""), [page, setPage] = useState(1);
  const rangeError = dateRangeError(from, to);
  const filters = {
    resolution: resolution === "all" ? undefined : resolution,
    table: table === "all" ? undefined : table,
    from: from || undefined, to: to || undefined,
  };
  const summary = useQuery<ConflictSummary>({
    queryKey: [BASE, "/conflicts/summary"], queryFn: () => getJson<ConflictSummary>("/conflicts/summary", {}), retry: false, refetchInterval: 30_000,
  });
  const list = usePaged<ConflictItem>("/conflicts", filters, page, !rangeError);
  const reset = () => { setResolution("all"); setTable("all"); setFrom(""); setTo(""); setPage(1); };
  const filtered = resolution !== "all" || table !== "all" || from !== "" || to !== "";
  const s = summary.data;

  return (
    <MainLayout>
      <div className="space-y-5 pb-8" data-testid="sync-conflict-review-page">
        <div>
          <h1 className="text-2xl font-bold text-gray-900" data-testid="page-title-conflicts">Sync conflict review</h1>
          <p className="text-sm text-gray-500">What sync did when the same item was changed on both sides. All times are UTC.</p>
        </div>
        <SyncSubNav />

        <p className="rounded-md border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900" data-testid="conflict-note">
          Sync settles each conflict by the ownership rules and records what it did here; nothing needs to be resolved by hand.
          Choosing a different value by hand is not available yet.
        </p>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Recorded" value={s ? s.total.toLocaleString("en-US") : "—"} testId="conflict-total" />
          <Tile label="Last 7 days" value={s ? s.last7Days.toLocaleString("en-US") : "—"} testId="conflict-recent" />
          {RESOLUTION_OPTIONS.filter((r) => (s?.byResolution[r.value] ?? 0) > 0).slice(0, 2).map((r) => (
            <Tile key={r.value} label={r.label} value={(s?.byResolution[r.value] ?? 0).toLocaleString("en-US")} testId={`conflict-outcome-${r.value}`} />
          ))}
        </div>
        {summary.isError && <div className="text-xs text-red-600">Summary not available: {parseApiError(summary.error)}</div>}

        <div className="flex flex-wrap items-end gap-3" data-testid="conflict-filters">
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
          <div className="ml-auto">
            <ExportButton<ConflictItem> path="/conflicts" filters={filters} columns={CONFLICT_CSV_COLUMNS} mapRow={conflictCsvRow} name="sync-conflicts" disabled={!list.data?.total || !!rangeError} />
          </div>
        </div>
        {rangeError && <div className="text-xs text-red-600" data-testid="range-error">{rangeError}</div>}
        {!rangeError && s && <p className="text-xs text-gray-500" data-testid="conflict-summary-line">{summaryLine(s)}</p>}

        <ListState q={list} empty={filtered ? "No conflicts match these filters." : "No conflicts have been recorded."} />
        <div className="space-y-3">
          {list.data?.items.map((c) => <ConflictCard key={c.id} c={c} />)}
        </div>
        <Pager data={list.data} page={page} onPage={setPage} />
      </div>
    </MainLayout>
  );
}
