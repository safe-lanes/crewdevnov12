// @vitest-environment node
import { it, expect } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

const tables = ["screening_b1_initial","screening_b2_references","screening_b3_security",
  "screening_b4_certificates","screening_b5_tests","screening_b6_interviews",
  "screening_b7_training","screening_b8_shortlisting"];

it("preserves legacy bytes, validates all eight stamp constraints and refuses destructive rollback", async () => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const db = await pool.connect();
  const schema = `submission_${randomUUID().replaceAll("-","")}`;
  try {
    await db.query(`CREATE SCHEMA ${schema}`);
    await db.query(`SET search_path TO ${schema}`);
    for (const table of tables) {
      await db.query(`CREATE TABLE ${table}(id serial PRIMARY KEY, submitted_by_uuid text, submitted_date text)`);
      await db.query(`INSERT INTO ${table}(submitted_by_uuid,submitted_date) VALUES($1,$2)`,[" Old User, Old title ","01-Oct-2026"]);
    }
    const up = await readFile("migrations/0278_recruitment_verified_submissions.sql","utf8");
    const down = await readFile("migrations/rollback/0278_recruitment_verified_submissions.sql","utf8");
    await db.query(up);
    await db.query(up);
    for (const table of tables) {
      const row = (await db.query(`SELECT * FROM ${table}`)).rows[0];
      expect(row).toMatchObject({ legacy_submitted_by:" Old User, Old title ",submitted_date:"01-Oct-2026",submitted_by_uuid:null,submitted_at:null });
      await expect(db.query(`UPDATE ${table} SET submitted_by_name='Forged'`)).rejects.toMatchObject({ code:"23514" });
      await expect(db.query(`UPDATE ${table} SET submitted_by_uuid='not-a-uuid'`)).rejects.toMatchObject({ code:"22P02" });
      await db.query(`UPDATE ${table} SET submitted_by_uuid=$1,submitted_by_name='New User',
        submitted_by_designation='designation not recorded',submitted_at=now()`,[randomUUID()]);
      await expect(db.query(down)).rejects.toThrow("Rollback refused");
      await db.query(`UPDATE ${table} SET submitted_by_uuid=NULL,submitted_by_name=NULL,
        submitted_by_designation=NULL,submitted_at=NULL`);
    }
    await db.query(down);
    for (const table of tables)
      expect((await db.query(`SELECT submitted_by_uuid,submitted_date FROM ${table}`)).rows[0])
        .toEqual({submitted_by_uuid:" Old User, Old title ",submitted_date:"01-Oct-2026"});
  } finally {
    await db.query("RESET search_path");
    await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    db.release();
    await pool.end();
  }
});
