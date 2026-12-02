import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  describeSyncResult, parseApiError, schedulerSummary, syncBlockedReason, syncNeedsAttention, waitingText,
  type SyncRunResult, type SyncStatus,
} from "@/lib/syncUi";
import { SHIP_QUIET_DAYS, shipQuiet } from "@/lib/syncHistoryUi";

// "Sync Now" for a ship: sends what was entered on board, receives what the office
// changed. On the office the same icon opens a short summary of the ships and the
// link to the history page (the office has nothing to start). Only shown to a user
// whose role may read the sync status; if the server refuses, nothing renders.
const STATUS_KEY = ["/api/v2/sync/status"];

export default function SyncNowButton() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const { data: status } = useQuery<SyncStatus>({
    queryKey: STATUS_KEY,
    queryFn: async () => (await apiRequest("GET", STATUS_KEY[0])).json(),
    // No client-side gate: the server decides who may read sync status. A refusal (or no
    // login yet) simply means no button.
    retry: false,
    refetchInterval: 60_000,
    staleTime: 15_000,
  });

  const run = useMutation<SyncRunResult, Error>({
    mutationFn: async () => (await apiRequest("POST", "/api/v2/sync/trigger")).json(),
    onSuccess: (result) => {
      const m = describeSyncResult(result);
      toast({ title: m.title, description: m.detail, variant: m.tone === "error" ? "destructive" : "default" });
      // The data that was just received may be on screen: refresh it.
      queryClient.invalidateQueries();
    },
    onError: (err) => toast({ title: "Sync did not start", description: parseApiError(err), variant: "destructive" }),
  });

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  // Not a ship, or the server refused the status: no button.
  if (!status) return null;
  const isShip = status.role === "ship";

  const blocked = syncBlockedReason(status);
  const last = status.engine.last;
  const quietShips = (status.ships ?? []).filter((x) => shipQuiet(x)).length;
  const attention = isShip ? syncNeedsAttention(status) : quietShips > 0;
  const lastMessage = last ? describeSyncResult({ ...last, cycles: 1, capped: false }) : null;

  return (
    <div className="relative inline-block text-left" ref={box}>
      <button
        onClick={() => setOpen(!open)}
        className="relative p-2 text-gray-600 hover:text-gray-900 focus:outline-none rounded-full hover:bg-gray-200 transition-colors"
        data-testid="sync-now-button"
        aria-label={isShip ? "Sync with the office" : "Sync with the ships"}
        title={isShip ? "Sync with the office" : "Sync with the ships"}
      >
        {run.isPending ? <Loader2 size={22} className="animate-spin" /> : <RefreshCw size={22} />}
        {attention && !run.isPending && (
          <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-amber-500 border border-white" data-testid="sync-attention-dot" />
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 mt-2 w-80 bg-white rounded-lg shadow-xl border border-gray-200 z-[110] overflow-hidden"
          data-testid="sync-dropdown"
        >
          <div className="px-4 py-3 bg-gray-50 border-b border-gray-200">
            <h3 className="text-sm font-semibold text-gray-800">{isShip ? "Sync with the office" : "Sync with the ships"}</h3>
            <p className="text-xs text-gray-500 mt-0.5">{status.instanceId}</p>
          </div>

          <div className="px-4 py-3 space-y-2 text-sm text-gray-700">
            {!isShip && (
              <div className="space-y-2" data-testid="sync-office-summary">
                <p className="text-xs text-gray-500">Ships start the sync; this office answers them.</p>
                <div className="flex justify-between"><span>Ships registered</span><span className="font-medium" data-testid="sync-ships-count">{(status.ships ?? []).length}</span></div>
                {quietShips > 0 && (
                  <div className="flex items-start gap-2 text-amber-700 bg-amber-50 rounded p-2 text-xs" data-testid="sync-quiet-ships">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                    <span>{quietShips} ship(s) have not called in {SHIP_QUIET_DAYS} days or more.</span>
                  </div>
                )}
              </div>
            )}
            {isShip && (<>
            <p className="text-xs text-gray-500" data-testid="sync-scheduler-line">{schedulerSummary(status.scheduler, status.settings)}</p>
            <div className="flex justify-between">
              <span>Waiting to send</span>
              <span className="font-medium" data-testid="sync-pending">{status.pendingLogs}</span>
            </div>
            {status.failedRows.count > 0 && (
              <div className="flex items-start gap-2 text-amber-700 bg-amber-50 rounded p-2 text-xs" data-testid="sync-failed-rows">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>
                  {status.failedRows.count} item(s) from the office cannot be applied yet and are retried on every sync.
                  {status.failedRows.sample[0]?.error ? ` (${status.failedRows.sample[0].error})` : ""}
                </span>
              </div>
            )}
            {!status.clock.ok && (
              <div className="flex items-start gap-2 text-red-700 bg-red-50 rounded p-2 text-xs" data-testid="sync-clock-problem">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>{status.clock.problems[0]}</span>
              </div>
            )}
            {last && waitingText(last.remaining) && (
              <div className="text-xs text-amber-700" data-testid="sync-remaining">
                Still waiting after the last sync: {waitingText(last.remaining)}
              </div>
            )}
            {lastMessage && last && (
              <div className="flex items-start gap-2 text-xs text-gray-600" data-testid="sync-last">
                {lastMessage.tone === "success" ? <CheckCircle2 size={14} className="mt-0.5 text-green-600 shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 text-amber-600 shrink-0" />}
                <span>
                  Last sync {new Date(last.finishedAt).toLocaleString()}: {lastMessage.title}. {lastMessage.detail}
                </span>
              </div>
            )}
            </>)}
          </div>

          <div className="px-4 py-3 border-t border-gray-200 space-y-2">
            {isShip && (<>
            <button
              onClick={() => run.mutate()}
              disabled={!!blocked || run.isPending}
              title={blocked ?? undefined}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-white bg-[#16569e] rounded-md hover:bg-[#124a88] disabled:opacity-50 disabled:cursor-not-allowed"
              data-testid="sync-now-run"
            >
              {run.isPending ? <><Loader2 size={16} className="animate-spin" /> Syncing…</> : <><RefreshCw size={16} /> Sync now</>}
            </button>
            {blocked && <p className="mt-2 text-xs text-gray-500" data-testid="sync-blocked">{blocked}</p>}
            </>)}
            <Link
              href="/sync"
              onClick={() => setOpen(false)}
              className="block w-full text-center px-3 py-2 text-sm text-[#16569e] border border-[#16569e] rounded-md hover:bg-[#16569e] hover:text-white transition-colors"
              data-testid="sync-history-link"
            >
              View history and problems
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
