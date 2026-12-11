import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Table-list guard (offline review item 6a).
//
// A table written through the capture hook (captureChange / capturedInsert / capturedUpdate /
// captureRow) is logged only if it is a BOTH_EDITABLE row in sync_table_config, and it reaches the
// other side only if it is registered there at all. Nothing else notices a captured table that was
// never registered, so this test does: every captured table must be either
//   1. seeded in sync_table_config by the repo's migrations, or
//   2. on the written list CAPTURED_NOT_SYNCED_YET below, with the reason.
// Both lists are kept honest: an entry that is now seeded, or no longer captured, fails too.
//
// Like sync-capture-guard.test.ts, this reads the source (no database). Technical has no such check
// (its CI gate is planned, not built); this one is Crewing's own.

const repo = join(__dirname, "..", "..");
const serverDir = join(repo, "server");
const sharedDir = join(repo, "shared");
const migrationsDir = join(repo, "migrations");

// Captured by code but not (yet) in the repo's sync_table_config seed. Writing a table here is a
// decision: "its changes are recorded, but nothing sends them until it is registered".
const CAPTURED_NOT_SYNCED_YET: Record<string, string> = {
  // Appraisals: all rows are captured (APD/PRD change-set work) but the sync registration
  // (which side owns which part, see the appraisal sync decisions) is a later phase.
  appr_appraiser_comments_v2: "Appraisals sync: later phase",
  appr_behavioural_assessments_v2: "Appraisals sync: later phase",
  appr_competence_assessments_v2: "Appraisals sync: later phase",
  appr_office_reviews_v2: "Appraisals sync: later phase",
  appr_recommendations_v2: "Appraisals sync: later phase",
  appr_reviewers_v2: "Appraisals sync: later phase",
  appr_seafarer_comments_v2: "Appraisals sync: later phase",
  appr_targets_v2: "Appraisals sync: later phase",
  appr_training_followups_v2: "Appraisals sync: later phase",
  appr_training_needs_v2: "Appraisals sync: later phase",
  appr_trainings_v2: "Appraisals sync: later phase",
  // Promotions: captured by PRD-07, registered when the Promotions sync phase starts.
  promo_approvals_v2: "Promotions sync: later phase",
  promo_ces_tests_v2: "Promotions sync: later phase",
  promo_checklist_attachments_v2: "Promotions sync: later phase",
  promo_checklist_comments_v2: "Promotions sync: later phase",
  promo_checklist_progress_v2: "Promotions sync: later phase",
  promo_checklist_verifications_v2: "Promotions sync: later phase",
  promo_criteria_comments_v2: "Promotions sync: later phase",
  promo_criteria_status_v2: "Promotions sync: later phase",
  promo_execution_ledger_v2: "Promotions sync: later phase",
  promo_suitability_v2: "Promotions sync: later phase",
  promo_training_comments_v2: "Promotions sync: later phase",
  promo_training_needs_v2: "Promotions sync: later phase",
  promotion_reviews_v2: "Promotions sync: later phase",
  // crew_sea_service left this list in migration 0320: Check Compliance reads it on the ship, so it now syncs
  // one way, office to ship (this reverses decision P0-6 of 7 Dec).
};

function walk(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, ext, out);
    else if (ext.test(name)) out.push(p);
  }
  return out;
}

const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

