import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import MainLayout from "@/components/main/MainLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { parseApiError, type SyncStatus } from "@/lib/syncUi";
import {
  canDownload, downloadBlob, downloadNotice, fileNameFromDisposition, previewGroups, vesselOptionLabel,
  type ProvisionPreview, type ProvisionVesselItem,
} from "@/lib/shipProvisionUi";
import { ConnectToOfficeCard } from "./ConnectToOfficeCard";
import { BASE, getJson } from "./SyncParts";
import { SyncSubNav } from "./SyncSubNav";

// Provisioning, as its own page, in the way of the Technical project. On the office: choose a vessel,
// see what its file would hold (counts only, nothing is made), then download. The first download for a
// vessel registers its ship (the id comes from the vessel name) and makes its key; later downloads carry
// the same key. On a ship: import the file. The Ships tab of the vessel admin page stays for "New key",
// deactivating a ship and registering one by hand.

function PreviewTable({ rows }: { rows: ProvisionPreview["tables"] }) {
  return (
    <Table>
      <TableHeader><TableRow><TableHead>List</TableHead><TableHead className="text-right">Rows</TableHead></TableRow></TableHeader>
      <TableBody>
        {rows.map((t) => (
          <TableRow key={t.table}>
            <TableCell className="font-mono text-xs">{t.table}</TableCell>
            <TableCell className="text-right">{t.rowCount.toLocaleString("en-US")}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function OfficePanel() {
  const { toast } = useToast();
  const vessels = useQuery<{ vessels: ProvisionVesselItem[] }>({
    queryKey: [BASE, "/provision/vessels"], queryFn: () => getJson<{ vessels: ProvisionVesselItem[] }>("/provision/vessels", {}), retry: false,
  });
  const [vesselUuid, setVesselUuid] = useState("");
  const preview = useQuery<ProvisionPreview>({
    queryKey: [BASE, "/provision/preview", vesselUuid], enabled: !!vesselUuid, retry: false,
    queryFn: () => getJson<ProvisionPreview>("/provision/preview", { vesselUuid }),
  });
  const make = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `${BASE}/provision/bundle`, { vesselUuid });
      const name = fileNameFromDisposition(res.headers.get("Content-Disposition"), "provisioning.json.gz");
      downloadBlob(name, await res.blob());
      return { name, created: res.headers.get("X-Ship-Created") === "1" };
    },
    onSuccess: ({ name, created }) => {
      // A first download made a ship: the list and the preview now show it as registered.
      queryClient.invalidateQueries({ queryKey: [BASE, "/provision/vessels"] });
      queryClient.invalidateQueries({ queryKey: [BASE, "/provision/preview", vesselUuid] });
      queryClient.invalidateQueries({ queryKey: [BASE, "/ships"] });
      toast({ title: created ? "Ship registered and file downloaded" : "File downloaded", description: `${name}. Keep it private: it holds the ship's key.` });
    },
    onError: (err) => toast({ title: "File not made", description: parseApiError(err), variant: "destructive" }),
  });
  const p = preview.data;
  const g = p ? previewGroups(p) : null;
  const list = vessels.data?.vessels ?? [];
  const notice = p ? downloadNotice(p) : null;

  return (
    <div className="space-y-4" data-testid="provision-office">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">1. Choose the vessel</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <Select value={vesselUuid} onValueChange={(v) => { setVesselUuid(v); make.reset(); }}>
            <SelectTrigger className="w-[420px]" data-testid="provision-vessel"><SelectValue placeholder={vessels.isLoading ? "Loading…" : "Select a vessel…"} /></SelectTrigger>
            <SelectContent>{list.map((v) => <SelectItem key={v.vesselUuid} value={v.vesselUuid}>{vesselOptionLabel(v)}</SelectItem>)}</SelectContent>
          </Select>
          {vessels.isError && <div className="text-xs text-red-600">Could not load vessels: {parseApiError(vessels.error)}</div>}
          {vessels.isSuccess && list.length === 0 && <div className="text-xs text-gray-500" data-testid="provision-no-vessels">There are no vessels in the masters list.</div>}
          <p className="text-xs text-gray-500">The ship id is made from the vessel's name. A vessel marked "(new)" has no ship yet; its first download registers it.</p>
        </CardContent>
      </Card>

      {vesselUuid && (
        <Card data-testid="provision-preview">
          <CardHeader className="pb-2"><CardTitle className="text-base">2. What the file will hold</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {preview.isLoading && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Counting…</div>}
            {preview.isError && <div className="text-sm text-red-600" data-testid="preview-error">Could not read the preview: {parseApiError(preview.error)}</div>}
            {p && g && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium text-gray-900">{p.vesselName ?? p.vesselUuid}</span>
                  <Badge variant="outline" className="font-mono text-xs">{p.instanceId}</Badge>
                  <span className="text-gray-500">Office address: {p.shoreUrl || "not set"}</span>
                </div>
                <p className="text-xs text-gray-500" data-testid="preview-totals">
                  {p.totalRows.toLocaleString("en-US")} rows in total: {g.shared.rows.toLocaleString("en-US")} in shared lists (they replace the ship's lists)
                  and {g.vessel.rows.toLocaleString("en-US")} for this vessel's crew (added to what the ship has).
                  The office's schema is at {p.lastMigration || "unknown"}; the ship must be on the same version or newer.
                </p>
                {p.blockers.map((b) => <div key={b} className="rounded-md bg-amber-50 p-2 text-sm text-amber-800" data-testid="preview-blocker">{b}</div>)}
                <details className="rounded-md border p-2"><summary className="cursor-pointer text-sm">Shared lists ({g.shared.tables.length})</summary><PreviewTable rows={g.shared.tables} /></details>
                <details className="rounded-md border p-2"><summary className="cursor-pointer text-sm">This vessel's crew ({g.vessel.tables.length})</summary><PreviewTable rows={g.vessel.tables} /></details>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {p && notice && (
        <Card data-testid="provision-generate">
          <CardHeader className="pb-2"><CardTitle className="text-base">3. Download the file</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className={`rounded-md p-2 text-sm ${notice.tone === "warning" ? "bg-amber-50 text-amber-800" : "bg-blue-50 text-blue-800"}`} data-testid="provision-notice">{notice.text}</div>
            <p className="text-xs text-gray-500">Making a file also makes the office send this ship everything again on its next sync.</p>
            <Button onClick={() => make.mutate()} disabled={!canDownload(p) || make.isPending} data-testid="provision-download">
              {make.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}Download provisioning file
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function SyncProvisioningPage() {
  const status = useQuery<SyncStatus>({
    queryKey: [BASE, "/status"], queryFn: () => getJson<SyncStatus>("/status", {}), retry: false, refetchInterval: 60_000,
  });
  return (
    <MainLayout>
      <div className="space-y-5 pb-8" data-testid="sync-provisioning-page">
        <div>
          <h1 className="text-2xl font-bold text-gray-900" data-testid="page-title-provisioning">Ship provisioning</h1>
          <p className="text-sm text-gray-500">The file that sets a new ship up: its key, the office address and the reference data.</p>
        </div>
        <SyncSubNav />
        {status.isLoading && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading…</div>}
        {status.isError && (
          <div className="text-sm text-red-600" data-testid="provision-error">
            Not available: {parseApiError(status.error)}{" "}
            <a href="/ship-setup" className="text-blue-700 underline">Set up this ship</a>
          </div>
        )}
        {status.data?.role === "shore" && <OfficePanel />}
        {status.data?.role === "ship" && <ConnectToOfficeCard status={status.data} />}
      </div>
    </MainLayout>
  );
}
