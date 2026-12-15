/**
 * Rank ID conversion, Stage 9 — permanent check.
 *
 * Rule: a record stores the Rank Master code of every rank it refers to; rank names are read
 * live from Rank Master through that code. Renaming a rank changes only its Rank Master label
 * (and adds a rename history entry); saved rank text is never rewritten.
 *
 * This check reads every table in the Drizzle schemas and fails when a text column that may
 * hold a rank name is not registered below, either with the code column kept beside it or
 * with the reason it needs none. It also fails when a registered column or its code column no
 * longer exists, so the list cannot go stale.
 *
 * Run: npx tsx scripts/check-rank-code-columns.ts
 */
import fs from "fs";
import path from "path";
import { is } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";

/** Column names that may hold a rank name (checked on text, JSON and array columns). */
const CANDIDATE = /rank|designation|position|(^|_)roles?($|_)/i;

/** Columns ending like this are code columns themselves. */
const CODE_COLUMN = /(_code|_codes)$/i;

/** Rank-name column -> the code column kept beside it in the same table. */
const PAIRED: Record<string, string> = {
  "adm_company_ranks_v2.rank": "rank_id",
  "adm_company_ranks_v2.role": "rank_id",
  "adm_vessel_org_chart_v2.rank": "rank_id",
  "adm_promotion_hierarchies_v2.rank_path": "rank_path_codes",
  "adm_rank_groups_v2.ranks": "rank_codes",
  "crew_members_v2.present_rank": "present_rank_id",
  "crew_members_v2.rank_applied_for": "rank_applied_for_id",
  "recruitment_candidates_v2.present_rank": "present_rank_id",
  "recruitment_candidates_v2.rank_applied_for": "rank_applied_for_id",
  "crew_sea_service.rank": "rank_id",
  "cand_sea_service.rank": "rank_id",
  "crew_briefings.joining_rank": "joining_rank_id",
  "crew_debriefings.rank_served": "rank_served_id",
  "crew_terminations.rank_id_snapshot": "rank_snapshot_id",
  "vessel_planning_v2.rank": "rank_code",
  "rotation_entries_v2.rank": "rank_code",
  "rotation_draft_ranks_v2.rank_name": "rank_code",
  "rotation_archive_v2.rank": "rank_code",
  "rh_crew_records_v2.rank": "rank_code",
  "rh_daily_records_v2.rank": "rank_code",
  "rh_fixed_tasks_v2.rank": "rank_code",
  "rh_nc_reports_v2.rank": "rank_code",
  "da_personnel_tested_v2.rank": "rank_code",
  "appraisal_results_v2.seafarers_rank": "seafarers_rank_code",
  "appr_appraiser_comments_v2.rank": "rank_code",
  "appr_seafarer_comments_v2.rank": "rank_code",
  "promotion_reviews_v2.promotion_to_rank": "promotion_to_rank_code",
  "promotion_reviews_v2.selected_position": "selected_position_code",
  "promo_execution_ledger_v2.from_rank": "from_rank_code",
  "promo_execution_ledger_v2.to_rank": "to_rank_code",
  "promo_checklist_progress_v2.verifier_rank": "verifier_rank_code",
  "frm_section_signatures.signer_rank": "signer_rank_code",
  "frm_section_signatures.witness_rank": "witness_rank_code",
  "training_needs_other_v2.rank": "rank_id",
  "acc_advances_v2.rank": "rank_code",
  "acc_allotments_v2.rank": "rank_code",
};

const LEGACY = "legacy table, not used by the V2 application";
const CODE = "holds a Rank Master code";
const NOT_RANK = "not a Rank Master rank name";

