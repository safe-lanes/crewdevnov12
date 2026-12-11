// Ship provisioning bundle (office -> file -> ship).
//
// A bundle carries what a brand-new ship needs before its first sync: its own
// sync settings (office URL, API key, vessel) and the reference data the sync
// does not move (masters, roles and permissions, and the crew of that one
// vessel). The office builds it; the ship imports it. Nothing here touches the
// sync engine, the capture hook or sync_field_log.
//
// Rules:
// - Only the tables in PROVISION_TABLES can be exported or imported. A bundle
//   that names any other table is refused, so a file can never write to an
//   arbitrary table.
// - The office is the authority for these tables: an import adopts the office
//   row for the same id (upsert by primary key).
// - Columns are matched by name. A column the ship does not have is dropped, a
//   column it has but the bundle lacks stays at its default. This copes with
//   schema drift (for example master_data_entries.mde_uuid).
// - The whole import is one transaction. Row counts are checked before it
//   commits; any shortfall rolls everything back.
// - The API key lives in the file in clear, so the file is a secret. It is never
//   logged. The office keeps it in clear text, as the Technical project does, so it can hand
//   the same key out again, plus a hash that the protocol checks.
// - The file does not name a company. On a multi-company office the office finds the ship's
//   company from the ship id in its master table (tenantInstances.ts), so the ship sends only
//   its instance id and key (G5).

import { timingSafeEqual } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { sql, type SQL } from "drizzle-orm";
import { SyncRequestError, type Db } from "./syncService";
import { generateApiKey, hashApiKey } from "./syncAuth";
import { assertInstanceAvailable, publishShipToMaster } from "./tenantInstances";
import { getEffectiveInstanceId, isShipInstance } from "./syncRole";
import { countRealUsers } from "./shipBootstrap";
import { syncDiag } from "./syncDiag";
import {
  findShipByVessel, findShipWithHash, getSetting, getSyncSettings, insertShip, setSetting, setShipKey,
  type Queryable, type ShipWithKey,
} from "./syncRepository";

export const BUNDLE_KIND = "sail-ship-provisioning";
export const BUNDLE_FORMAT_VERSION = 1;
const SHIP_ID = /^SHIP-[A-Z0-9_-]{1,40}$/;
const INSERT_CHUNK = 500;

// How a table's rows are chosen for one vessel.
//   all      every row (reference data the whole fleet shares)
//   assigned crew_assignments rows of this vessel
//   crew     crew_members_v2 rows of people assigned to this vessel
type Scope = "all" | "assigned" | "crew";

export interface ProvisionTable {
  table: string;
  scope: Scope;
  // Column that identifies a row on both sides when the serial id does not. Rows are then matched on it, the
  // ship keeps (or assigns) its own id, and the office id in the file is ignored. Default: "id".
  matchOn?: string;
}

// Parents before children (master_data_entries has a foreign key to data_masters).
// All of these have a primary key named "id". Its type differs (integer, text or
// uuid), so ids are handled as text wherever they are compared.
export const PROVISION_TABLES: readonly ProvisionTable[] = [
  { table: "data_masters", scope: "all" },
  { table: "master_countries", scope: "all" },
  { table: "master_nationalities", scope: "all" },
  { table: "master_languages", scope: "all" },
  { table: "master_ports", scope: "all" },
  { table: "master_vessel_types", scope: "all" },
  { table: "master_vessels", scope: "all" },
  { table: "master_vessels_api", scope: "all" },
  { table: "master_fleet_groups", scope: "all" },
  { table: "master_additional_groups", scope: "all" },
  { table: "master_crew_pools", scope: "all" },
  { table: "master_manning_agents", scope: "all" },
  { table: "master_licenses_dce", scope: "all" },
  { table: "master_appraisal_types", scope: "all" },
  { table: "master_training_category", scope: "all" },
  { table: "master_training_status", scope: "all" },
  { table: "master_travel_document_types", scope: "all" },
  { table: "master_data_entries", scope: "all" },
  { table: "master_users", scope: "all" },
  { table: "adm_menumaster_ac", scope: "all" },
  { table: "adm_rolemaster_ac", scope: "all" },
  { table: "adm_roleaccess_ac", scope: "all" },
  // Rank list: planning, the crew-list import and Rest Hours join it on the ship. Without it the ship
  // keeps whatever its migrations seeded (23 ranks on the lab ship against 40 on the office).
  { table: "adm_company_ranks_v2", scope: "all" },
  // Training Matrix and Check Compliance on the ship. These point at each other by integer id
  // (training_master_id, company_training_id, rank_id, and the ids saved inside a matrix revision), so
  // the ship takes the office's ids from this file. Parents first. After the first load, all of them
  // except oil_major_rules (no uuid column) stay current through the sync (sync_table_config.keep_id).
  { table: "adm_training_master_v2", scope: "all" },
  { table: "adm_company_training_groups_v2", scope: "all" },
  { table: "adm_available_ranks_v2", scope: "all" },
  { table: "adm_company_trainings_v2", scope: "all" },
  { table: "adm_company_training_requirements_v2", scope: "all" },
  { table: "oil_major_rules", scope: "all" },
  // Crew is matched on crew_uuid, not id: migrations seed rows on every database with serial ids of their own
  // (the DEMO-CREW-PB-* rows of 0145 are id 1..3 on a new ship and 171 on the office), so the same person can
  // sit under two ids. Every table that points at a crew row does so by crew_uuid.
  { table: "crew_members_v2", scope: "crew", matchOn: "crew_uuid" },
  { table: "crew_assignments", scope: "assigned" },
];