// Drizzle export name -> SQL table name, from `export const x = pgTable("name"` in shared/.
function schemaNames(): Map<string, string> {
  const map = new Map<string, string>();
  for (const file of walk(sharedDir, /\.ts$/)) {
    const src = strip(readFileSync(file, "utf8"));
    for (const m of src.matchAll(/export const (\w+)\s*=\s*pgTable\(\s*["'`]([\w]+)["'`]/g)) map.set(m[1], m[2]);
  }
  return map;
}

// sync_table_config rows seeded by the migrations: table -> category (a later migration wins).
function seededTables(): Map<string, string> {
  const map = new Map<string, string>();
  const files = readdirSync(migrationsDir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  for (const f of files) {
    const sql = readFileSync(join(migrationsDir, f), "utf8");
    for (const m of sql.matchAll(/^\s*\('(\w+)',\s*'(BOTH_EDITABLE|ONE_WAY_SHORE_TO_SHIP|SHIP_ONLY|NO_SYNC)'/gm)) {
      map.set(m[1], m[2]);
    }
  }
  return map;
}

// Table identifiers that code passes to a capture call.
const DEFINITION_FILES = ["capturedWrite.ts", "changeCapture.ts"];
const HELPER_CALL = /\b(?:capturedInsert|capturedUpdate)(?:<[^>(]*>)?\(\s*[\w.]+\s*,\s*(\w+)\s*,/g;
const CAPTURE_ROW_CALL = /\bcaptureRow\(\s*\w+\s*,\s*(\w+)\s*,/g;
const TABLE_PROP = /\btable:\s*([A-Za-z_]\w*)\s*[,}]/g;
// `table: any` / `table: string` are type annotations, not tables.
const TYPE_WORDS = new Set(["any", "string", "unknown"]);
// Files whose `table: X` entries are tables handed to a capture path.
const CAPTURE_USERS = /changeCapture|capturedWrite|childRowSync|reviewChildRows/;

function capturedIdentifiers(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of walk(serverDir, /\.ts$/)) {
    if (DEFINITION_FILES.some((d) => file.endsWith(d))) continue;
    const src = strip(readFileSync(file, "utf8"));
    const ids = new Set<string>();
    for (const m of src.matchAll(HELPER_CALL)) ids.add(m[1]);
    for (const m of src.matchAll(CAPTURE_ROW_CALL)) ids.add(m[1]);
    if (CAPTURE_USERS.test(src)) {
      for (const m of src.matchAll(TABLE_PROP)) if (!TYPE_WORDS.has(m[1])) ids.add(m[1]);
    }
    for (const id of ids) found.set(id, [...(found.get(id) ?? []), file.slice(repo.length + 1).replace(/\\/g, "/")]);
  }
  return found;
}

const names = schemaNames();
const seeded = seededTables();
const identifiers = capturedIdentifiers();

const captured = new Map<string, string[]>(); // SQL name -> files
const unresolved: string[] = [];
for (const [id, files] of identifiers) {
  const sqlName = names.get(id);
  if (!sqlName) unresolved.push(`${id} (${files.join(", ")})`);
  else captured.set(sqlName, [...(captured.get(sqlName) ?? []), ...files]);
}

describe("every captured table is registered for sync, or listed as not synced yet", () => {
  it("finds the capture calls and resolves every table to its SQL name", () => {
    expect(captured.size, "scan found too few captured tables").toBeGreaterThanOrEqual(20);
    expect(unresolved, "table identifiers that match no pgTable() in shared/").toEqual([]);
  });

  it("the seed is read from the migrations", () => {
    expect(seeded.get("rh_vessel_records_v2")).toBe("BOTH_EDITABLE");
    expect(seeded.get("rh_nc_reports_v2")).toBe("BOTH_EDITABLE");
    expect(seeded.size).toBeGreaterThanOrEqual(14);
  });

  it("a captured table is seeded in sync_table_config or on CAPTURED_NOT_SYNCED_YET", () => {
    const missing = [...captured.keys()].filter((t) => !seeded.has(t) && !(t in CAPTURED_NOT_SYNCED_YET)).sort();
    expect(
      missing,
      "captured but neither registered in sync_table_config (add a migration) nor listed in CAPTURED_NOT_SYNCED_YET (with a reason)",
    ).toEqual([]);
  });

  it("CAPTURED_NOT_SYNCED_YET has no stale entry (a table that is seeded now, or no longer captured)", () => {
    const stale = Object.keys(CAPTURED_NOT_SYNCED_YET).filter((t) => seeded.has(t) || !captured.has(t)).sort();
    expect(stale).toEqual([]);
  });

  it("every seeded BOTH_EDITABLE table is captured by code (otherwise it never logs a field)", () => {
    const silent = [...seeded].filter(([t, c]) => c === "BOTH_EDITABLE" && !captured.has(t)).map(([t]) => t);
    expect(silent).toEqual([]);
  });
});