/** Matching columns that need no code column, with the reason. */
const EXEMPT: Record<string, string> = {
  // Codes and references.
  "adm_available_ranks_v2.rank_id": "the Rank Master code itself",
  "adm_company_ranks_v2.rank_id": CODE,
  "adm_company_ranks_v2.original_rank_id": CODE,
  "adm_vessel_org_chart_v2.rank_id": CODE,
  "adm_vessel_org_chart_v2.parent_rank_id": CODE,
  "acc_cba_reference_v2.rank_id": CODE,
  "acc_engagements_v2.rank_id_at_start": CODE,
  "acc_wage_ledger_v2.rank_id": CODE,
  "acc_wage_scale_lines_v2.rank_id": CODE,
  "crew_members_v2.present_rank_id": CODE,
  "crew_members_v2.rank_applied_for_id": CODE,
  "recruitment_candidates_v2.present_rank_id": CODE,
  "recruitment_candidates_v2.rank_applied_for_id": CODE,
  "crew_sea_service.rank_id": CODE,
  "cand_sea_service.rank_id": CODE,
  "crew_briefings.joining_rank_id": CODE,
  "crew_debriefings.rank_served_id": CODE,
  "crew_terminations.rank_snapshot_id": CODE,
  "training_needs_other_v2.rank_id": CODE,
  "vessel_planning_v2.rank_id": "client position id; the code is kept in rank_code",
  "rotation_entries_v2.rank_id": "client position id; the code is kept in rank_code",
  // Not rank names.
  "adm_forms_v2.rank_group": "rank group name, " + NOT_RANK,
  "adm_roleaccess_ac.role_id": "access-control role, " + NOT_RANK,
  "adm_rolemaster_ac.assigned_role": "access-control role, " + NOT_RANK,
  "crew_terminations.submitted_by_role": "user role, " + NOT_RANK,
  "frm_section_signatures.signer_role_uuid": "role reference, " + NOT_RANK,
  "frm_sections.responsible_role_uuid": "role reference, " + NOT_RANK,
  "frm_sections.vessel_signature_role_uuids": "role references, " + NOT_RANK,
  "appr_office_reviews_v2.position": "office reviewer job title, " + NOT_RANK,
  "appr_reviewers_v2.designation": "office reviewer job title, " + NOT_RANK,
  "rh_nc_reports_v2.office_closure_verified_by_position": "office job title, " + NOT_RANK,
  "rh_office_violation_comments_v2.reviewer_position": "office job title, " + NOT_RANK,
  "screening_b1_initial.rank_meets_criteria": "screening answer, " + NOT_RANK,
  "screening_b2_reference_items.name_designation": "free-text referee details, " + NOT_RANK,
  "master_users.designation": "user designation supplied by the parent SAIL login, not owned by this application",
  "master_users.role": "user role supplied by the parent SAIL login, " + NOT_RANK,
  "master_data_entries.designationId": "parent SAIL master data reference",
  // Legacy (non-V2) tables.
  "cba_table_entries.rank": LEGACY,
  "company_ranks.rank": LEGACY,
  "company_ranks.rank_id": LEGACY,
  "company_ranks.role": LEGACY,
  "company_ranks.original_rank_id": LEGACY,
  "crew_members.present_rank": LEGACY,
  "crew_members.rank_applied_for": LEGACY,
  "forms.rank_group": LEGACY,
  "promotion_forms.current_rank": LEGACY,
  "promotion_forms.proposed_rank": LEGACY,
  "promotion_hierarchies.rank_path": LEGACY,
  "promotion_reviews.promotion_to_rank": LEGACY,
  "rotation_archive.rank": LEGACY,
  "rotation_archive.rank_id": LEGACY,
  "vessel_planning.rank": LEGACY,
  "vessel_planning.rank_id": LEGACY,
};

const TEXT_TYPES = new Set(["string", "json", "array"]);

type SchemaColumns = { all: Map<string, Set<string>>; text: Map<string, Set<string>> };

async function loadTables(root: string): Promise<SchemaColumns> {
  const files = [path.join(root, "shared/schema.ts")];
  const v2 = path.join(root, "shared/v2");
  for (const dir of fs.readdirSync(v2).sort()) {
    const file = path.join(v2, dir, "schema.ts");
    if (fs.existsSync(file)) files.push(file);
  }
  const tables = new Map<string, Set<string>>();
  const textColumns = new Map<string, Set<string>>();
  for (const file of files) {
    const mod = await import(file);
    for (const value of Object.values(mod)) {
      if (!is(value, PgTable)) continue;
      const config = getTableConfig(value as PgTable);
      if (tables.has(config.name)) continue;
      tables.set(config.name, new Set(config.columns.map((c) => c.name)));
      textColumns.set(
        config.name,
        new Set(config.columns.filter((c) => TEXT_TYPES.has(c.dataType)).map((c) => c.name)),
      );
    }
  }
  return { all: tables, text: textColumns };
}

async function main() {
  const { all: tables, text: textColumns } = await loadTables(process.cwd());
  const problems: string[] = [];

  for (const [table, columns] of Array.from(textColumns.entries()).sort()) {
    for (const column of Array.from(columns).sort()) {
      if (!CANDIDATE.test(column) || CODE_COLUMN.test(column)) continue;
      const key = `${table}.${column}`;
      if (PAIRED[key] || EXEMPT[key]) continue;
      problems.push(
        `${key} may hold a rank name but is not registered. Store the Rank Master code in a column ` +
          `beside it and add the pair to PAIRED, or add it to EXEMPT with the reason it needs none.`,
      );
    }
  }
  for (const [key, code] of Object.entries(PAIRED)) {
    const [table, column] = key.split(".");
    const columns = tables.get(table);
    if (!columns?.has(column)) problems.push(`${key} is registered in PAIRED but no longer exists.`);
    else if (!columns.has(code)) problems.push(`${key}: its code column ${table}.${code} does not exist.`);
  }
  for (const key of Object.keys(EXEMPT)) {
    const [table, column] = key.split(".");
    if (!tables.get(table)?.has(column)) problems.push(`${key} is registered in EXEMPT but no longer exists.`);
  }

  if (problems.length > 0) {
    console.error(`Rank code check failed (${problems.length}):`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(
    `Rank code check passed: ${Object.keys(PAIRED).length} rank-name columns have a code column; ` +
      `${Object.keys(EXEMPT).length} other matching columns are registered as needing none.`,
  );
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
