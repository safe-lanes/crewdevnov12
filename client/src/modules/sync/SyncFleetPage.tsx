import { type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, RefreshCw } from "lucide-react";
import MainLayout from "@/components/main/MainLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { parseApiError } from "@/lib/syncUi";
import { batchStatus, formatUtc } from "@/lib/syncHistoryUi";
import {
  FLEET_STATUS, activityText, durationText, fleetSummaryLine, lastSyncText, shipTitle, type FleetOverview,
} from "@/lib/syncFleetUi";
import { BASE, getJson, toneClass } from "./SyncParts";
import { SyncSubNav } from "./SyncSubNav";

// Fleet overview (office only): every registered ship with its status, and the latest activity.
// It reads what the ships have told the office; it changes nothing.
function Tile({ label, value, testId }: { label: string; value: ReactNode; testId: string }) {
  return (
    <Card data-testid={testId}><CardContent className="pt-4 pb-3">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="mt-1 text-lg font-semibold text-gray-900">{value}</div>
    </CardContent></Card>
  );
}

export default function SyncFleetPage() {
  const q = useQuery<FleetOverview>({
    queryKey: [BASE, "/fleet-overview"], queryFn: () => getJson<FleetOverview>("/fleet-overview", {}), retry: false, refetchInterval: 60_000,
  });
  const d = q.data;
  const t = d?.totals;

  return (
    <MainLayout>
      <div className="space-y-5 pb-8" data-testid="sync-fleet-page">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900" data-testid="page-title-fleet">Fleet overview</h1>
            <p className="text-sm text-gray-500">Every registered ship and when it last synced. All times are UTC.</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => q.refetch()} disabled={q.isFetching} data-testid="fleet-refresh">
            {q.isFetching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}Refresh
          </Button>
        </div>
        <SyncSubNav />

        {q.isError && <div className="text-sm text-red-600" data-testid="fleet-error">Fleet overview is not available: {parseApiError(q.error)}</div>}
        {q.isLoading && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading…</div>}

        {d && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Tile label="Registered ships" value={t!.ships} testId="fleet-total" />
              <Tile label="Synced (24 h)" value={t!.synced} testId="fleet-synced" />
              <Tile label="Stale" value={t!.stale} testId="fleet-stale" />
              <Tile label="Overdue or problems" value={t!.overdue + t!.problems} testId="fleet-attention" />
            </div>
            <p className="text-xs text-gray-500" data-testid="fleet-summary-line">
              {fleetSummaryLine(t)}
              {t!.neverSynced > 0 && ` ${t!.neverSynced} never synced.`}
              {t!.deactivated > 0 && ` ${t!.deactivated} deactivated.`}
            </p>

            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Ships</CardTitle></CardHeader>
              <CardContent>
                {d.ships.length === 0 ? (
                  <p className="text-sm text-gray-500" data-testid="fleet-empty">No ships are registered yet. Register one on the Ships tab of the vessel admin page.</p>
                ) : (
                  <Table data-testid="fleet-table">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Ship</TableHead><TableHead>Status</TableHead><TableHead>Last good sync</TableHead>
                        <TableHead>Last called</TableHead><TableHead>Last 24 hours</TableHead><TableHead className="text-right">Conflicts</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {d.ships.map((s) => {
                        const st = FLEET_STATUS[s.status];
                        return (
                          <TableRow key={s.instanceId} data-testid={`fleet-row-${s.instanceId}`}>
                            <TableCell>
                              <div className="font-medium text-gray-900">{shipTitle(s)}</div>
                              <div className="font-mono text-xs text-gray-500">{s.instanceId}</div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className={toneClass[st.tone]} title={st.hint} data-testid={`fleet-status-${s.instanceId}`}>{st.label}</Badge>
                              {s.lastError && s.status === "problems" && <div className="mt-1 max-w-xs truncate text-xs text-red-600" title={s.lastError}>{s.lastError}</div>}
                            </TableCell>
                            <TableCell title={formatUtc(s.lastGoodSyncAt)}>{lastSyncText(s.lastGoodSyncAt)}</TableCell>
                            <TableCell title={formatUtc(s.lastSeenAt)}>{lastSyncText(s.lastSeenAt)}</TableCell>
                            <TableCell className="text-xs text-gray-600">{activityText(s)}</TableCell>
                            <TableCell className="text-right">{s.conflicts}{s.conflicts7d > 0 && <span className="ml-1 text-xs text-gray-500">({s.conflicts7d} this week)</span>}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Recent activity</CardTitle></CardHeader>
              <CardContent>
                {d.activity.length === 0 ? (
                  <p className="text-sm text-gray-500" data-testid="fleet-activity-empty">No ship has synced yet.</p>
                ) : (
                  <Table data-testid="fleet-activity">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Started</TableHead><TableHead>Ship</TableHead><TableHead>Result</TableHead>
                        <TableHead className="text-right">Sent</TableHead><TableHead className="text-right">Received</TableHead><TableHead>Took</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {d.activity.map((a) => {
                        const b = batchStatus(a.status, a.startedAt);
                        return (
                          <TableRow key={a.batchId}>
                            <TableCell title={formatUtc(a.startedAt)}>{formatUtc(a.startedAt)}</TableCell>
                            <TableCell>{a.vesselName || a.instanceId}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className={toneClass[b.tone]}>{b.label}</Badge>
                              {a.errorMessage && <div className="mt-1 max-w-xs truncate text-xs text-red-600" title={a.errorMessage}>{a.errorMessage}</div>}
                            </TableCell>
                            <TableCell className="text-right">{a.recordsPushed.toLocaleString("en-US")}</TableCell>
                            <TableCell className="text-right">{a.recordsPulled.toLocaleString("en-US")}</TableCell>
                            <TableCell>{durationText(a.startedAt, a.completedAt)}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </MainLayout>
  );
}