// The office list replaces the ship's for every shared reference table: rows the
// file does not have are removed before the import. Migrations seed some of these
// tables on a new ship with ids of their own, which would clash with the office
// rows on a second unique key (for example master_licenses_dce.entry_id). Crew
// tables are not replaced: the ship edits them.
const replacesShipRows = (t: ProvisionTable): boolean => t.scope === "all";

const TABLE_NAMES = new Set(PROVISION_TABLES.map((t) => t.table));

export interface BundleManifest {
  kind: typeof BUNDLE_KIND;
  formatVersion: number;
  generatedAt: string;
  instanceId: string;
  vesselUuid: string;
  shoreUrl: string;
  apiKey: string;
  // Highest numbered migration on the office when the bundle was made.
  lastMigration: string;
  tables: { table: string; rowCount: number }[];
  totalRows: number;
}

export interface ProvisioningBundle {
  manifest: BundleManifest;
  data: { table: string; rows: Record<string, unknown>[] }[];
}

const rowsOf = (res: any): any[] => res?.rows ?? res ?? [];
const q = (name: string): SQL => sql.raw(`"${name.replace(/"/g, '""')}"`);

export async function lastMigration(db: Queryable): Promise<string> {
  const rows = rowsOf(await db.execute(sql`SELECT max(filename) AS f FROM schema_migrations WHERE filename ~ '^[0-9]{4}_'`));
  return rows[0]?.f ? String(rows[0].f) : "";
}

