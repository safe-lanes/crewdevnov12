// Small pure helpers for the Ships tab (ship registration and provisioning file).

const SHIP_ID = /^SHIP-[A-Z0-9_-]{1,40}$/;

// "Gas Mia" -> "SHIP-GASMIA". Letters and digits only, 40 characters at most.
export function defaultInstanceId(vesselName: string): string {
  const core = String(vesselName ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 40);
  return core ? `SHIP-${core}` : "SHIP-";
}

export function normalizeInstanceId(value: string): string {
  return String(value ?? "").trim().toUpperCase();
}

export function isValidInstanceId(value: string): boolean {
  return SHIP_ID.test(normalizeInstanceId(value));
}

// The same rule the server applies: a full http(s) address.
export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(String(value ?? "").trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// The file name the server suggests in Content-Disposition, or a safe fallback.
export function fileNameFromDisposition(header: string | null | undefined, fallback: string): string {
  const m = /filename="?([^";]+)"?/i.exec(header ?? "");
  const name = m?.[1]?.trim();
  // Never accept a path.
  return name && !/[\\/]/.test(name) ? name : fallback;
}

export interface VesselOption {
  vesselUuid: string;
  name: string;
}

// Vessels from the masters list that have no ship yet, sorted by name.
export function unregisteredVessels(masters: unknown, registeredUuids: string[]): VesselOption[] {
  if (!Array.isArray(masters)) return [];
  const taken = new Set(registeredUuids.map((u) => u.toLowerCase()));
  const seen = new Set<string>();
  const out: VesselOption[] = [];
  for (const v of masters as any[]) {
    const vesselUuid = String(v?.vesselUuid ?? v?.vessel_uuid ?? "").trim();
    if (!vesselUuid || taken.has(vesselUuid.toLowerCase()) || seen.has(vesselUuid)) continue;
    seen.add(vesselUuid);
    out.push({ vesselUuid, name: String(v?.vessel ?? v?.name ?? v?.vesselName ?? vesselUuid) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------- ship: connect

export interface ImportResultItem {
  instanceId: string;
  vesselUuid: string;
  tables: { table: string; rowCount: number }[];
  totalRows: number;
}

// A ship is connected once it knows the office address and holds a key.
export function isConnected(settings: { shoreUrl?: string; apiKeyConfigured?: boolean } | undefined): boolean {
  return !!settings && !!settings.shoreUrl && settings.apiKeyConfigured === true;
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

// "12,790 rows loaded into 24 lists", and the biggest lists, for the done message.
export function importSummary(r: ImportResultItem): { headline: string; biggest: string[] } {
  const filled = r.tables.filter((t) => t.rowCount > 0);
  return {
    headline: `${plural(r.totalRows, "row", "rows")} loaded into ${plural(filled.length, "list", "lists")} for ${r.instanceId}.`,
    biggest: [...filled].sort((a, b) => b.rowCount - a.rowCount).slice(0, 5).map((t) => `${t.table}: ${t.rowCount.toLocaleString("en-US")}`),
  };
}

// Files the picker should accept: the provisioning file is gzip (or plain JSON).
export function looksLikeBundle(name: string): boolean {
  return /\.(json\.gz|gz|json)$/i.test(name);
}

// Saves a blob as a file in the browser.
export function downloadBlob(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------- provisioning page (office)

export interface ProvisionPreview {
  instanceId: string; vesselUuid: string; vesselName: string | null; isActive: boolean; shoreUrl: string;
  lastMigration: string; tables: { table: string; scope: "all" | "assigned" | "crew"; rowCount: number }[];
  totalRows: number; blockers: string[];
  // false: the first download registers the ship. newKey: the download makes a new key.
  registered: boolean; newKey: boolean;
}

// A vessel of the dropdown (every vessel of the masters list, with its ship if it has one).
export interface ProvisionVesselItem {
  vesselUuid: string; name: string; instanceId: string; registered: boolean; isActive: boolean; lastSeenAt: string | null;
}

// "Gas Mia  -  SHIP-GASMIA", with a note when the ship is new or switched off.
export function vesselOptionLabel(v: ProvisionVesselItem): string {
  const note = !v.registered ? " (new)" : v.isActive ? "" : " (deactivated)";
  return `${v.name}  -  ${v.instanceId}${note}`;
}

// Can the Download button be pressed? (Technical's flow: no key to paste.)
export function canDownload(p: ProvisionPreview | undefined): boolean {
  return !!p && p.blockers.length === 0;
}

// What the person should know before pressing Download.
export function downloadNotice(p: ProvisionPreview): { tone: "info" | "warning"; text: string } {
  if (!p.registered) {
    return { tone: "info", text: `The first download registers ${p.instanceId} and makes its key. The key goes inside the file; there is nothing to copy.` };
  }
  if (p.newKey) {
    return { tone: "warning", text: `${p.instanceId} was registered before keys were kept, so this download makes a NEW key. A ship already running on the old key stops syncing until it imports this file.` };
  }
  return { tone: "info", text: `${p.instanceId} already has a key. This download carries the same key, so a ship that is running is not affected.` };
}

// What the file does to a ship's data, by kind of table. Shared lists replace the ship's;
// the vessel's crew is added to what the ship already has.
export function previewGroups(p: Pick<ProvisionPreview, "tables">) {
  const sum = (rows: ProvisionPreview["tables"]) => rows.reduce((n, t) => n + t.rowCount, 0);
  const shared = p.tables.filter((t) => t.scope === "all");
  const vessel = p.tables.filter((t) => t.scope !== "all");
  return {
    shared: { tables: shared, rows: sum(shared) },
    vessel: { tables: vessel, rows: sum(vessel) },
  };
}

// The key is a long random string; this only catches an empty box or an obvious slip.
export function keyLooksComplete(raw: string): boolean {
  return raw.trim().length >= 16 && !/\s/.test(raw.trim());
}

// Can the Generate button be pressed?
export function canGenerate(p: ProvisionPreview | undefined, key: string): boolean {
  return !!p && p.blockers.length === 0 && keyLooksComplete(key);
}
