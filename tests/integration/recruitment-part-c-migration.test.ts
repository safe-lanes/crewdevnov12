// @vitest-environment node
import {beforeAll,afterAll,it,expect} from "vitest";
import {Pool,type PoolClient} from "pg";
import {randomUUID} from "node:crypto";
import fs from "node:fs";
const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
const schema=`c1_guard_${randomUUID().replaceAll("-","")}`,actor=randomUUID(),candidate=randomUUID();
let db:PoolClient;
const migration=fs.readFileSync("migrations/0284_recruitment_part_c_identity.sql","utf8");
beforeAll(async()=>{
  db=await pool.connect();
  await db.query(`CREATE SCHEMA "${schema}"; SET search_path="${schema}"`);
  for(const t of ["master_users","cand_approvals","adm_recruitment_section_overrides"])
    await db.query(`CREATE TABLE "${t}" (LIKE public."${t}" INCLUDING ALL)`);
  await db.query(fs.readFileSync("migrations/0279_recruitment_section_history.sql","utf8")
    .match(/CREATE OR REPLACE FUNCTION recruitment_screening_refuse_rewrite\(\)[\s\S]*?END \$\$;/)![0]);
  await db.query("INSERT INTO master_users(user_uuid,fullname) VALUES($1,'TEST ONLY C1 guard')",[actor]);
  await db.query("INSERT INTO cand_approvals(approval_uuid,rec_can_uuid,approver_uuid) VALUES('legacy',$1,'Unverified text')",[candidate]);
  await db.query(migration);
  await db.query(fs.readFileSync("migrations/0286_recruitment_c1_initial_decision_guard.sql","utf8"));
});
afterAll(async()=>{if(db){await db.query(`SET search_path=pg_catalog; DROP SCHEMA "${schema}" CASCADE`);db.release();}await pool.end();});
async function rejected(work:()=>Promise<any>,pattern:RegExp){
  await db.query("BEGIN");
  try{await expect(work()).rejects.toThrow(pattern);}finally{await db.query("ROLLBACK");}
}
const insert=async(id:string)=>db.query(`INSERT INTO cand_approvals(approval_uuid,rec_can_uuid,approver_uuid,
  assigned_name,assigned_designation,assigned_at,assigned_by_uuid) VALUES($1,$2,$3::text,'Frozen user','Frozen role',now(),$3::uuid)`,[id,candidate,actor]);
it("is idempotent and leaves the existing legacy record unchanged",async()=>{
  await db.query(migration);
  expect((await db.query("SELECT approver_uuid,assigned_at,decision_sequence FROM cand_approvals WHERE approval_uuid='legacy'")).rows[0])
    .toEqual({approver_uuid:"Unverified text",assigned_at:null,decision_sequence:0});
});
it("rejects new display-name identities through direct insert",async()=>{
  await rejected(()=>db.query("INSERT INTO cand_approvals(approval_uuid,rec_can_uuid,approver_uuid) VALUES('invalid',$1,'Not a UUID')",[candidate]),/verified user UUID/);
});
it("rejects bulk inserts containing a newly invalid identity atomically",async()=>{
  await rejected(()=>db.query("INSERT INTO cand_approvals(approval_uuid,rec_can_uuid,approver_uuid) VALUES('bulk1',$1,'Name'),('bulk2',$1,$2)",[candidate,actor]),/verified user UUID/);
  expect((await db.query("SELECT count(*)::int AS n FROM cand_approvals WHERE approval_uuid LIKE 'bulk%'")).rows[0].n).toBe(0);
});
it("does not turn legacy text into verified identity through an update",async()=>{
  await rejected(()=>db.query("UPDATE cand_approvals SET approver_uuid=$1 WHERE approval_uuid='legacy'",[actor]),/Legacy C1/);
});
it("refuses decision updates without history even through direct SQL",async()=>{
  await insert("no-history");
  await rejected(async()=>{await db.query("UPDATE cand_approvals SET approval_result='Yes' WHERE approval_uuid='no-history'");await db.query("SET CONSTRAINTS ALL IMMEDIATE");},/append-only history/);
});
it("refuses copy-inserting a legacy identity",async()=>{
  await rejected(()=>db.query("INSERT INTO cand_approvals(approval_uuid,rec_can_uuid,approver_uuid) SELECT 'copy',rec_can_uuid,approver_uuid FROM cand_approvals WHERE approval_uuid='legacy'"),/verified user UUID/);
});
it("permits verified pending assignment creation without inventing decision history",async()=>{
  await insert("pending");
  expect((await db.query("SELECT count(*)::int AS n FROM recruitment_c1_decision_history")).rows[0].n).toBe(0);
});
it("refuses a status-only decision inserted directly without history",async()=>{
  await rejected(()=>db.query(`INSERT INTO cand_approvals(approval_uuid,rec_can_uuid,approver_uuid,
    assigned_name,assigned_designation,assigned_at,assigned_by_uuid,status)
    VALUES('status-only',$1,$2::text,'Frozen user','Frozen role',now(),$2::uuid,'Review Completed')`,[candidate,actor]),/append-only history/);
});
it("refuses history update/delete/truncate at the database boundary",async()=>{
  await rejected(()=>db.query("TRUNCATE recruitment_c1_decision_history"),/append-only/);
  // A real entry is needed to exercise row triggers, not an empty-table UPDATE.
  await insert("history");
  await db.query("BEGIN");
  await db.query(`UPDATE cand_approvals SET approval_result='Yes',decision_sequence=1,decision_by_uuid=$1,
    decision_by_name='Frozen user',decision_by_designation='Frozen role',decided_at=transaction_timestamp()
    WHERE approval_uuid='history'`,[actor]);
  await db.query(`INSERT INTO recruitment_c1_decision_history
    SELECT $1,approval_uuid,rec_can_uuid,1,decision_by_uuid,decision_by_name,decision_by_designation,decided_at,
      '{"approvalDate":null,"status":null,"approvalResult":null,"comments":null}'::jsonb,recruitment_c1_snapshot(a)
    FROM cand_approvals a WHERE approval_uuid='history'`,[randomUUID()]);
  await db.query("COMMIT");
  await rejected(()=>db.query("UPDATE recruitment_c1_decision_history SET actor_name='changed'"),/append-only/);
  await rejected(()=>db.query("DELETE FROM recruitment_c1_decision_history"),/append-only/);
  await rejected(()=>db.query("DELETE FROM cand_approvals WHERE approval_uuid='history'"),/cannot be deleted/);
});
it("refuses rollback rather than remove verified records or history",async()=>{
  const rollback=fs.readFileSync("migrations/rollback/0284_recruitment_part_c_identity.sql","utf8");
  await expect(db.query(rollback)).rejects.toThrow(/Rollback refused/);
  await db.query("ROLLBACK");
});