export function validateShoreUrl(raw: unknown): string {
  const text = String(raw ?? "").trim().replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new SyncRequestError(400, "shoreUrl must be a full address such as https://office.example.com.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new SyncRequestError(400, "shoreUrl must start with http:// or https://.");
  return text;
}

// ------------------------------------------------------------------ export

function selectFor(t: ProvisionTable, vesselUuid: string): SQL {
  // to_jsonb() lets Postgres format every value itself, so the file does not
  // depend on the Node time zone or on column types.
  const from = q(t.table);
  if (t.scope === "assigned") return sql`SELECT to_jsonb(t) AS j FROM ${from} t WHERE t.vessel_uuid::text = ${vesselUuid} ORDER BY t.id`;
  if (t.scope === "crew") {
    return sql`SELECT to_jsonb(t) AS j FROM ${from} t
               WHERE t.crew_uuid::text IN (SELECT a.crew_uuid::text FROM crew_assignments a WHERE a.vessel_uuid::text = ${vesselUuid})
               ORDER BY t.id`;
  }
  return sql`SELECT to_jsonb(t) AS j FROM ${from} t ORDER BY t.id`;
}

export interface BuildInput {
  instanceId: string;
  vesselUuid: string;
  shoreUrl: string;
  apiKey: string;
  now?: Date;
}

export async function buildBundle(db: Queryable, input: BuildInput): Promise<ProvisioningBundle> {
  const instanceId = String(input.instanceId ?? "").trim().toUpperCase();
  const vesselUuid = String(input.vesselUuid ?? "").trim();
  const apiKey = String(input.apiKey ?? "").trim();
  if (!SHIP_ID.test(instanceId)) throw new SyncRequestError(400, "instanceId must look like SHIP-NAME.");
  if (!vesselUuid) throw new SyncRequestError(400, "vesselUuid is required.");
  if (!apiKey) throw new SyncRequestError(400, "apiKey is required.");
  const shoreUrl = validateShoreUrl(input.shoreUrl);

  const found = rowsOf(await db.execute(sql`SELECT 1 FROM master_vessels WHERE vessel_uuid::text = ${vesselUuid} LIMIT 1`));
  if (found.length === 0) throw new SyncRequestError(400, "That vessel does not exist.");

  const data: ProvisioningBundle["data"] = [];
  const tables: BundleManifest["tables"] = [];
  let totalRows = 0;
  for (const t of PROVISION_TABLES) {
    const rows = rowsOf(await db.execute(selectFor(t, vesselUuid))).map((r) => r.j as Record<string, unknown>);
    data.push({ table: t.table, rows });
    tables.push({ table: t.table, rowCount: rows.length });
    totalRows += rows.length;
  }

  // Integrity at birth: count again under the same filter. A table that changed
  // size while it was read, or an export that came back short, fails here, not
  // after the file has travelled to the ship.
  for (const t of PROVISION_TABLES) {
    const expected = tables.find((x) => x.table === t.table)!.rowCount;
    const now = rowsOf(await db.execute(sql`SELECT count(*)::int AS c FROM (${selectFor(t, vesselUuid)}) s`))[0]?.c ?? 0;
    if (Number(now) !== expected) {
      throw new SyncRequestError(409, `The data changed while the bundle was being built (${t.table}). Try again.`);
    }
  }

  return {
    manifest: {
      kind: BUNDLE_KIND,
      formatVersion: BUNDLE_FORMAT_VERSION,
      generatedAt: (input.now ?? new Date()).toISOString(),
      instanceId,
      vesselUuid,
      shoreUrl,
      apiKey,
      lastMigration: await lastMigration(db),
      tables,
      totalRows,
    },
    data,
  };
}

// The file: gzip-compressed JSON.
export const encodeBundle = (bundle: ProvisioningBundle): Buffer => gzipSync(Buffer.from(JSON.stringify(bundle), "utf8"));

// ------------------------------------------------------------------ decode

const isRowId = (v: unknown): boolean => Number.isInteger(v) || (typeof v === "string" && v.length > 0);
const bad = (message: string) => new SyncRequestError(400, `Invalid provisioning file: ${message}`);

// Accepts gzip or plain JSON. Checks the shape completely, so the import can
// trust it: known tables only, counts match, rows belong to this vessel.
export function decodeBundle(input: Buffer | string): ProvisioningBundle {
  let text: string;
  try {
    const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
    text = (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString("utf8");
  } catch {
    throw bad("the file cannot be read (is it damaged?).");
  }
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch {
    throw bad("the file is not valid JSON.");
  }
  return validateBundle(raw);
}

export function validateBundle(raw: any): ProvisioningBundle {
  const m = raw?.manifest;
  if (!m || typeof m !== "object" || !Array.isArray(raw?.data)) throw bad("manifest or data is missing.");
  if (m.kind !== BUNDLE_KIND) throw bad("this is not a ship provisioning file.");
  if (m.formatVersion !== BUNDLE_FORMAT_VERSION) throw bad(`format version ${String(m.formatVersion)} is not supported.`);
  if (!SHIP_ID.test(String(m.instanceId ?? ""))) throw bad("instanceId must look like SHIP-NAME.");
  if (!String(m.vesselUuid ?? "").trim()) throw bad("vesselUuid is missing.");
  if (!String(m.apiKey ?? "").trim()) throw bad("apiKey is missing.");
  try {
    validateShoreUrl(m.shoreUrl);
  } catch {
    throw bad("shoreUrl is not a valid address.");
  }
  if (!Array.isArray(m.tables)) throw bad("the table list is missing.");

  const seen = new Set<string>();
  for (const d of raw.data) {
    const name = String(d?.table ?? "");
    if (!TABLE_NAMES.has(name)) throw bad(`table '${name}' is not allowed.`);
    if (seen.has(name)) throw bad(`table '${name}' appears twice.`);
    seen.add(name);
    if (!Array.isArray(d.rows)) throw bad(`rows of '${name}' are missing.`);
    const entry = m.tables.find((x: any) => x?.table === name);
    if (!entry || entry.rowCount !== d.rows.length) throw bad(`row count of '${name}' does not match the manifest.`);
    for (const r of d.rows) {
      if (!r || typeof r !== "object" || Array.isArray(r)) throw bad(`'${name}' has a row that is not an object.`);
      if (!isRowId(r.id)) throw bad(`'${name}' has a row without an id.`);
      const matchOn = PROVISION_TABLES.find((t) => t.table === name)?.matchOn;
      if (matchOn && !(typeof r[matchOn] === "string" && (r[matchOn] as string).length > 0)) throw bad(`'${name}' has a row without ${matchOn}.`);
    }
    // Crew rows must belong to this ship's vessel only.
    if (name === "crew_assignments" && d.rows.some((r: any) => String(r.vessel_uuid) !== String(m.vesselUuid))) {
      throw bad("crew_assignments holds a row of another vessel.");
    }
  }
  for (const t of PROVISION_TABLES) if (!seen.has(t.table)) throw bad(`table '${t.table}' is missing.`);
  return raw as ProvisioningBundle;
}

// ------------------------------------------------------------------ import

export interface ImportOptions {
  // Allow replacing a key or ship identity that is already set on this ship.
  replaceExisting?: boolean;
}

export interface ImportResult {
  instanceId: string;
  vesselUuid: string;
  tables: { table: string; rowCount: number }[];
  totalRows: number;
}

interface ShipColumn {
  name: string;
}

async function shipColumns(tx: Queryable, table: string): Promise<ShipColumn[]> {
  const rows = rowsOf(
    await tx.execute(sql`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ${table}
        AND is_generated = 'NEVER'
        AND NOT (is_identity = 'YES' AND identity_generation = 'ALWAYS')
      ORDER BY ordinal_position`),
  );
  return rows.map((r) => ({ name: String(r.column_name) }));
}

async function importTable(tx: Queryable, table: string, rows: Record<string, unknown>[], matchOn: string = "id"): Promise<void> {
  if (rows.length === 0) return;
  const have = await shipColumns(tx, table);
  if (!have.some((c) => c.name === "id")) throw new SyncRequestError(409, `This ship has no table '${table}'. Update the ship software first.`);
  if (!have.some((c) => c.name === matchOn)) throw new SyncRequestError(409, `This ship has no column '${matchOn}' in '${table}'. Update the ship software first.`);
  const byId = matchOn === "id";
  const inBundle = new Set(rows.flatMap((r) => Object.keys(r)));
  // Matched on another column: the office id is not stored, the ship's own serial id (or the row's current id) stays.
  const cols = have.map((c) => c.name).filter((c) => inBundle.has(c) && (byId || c !== "id"));
  const colList = sql.join(cols.map((c) => q(c)), sql`, `);
  const setList = sql.join(
    cols.filter((c) => c !== "id" && c !== matchOn).map((c) => sql`${q(c)} = EXCLUDED.${q(c)}`),
    sql`, `,
  );
  const hasSet = cols.some((c) => c !== "id" && c !== matchOn);
  const conflict = hasSet ? sql`DO UPDATE SET ${setList}` : sql`DO NOTHING`;
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
    const chunk = JSON.stringify(rows.slice(i, i + INSERT_CHUNK));
    await tx.execute(sql`
      INSERT INTO ${q(table)} (${colList})
      SELECT ${colList} FROM jsonb_populate_recordset(NULL::${q(table)}, ${chunk}::jsonb)
      ON CONFLICT (${q(matchOn)}) ${conflict}`);
  }
  // Rows were inserted with explicit ids: move an integer id sequence past them.
  // Text and uuid ids have no sequence. Not needed when the ship assigned the ids itself.
  if (!byId) return;
  const seq = rowsOf(await tx.execute(sql`SELECT pg_get_serial_sequence(${`public."${table}"`}, 'id') AS seq`))[0]?.seq;
  if (seq) {
    await tx.execute(sql`SELECT setval(${String(seq)}, GREATEST(COALESCE((SELECT max(id) FROM ${q(table)}), 0), 1))`);
  }
}

// Rows are matched by id, but some reference tables have a second unique key (adm_menumaster_ac.name).
// A ship built from different migrations can hold the same names under other ids (the office's menus
// 92..95 are KPIs, Internal Comments, Internal Actions and Sync in a different order), and adding the
// rows one by one then fails on the name, mid-swap. For the shared lists, which the office replaces
// anyway, that case is retried inside a savepoint as a whole-table replace. A foreign key that still
// points at a removed row fails loudly and nothing is saved.
export async function importTableReplacing(tx: Queryable, t: ProvisionTable, rows: Record<string, unknown>[]): Promise<void> {
  const nested = (tx as any).transaction as undefined | (<T>(fn: (x: Queryable) => Promise<T>) => Promise<T>);
  try {
    await (nested ? nested.call(tx, (x) => importTable(x, t.table, rows, t.matchOn)) : importTable(tx, t.table, rows, t.matchOn));
  } catch (err: any) {
    const code = err?.cause?.code ?? err?.code;
    // 23505: a second unique key clashes. 23514: a ship-side rule refuses to change a seeded row that has
    // the same id as the office's (Rank Master refuses a changed rank code). Both mean the ship's own
    // seeded rows differ from the office list, which replaces them.
    if ((code !== "23505" && code !== "23514") || !replacesShipRows(t)) throw err;
    const again = async (x: Queryable) => {
      await x.execute(sql`DELETE FROM ${q(t.table)}`);
      await importTable(x, t.table, rows, t.matchOn);
    };
    await (nested ? nested.call(tx, again) : again(tx));
  }
}

async function countPresent(tx: Queryable, table: string, keys: string[], column: string = "id"): Promise<number> {
  const rows = rowsOf(
    await tx.execute(sql`
      SELECT count(*)::int AS c FROM ${q(table)}
      WHERE ${q(column)}::text IN (SELECT jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb))`),
  );
  return Number(rows[0]?.c ?? 0);
}

// Ship only: caller checks the role. One transaction; nothing is kept on failure.
export async function importBundle(db: Db, bundleIn: ProvisioningBundle, options: ImportOptions = {}): Promise<ImportResult> {
  const bundle = validateBundle(bundleIn);
  const m = bundle.manifest;

  return db.transaction(async (tx: Queryable) => {
    // 1. The ship must not be older than the office that made the file.
    const mine = await lastMigration(tx);
    if (m.lastMigration && mine < m.lastMigration) {
      throw new SyncRequestError(409, `This ship's software is older than the office (${mine || "none"} < ${m.lastMigration}). Update the ship first.`);
    }

    // 2. Do not silently replace a ship identity or key that is already set.
    const current = await getSyncSettings(tx);
    if (!options.replaceExisting) {
      if (current.instanceId && current.instanceId !== m.instanceId) {
        throw new SyncRequestError(409, `This ship is already '${current.instanceId}'. Tick "replace" to switch it to '${m.instanceId}'.`);
      }
      if (current.vesselUuid && current.vesselUuid !== m.vesselUuid) {
        throw new SyncRequestError(409, "This ship is already set up for another vessel. Tick \"replace\" to switch it.");
      }
      if (current.apiKey && current.apiKey !== m.apiKey) {
        throw new SyncRequestError(409, "This ship already has a different API key. Tick \"replace\" to use the new one.");
      }
    }

    // 3. Data, in dependency order. Shared lists are emptied of rows the office does not have.
    for (const t of [...PROVISION_TABLES].reverse()) {
      if (!replacesShipRows(t)) continue;
      const ids = bundle.data.find((d) => d.table === t.table)!.rows.map((r) => String(r.id));
      await tx.execute(sql`
        DELETE FROM ${q(t.table)}
        WHERE id::text NOT IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))`);
    }
    for (const t of PROVISION_TABLES) {
      const rows = bundle.data.find((d) => d.table === t.table)!.rows;
      await importTableReplacing(tx, t, rows);
    }

    // 4. Check before commit: every row of the file is now in the table.
    const result: ImportResult["tables"] = [];
    for (const t of PROVISION_TABLES) {
      const rows = bundle.data.find((d) => d.table === t.table)!.rows;
      const present = await countPresent(tx, t.table, rows.map((r) => String(r[t.matchOn ?? "id"])), t.matchOn);
      if (present !== rows.length) throw new SyncRequestError(409, `Import check failed for ${t.table}: ${present} of ${rows.length} rows present. Nothing was saved.`);
      result.push({ table: t.table, rowCount: rows.length });
    }
    const vessel = rowsOf(await tx.execute(sql`SELECT 1 FROM master_vessels WHERE vessel_uuid::text = ${m.vesselUuid} LIMIT 1`));
    if (vessel.length === 0) throw new SyncRequestError(409, "The vessel of this file is not in the imported data. Nothing was saved.");

    // 5. Connection settings, last, so a failed import leaves the ship unconfigured.
    await setSetting(tx, "instance_id", m.instanceId);
    await setSetting(tx, "vessel_uuid", m.vesselUuid);
    await setSetting(tx, "shore_url", m.shoreUrl.replace(/\/+$/, ""));
    await setSetting(tx, "sync_api_key", m.apiKey);

    return { instanceId: m.instanceId, vesselUuid: m.vesselUuid, tables: result, totalRows: result.reduce((n, t) => n + t.rowCount, 0) };
  });
}

// ------------------------------------------------------ office: ship bundle

// The office address as the vessels see it (not necessarily the address staff use).
export const PUBLIC_SHORE_URL_KEY = "public_shore_url";

export async function getPublicShoreUrl(db: Queryable): Promise<string> {
  return ((await getSetting(db, PUBLIC_SHORE_URL_KEY)) ?? "").trim().replace(/\/+$/, "");
}

export async function savePublicShoreUrl(db: Queryable, raw: unknown): Promise<string> {
  const text = String(raw ?? "").trim();
  // An empty value clears the setting.
  const value = text === "" ? "" : validateShoreUrl(text);
  await setSetting(db, PUBLIC_SHORE_URL_KEY, value);
  return value;
}

const sameHash = (a: string, b: string): boolean => {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
};

// A file means "set this ship up from scratch" (a new ship, or one that was lost or
// reinstalled). The file carries the shared reference data; the vessel's own data
// (planning, revisions, and so on) reaches the ship through the next syncs, from
// the office's delivery checkpoints for that ship. Checkpoints left over from the
// old installation would make the office think the new, empty ship already has
// all of that, so it would send nothing. They are cleared here, once the file is
// built. Re-sending is safe: the ship applies rows by identity. Only this ship's
// checkpoints are touched; history in sync_batches stays.
export async function resetShipDelivery(db: Queryable, instanceId: string): Promise<void> {
  await db.execute(sql`DELETE FROM sync_table_checkpoints WHERE instance_id = ${instanceId}`);
}

export interface ShipBundleFile {
  fileName: string;
  file: Buffer;
  instanceId: string;
  vesselUuid: string;
  totalRows: number;
}

// The office keeps only a hash of a ship's key, so a bundle can be made only by
// someone who holds the key: the person who has just registered the ship or
// rotated its key. The key is checked against the hash; it is not stored.
export async function createShipBundle(db: Queryable, instanceIdRaw: string, apiKey: unknown): Promise<ShipBundleFile> {
  const instanceId = String(instanceIdRaw ?? "").trim().toUpperCase();
  const key = String(apiKey ?? "").trim();
  const ship = await findShipWithHash(db, instanceId);
  if (!ship) throw new SyncRequestError(404, "Unknown ship.");
  if (!ship.isActive) throw new SyncRequestError(409, "This ship is not active. Activate it first.");
  if (!key || !sameHash(hashApiKey(key), ship.apiKeyHash)) {
    throw new SyncRequestError(400, "That key does not belong to this ship. A key is shown only once: rotate the key to get a new one.");
  }
  const shoreUrl = await getPublicShoreUrl(db);
  if (!shoreUrl) throw new SyncRequestError(400, "Set the office address first (the address vessels use to reach this office).");
  const bundle = await buildBundle(db, { instanceId, vesselUuid: ship.vesselUuid, shoreUrl, apiKey: key });
  await resetShipDelivery(db, instanceId);
  return {
    fileName: `${instanceId}-provisioning.json.gz`,
    file: encodeBundle(bundle),
    instanceId,
    vesselUuid: ship.vesselUuid,
    totalRows: bundle.manifest.totalRows,
  };
}

// ------------------------------------------------------- office: preview

export interface ProvisionPreview {
  instanceId: string;
  vesselUuid: string;
  vesselName: string | null;
  isActive: boolean;
  shoreUrl: string;
  lastMigration: string;
  tables: { table: string; scope: Scope; rowCount: number }[];
  totalRows: number;
  // Why a file cannot be made yet (empty when it can).
  blockers: string[];
  // false: the first download for this vessel will register the ship and make its key.
  registered: boolean;
  // true: the download will make a NEW key (a new ship, or an old ship whose key was never kept),
  // so a ship that already runs on the old key stops syncing until it imports the new file.
  newKey: boolean;
}

// What a file for this ship would hold, without making one: counts only. It needs no key, and
// it does not touch the ship's checkpoints, so it can be run as often as wanted.
export async function previewShipBundle(db: Queryable, instanceIdRaw: string): Promise<ProvisionPreview> {
  const instanceId = String(instanceIdRaw ?? "").trim().toUpperCase();
  const ship = await findShipWithHash(db, instanceId);
  if (!ship) throw new SyncRequestError(404, "Unknown ship.");
  return previewFor(db, ship, ship.instanceId, ship.vesselUuid);
}

async function previewFor(db: Queryable, ship: ShipWithKey | null, instanceId: string, vesselUuid: string): Promise<ProvisionPreview> {
  const shoreUrl = await getPublicShoreUrl(db);
  const vessel = rowsOf(await db.execute(sql`SELECT vessel FROM master_vessels WHERE vessel_uuid::text = ${vesselUuid} LIMIT 1`))[0];
  const tables: ProvisionPreview["tables"] = [];
  let totalRows = 0;
  for (const t of PROVISION_TABLES) {
    const rowCount = Number(rowsOf(await db.execute(sql`SELECT count(*)::int AS c FROM (${selectFor(t, vesselUuid)}) s`))[0]?.c ?? 0);
    tables.push({ table: t.table, scope: t.scope, rowCount });
    totalRows += rowCount;
  }
  const blockers: string[] = [];
  if (ship && !ship.isActive) blockers.push("This ship is not active. Activate it first.");
  if (!shoreUrl) blockers.push("Set the office address first (the address vessels use to reach this office).");
  if (!vessel) blockers.push("The vessel is no longer in the masters list.");
  return {
    instanceId, vesselUuid, vesselName: vessel?.vessel ?? null, isActive: ship ? ship.isActive : true, shoreUrl,
    lastMigration: await lastMigration(db), tables, totalRows, blockers,
    registered: !!ship, newKey: !ship || !ship.apiKey,
  };
}

// ------------------------------------------------- office: by vessel (Technical's flow)

// The ship id a vessel gets: SHIP-<NAME>, the letters and digits of the vessel name, 40 characters at most.
// A vessel with no usable name gets the start of its uuid.
export function shipIdFromVessel(vesselName: unknown, vesselUuid: string): string {
  const core = String(vesselName ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 40);
  return `SHIP-${core || String(vesselUuid).replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase()}`;
}

// If another vessel already holds that id, a short piece of this vessel's uuid is added, so two
// vessels with the same name never share a ship id.
function withUuidTail(base: string, vesselUuid: string): string {
  const tail = `-${String(vesselUuid).replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase()}`;
  return `${base.slice(0, 5 + 40 - tail.length)}${tail}`;
}

async function vesselRow(db: Queryable, vesselUuidRaw: unknown): Promise<{ vesselUuid: string; name: string | null }> {
  const vesselUuid = String(vesselUuidRaw ?? "").trim();
  if (!vesselUuid) throw new SyncRequestError(400, "Choose a vessel.");
  const row = rowsOf(await db.execute(sql`
    SELECT vessel_uuid::text AS vessel_uuid, vessel FROM master_vessels
    WHERE vessel_uuid::text = ${vesselUuid} AND COALESCE(is_deleted, false) = false LIMIT 1`))[0];
  if (!row) throw new SyncRequestError(404, "That vessel does not exist.");
  return { vesselUuid: String(row.vessel_uuid), name: row.vessel ?? null };
}

async function freeShipId(db: Queryable, name: string | null, vesselUuid: string): Promise<string> {
  const base = shipIdFromVessel(name, vesselUuid);
  return (await findShipWithHash(db, base)) ? withUuidTail(base, vesselUuid) : base;
}

export interface ProvisionVesselItem {
  vesselUuid: string;
  name: string;
  instanceId: string; // the ship it has, or the one it would get
  registered: boolean;
  isActive: boolean;
  lastSeenAt: string | null;
}

// Every vessel of the masters list, with its ship if it has one (the dropdown of the Provisioning page).
export async function listProvisionVessels(db: Queryable): Promise<ProvisionVesselItem[]> {
  const rows = rowsOf(await db.execute(sql`
    SELECT v.vessel_uuid::text AS vessel_uuid, v.vessel AS name, s.instance_id, s.is_active, s.last_seen_at
    FROM master_vessels v LEFT JOIN sync_ships s ON s.vessel_uuid = v.vessel_uuid::text
    WHERE COALESCE(v.is_deleted, false) = false AND v.vessel IS NOT NULL AND btrim(v.vessel) <> ''
    ORDER BY v.vessel`));
  const taken = new Set(rows.filter((r) => r.instance_id).map((r) => String(r.instance_id)));
  return rows.map((r) => {
    const vesselUuid = String(r.vessel_uuid);
    let instanceId = r.instance_id ? String(r.instance_id) : shipIdFromVessel(r.name, vesselUuid);
    if (!r.instance_id && taken.has(instanceId)) instanceId = withUuidTail(instanceId, vesselUuid);
    return {
      vesselUuid, name: String(r.name), instanceId, registered: !!r.instance_id,
      isActive: r.instance_id ? !!r.is_active : true,
      lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at).toISOString() : null,
    };
  });
}

