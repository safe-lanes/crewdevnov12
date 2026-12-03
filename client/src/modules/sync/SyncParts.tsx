import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { downloadCsv, rowsToCsv, type CsvColumn } from "@/lib/csvExport";
import { parseApiError } from "@/lib/syncUi";
import { buildQuery, pageCount, type Page, type Tone } from "@/lib/syncHistoryUi";

// Pieces shared by the sync pages: the API base, a server-paged list, CSV export, the pager and
// the empty / error states. Moved out of SyncHistoryPage so the other sync pages can use them.
export const BASE = "/api/v2/sync";
export const PAGE_SIZE = 20;

export const toneClass: Record<Tone, string> = {
  success: "bg-green-100 text-green-800 border-green-200",
  warning: "bg-amber-100 text-amber-800 border-amber-200",
  error: "bg-red-100 text-red-800 border-red-200",
  neutral: "bg-gray-100 text-gray-700 border-gray-200",
};

export async function getJson<T>(path: string, params: Record<string, string | number | undefined>): Promise<T> {
  const qs = buildQuery(params);
  return (await apiRequest("GET", `${BASE}${path}${qs ? `?${qs}` : ""}`)).json();
}

// One server-paged list. Keeps the previous page on screen while the next one loads.
export function usePaged<T>(path: string, filters: Record<string, string | undefined>, page: number, enabled = true) {
  return useQuery<Page<T>>({
    queryKey: [BASE, path, filters, page],
    queryFn: () => getJson<Page<T>>(path, { ...filters, page, pageSize: PAGE_SIZE }),
    enabled, retry: false, placeholderData: (previous) => previous,
  });
}

export function ExportButton<T>({ path, filters, columns, mapRow, name, disabled }: {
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

export function Pager({ data, page, onPage }: { data?: Page<unknown>; page: number; onPage: (p: number) => void }) {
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

export function ListState({ q, empty }: { q: { isLoading: boolean; isError: boolean; error: unknown; data?: Page<unknown> }; empty: string }) {
  if (q.isLoading) return <div className="flex items-center gap-2 py-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading…</div>;
  if (q.isError) return <div className="py-6 text-sm text-red-600" data-testid="list-error">Could not load this list: {parseApiError(q.error)}</div>;
  if (q.data && q.data.items.length === 0) return <div className="py-6 text-sm text-gray-500" data-testid="list-empty">{empty}</div>;
  return null;
}

export const Mono = ({ children, max = 12 }: { children: string | null | undefined; max?: number }) =>
  <span className="font-mono text-xs" title={children ?? ""}>{children ? (children.length > max ? `${children.slice(0, max)}…` : children) : "—"}</span>;
export const Value = ({ children }: { children: string | null | undefined }) =>
  <span className="block max-w-[220px] truncate" title={children ?? ""}>{children ?? "—"}</span>;

