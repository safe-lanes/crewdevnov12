// One-off: renames my 30 migration files in `schema_migrations` after the renumbering of 10 Dec 2026
// (0253, 0267-0295 became 0289-0318, because crew_dev owns 0253-0288).
//
// Why: migrationRunner.ts records each applied file by NAME. A database that already ran the old
// names would otherwise see the new names as unapplied and run all 30 files again.
//
// Safe by design: it renames a row only when the old name is present AND the new name is not. If BOTH are recorded (a server
// already re-ran the renamed files), the stale old row is removed. Nothing else is touched.
// Default is a dry run; pass --apply to write. Each database runs in one transaction.
//
//   npx tsx --env-file=.env scripts/remap-sync-migration-filenames.ts                    (DATABASE_URL, dry run)
//   npx tsx --env-file=.env scripts/remap-sync-migration-filenames.ts --apply
//   npx tsx scripts/remap-sync-migration-filenames.ts --apply postgres://.../db1 postgres://.../db2   (several: ship, each company database)
//
// A database that never ran the old names (a fresh one) is reported as "nothing to rename".

import pg from "pg";

export const RENAMES: ReadonlyArray<readonly [string, string]> = [
  ["0253_appraisal_derived_rows_backfill.sql", "0289_appraisal_derived_rows_backfill.sql"],
  ["0267_appraisal_delete_cascade_backfill.sql", "0290_appraisal_delete_cascade_backfill.sql"],
  ["0268_training_corresponding_in_db_ct_uuid.sql", "0291_training_corresponding_in_db_ct_uuid.sql"],
  ["0269_appraisal_b1_source_train_uuid.sql", "0292_appraisal_b1_source_train_uuid.sql"],
  ["0270_appraisal_training_needs_source_from_link.sql", "0293_appraisal_training_needs_source_from_link.sql"],
  ["0271_appraisal_child_appraisal_uuid_index.sql", "0294_appraisal_child_appraisal_uuid_index.sql"],
  ["0272_appraisal_updated_at_triggers.sql", "0295_appraisal_updated_at_triggers.sql"],
  ["0273_appraisal_master_refs.sql", "0296_appraisal_master_refs.sql"],
  ["0274_company_training_ct_uuid_from_code.sql", "0297_company_training_ct_uuid_from_code.sql"],
  ["0275_promo_training_comment_row_uuid.sql", "0298_promo_training_comment_row_uuid.sql"],
  ["0276_promo_criteria_status_unique.sql", "0299_promo_criteria_status_unique.sql"],
  ["0277_promo_checklist_verifications_comments_tables.sql", "0300_promo_checklist_verifications_comments_tables.sql"],
  ["0278_rh_natural_key_unique.sql", "0301_rh_natural_key_unique.sql"],
  ["0279_sync_tables.sql", "0302_sync_tables.sql"],
  ["0280_sync_batches_checkpoints_conflicts.sql", "0303_sync_batches_checkpoints_conflicts.sql"],
  ["0281_rh_vessel_updated_at_triggers.sql", "0304_rh_vessel_updated_at_triggers.sql"],
  ["0282_sync_vessel_revisions.sql", "0305_sync_vessel_revisions.sql"],
  ["0283_sync_ships.sql", "0306_sync_ships.sql"],
  ["0284_sync_checkpoint_watermark_text.sql", "0307_sync_checkpoint_watermark_text.sql"],
  ["0285_sync_row_aliases.sql", "0308_sync_row_aliases.sql"],
  ["0286_sync_ship_vessel_setting.sql", "0309_sync_ship_vessel_setting.sql"],
  ["0287_sync_failed_rows.sql", "0310_sync_failed_rows.sql"],
  ["0288_sync_menu.sql", "0311_sync_menu.sql"],
  ["0289_sync_public_shore_url.sql", "0312_sync_public_shore_url.sql"],
  ["0290_sync_ships_key_reissue.sql", "0313_sync_ships_key_reissue.sql"],
  ["0291_rh_daily_natural_key_partial.sql", "0314_rh_daily_natural_key_partial.sql"],
  ["0292_sync_crew_one_way_apply_order.sql", "0315_sync_crew_one_way_apply_order.sql"],
  ["0293_sync_conflict_resolution.sql", "0316_sync_conflict_resolution.sql"],
  ["0294_sync_drift_findings.sql", "0317_sync_drift_findings.sql"],
  ["0295_sync_apply_order_planning_after_assignments.sql", "0318_sync_apply_order_planning_after_assignments.sql"],
];

export async function remapDatabase(client: pg.PoolClient | pg.Client, apply: boolean): Promise<{ renamed: string[]; skipped: string[] }> {
  const has = await client.query(`SELECT to_regclass('public.schema_migrations') AS t`);
  if (!has.rows[0]?.t) return { renamed: [], skipped: [] };
  const rows = await client.query<{ filename: string }>(`SELECT filename FROM schema_migrations`);
  const present = new Set(rows.rows.map((r) => r.filename));
  const renamed: string[] = [];
  const skipped: string[] = [];
  // A new name never equals another file's old name (the text after the number differs), so a direct rename cannot clash.
  const todo: Array<readonly [string, string]> = [];
  // Already recorded under BOTH names (a server started after the rename and ran the renamed files again): the old row is stale bookkeeping.
  const stale: Array<readonly [string, string]> = [];
  for (const pair of RENAMES) {
    const [o, n] = pair;
    if (!present.has(o)) continue;
    if (present.has(n)) stale.push(pair);
    else todo.push(pair);
  }
  if (apply) {
    for (const [o] of stale) await client.query(`DELETE FROM schema_migrations WHERE filename = $1`, [o]);
    for (const [o, n] of todo) await client.query(`UPDATE schema_migrations SET filename = $2 WHERE filename = $1`, [o, n]);
  }
  for (const [o, n] of todo) renamed.push(`${o} -> ${n}`);
  for (const [o, n] of stale) skipped.push(`${o}: ${n} is already recorded, old row ${apply ? "removed" : "would be removed"}`);
  return { renamed, skipped };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const urls = args.filter((a) => !a.startsWith("--"));
  if (urls.length === 0 && process.env.DATABASE_URL) urls.push(process.env.DATABASE_URL);
  if (urls.length === 0) {
    console.error("Give a database URL, or set DATABASE_URL.");
    process.exit(2);
  }
  let failed = false;
  for (const url of urls) {
    const label = url.replace(/\/\/[^@]*@/, "//***@");
    const client = new pg.Client({ connectionString: url });
    try {
      await client.connect();
      await client.query("BEGIN");
      const r = await remapDatabase(client, apply);
      await client.query(apply ? "COMMIT" : "ROLLBACK");
      console.log(`${label}: ${r.renamed.length === 0 ? "nothing to rename" : `${apply ? "renamed" : "would rename"} ${r.renamed.length}`}`);
      for (const line of r.renamed) console.log(`   ${line}`);
      for (const line of r.skipped) console.log(`   skipped: ${line}`);
    } catch (err: any) {
      failed = true;
      try { await client.query("ROLLBACK"); } catch { /* ignore */ }
      console.error(`${label}: FAILED, nothing changed: ${err?.message ?? err}`);
    } finally {
      await client.end().catch(() => undefined);
    }
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && /remap-sync-migration-filenames/.test(process.argv[1])) void main();