export async function previewVesselBundle(db: Queryable, vesselUuidRaw: unknown): Promise<ProvisionPreview> {
  const v = await vesselRow(db, vesselUuidRaw);
  const ship = await findShipByVessel(db, v.vesselUuid);
  return previewFor(db, ship, ship ? ship.instanceId : await freeShipId(db, v.name, v.vesselUuid), v.vesselUuid);
}

// Technical's flow: the first download for a vessel makes its ship (id from the vessel name) and the
// ship's key; every later download carries the same key, so a ship that already runs is not broken.
// A ship registered before the key was kept (apiKey is null) gets a new key now, once.
export async function provisionShipForVessel(
  db: Queryable, vesselUuidRaw: unknown,
): Promise<ShipBundleFile & { created: boolean; newKey: boolean }> {
  const v = await vesselRow(db, vesselUuidRaw);
  const shoreUrl = await getPublicShoreUrl(db);
  if (!shoreUrl) throw new SyncRequestError(400, "Set the office address first (the address vessels use to reach this office).");

  let ship = await findShipByVessel(db, v.vesselUuid);
  let created = false;
  let newKey = false;
  if (!ship) {
    const instanceId = await freeShipId(db, v.name, v.vesselUuid);
    // Multi-company: another company may already hold this ship id.
    await assertInstanceAvailable(instanceId);
    const apiKey = generateApiKey();
    try {
      await insertShip(db, { instanceId, vesselUuid: v.vesselUuid, apiKeyHash: hashApiKey(apiKey), apiKey });
    } catch (err: any) {
      // Two people pressed Download together: the other one made the ship first, so use theirs.
      if ((err?.cause?.code ?? err?.code) !== "23505") throw err;
    }
    ship = await findShipByVessel(db, v.vesselUuid);
    if (!ship) throw new SyncRequestError(409, "Could not register a ship for this vessel. Try again.");
    created = ship.apiKey === apiKey;
    newKey = created;
  }
  if (!ship.isActive) throw new SyncRequestError(409, "This ship is not active. Activate it first.");
  let key = ship.apiKey;
  if (!key) {
    key = generateApiKey();
    if (!(await setShipKey(db, ship.instanceId, key, hashApiKey(key)))) throw new SyncRequestError(404, "Unknown ship.");
    newKey = true;
  }
  // Multi-company: the front door finds this ship's company and key in the master table. Written at
  // every download, so a ship registered before that table existed is added the first time.
  await publishShipToMaster({ instanceId: ship.instanceId, vesselUuid: ship.vesselUuid, apiKey: key });
  const bundle = await buildBundle(db, { instanceId: ship.instanceId, vesselUuid: ship.vesselUuid, shoreUrl, apiKey: key });
  await resetShipDelivery(db, ship.instanceId);
  syncDiag(`PROVISIONING FILE MADE: ship ${ship.instanceId} (${created ? "new ship, new key" : newKey ? "new key" : "same key"}), ${bundle.manifest.totalRows} rows`);
  return {
    fileName: `${ship.instanceId}-provisioning.json.gz`,
    file: encodeBundle(bundle),
    instanceId: ship.instanceId,
    vesselUuid: ship.vesselUuid,
    totalRows: bundle.manifest.totalRows,
    created, newKey,
  };
}

