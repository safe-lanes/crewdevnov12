/** Read-only development snapshot, then migration proof in a disposable test schema. */
import pg from "pg";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inspectTestTarget, prepareTestEnvironment } from "./test-database-guard.mjs";
import { MEDICAL_ACTIONS, CLINICAL_RESOURCE, DOCTOR_VISITS_RESOURCE,
  effectiveMedicalRights, type MedicalRights, type MedicalDenial } from "../shared/crew-medical-permissions";

await inspectTestTarget();
const source = new pg.Pool({ connectionString: process.env.DATABASE_URL,
  options: "-c default_transaction_read_only=on" });
let roles: any[], grants: any[], denies: any[];
try {
  const c = await source.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    roles = (await c.query("SELECT ruid,assigned_role,roletype,is_active,is_deleted FROM adm_rolemaster_ac ORDER BY ruid")).rows;
    grants = (await c.query(`SELECT a.role_id,a.canview,a.cancreate,a.canedit,a.candelete
      FROM adm_roleaccess_ac a JOIN adm_menumaster_ac m ON m.muid=a.menu_id
      WHERE m.name='CP Medical' AND m.is_active AND NOT coalesce(m.is_deleted,false)
        AND NOT coalesce(a.is_deleted,false)`)).rows;
    denies = (await c.query("SELECT * FROM adm_crew_medical_overrides ORDER BY role_id,resource_key,action")).rows;
    await c.query("ROLLBACK");
  } finally { c.release(); }
} finally { await source.end(); }
await prepareTestEnvironment();
const schema = `test_f2_preflight_${randomUUID().replaceAll("-", "")}`;
const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
const test = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
try {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await test.query(await fs.readFile("migrations/0289_crew_medical_overrides.sql", "utf8"));
  for (const d of denies!) await test.query(`INSERT INTO adm_crew_medical_overrides
    (role_id,resource_key,action,decision,updated_by_uuid,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7)`,
  [d.role_id,d.resource_key,d.action,d.decision,d.updated_by_uuid,d.created_at,d.updated_at]);
  // Independently prove all four existing denial actions survive the split.
  for (const action of MEDICAL_ACTIONS) await test.query(`INSERT INTO adm_crew_medical_overrides
    (role_id,resource_key,action,updated_by_uuid) VALUES('TEST ONLY denial preservation',$1,$2,'TEST ONLY')`,
  [CLINICAL_RESOURCE,action]);
  const migration = await fs.readFile(".local/staged-medical-migrations/0291_crew_medical_doctor_visits.sql", "utf8")
    .catch(() => fs.readFile("migrations/0291_crew_medical_doctor_visits.sql", "utf8"));
  await test.query(migration);
  await test.query(migration); // Schema/data idempotence before any later administrative edits.
  const after = (await test.query("SELECT role_id,resource_key,action FROM adm_crew_medical_overrides")).rows;
  const results = roles!.map(role => {
    const matching = grants!.filter(g => g.role_id === role.ruid);
    assert.ok(matching.length <= 1, `STOP: ambiguous CP Medical grant for ${role.assigned_role}`);
    const rights = Object.fromEntries(MEDICAL_ACTIONS.map(a => [a,
      !!(role.is_active && !role.is_deleted && matching[0]?.[`can${a}`] &&
        (a === "view" || !["vessel","ship"].includes(String(role.roletype).trim().toLowerCase())))])) as MedicalRights;
    const asDenials = (rows: any[]): MedicalDenial[] => rows.filter(d => d.role_id === role.ruid)
      .map(d => ({resource:d.resource_key,action:d.action}));
    const before = effectiveMedicalRights(rights,asDenials(denies!),CLINICAL_RESOURCE);
    const next = effectiveMedicalRights(rights,asDenials(after),DOCTOR_VISITS_RESOURCE);
    assert.deepEqual(next,before,`STOP: F2 access changed for ${role.assigned_role}`);
    return {role:role.assigned_role,before,after:next};
  });
  assert.equal(after.filter(d => d.role_id === "TEST ONLY denial preservation" &&
    d.resource_key === DOCTOR_VISITS_RESOURCE).length,4);
  const result = {at:new Date().toISOString(),roles:results,gains:0,losses:0,
    existingDenials:denies!.length,syntheticDenialsPreserved:4,developmentWrites:0,productionQueries:0};
  await fs.mkdir("generated-artifacts/medical-f2",{recursive:true});
  await fs.writeFile("generated-artifacts/medical-f2/preflight.json",JSON.stringify(result,null,2));
  console.log(`PASS F2 preflight: ${results.length} roles, 0 gains, 0 losses; all four existing denial actions preserved.`);
} finally {
  await test.end();
  await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await admin.end();
}
