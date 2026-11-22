import { readFileSync } from "node:fs";
import type { Pool } from "pg";
import { assertRegisteredIdentity, prepareTestEnvironment } from "../../scripts/test-database-guard.mjs";

/** Isolated automated fixtures only. Never disables a guard in development. */
export async function cleanupRecruitmentTestHistory(pool: Pool, candidates: string[]) {
  await prepareTestEnvironment();
  const db = await pool.connect();
  try {
    const actual = (await db.query(`SELECT (SELECT system_identifier::text FROM pg_control_system()) AS clusterid,
      (SELECT oid::text FROM pg_database WHERE datname=current_database()) AS databaseoid`)).rows[0];
    const registered = JSON.parse(readFileSync(".local/test-database-identity.json", "utf8"));
    assertRegisteredIdentity(actual, registered, JSON.parse(process.env.TEST_PROTECTED_DATABASE_IDENTITIES!));
    const names = (await db.query("SELECT first_name FROM recruitment_candidates_v2 WHERE rec_can_uuid=ANY($1::text[])", [candidates])).rows;
    if (names.some(r => !/^TEST ONLY\b/.test(r.first_name || ""))) throw Error("History cleanup accepts only synthetic TEST ONLY candidates.");
    await db.query("BEGIN");
    // Match the writer: history header before retained files. The caller first
    // awaits its requests/browser shutdown; no retries or detached teardown.
    await db.query("LOCK TABLE recruitment_screening_submissions IN SHARE ROW EXCLUSIVE MODE");
    await db.query("LOCK TABLE recruitment_screening_submission_files IN SHARE ROW EXCLUSIVE MODE");
    await db.query("ALTER TABLE recruitment_screening_submissions DISABLE TRIGGER recruitment_screening_immutable_rows");
    await db.query("ALTER TABLE recruitment_screening_submission_files DISABLE TRIGGER recruitment_screening_immutable_rows");
    await db.query("UPDATE recruitment_screening_section_state SET latest_submission_uuid=NULL,submitted_revision=NULL WHERE candidate_uuid=ANY($1::text[])", [candidates]);
    await db.query(`DELETE FROM recruitment_screening_submission_files WHERE submission_uuid IN(
      SELECT submission_uuid FROM recruitment_screening_submissions WHERE candidate_uuid=ANY($1::text[]))`, [candidates]);
    await db.query("DELETE FROM recruitment_screening_submissions WHERE candidate_uuid=ANY($1::text[])", [candidates]);
    await db.query("ALTER TABLE recruitment_screening_submission_files ENABLE TRIGGER recruitment_screening_immutable_rows");
    await db.query("ALTER TABLE recruitment_screening_submissions ENABLE TRIGGER recruitment_screening_immutable_rows");
    await db.query("COMMIT");
  } catch (error) { await db.query("ROLLBACK"); throw error; }
  finally { db.release(); }
}
