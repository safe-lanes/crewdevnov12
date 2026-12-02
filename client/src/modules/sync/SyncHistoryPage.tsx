import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Download, Loader2, RefreshCw } from "lucide-react";
import MainLayout from "@/components/main/MainLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { downloadCsv, rowsToCsv, type CsvColumn } from "@/lib/csvExport";
import {
  INTERVAL_PRESETS, describeSyncResult, intervalText, parseApiError, parseInterval, schedulerSummary,
  type SyncRunResult, type SyncStatus,
} from "@/lib/syncUi";
import {
  BATCH_CSV_COLUMNS, CONFLICT_CSV_COLUMNS, FAILED_CSV_COLUMNS, PENDING_CSV_COLUMNS, RESOLUTION_OPTIONS, TABLE_OPTIONS,
  SHIP_QUIET_DAYS, agoText, batchCsvRow, batchStatus, buildQuery, conflictCsvRow, failedCsvRow, formatDuration, formatUtc, pageCount,
  pendingCsvRow, resolutionLabel, retryText, shipQuiet, tableLabel,
  type BatchItem, type ConflictItem, type FailedRowItem, type Page, type PendingLogItem, type ShipItem, type Tone,
} from "@/lib/syncHistoryUi";

// Sync history and problems (SYN-13). Read-only: what sync has been doing, and what
// is stuck. Times are UTC. The office sees ships too; a ship sees its own side.
const BASE = "/api/v2/sync";
const PAGE_SIZE = 20;
type TabId = "history" | "problems" | "conflicts" | "ships";

const toneClass: Record<Tone, string> = {
  success: "bg-green-100 text-green-800 border-green-200",
  warning: "bg-amber-100 text-amber-800 border-amber-200",
  error: "bg-red-100 text-red-800 border-red-200",
  neutral: "bg-gray-100 text-gray-700 border-gray-200",
};

async function getJson<T>(path: string, params: Record<string, string | number | undefined>): Promise<T> {
  const qs = buildQuery(params);
  return (await apiRequest("GET", `${BASE}${path}${qs ? `?${qs}` : ""}`)).json();
}

// One server-paged list. Keeps the previous page on screen while the next one loads.
function usePaged<T>(path: string, filters: Record<string, string | undefined>, page: number, enabled = true) {
  return useQuery<Page<T>>({
    queryKey: [BASE, path, filters, page],
    queryFn: () => getJson<Page<T>>(path, { ...filters, page, pageSize: PAGE_SIZE }),
    enabled, retry: false, placeholderData: (previous) => previous,
  });
}

function ExportButton<T>({ path, filters, columns, mapRow, name, disabled }: {
  path: string; filters: Record<string, string | undefined>; columns: CsvColumn[];
  mapRow: (row: T) => Record<string, unknown>; name: string; disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async () => {
    setBusy(true); setError("");
    try {
      const all = await getJson<Page<T>>(path, { ...filters, export: 1 });
      downloadCsv(name, rowsToCsv(columns, all.items.map(mapRow)));
    } catch (e) {
      setError(`Could not export: ${parseApiError(e)}`);
    } finally { setBusy(false); }
  };
  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" onClick={run} disabled={busy || disabled} data-testid={`export-${name}`}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}Export CSV
      </Button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  );
}

function Pager({ data, page, onPage }: { data?: Page<unknown>; page: number; onPage: (p: number) => void }) {
  const pages = pageCount(data?.total ?? 0, PAGE_SIZE);
  return (
    <div className="flex items-center justify-between pt-3 text-sm text-gray-600" data-testid="pager">
      <span>{data ? `${data.total} item${data.total === 1 ? "" : "s"}` : ""}</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <span>Page {page} of {pages}</span>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  );
}

