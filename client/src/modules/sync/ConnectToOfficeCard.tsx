import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, FileUp, Loader2, PlugZap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getAuthToken } from "@/lib/authToken";
import { getTenantId } from "@/lib/tenantStorage";
import { queryClient } from "@/lib/queryClient";
import { parseApiError, type SyncStatus } from "@/lib/syncUi";
import { importSummary, isConnected, looksLikeBundle, type ImportResultItem } from "@/lib/shipProvisionUi";

// Ship only: load the provisioning file made by the office. It sets the office address,
// the ship's key and vessel, and loads the reference data. All or nothing: if anything
// is wrong the ship is left as it was.
const BASE = "/api/v2/sync";

// The file goes as raw bytes (it is gzip), so this does not use the JSON helper.
async function sendFile(file: File, replace: boolean): Promise<ImportResultItem> {
  const headers: Record<string, string> = { "Content-Type": "application/octet-stream" };
  const token = getAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const tenantId = getTenantId();
  if (tenantId) headers["x-tenant-id"] = tenantId;
  const res = await fetch(`${BASE}/provision/import${replace ? "?replace=1" : ""}`, {
    method: "POST", headers, body: file, credentials: "include",
  });
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()) || res.statusText}`);
  return res.json();
}

export function ConnectToOfficeCard({ status }: { status: SyncStatus }) {
  const connected = isConnected(status.settings);
  const [open, setOpen] = useState(!connected);
  const [file, setFile] = useState<File | null>(null);
  const [replace, setReplace] = useState(false);
  const [done, setDone] = useState<ImportResultItem | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const run = useMutation({
    mutationFn: () => sendFile(file!, replace),
    onSuccess: (r) => {
      setDone(r); setFile(null); setReplace(false);
      if (input.current) input.current.value = "";
      // The page's status and the Sync Now button's status both read the ship's settings.
      queryClient.invalidateQueries({ queryKey: [BASE, "/status"] });
      queryClient.invalidateQueries({ queryKey: [`${BASE}/status`] });
    },
  });

  const summary = done ? importSummary(done) : null;
  return (
    <Card data-testid="connect-card" className={connected ? undefined : "border-amber-300"}>
      <CardContent className="space-y-3 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PlugZap className={`h-5 w-5 ${connected ? "text-green-600" : "text-amber-600"}`} />
            <div>
              <div className="text-sm font-medium text-gray-900" data-testid="connect-state">
                {connected ? "Connected to the office" : "Not connected to the office yet"}
              </div>
              <div className="text-xs text-gray-500">
                {connected ? status.settings.shoreUrl : "Import the provisioning file made by the office to set this ship up."}
              </div>
            </div>
          </div>
          {connected && (
            <Button variant="outline" size="sm" onClick={() => setOpen(!open)} data-testid="connect-toggle">
              {open ? "Hide" : "Import a new file"}
            </Button>
          )}
        </div>

        {open && (
          <div className="space-y-3 border-t pt-3" data-testid="connect-form">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={input} type="file" accept=".gz,.json,application/gzip,application/json" data-testid="connect-file"
                className="text-sm file:mr-3 file:rounded-md file:border file:bg-white file:px-3 file:py-1.5 file:text-sm"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setDone(null); run.reset(); }}
              />
              <Button size="sm" disabled={!file || !looksLikeBundle(file.name) || run.isPending} onClick={() => run.mutate()} data-testid="connect-import">
                {run.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileUp className="mr-2 h-4 w-4" />}Import
              </Button>
            </div>
            {file && !looksLikeBundle(file.name) && <div className="text-xs text-red-600">That does not look like a provisioning file (.json.gz).</div>}
            {connected && (
              <label className="flex items-center gap-2 text-xs text-gray-600">
                <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} data-testid="connect-replace" />
                Replace the key or vessel this ship already has
              </label>
            )}
            <p className="text-xs text-gray-500">
              The reference data (masters, roles, this vessel's crew) is replaced with the office's. Nothing is changed unless the whole file loads and checks out.
            </p>
            {run.isError && <div className="rounded-md bg-red-50 p-2 text-sm text-red-700" data-testid="connect-error">{parseApiError(run.error)}</div>}
            {summary && (
              <div className="rounded-md bg-green-50 p-2 text-sm text-green-800" data-testid="connect-done">
                <div className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" />{summary.headline}</div>
                {summary.biggest.length > 0 && <div className="pt-1 text-xs">{summary.biggest.join(" · ")}</div>}
                <div className="pt-1 text-xs">The ship can now sync: use Sync Now.</div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
