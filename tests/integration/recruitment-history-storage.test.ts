// @vitest-environment node
import { beforeAll, afterAll, expect, it } from "vitest";
import { Pool } from "pg";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { screeningParents, screeningChildren } from "../../shared/recruitment-screening-access.mjs";

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const schema = `recruitment_history_${randomUUID().replaceAll("-", "")}`;
let db: Pool;
const candidate = randomUUID(), parent = randomUUID(), legacy = randomUUID(), actor = randomUUID();
const at = "2026-10-01T04:03:00.000Z";
const migration = readFileSync("migrations/0279_recruitment_section_history.sql", "utf8");
beforeAll(async () => {
  await pool.query(`CREATE SCHEMA "${schema}"`);
  for (const table of ["recruitment_candidates_v2", ...screeningParents, ...screeningChildren.map(c => c.table)])
    await pool.query(`CREATE TABLE "${schema}"."${table}" (LIKE public."${table}" INCLUDING ALL)`);
  db = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
  await db.query("INSERT INTO recruitment_candidates_v2(rec_can_uuid) VALUES($1)", [candidate]);
  await db.query(`INSERT INTO screening_b1_initial(b1_uuid,rec_can_uuid,submitted_by_uuid,submitted_by_name,submitted_by_designation,submitted_at)
    VALUES($1,$2,$3,'Frozen original author','Frozen original designation',$4)`, [parent, candidate, actor, at]);
  await db.query(`INSERT INTO screening_b2_references(b2_uuid,rec_can_uuid,legacy_submitted_by,submitted_date)
    VALUES($1,$2,'Unverified original author','01-Oct-2026')`, [legacy, candidate]);
  await db.query(migration);
});
afterAll(async () => {
  await db?.end();
  await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await pool.end();
});
it("copies verified stamps exactly, never attaches today's content, and leaves legacy values alone", async () => {
  const rows = (await db.query("SELECT * FROM recruitment_screening_submissions")).rows;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ parent_uuid: parent, submitted_by_uuid: actor,
    submitted_by_name: "Frozen original author", submitted_by_designation: "Frozen original designation",
    origin: "VERIFIED_STAMP", snapshot: null, snapshot_sha256: null });
  expect(rows[0].submitted_at.toISOString()).toBe(at);
  expect((await db.query("SELECT legacy_submitted_by FROM screening_b2_references")).rows[0].legacy_submitted_by).toBe("Unverified original author");
});
it("keeps migration reruns idempotent without resetting later revisions", async () => {
  await db.query("UPDATE screening_b1_initial SET shortlisted='yes' WHERE b1_uuid=$1", [parent]);
  const before = (await db.query("SELECT * FROM recruitment_screening_section_state WHERE section_number=1")).rows[0];
  await db.query(migration);
  expect((await db.query("SELECT count(*)::int AS n FROM recruitment_screening_submissions")).rows[0].n).toBe(1);
  expect((await db.query("SELECT * FROM recruitment_screening_section_state WHERE section_number=1")).rows[0]).toEqual(before);
});
it("tracks no-ops, audit-only writes, real edits and edit-and-revert distinctly", async () => {
  const revision = async () => Number((await db.query("SELECT content_revision FROM recruitment_screening_section_state WHERE section_number=1")).rows[0].content_revision);
  const start = await revision();
  await db.query("UPDATE screening_b1_initial SET updated_at=now(),shortlisted=shortlisted WHERE b1_uuid=$1", [parent]);
  expect(await revision()).toBe(start);
  await db.query("UPDATE screening_b1_initial SET shortlisted='no' WHERE b1_uuid=$1", [parent]);
  await db.query("UPDATE screening_b1_initial SET shortlisted='yes' WHERE b1_uuid=$1", [parent]);
  expect(await revision()).toBe(start + 2);
});
it.each(screeningChildren)("tracks direct and bulk insert/update/delete for $table", async child => {
  const n = child.section, key = `b${n}_uuid`, ownParent = randomUUID();
  await db.query(`INSERT INTO ${screeningParents[n - 1]}(${key},rec_can_uuid) VALUES($1,$2)`, [ownParent, candidate]);
  const rev = async () => Number((await db.query("SELECT content_revision FROM recruitment_screening_section_state WHERE section_number=$1 AND parent_uuid=$2", [n, ownParent])).rows[0].content_revision);
  const start = await rev();
  const itemKey = child.key === "id" ? "att_uuid" : child.key;
  await db.query(`INSERT INTO ${child.table}(${itemKey},${key}) SELECT gen_random_uuid()::text,$1 FROM generate_series(1,2)`, [ownParent]);
  expect(await rev()).toBe(start + 2);
  await db.query(`UPDATE ${child.table} SET sort_order=1 WHERE ${key}=$1`, [ownParent]);
  expect(await rev()).toBe(start + 4);
  await db.query(`DELETE FROM ${child.table} WHERE ${key}=$1`, [ownParent]);
  expect(await rev()).toBe(start + 6);
});
it.each(["UPDATE recruitment_screening_submissions SET submitted_by_name='Forged'",
  "DELETE FROM recruitment_screening_submissions", "TRUNCATE recruitment_screening_submissions CASCADE",
  "TRUNCATE recruitment_candidates_v2 CASCADE", "DELETE FROM recruitment_candidates_v2",
  "DELETE FROM screening_b1_initial"])("refuses history rewrite or cascading destruction: %s", async statement => {
  await expect(db.query(statement)).rejects.toThrow();
  expect((await db.query("SELECT count(*)::int n FROM recruitment_screening_submissions")).rows[0].n).toBe(1);
});
it("refuses a new snapshot-less submission and a forged migrated stamp through direct SQL", async () => {
  const base = `INSERT INTO recruitment_screening_submissions(submission_uuid,candidate_uuid,section_number,parent_uuid,
    sequence,content_revision,submitted_by_uuid,submitted_by_name,submitted_by_designation,submitted_at,origin)
    SELECT gen_random_uuid(),candidate_uuid,section_number,parent_uuid,2,content_revision,$1,'Forged','Role',now(),$2
    FROM recruitment_screening_section_state WHERE section_number=1 AND parent_uuid=$3`;
  await expect(db.query(base, [actor, "SUBMISSION", parent])).rejects.toThrow();
  await expect(db.query(base, [actor, "VERIFIED_STAMP", parent])).rejects.toThrow();
});
it("freezes file bytes and fingerprints independently of a removable live attachment", async () => {
  const ownParent = randomUUID(), submission = randomUUID(), attachment = randomUUID();
  const bytes = Buffer.from("%PDF-1.4\nregistered synthetic history test\n");
  const hash = createHash("sha256").update(bytes).digest("hex");
  await db.query("INSERT INTO screening_b3_security(b3_uuid,rec_can_uuid) VALUES($1,$2)", [ownParent, candidate]);
  await db.query("INSERT INTO screening_b3_attachments(att_uuid,b3_uuid,file_name) VALUES($1,$2,'fixture.pdf')", [attachment, ownParent]);
  const snapshot = { schemaVersion: 1, section: 3, attachments: [
    { attUuid: attachment, fileName: "fixture.pdf", fileType: "application/pdf", sha256: hash },
  ] };
  await db.query(`INSERT INTO recruitment_screening_submissions(submission_uuid,candidate_uuid,section_number,parent_uuid,
    sequence,content_revision,submitted_by_uuid,submitted_by_name,submitted_by_designation,submitted_at,origin,snapshot)
    SELECT $1,candidate_uuid,3,parent_uuid,1,content_revision,$2,'Frozen author','Frozen designation',now(),'SUBMISSION',$3::jsonb
    FROM recruitment_screening_section_state WHERE section_number=3 AND parent_uuid=$4`, [submission, actor, JSON.stringify(snapshot), ownParent]);
  await db.query(`INSERT INTO recruitment_screening_submission_files(submission_uuid,att_uuid,file_name,file_type,file_bytes)
    VALUES($1,$2,'fixture.pdf','application/pdf',$3)`, [submission, attachment, bytes]);
  await db.query("DELETE FROM screening_b3_attachments WHERE att_uuid=$1", [attachment]);
  const original = (await db.query("SELECT * FROM recruitment_screening_submission_files WHERE submission_uuid=$1", [submission])).rows[0];
  expect(original.file_bytes).toEqual(bytes); expect(original.file_sha256).toBe(hash);
  for (const statement of [
    "UPDATE recruitment_screening_submission_files SET file_name='forged.pdf'",
    "DELETE FROM recruitment_screening_submission_files",
    "TRUNCATE recruitment_screening_submission_files",
  ]) await expect(db.query(statement)).rejects.toThrow("append-only");
  expect((await db.query("SELECT * FROM recruitment_screening_submission_files WHERE submission_uuid=$1", [submission])).rows[0]).toEqual(original);
});
