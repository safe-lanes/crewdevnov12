import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Loader2, PlugZap, RefreshCw, Trash2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { parseApiError, type SyncRunResult } from "@/lib/syncUi";
import {
  buildSettingsPatch, connectionTone, describePrune, formFromView, healthHeadline, healthTone, keepText, problemChecks,
  resultBoxes, resultLines, type ConnectionTest, type HealthReport, type PruneSummary, type SettingsForm, type SettingsView, type Tone4,
} from "@/lib/syncDashboardUi";

// The dashboard cards (Phase A): health, the result of Sync now, and settings with
// "test connection" and a clean-up of old records. All of them read the same /api/v2/sync routes.
const BASE = "/api/v2/sync";

async function get<T>(path: string): Promise<T> {
  return (await apiRequest("GET", `${BASE}${path}`)).json();
}

const refreshSync = () => queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(BASE) });

const toneBox: Record<Tone4, string> = {
  success: "border-green-200 bg-green-50 text-green-800",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  error: "border-red-200 bg-red-50 text-red-800",
  neutral: "border-gray-200 bg-gray-50 text-gray-700",
};
const toneText: Record<Tone4, string> = { success: "text-green-700", warning: "text-amber-700", error: "text-red-700", neutral: "text-gray-600" };

// ------------------------------------------------------------------ health

export function SyncHealthBanner() {
  const q = useQuery<HealthReport>({ queryKey: [BASE, "/health"], queryFn: () => get("/health"), retry: false, refetchInterval: 60_000 });
  if (q.isLoading) return null;
  if (q.isError || !q.data) {
    return <div className="rounded-md border border-gray-200 bg-gray-50 p-2 text-xs text-gray-500" data-testid="health-unavailable">Health is not available: {parseApiError(q.error)}</div>;
  }
  const r = q.data;
  const tone = healthTone(r.status);
  const problems = problemChecks(r);
  const Icon = r.status === "healthy" ? CheckCircle2 : r.status === "warning" ? AlertTriangle : XCircle;
  return (
    <div className={`rounded-md border p-3 ${toneBox[tone]}`} data-testid="health-banner" data-status={r.status}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium"><Icon className="h-4 w-4" />{healthHeadline(r)}</div>
        <Button variant="ghost" size="sm" onClick={() => q.refetch()} disabled={q.isFetching} data-testid="health-refresh">
          {q.isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </Button>
      </div>
      {problems.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs" data-testid="health-problems">
          {problems.map((p) => <li key={p.key}><span className="font-semibold">{p.label}:</span> {p.message}</li>)}
        </ul>
      )}
    </div>
  );
}

// -------------------------------------------------------- result of Sync now

// While a sync runs: how long it has been going. Afterwards: what moved, what is waiting, and the log.
// Sync Now is one request that returns when it is done, so no step-by-step progress is shown (it would be invented).
export function SyncResultPanel({ running, result, label }: { running: boolean; result: SyncRunResult | null | undefined; label: string }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!running) { setElapsed(0); return; }
    const t0 = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(id);
  }, [running]);

  if (running) {
    return (
      <Card data-testid="result-running"><CardContent className="flex items-center gap-2 pt-4 text-sm text-gray-700">
        <Loader2 className="h-4 w-4 animate-spin" />Syncing with the office… {elapsed}s. A sync can take a minute on a slow link.
      </CardContent></Card>
    );
  }
  if (!result) return null;
  const lines = resultLines(result);
  return (
    <Card data-testid="result-panel">
      <CardContent className="space-y-3 pt-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          {resultBoxes(result).map((b) => (
            <div key={b.label} className="rounded-md border bg-white p-2" data-testid={`result-box-${b.label.toLowerCase().replace(/\s+/g, "-")}`}>
              <div className="text-xs text-gray-500">{b.label}</div>
              <div className="text-sm font-semibold text-gray-900">{b.value}</div>
            </div>
          ))}
        </div>
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border bg-gray-50 p-2 font-mono text-xs" data-testid="result-log">
          {lines.map((l, i) => <div key={i} className={toneText[l.tone]}>{l.text}</div>)}
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- settings

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs text-gray-600">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-gray-400">{hint}</p>}
    </div>
  );
}

interface TableStatsView {
  fieldLog: { total: number; waiting: number };
  batches: { total: number; running: number };
  conflicts: { total: number; open: number };
  failedRows: { total: number };
}