// ------------------------------------------------------- ship: import guard

// A file may be imported only on a ship that is already running as the ship the
// file is for. Change capture stamps every log with the instance id the server
// started with; if the file switched the id underneath it, new changes would be
// stamped with the old id and never be sent. So the id must already match, and a
// different id is a restart (SYNC_INSTANCE_ID), not an import.
export async function checkImportTarget(db: Queryable, bundleInstanceId: string): Promise<void> {
  let current: string;
  try {
    current = await getEffectiveInstanceId(db);
  } catch {
    throw new SyncRequestError(409, `This server has no sync instance id. Set SYNC_INSTANCE_ID=${bundleInstanceId} in the ship's .env, restart it, then import again.`);
  }
  if (!isShipInstance(current)) throw new SyncRequestError(409, "This is the office. A provisioning file is imported on the ship, not here.");
  if (current !== bundleInstanceId) {
    throw new SyncRequestError(409, `This ship is running as ${current}, but the file is for ${bundleInstanceId}. Set SYNC_INSTANCE_ID=${bundleInstanceId} in the ship's .env, restart it, then import again.`);
  }
}

// Decode, check the target, import. The file arrives as raw bytes.
export async function importBundleFile(db: Db, file: Buffer, options: ImportOptions = {}): Promise<ImportResult> {
  if (!file || file.length === 0) throw new SyncRequestError(400, "No file was sent.");
  try {
    const bundle = decodeBundle(file);
    await checkImportTarget(db, bundle.manifest.instanceId);
    const result = await importBundle(db, bundle, options);
    syncDiag(`PROVISIONING FILE IMPORTED: ship ${result.instanceId}, ${result.totalRows} rows in ${result.tables.length} tables`);
    return result;
  } catch (err: any) {
    syncDiag(`PROVISIONING IMPORT REFUSED: ${err?.message ?? err}`);
    throw err;
  }
}

// A ship is "blank" until its first provisioning file is imported: it holds no API
// key and no users. Only then may the file be imported without a login (nobody can
// log in to a blank ship). After that, importing needs a Vessel Admin (5.4 of the guide).
export async function isShipBlank(db: Queryable): Promise<boolean> {
  const settings = await getSyncSettings(db);
  if (settings.apiKey) return false;
  // The bootstrap admin (shipBootstrap.ts) is not a real user: it must not make the ship look set up.
  return (await countRealUsers(db)) === 0;
}