function ListState({ q, empty }: { q: { isLoading: boolean; isError: boolean; error: unknown; data?: Page<unknown> }; empty: string }) {
  if (q.isLoading) return <div className="flex items-center gap-2 py-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading…</div>;
  if (q.isError) return <div className="py-6 text-sm text-red-600" data-testid="list-error">Could not load this list: {parseApiError(q.error)}</div>;
  if (q.data && q.data.items.length === 0) return <div className="py-6 text-sm text-gray-500" data-testid="list-empty">{empty}</div>;
  return null;
}

const Mono = ({ children, max = 12 }: { children: string | null | undefined; max?: number }) =>
  <span className="font-mono text-xs" title={children ?? ""}>{children ? (children.length > max ? `${children.slice(0, max)}…` : children) : "—"}</span>;
const Value = ({ children }: { children: string | null | undefined }) =>
  <span className="block max-w-[220px] truncate" title={children ?? ""}>{children ?? "—"}</span>;

function TableFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-[240px]" data-testid="filter-table"><SelectValue placeholder="All data" /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All data</SelectItem>
        {TABLE_OPTIONS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

// ------------------------------------------------------------------- tabs

function HistoryTab() {
  const [status, setStatus] = useState("all"), [page, setPage] = useState(1);
  const filters = { status: status === "all" ? undefined : status };
  const q = usePaged<BatchItem>("/batches", filters, page);
  return (
    <div data-testid="tab-history">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="w-[220px]" data-testid="filter-status"><SelectValue placeholder="All results" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All results</SelectItem><SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="partial">Completed with problems</SelectItem><SelectItem value="failed">Failed</SelectItem>
            <SelectItem value="started">Running or did not finish</SelectItem>
          </SelectContent>
        </Select>
        <ExportButton<BatchItem> path="/batches" filters={filters} columns={BATCH_CSV_COLUMNS} mapRow={batchCsvRow} name="sync-history" disabled={!q.data?.total} />
      </div>
      <ListState q={q} empty="No syncs yet." />
      {q.data && q.data.items.length > 0 && (
        <Table>
          <TableHeader><TableRow>
            <TableHead>Started (UTC)</TableHead><TableHead>Took</TableHead><TableHead>Instance</TableHead><TableHead>Result</TableHead>
            <TableHead className="text-right">Sent</TableHead><TableHead className="text-right">Received</TableHead><TableHead>Error</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {q.data.items.map((b) => {
              const s = batchStatus(b.status, b.startedAt);
              return (
                <TableRow key={b.batchId} data-testid="batch-row">
                  <TableCell>{formatUtc(b.startedAt)}</TableCell>
                  <TableCell>{formatDuration(b.durationMs)}</TableCell>
                  <TableCell>{b.instanceId}</TableCell>
                  <TableCell><Badge variant="outline" className={toneClass[s.tone]}>{s.label}</Badge></TableCell>
                  <TableCell className="text-right">{b.pushed}</TableCell>
                  <TableCell className="text-right">{b.pulled}</TableCell>
                  <TableCell className="max-w-[320px] text-xs text-red-700"><Value>{b.error}</Value></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pager data={q.data} page={page} onPage={setPage} />
    </div>
  );
}

function ProblemsTab({ role }: { role: "ship" | "shore" }) {
  const [failedPage, setFailedPage] = useState(1), [pendingPage, setPendingPage] = useState(1);
  const [table, setTable] = useState("all");
  const filters = { table: table === "all" ? undefined : table };
  const failed = usePaged<FailedRowItem>("/failed-rows", filters, failedPage);
  const pending = usePaged<PendingLogItem>("/pending-logs", filters, pendingPage);
  const change = (v: string) => { setTable(v); setFailedPage(1); setPendingPage(1); };
  return (
    <div className="space-y-8" data-testid="tab-problems">
      <TableFilter value={table} onChange={change} />

      <section>
        <div className="flex items-center justify-between pb-2">
          <div>
            <h3 className="text-sm font-semibold text-gray-800">Cannot be applied yet</h3>
            <p className="text-xs text-gray-500">Items from the other side that could not be saved here. They are tried again on every sync and leave this list on their own once they apply.</p>
          </div>
          <ExportButton<FailedRowItem> path="/failed-rows" filters={filters} columns={FAILED_CSV_COLUMNS} mapRow={failedCsvRow} name="sync-cannot-apply" disabled={!failed.data?.total} />
        </div>
        <ListState q={failed} empty={role === "shore" ? "Nothing here: only ships keep this list." : "Nothing is stuck."} />
        {failed.data && failed.data.items.length > 0 && (
          <Table>
            <TableHeader><TableRow>
              <TableHead>First failed (UTC)</TableHead><TableHead>Data</TableHead><TableHead>Item</TableHead><TableHead>Why</TableHead>
              <TableHead className="text-right">Tries</TableHead><TableHead>Last tried (UTC)</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {failed.data.items.map((f) => (
                <TableRow key={`${f.table}-${f.rowUuid}`} data-testid="failed-row">
                  <TableCell>{formatUtc(f.firstFailedAt)}</TableCell>
                  <TableCell>{tableLabel(f.table)}</TableCell>
                  <TableCell><Mono>{f.rowUuid}</Mono></TableCell>
                  <TableCell className="text-xs text-red-700"><Value>{f.error}</Value></TableCell>
                  <TableCell className="text-right">{f.attempts}</TableCell>
                  <TableCell>{formatUtc(f.lastAttemptAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager data={failed.data} page={failedPage} onPage={setFailedPage} />
      </section>

      <section>
        <div className="flex items-center justify-between pb-2">
          <div>
            <h3 className="text-sm font-semibold text-gray-800">Waiting to send</h3>
            <p className="text-xs text-gray-500">Changes made here that the other side has not accepted yet. The ones tried most often come first.</p>
          </div>
          <ExportButton<PendingLogItem> path="/pending-logs" filters={filters} columns={PENDING_CSV_COLUMNS} mapRow={(p) => pendingCsvRow(p)} name="sync-waiting" disabled={!pending.data?.total} />
        </div>
        <ListState q={pending} empty="Nothing is waiting to be sent." />
        {pending.data && pending.data.items.length > 0 && (
          <Table>
            <TableHeader><TableRow>
              <TableHead>Changed (UTC)</TableHead><TableHead>Data</TableHead><TableHead>Field</TableHead><TableHead>New value</TableHead>
              <TableHead className="text-right">Tries</TableHead><TableHead>Next</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {pending.data.items.map((p) => (
                <TableRow key={p.id} data-testid="pending-row">
                  <TableCell>{formatUtc(p.changedAt)}</TableCell>
                  <TableCell>{tableLabel(p.table)}</TableCell>
                  <TableCell>{p.field}</TableCell>
                  <TableCell><Value>{p.newValue}</Value></TableCell>
                  <TableCell className="text-right">{p.attempts}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={toneClass[p.state === "waiting" ? "warning" : "neutral"]}>{retryText(p)}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager data={pending.data} page={pendingPage} onPage={setPendingPage} />
      </section>
    </div>
  );
}

function ConflictsTab() {
  const [resolution, setResolution] = useState("all"), [table, setTable] = useState("all"), [page, setPage] = useState(1);
  const filters = { resolution: resolution === "all" ? undefined : resolution, table: table === "all" ? undefined : table };
  const q = usePaged<ConflictItem>("/conflicts", filters, page);
  return (
    <div data-testid="tab-conflicts">
      <p className="pb-3 text-xs text-gray-500">
        A conflict is a change that arrived while this side had its own change to the same item. Sync settles it by the ownership rules and records what it did here; nothing needs to be resolved by hand.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="flex flex-wrap gap-2">
          <Select value={resolution} onValueChange={(v) => { setResolution(v); setPage(1); }}>
            <SelectTrigger className="w-[320px]" data-testid="filter-resolution"><SelectValue placeholder="All outcomes" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All outcomes</SelectItem>
              {RESOLUTION_OPTIONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <TableFilter value={table} onChange={(v) => { setTable(v); setPage(1); }} />
        </div>
        <ExportButton<ConflictItem> path="/conflicts" filters={filters} columns={CONFLICT_CSV_COLUMNS} mapRow={conflictCsvRow} name="sync-conflicts" disabled={!q.data?.total} />
      </div>
      <ListState q={q} empty="No conflicts." />
      {q.data && q.data.items.length > 0 && (
        <Table>
          <TableHeader><TableRow>
            <TableHead>When (UTC)</TableHead><TableHead>Data</TableHead><TableHead>Field</TableHead><TableHead>This side</TableHead>
            <TableHead>Other side</TableHead><TableHead>What happened</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {q.data.items.map((c) => (
              <TableRow key={c.id} data-testid="conflict-row">
                <TableCell>{formatUtc(c.createdAt)}</TableCell>
                <TableCell>{tableLabel(c.table)}<div className="text-xs text-gray-500"><Mono>{c.rowUuid}</Mono></div></TableCell>
                <TableCell>{c.field ?? "—"}</TableCell>
                <TableCell><Value>{c.localValue}</Value></TableCell>
                <TableCell><Value>{c.incomingValue}</Value></TableCell>
                <TableCell><Badge variant="outline" className={toneClass.neutral}>{resolutionLabel(c.resolution)}</Badge></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager data={q.data} page={page} onPage={setPage} />
    </div>
  );
}

function ShipsTab() {
  const q = useQuery<{ ships: ShipItem[] }>({ queryKey: [BASE, "/ships"], queryFn: () => getJson("/ships", {}), retry: false });
  return (
    <div data-testid="tab-ships">
      <p className="pb-3 text-xs text-gray-500">Ships registered with this office. A ship that has not called for {SHIP_QUIET_DAYS} days is flagged. Registering a ship or changing its key is done in the sync admin, not here.</p>
      {q.isLoading && <div className="flex items-center gap-2 py-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading…</div>}
      {q.isError && <div className="py-6 text-sm text-red-600">Could not load ships: {parseApiError(q.error)}</div>}
      {q.data && q.data.ships.length === 0 && <div className="py-6 text-sm text-gray-500">No ships registered.</div>}
      {q.data && q.data.ships.length > 0 && (
        <Table>
          <TableHeader><TableRow>
            <TableHead>Ship</TableHead><TableHead>Vessel</TableHead><TableHead>Active</TableHead><TableHead>Last called</TableHead><TableHead>Registered (UTC)</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {q.data.ships.map((s) => (
              <TableRow key={s.instanceId} data-testid="ship-row">
                <TableCell>{s.instanceId}</TableCell>
                <TableCell><Mono max={36}>{s.vesselUuid}</Mono></TableCell>
                <TableCell>{s.isActive ? "Yes" : "No"}</TableCell>
                <TableCell>
                  {agoText(s.lastSeenAt)}{" "}
                  {shipQuiet(s) && <Badge variant="outline" className={toneClass.warning} data-testid="ship-quiet">Quiet</Badge>}
                </TableCell>
                <TableCell>{formatUtc(s.createdAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

// -------------------------------------------------- automatic sync (ships)

// The two settings of the automatic timer. The server validates and saves them and the
// timer looks at them again at once; nothing here changes data other than these two.
function AutoSyncCard({ status }: { status: SyncStatus }) {
  const { toast } = useToast();
  // The saved settings (read live by the server), not the timer's copy, which only updates at a tick.
  const saved = { enabled: status.settings.autoSyncEnabled, minutes: status.settings.intervalMinutes };
  const [enabled, setEnabled] = useState(saved.enabled);
  const [text, setText] = useState(String(saved.minutes));
  const [dirty, setDirty] = useState(false);

  // Follow the server until the user starts editing.
  useEffect(() => {
    if (!dirty) { setEnabled(saved.enabled); setText(String(saved.minutes)); }
  }, [saved.enabled, saved.minutes, dirty]);

  const parsed = parseInterval(text);
  const save = useMutation({
    mutationFn: async () => {
      if (!parsed.ok) throw new Error(parsed.error);
      return (await apiRequest("PUT", `${BASE}/settings`, { autoSyncEnabled: enabled, intervalMinutes: parsed.minutes })).json();
    },
    onSuccess: () => {
      setDirty(false);
      toast({ title: "Automatic sync saved", description: enabled && parsed.ok && parsed.minutes > 0 ? `It will sync ${intervalText(parsed.minutes)}.` : "Automatic sync is off." });
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(BASE) });
    },
    onError: (err) => toast({ title: "Not saved", description: parseApiError(err), variant: "destructive" }),
  });

  return (
    <Card data-testid="auto-sync-card">
      <CardContent className="space-y-3 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-gray-800">Automatic sync</h3>
            <p className="text-xs text-gray-500" data-testid="auto-sync-summary">{schedulerSummary(status.scheduler, status.settings)}</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <Switch checked={enabled} onCheckedChange={(v) => { setEnabled(v); setDirty(true); }} data-testid="auto-sync-switch" />
            {enabled ? "On" : "Off"}
          </label>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs text-gray-500" htmlFor="auto-sync-minutes">Minutes between syncs (0 = manual only)</label>
            <Input id="auto-sync-minutes" className="w-[160px]" inputMode="numeric" value={text}
              onChange={(e) => { setText(e.target.value); setDirty(true); }} data-testid="auto-sync-minutes" />
          </div>
          <Select value="" onValueChange={(v) => { setText(v); setDirty(true); }}>
            <SelectTrigger className="w-[200px]" data-testid="auto-sync-preset"><SelectValue placeholder="Pick a common interval" /></SelectTrigger>
            <SelectContent>{INTERVAL_PRESETS.map((p) => <SelectItem key={p.minutes} value={String(p.minutes)}>{p.label}</SelectItem>)}</SelectContent>
          </Select>
          <Button onClick={() => save.mutate()} disabled={!dirty || !parsed.ok || save.isPending} data-testid="auto-sync-save">
            {save.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving…</> : "Save"}
          </Button>
        </div>
        {dirty && !parsed.ok && <p className="text-xs text-red-600" data-testid="auto-sync-error">{parsed.error}</p>}
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------- page

function Stat({ label, value, tone, onClick, testId }: { label: string; value: ReactNode; tone?: Tone; onClick?: () => void; testId: string }) {
  return (
    <Card className={onClick ? "cursor-pointer hover:shadow-md" : ""} onClick={onClick} data-testid={testId}>
      <CardContent className="pt-4 pb-3">
        <div className="text-xs text-gray-500">{label}</div>
        <div className={`mt-1 text-lg font-semibold ${tone === "error" ? "text-red-700" : tone === "warning" ? "text-amber-700" : "text-gray-900"}`}>{value}</div>
      </CardContent>
    </Card>
  );
}

export default function SyncHistoryPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState<TabId>("history");
  const status = useQuery<SyncStatus>({
    queryKey: [BASE, "/status"], queryFn: () => getJson<SyncStatus>("/status", {}), retry: false, refetchInterval: 60_000,
  });
  const latest = usePaged<BatchItem>("/batches", {}, 1, status.isSuccess);
  const conflictCount = useQuery<Page<ConflictItem>>({
    queryKey: [BASE, "/conflicts", "count"], queryFn: () => getJson("/conflicts", { pageSize: 1 }), enabled: status.isSuccess, retry: false,
  });

  const run = useMutation<SyncRunResult, Error>({
    mutationFn: async () => (await apiRequest("POST", `${BASE}/trigger`)).json(),
    onSuccess: (result) => {
      const m = describeSyncResult(result);
      toast({ title: m.title, description: m.detail, variant: m.tone === "error" ? "destructive" : "default" });
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(BASE) });
    },
    onError: (err) => toast({ title: "Sync did not start", description: parseApiError(err), variant: "destructive" }),
  });

  if (status.isLoading) return <MainLayout><div className="p-6 text-sm text-gray-500">Loading sync information…</div></MainLayout>;
  if (status.isError || !status.data) {
    return (
      <MainLayout>
        <div className="p-6 text-sm text-red-600" data-testid="sync-page-error">Sync information is not available: {parseApiError(status.error)}</div>
      </MainLayout>
    );
  }
  const s = status.data;
  const last = latest.data?.items[0];
  const lastTone = last ? batchStatus(last.status, last.startedAt) : null;
  const isShip = s.role === "ship";

  return (
    <MainLayout>
      <div className="space-y-5 pb-8" data-testid="sync-history-page">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900" data-testid="page-title-sync">Sync history and problems</h1>
            <p className="text-sm text-gray-500">{s.instanceId} ({isShip ? "ship" : "office"}). All times are UTC.</p>
          </div>
          {isShip && (
            <Button onClick={() => run.mutate()} disabled={run.isPending || !s.clock.ok || s.engine.running.length > 0} className="bg-[#16569e] hover:bg-[#124a88]" data-testid="sync-page-run">
              {run.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Syncing…</> : <><RefreshCw className="mr-2 h-4 w-4" />Sync now</>}
            </Button>
          )}
        </div>

        {!s.clock.ok && (
          <div className="flex items-start gap-2 rounded bg-red-50 p-3 text-sm text-red-700" data-testid="sync-page-clock">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Sync is blocked by the clock settings: {s.clock.problems[0]}</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Stat testId="stat-last" label="Last sync" value={last ? agoText(last.completedAt ?? last.startedAt) : "Never"} onClick={() => setTab("history")} />
          <Stat testId="stat-result" label="Last result" tone={lastTone?.tone} value={lastTone ? lastTone.label : "—"} onClick={() => setTab("history")} />
          <Stat testId="stat-waiting" label="Waiting to send" tone={s.pendingLogs > 0 ? "warning" : undefined} value={s.pendingLogs} onClick={() => setTab("problems")} />
          <Stat testId="stat-stuck" label="Cannot be applied yet" tone={s.failedRows.count > 0 ? "warning" : undefined} value={s.failedRows.count} onClick={() => setTab("problems")} />
          <Stat testId="stat-conflicts" label="Conflicts recorded" value={conflictCount.data?.total ?? "—"} onClick={() => setTab("conflicts")} />
          <Stat testId="stat-clock" label="Clock" tone={s.clock.ok ? undefined : "error"} value={s.clock.ok ? <span className="flex items-center gap-1"><CheckCircle2 className="h-4 w-4 text-green-600" />OK</span> : "Not OK"} />
        </div>

        {isShip && <AutoSyncCard status={s} />}

        <Tabs value={tab} onValueChange={(v) => setTab(v as TabId)}>
          <TabsList>
            <TabsTrigger value="history" data-testid="tab-trigger-history">History</TabsTrigger>
            <TabsTrigger value="problems" data-testid="tab-trigger-problems">Problems</TabsTrigger>
            <TabsTrigger value="conflicts" data-testid="tab-trigger-conflicts">Conflicts</TabsTrigger>
            {!isShip && <TabsTrigger value="ships" data-testid="tab-trigger-ships">Ships</TabsTrigger>}
          </TabsList>
          <Card className="mt-3"><CardContent className="pt-4">
            <TabsContent value="history" className="mt-0"><HistoryTab /></TabsContent>
            <TabsContent value="problems" className="mt-0"><ProblemsTab role={s.role} /></TabsContent>
            <TabsContent value="conflicts" className="mt-0"><ConflictsTab /></TabsContent>
            {!isShip && <TabsContent value="ships" className="mt-0"><ShipsTab /></TabsContent>}
          </CardContent></Card>
        </Tabs>
      </div>
    </MainLayout>
  );
}