export function SyncSettingsCard() {
  const { toast } = useToast();
  const q = useQuery<SettingsView>({ queryKey: [BASE, "/settings"], queryFn: () => get("/settings"), retry: false });
  const stats = useQuery<TableStatsView>({ queryKey: [BASE, "/table-stats"], queryFn: () => get("/table-stats"), retry: false });
  const [form, setForm] = useState<SettingsForm | null>(null);
  const [test, setTest] = useState<ConnectionTest | null>(null);
  const [preview, setPreview] = useState<PruneSummary | null>(null);

  // Follow the server until the user starts editing.
  useEffect(() => { if (q.data && form === null) setForm(formFromView(q.data)); }, [q.data, form]);

  const view = q.data;
  const ship = view?.role === "ship";
  const patch = view && form ? buildSettingsPatch(form, view) : null;
  const set = (k: keyof SettingsForm, v: string) => { setForm((f) => (f ? { ...f, [k]: v } : f)); setTest(null); };

  const save = useMutation({
    mutationFn: async () => {
      if (!patch || !patch.ok) throw new Error(patch && !patch.ok ? patch.error : "Nothing to save.");
      return (await apiRequest("PUT", `${BASE}/settings`, patch.patch)).json();
    },
    onSuccess: () => { setForm(null); refreshSync(); toast({ title: "Settings saved" }); },
    onError: (err) => toast({ title: "Not saved", description: parseApiError(err), variant: "destructive" }),
  });

  const testConn = useMutation({
    mutationFn: async () => (await apiRequest("POST", `${BASE}/test-connection`, { shoreUrl: form?.shoreUrl.trim() || undefined })).json() as Promise<ConnectionTest>,
    onSuccess: setTest,
    onError: (err) => setTest({ connected: false, message: parseApiError(err), latencyMs: null, shoreInstanceId: null, clockSkewMs: null }),
  });

  const prune = useMutation({
    mutationFn: async (dryRun: boolean) => (await apiRequest("POST", `${BASE}/prune`, { dryRun })).json() as Promise<PruneSummary>,
    onSuccess: (r) => {
      if (r.dryRun) { setPreview(r); return; }
      setPreview(null);
      refreshSync();
      toast({ title: "Clean-up done", description: describePrune(r) });
    },
    onError: (err) => toast({ title: "Clean-up failed", description: parseApiError(err), variant: "destructive" }),
  });

  if (q.isLoading) return null;
  if (q.isError || !view || !form) return <Card><CardContent className="pt-4 text-sm text-red-600">Settings are not available: {parseApiError(q.error)}</CardContent></Card>;

  const dirty = patch?.ok === true && patch.changed > 0;
  const input = (k: keyof SettingsForm, width = "w-[140px]", id?: string) => (
    <Input id={id} className={width} inputMode="numeric" value={form[k]} onChange={(e) => set(k, e.target.value)} data-testid={`settings-${k}`} />
  );
  const days = (n: string) => (/^\d+$/.test(n.trim()) ? keepText(Number(n)) : "");

  return (
    <Card data-testid="settings-card">
      <CardContent className="space-y-4 pt-4">
        <div>
          <h3 className="text-sm font-semibold text-gray-800">Settings</h3>
          <p className="text-xs text-gray-500">Saved settings are used from the next sync.</p>
        </div>

        {ship && (
          <div className="space-y-3 border-b pb-4" data-testid="settings-connection">
            <Field label="Office address" hint="The address this ship uses to reach the office.">
              <div className="flex flex-wrap items-center gap-2">
                <Input className="max-w-md" value={form.shoreUrl} onChange={(e) => set("shoreUrl", e.target.value)} placeholder="https://office.example.com" data-testid="settings-shoreUrl" />
                <Button variant="outline" size="sm" onClick={() => testConn.mutate()} disabled={testConn.isPending || !form.shoreUrl.trim()} data-testid="settings-test">
                  {testConn.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PlugZap className="mr-2 h-4 w-4" />}Test connection
                </Button>
              </div>
            </Field>
            {test && <div className={`rounded-md border p-2 text-sm ${toneBox[connectionTone(test)]}`} data-testid="settings-test-result">{test.message}</div>}
            <div className="flex flex-wrap gap-4">
              <Field label="Rows per request" hint="10 to 1000">{input("chunkSize")}</Field>
              <Field label="Wait for an answer (seconds)" hint="60 to 600 (satellite links need time)">{input("timeoutSeconds")}</Field>
            </div>
          </div>
        )}

        <div className="space-y-2" data-testid="settings-retention">
          <div className="text-xs font-semibold text-gray-700">Clean-up of old records (once a day; 0 = keep for ever)</div>
          <div className="flex flex-wrap gap-4">
            <Field label="Sent changes (days)" hint={days(form.retentionFieldLogDays)}>{input("retentionFieldLogDays")}</Field>
            <Field label="Sync history (days)" hint={days(form.retentionBatchDays)}>{input("retentionBatchDays")}</Field>
            <Field label="Conflicts (days)" hint={days(form.retentionConflictDays)}>{input("retentionConflictDays")}</Field>
          </div>
          <p className="text-xs text-gray-500">Only changes the other side has already accepted are removed. A change still waiting, and rows that cannot be applied yet, are never removed.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => prune.mutate(true)} disabled={prune.isPending} data-testid="prune-preview">
              {prune.isPending && prune.variables === true ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}Check what can be removed
            </Button>
            {preview && (
              <>
                <span className="text-sm text-gray-700" data-testid="prune-preview-text">{describePrune(preview)}</span>
                {preview.total > 0 && (
                  <Button size="sm" variant="destructive" onClick={() => prune.mutate(false)} disabled={prune.isPending} data-testid="prune-run">Remove now</Button>
                )}
              </>
            )}
          </div>
          {stats.data && (
            <p className="text-xs text-gray-400" data-testid="table-stats">
              Stored: {stats.data.fieldLog.total.toLocaleString("en-US")} changes ({stats.data.fieldLog.waiting.toLocaleString("en-US")} waiting), {stats.data.batches.total.toLocaleString("en-US")} sync records, {stats.data.conflicts.total.toLocaleString("en-US")} conflicts ({stats.data.conflicts.open.toLocaleString("en-US")} open), {stats.data.failedRows.total.toLocaleString("en-US")} stuck rows.
            </p>
          )}
        </div>

        <div className="flex items-center gap-3">
          <Button onClick={() => save.mutate()} disabled={!dirty || save.isPending} data-testid="settings-save">
            {save.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving…</> : "Save settings"}
          </Button>
          {patch && !patch.ok && <span className="text-xs text-red-600" data-testid="settings-error">{patch.error}</span>}
        </div>
      </CardContent>
    </Card>
  );
}
