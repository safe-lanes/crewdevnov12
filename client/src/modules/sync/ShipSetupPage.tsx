import { useEffect, useState } from "react";
import { CheckCircle2, FileUp, Loader2, Ship } from "lucide-react";
import { Button } from "@/components/ui/button";
import { importSummary, looksLikeBundle, type ImportResultItem } from "@/lib/shipProvisionUi";

// First-time setup of a blank ship, shown at /ship-setup. A new ship has no users until
// its provisioning file is imported, so this page needs no login and does not use the
// app shell. The server refuses the import once the ship is set up.
interface SetupState {
  role: "ship" | "office" | "unknown";
  instanceId: string | null;
  canSetup: boolean;
  message: string;
}

async function errorText(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const j = JSON.parse(text);
    return String(j.error ?? j.message ?? text);
  } catch {
    return text || res.statusText;
  }
}

export default function ShipSetupPage() {
  const [state, setState] = useState<SetupState | null>(null);
  const [loadError, setLoadError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<ImportResultItem | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/ship-setup/state")
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(await errorText(r)))))
      .then((s) => live && setState(s))
      .catch((e) => live && setLoadError(e instanceof Error ? e.message : String(e)));
    return () => { live = false; };
  }, []);

  const run = async () => {
    if (!file) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/ship-setup/import", {
        method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file,
      });
      if (!res.ok) throw new Error(await errorText(res));
      setDone(await res.json());
      setFile(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const summary = done ? importSummary(done) : null;
  return (
    <div className="flex min-h-screen items-start justify-center bg-gray-50 p-6" data-testid="ship-setup-page">
      <div className="mt-10 w-full max-w-xl space-y-4 rounded-lg border bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <Ship className="h-7 w-7 text-blue-700" />
          <div>
            <h1 className="text-xl font-bold text-gray-900">Set up this ship</h1>
            <p className="text-sm text-gray-500">{state?.instanceId ?? "Checking…"}</p>
          </div>
        </div>

        {!state && !loadError && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Checking this ship…</div>}
        {loadError && <div className="rounded-md bg-red-50 p-2 text-sm text-red-700" data-testid="setup-load-error">Could not reach this ship: {loadError}</div>}

        {state && !done && !state.canSetup && (
          <div className="space-y-3">
            <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-900" data-testid="setup-closed">{state.message}</div>
            <a href="/sync" className="text-sm text-blue-700 underline">Open the Sync page</a>
          </div>
        )}

        {state?.canSetup && !done && (
          <div className="space-y-3" data-testid="setup-form">
            <p className="text-sm text-gray-700">{state.message} It loads the reference data, the roles, this vessel's crew and the connection to the office. Nothing is changed unless the whole file loads and checks out.</p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file" accept=".gz,.json,application/gzip,application/json" data-testid="setup-file"
                className="text-sm file:mr-3 file:rounded-md file:border file:bg-white file:px-3 file:py-1.5 file:text-sm"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(""); }}
              />
              <Button size="sm" disabled={!file || !looksLikeBundle(file.name) || busy} onClick={run} data-testid="setup-import">
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileUp className="mr-2 h-4 w-4" />}Import
              </Button>
            </div>
            {file && !looksLikeBundle(file.name) && <div className="text-xs text-red-600">That does not look like a provisioning file (.json.gz).</div>}
            {error && <div className="rounded-md bg-red-50 p-2 text-sm text-red-700" data-testid="setup-error">{error}</div>}
          </div>
        )}

        {summary && (
          <div className="space-y-3" data-testid="setup-done">
            <div className="rounded-md bg-green-50 p-3 text-sm text-green-800">
              <div className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" />{summary.headline}</div>
              {summary.biggest.length > 0 && <div className="pt-1 text-xs">{summary.biggest.join(" · ")}</div>}
            </div>
            <p className="text-sm text-gray-700">The ship is set up. Sign in as a Vessel Admin, open <b>Sync</b> and use <b>Sync now</b>. Delete the file: it holds the ship's key.</p>
            <a href="/" className="inline-block rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white">Open the app</a>
          </div>
        )}
      </div>
    </div>
  );
}
