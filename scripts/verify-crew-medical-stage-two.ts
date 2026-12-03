/**
 * Isolated Medical compatibility/projection evidence.
 * Reads development permission facts read-only; writes only disposable tables
 * in the independently registered automated-test database. No app bootstrap.
 * Run: node --import tsx scripts/verify-crew-medical-stage-two.ts
 */
import pg from "pg";
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql, eq, and, desc } from "drizzle-orm";
import { inspectTestTarget, prepareTestEnvironment } from "./test-database-guard.mjs";
import { roleMedicalPermissions } from "../server/v2/crew-pool/medicalPermissions";
import { withMedicalReadState, medicalReadColumns, medicalAttachmentProjection, anyMedicalReadCondition, operationalFitnessVisible, doctorVisitsReadCondition } from "../server/v2/crew-pool/medicalReadScope";
import { crewMembersV2, crewPreJoiningMedicals, crewDoctorVisits } from "../shared/v2/crew-pool/schema";
import { FITNESS_RESOURCE, CLINICAL_RESOURCE, MEDICAL_ACTIONS } from "../shared/crew-medical-permissions";
import { readOnboardMedicalList } from "../server/v2/vessel/onboardMedicalRead";

await inspectTestTarget();
const development = new pg.Pool({ connectionString: process.env.DATABASE_URL, options: "-c default_transaction_read_only=on" });
let snapshot: any;
try {
  const c = await development.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const roles = (await c.query(`SELECT ruid,assigned_role,roletype,is_active,is_deleted FROM adm_rolemaster_ac ORDER BY ruid`)).rows;
    const menus = (await c.query(`SELECT muid,name,route FROM adm_menumaster_ac WHERE name IN
      ('CP Medical','Vessel','Vessel Database','Crew Database','Onboard Medical') AND is_active AND NOT coalesce(is_deleted,false)`)).rows;
    for (const name of ["CP Medical", "Vessel", "Vessel Database", "Crew Database", "Onboard Medical"])
      assert.equal(menus.filter((m: any) => m.name === name).length, 1, `Unique ${name} source required`);
    const grants = (await c.query(`SELECT a.role_id,a.menu_id,a.canview,a.cancreate,a.canedit,a.candelete
      FROM adm_roleaccess_ac a JOIN adm_menumaster_ac m ON m.muid=a.menu_id
      WHERE m.muid=ANY($1::text[]) AND NOT coalesce(a.is_deleted,false)`, [menus.map((m: any) => m.muid)])).rows;
    snapshot = { roles, menus, grants };
    await c.query("ROLLBACK");
  } finally { c.release(); }
} finally { await development.end(); }
await prepareTestEnvironment();
const schema = `test_medical_stage2_${randomUUID().replaceAll("-", "")}`;
const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
const db = drizzle(pool);
const root = "generated-artifacts/medical-f2";
await fs.mkdir(root, { recursive: true });
const result: any = { at: new Date().toISOString(), schema, developmentWrites: 0, productionQueries: 0, roles: [] };
try {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const tables = ["adm_rolemaster_ac", "adm_menumaster_ac", "adm_roleaccess_ac", "crew_members_v2",
    "crew_pre_joining_medicals", "crew_medical_attachments", "crew_doctor_visits", "crew_doctor_visits_attachments", "crew_assignments"];
  for (const table of tables) await pool.query(`CREATE TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`);
  for (const n of ["0289_crew_medical_overrides.sql", "0290_crew_medical_override_check.sql", "0291_crew_medical_doctor_visits.sql"]) {
    const staged = `.local/staged-medical-migrations/${n}`;
    const migration = await fs.readFile(staged).catch(() => fs.readFile(`migrations/${n}`));
    await pool.query(migration.toString());
  }
  for (const r of snapshot.roles) await pool.query(`INSERT INTO adm_rolemaster_ac
    (ruid,assigned_role,roletype,is_active,is_deleted) VALUES($1,$2,$3,$4,$5)`,
  [r.ruid, r.assigned_role, r.roletype, r.is_active, r.is_deleted]);
  for (const m of snapshot.menus) await pool.query(`INSERT INTO adm_menumaster_ac(muid,name,route) VALUES($1,$2,$3)`, [m.muid, m.name, m.route]);
  for (const g of snapshot.grants) await pool.query(`INSERT INTO adm_roleaccess_ac
    (rauid,role_id,menu_id,canview,cancreate,canedit,candelete) VALUES($1,$2,$3,$4,$5,$6,$7)`,
  [randomUUID(), g.role_id, g.menu_id, g.canview, g.cancreate, g.canedit, g.candelete]);
  let differences = 0;
  for (const r of snapshot.roles) {
    const state = await roleMedicalPermissions(db, r.ruid);
    const eligible = r.is_active && !r.is_deleted;
    const ship = ["ship", "vessel"].includes(String(r.roletype).trim().toLowerCase());
    const own = (name: string, action: string) => {
      const menu = snapshot.menus.find((m: any) => m.name === name);
      const grants = snapshot.grants.filter((g: any) => g.role_id === r.ruid && g.menu_id === menu.muid);
      assert.ok(grants.length <= 1, "Ambiguous grant");
      return !!(eligible && grants[0]?.[`can${action}`]);
    };
    const before = Object.fromEntries(MEDICAL_ACTIONS.map(a => [a, own("CP Medical", a) && (a === "view" || !ship)]));
    const effective = (rights: any) => Object.fromEntries(MEDICAL_ACTIONS.map(a => [a, rights[a] && (a === "view" || !ship)]));
    const summary = own("Vessel", "view") && own("Vessel Database", "view");
    const after = { fitness: effective(state.fitness), clinical: effective(state.clinical), doctorVisits: effective(state.doctorVisits),
      operationalFitness: withMedicalReadState(state, operationalFitnessVisible) };
    const equal = JSON.stringify(before) === JSON.stringify(after.fitness) &&
      JSON.stringify(before) === JSON.stringify(after.clinical) &&
      JSON.stringify(before) === JSON.stringify(after.doctorVisits) && summary === after.operationalFitness;
    if (!equal) differences++;
    result.roles.push({ role: r.assigned_role, eligible, before, after, operationalBefore: summary, equal });
  }
  assert.equal(differences, 0, "STOP: an initial entitlement changed");
  result.compatibility = { roles: result.roles.length, gains: 0, losses: 0, differences };
  await pool.query(`INSERT INTO crew_members_v2(crew_uuid,emp_no,first_name)
    SELECT 'medical-bench-'||n,'MEDICAL-BENCH-'||n,'TEST ONLY Medical benchmark' FROM generate_series(1,10000) n`);
  await pool.query(`INSERT INTO crew_pre_joining_medicals(med_uuid,crew_uuid,bp,clinic_hospital,fit_for_duty,expiry_date)
    SELECT 'medical-record-'||n,'medical-bench-'||n,'PRIVATE BP','PRIVATE CLINIC','Fit','2027-12-31' FROM generate_series(1,10000) n`);
  await pool.query(`INSERT INTO crew_assignments(assign_uuid,crew_uuid,vessel_uuid,assignment_type,is_current,sign_on_date)
    SELECT 'medical-assignment-'||n,'medical-bench-'||n,'medical-benchmark-vessel','OnBoard',true,'2026-01-01'
    FROM generate_series(1,100) n`);
  await pool.query(`INSERT INTO crew_doctor_visits(visit_uuid,crew_uuid,reason,visit_date)
    SELECT 'medical-visit-'||n,'medical-bench-'||((n-1)%100+1),'PRIVATE VISIT','2026-11-01' FROM generate_series(1,1000) n`);
  await pool.query(`INSERT INTO crew_medical_attachments(att_uuid,med_uuid,file_name,file_data)
    VALUES('medical-att','medical-record-1','TEST ONLY clinical report.txt','PRIVATE FILE')`);
  await pool.query(`ANALYZE crew_members_v2; ANALYZE crew_pre_joining_medicals; ANALYZE crew_doctor_visits`);
  const role = snapshot.roles.find((r: any) => r.is_active && !r.is_deleted &&
    result.roles.find((x: any) => x.role === r.assigned_role)?.before.view);
  assert.ok(role, "A Medical reader is required for the isolated evidence");
  const state = await roleMedicalPermissions(db, role.ruid);
  const denied = (group: "fitness" | "clinical" | "doctorVisits") => ({
    ...state, [group]: { ...state[group], view: false },
    denies: [...state.denies, { resource: group === "fitness" ? FITNESS_RESOURCE :
      group === "clinical" ? CLINICAL_RESOURCE : "crew_database.medical.doctor_visits" as const, action: "view" as const }],
  });
  const readMedical = () => db.select({ ...medicalReadColumns(), attachments: medicalAttachmentProjection() })
    .from(crewPreJoiningMedicals).where(and(eq(crewPreJoiningMedicals.crewUuid, "medical-bench-1"), anyMedicalReadCondition()));
  const fitnessOnly: any[] = await withMedicalReadState(denied("clinical"), readMedical);
  assert.equal(fitnessOnly[0].bp, null);
  assert.equal(fitnessOnly[0].attachments, null);
  assert.equal(fitnessOnly[0].expiryDate, "2027-12-31");
  const clinicalOnly: any[] = await withMedicalReadState(denied("fitness"), readMedical);
  assert.equal(clinicalOnly[0].medUuid, null);
  assert.equal(clinicalOnly[0].expiryDate, null);
  assert.equal(clinicalOnly[0].bp, "PRIVATE BP");
  assert.equal(clinicalOnly[0].attachments[0].fileName, "TEST ONLY clinical report.txt");
  assert.match(clinicalOnly[0].clinicalRef, /^clinical:[a-f0-9]{32}$/);
  const legacy = JSON.stringify([{ vessel: "TEST ONLY Vessel", expiry: "2027-12-31", bp: "PRIVATE BP" }]);
  const legacyFitness = (await pool.query("SELECT crew_medical_legacy_projection($1,true,false) AS projected", [legacy])).rows[0].projected;
  assert.deepEqual(JSON.parse(legacyFitness), [{ vessel: "TEST ONLY Vessel", expiry: "2027-12-31" }]);
  await assert.rejects(pool.query("SELECT crew_medical_legacy_projection($1,true,true)", ['[{"unexpected":"PRIVATE"}]']), /Unsupported legacy Medical property/);
  result.projections = "PASS: SQL field partition, Clinical-only opaque reference/files, Fitness-only no clinical/files, strict legacy JSON.";
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  result.timings = [];
  for (const mode of ["inherited", "fitness-denied", "clinical-denied", "doctor-visits-denied"] as const) {
    const current = mode === "inherited" ? state : denied(mode === "fitness-denied" ? "fitness" :
      mode === "clinical-denied" ? "clinical" : "doctorVisits");
    const list: number[] = [], visits: number[] = [], f2: number[] = [];
    for (let i = 0; i < 5; i++) {
      let start = performance.now();
      const rows = await withMedicalReadState(current, () => db.select().from(crewMembersV2)
        .where(eq(crewMembersV2.isDeleted, false)).orderBy(desc(crewMembersV2.createdAt)));
      assert.equal(rows.length, 10000);
      list.push(performance.now() - start);
      start = performance.now();
      if (current.doctorVisits.view) {
        const tab = await readOnboardMedicalList(db, "medical-benchmark-vessel");
        assert.equal(tab.crew.length, 100);
        assert.equal(tab.visits.length, 1000);
      }
      visits.push(performance.now() - start);
      start = performance.now();
      const f2Rows = await withMedicalReadState(current,() => db.select().from(crewDoctorVisits)
        .where(doctorVisitsReadCondition()));
      assert.equal(f2Rows.length,current.doctorVisits.view ? 1000 : 0);
      f2.push(performance.now()-start);
    }
    result.timings.push({ mode, crewListRows: 10000, doctorVisitRowsAvailable: 1000,
      repetitions: 5, listQueryMedianMs: median(list), visitQueryMedianMs: median(visits),
      crewF2QueryMedianMs:median(f2), crewF2Ms:f2,
      officeVisitQuerySuppressed: !current.doctorVisits.view, listMs: list, visitsMs: visits });
  }
  result.timingScope = "Query-only: existing unpaginated core list selection and the actual Doctor Visits tab query function (100 onboard crew / 1000 visits). Office F2 denial suppresses the tab query entirely. Not full HTTP latency; vessel authority remains independent.";
  result.isolatedWrites = { copiedRoleFacts: snapshot.roles.length, copiedGrantFacts: snapshot.grants.length,
    syntheticCrew: 10000, syntheticMedicals: 10000, syntheticVisits: 1000, syntheticAssignments: 100, syntheticAttachments: 1, applicationGrantsChanged: 0 };
} catch (error) {
  result.error = error instanceof Error ? { message: error.message, stack: error.stack } : String(error);
  await fs.writeFile(`${root}/isolated-error.json`, JSON.stringify(result, null, 2));
  throw error;
} finally {
  await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await pool.end(); await admin.end();
}
result.disposableSchemaRemoved = true;
await fs.writeFile(`${root}/isolated-comparison-and-projections.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ ...result, roles: undefined }, null, 2));
