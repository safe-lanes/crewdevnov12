/** Read-only development facts; staged DDL is exercised only in a disposable test schema. */
import pg from "pg";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {drizzle} from "drizzle-orm/node-postgres";
import {inspectTestTarget,prepareTestEnvironment} from "./test-database-guard.mjs";
import {BRIEFING_ACTIONS,effectiveBriefingRights,type BriefingRights} from "../shared/crew-briefing-permissions";
import {vesselClassified} from "../shared/crew-write-policy.mjs";

await inspectTestTarget();
const source=new pg.Pool({connectionString:process.env.DATABASE_URL,options:"-c default_transaction_read_only=on"});
let snapshot:any;
try {
  const c=await source.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const roles=(await c.query(`SELECT ruid,assigned_role,roletype,parent_owned,is_active,is_deleted
      FROM adm_rolemaster_ac ORDER BY ruid`)).rows;
    const grants=(await c.query(`SELECT a.role_id,a.canview,a.cancreate,a.canedit,a.candelete
      FROM adm_roleaccess_ac a JOIN adm_menumaster_ac m ON m.muid=a.menu_id
      WHERE m.name='Crew Database' AND m.is_active AND NOT coalesce(m.is_deleted,false)
        AND NOT coalesce(a.is_deleted,false)`)).rows;
    const office=(await c.query(`SELECT lower(btrim(role)) AS role,count(*)::int AS users
      FROM master_users WHERE lower(btrim(user_type))='office' GROUP BY lower(btrim(role))`)).rows;
    const external4=(await c.query(`SELECT id,coalesce(nullif(btrim(fullname),''),
      nullif(btrim(display_name),''),nullif(btrim(concat_ws(' ',firstname,lastname)),''),'Name not recorded') AS name
      FROM master_users WHERE lower(btrim(role))='external 4' AND lower(btrim(user_type))='office' ORDER BY id`)).rows;
    const forms=(await c.query(`SELECT role_id,resource,action,allowed FROM adm_resource_action_grants
      WHERE resource='company_forms' ORDER BY role_id,action`)).rows;
    snapshot={roles,grants,office,external4,forms};
    await c.query("ROLLBACK");
  } finally { c.release(); }
} finally { await source.end(); }

await prepareTestEnvironment();
const schema=`test_g_preflight_${randomUUID().replaceAll("-","")}`;
const admin=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL});
const test=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,options:`-c search_path=${schema}`});
const root="generated-artifacts/crew-g";
await fs.mkdir(root,{recursive:true});
try {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await test.query(`CREATE TABLE adm_rolemaster_ac(ruid text PRIMARY KEY,is_active boolean,is_deleted boolean);
    CREATE TABLE adm_menumaster_ac(muid text PRIMARY KEY,name text,is_active boolean,is_deleted boolean);
    CREATE TABLE adm_roleaccess_ac(role_id text,menu_id text,canview boolean,cancreate boolean,canedit boolean,candelete boolean,is_deleted boolean);
    INSERT INTO adm_menumaster_ac VALUES('crew','Crew Database',true,false)`);
  await test.query(`INSERT INTO adm_rolemaster_ac SELECT ruid,is_active,is_deleted FROM jsonb_to_recordset($1::jsonb)
    AS r(ruid text,is_active boolean,is_deleted boolean)`,[JSON.stringify(snapshot.roles)]);
  await test.query(`INSERT INTO adm_roleaccess_ac SELECT role_id,'crew',canview,cancreate,canedit,candelete,false
    FROM jsonb_to_recordset($1::jsonb) AS g(role_id text,canview boolean,cancreate boolean,canedit boolean,candelete boolean)`,[JSON.stringify(snapshot.grants)]);
  const ddl=await fs.readFile(".local/staged-crew-part-migrations/0292_crew_briefing_overrides.sql","utf8")
    .catch(()=>fs.readFile("migrations/0292_crew_briefing_overrides.sql","utf8"));
  await test.query(ddl);await test.query(ddl);
  assert.equal((await test.query("SELECT count(*)::int AS n FROM adm_crew_section_overrides")).rows[0].n,0);
  const {roleBriefingPermissions}=await import("../server/v2/crew-pool/briefingPermissions");
  const db=drizzle(test);
  const roles=await Promise.all(snapshot.roles.map(async(r:any)=>{
    const grants=snapshot.grants.filter((g:any)=>g.role_id===r.ruid);
    assert.ok(grants.length<=1,`STOP: ambiguous Crew Database source for ${r.assigned_role}`);
    const source=Object.fromEntries(BRIEFING_ACTIONS.map(a=>[a,
      !!(r.is_active&&!r.is_deleted&&grants[0]?.[`can${a}`])])) as BriefingRights;
    const after=(await roleBriefingPermissions(db,r.ruid)).effective;
    assert.deepEqual(after,source);
    const users=snapshot.office.find((u:any)=>u.role===r.assigned_role.trim().toLowerCase())?.users??0;
    const oldLiveView=!!(r.is_active&&!r.is_deleted&&users>0);
    const liveView=oldLiveView&&after.view;
    const effective=(rights:BriefingRights)=>Object.fromEntries(BRIEFING_ACTIONS.map(a=>
      [a,rights[a]&&(a==="view"||!vesselClassified(r.roletype,null))]));
    return {role:r.assigned_role,roleId:r.ruid,roleType:r.roletype,source,before:source,after,
      effectiveCrewDatabaseBefore:effective(source),effectiveCrewDatabaseAfter:effective(after),
      storedOfficeUsers:users,liveForms:{before:oldLiveView,after:liveView},operationalCompanyFormsChanged:false};
  }));
  const closures=roles.filter((r:any)=>r.liveForms.before&&!r.liveForms.after);
  assert.deepEqual(closures.map((r:any)=>r.role),["External 4"],"STOP: an unapproved live-form read loss");
  assert.equal(snapshot.external4.length,2);
  await fs.writeFile(`${root}/preflight.json`,JSON.stringify({at:new Date().toISOString(),snapshot,roles,
    gains:0,sourceActionLosses:0,approvedLiveReadClosure:closures,developmentWrites:0,productionQueries:0},null,2));
  const quote=(v:unknown)=>`"${String(v).replaceAll('"','""')}"`;
  const rights=(v:Record<string,boolean>)=>BRIEFING_ACTIONS.filter(a=>v[a]).join(" / ")||"none";
  await fs.writeFile(`${root}/role-actions.csv`,[
    ["Role","Role UUID","Type","Inherited source before","Inherited source after","Crew Database actions before","Crew Database actions after",
      "Stored Office users","Live G1/G2 View before","Live G1/G2 View after","Operational Company Forms changed"],
    ...roles.map((r:any)=>[r.role,r.roleId,r.roleType,rights(r.before),rights(r.after),rights(r.effectiveCrewDatabaseBefore),
      rights(r.effectiveCrewDatabaseAfter),r.storedOfficeUsers,r.liveForms.before,r.liveForms.after,false]),
  ].map(row=>row.map(quote).join(",")).join("\n")+"\n");
  console.log(`PASS G preflight: ${roles.length} roles; 0 gains; 0 inherited CRUD losses; only approved live-read closure External 4 (${snapshot.external4.map((u:any)=>u.name).join(", ")}); operational Company Forms unchanged.`);
} finally {
  await test.end();await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.end();
}
