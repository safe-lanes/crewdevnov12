/** Real permission resolver comparison in an isolated schema; never boot the app. */
import pg from "pg";
import {drizzle} from "drizzle-orm/node-postgres";
import fs from "node:fs/promises";
import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
import {inspectTestTarget,prepareTestEnvironment} from "./test-database-guard.mjs";
import {vesselClassified} from "../shared/crew-write-policy.mjs";
import {rolePersonalPermissions} from "../server/v2/crew-pool/personalPermissions";
import {PERSONAL_ACTIONS} from "../shared/crew-personal-permissions";

await inspectTestTarget();
const source=new pg.Pool({connectionString:process.env.DATABASE_URL,options:"-c default_transaction_read_only=on"});
let roles:any[],grants:any[];
try {
  const client=await source.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    roles=(await client.query("SELECT ruid,assigned_role,roletype,is_active,is_deleted FROM adm_rolemaster_ac ORDER BY assigned_role,ruid")).rows;
    grants=(await client.query(`SELECT a.role_id,a.canview,a.cancreate,a.canedit,a.candelete
      FROM adm_roleaccess_ac a JOIN adm_menumaster_ac m ON m.muid=a.menu_id
      WHERE m.name='Crew Database' AND m.is_active AND NOT coalesce(m.is_deleted,false)
      AND NOT coalesce(a.is_deleted,false)`)).rows;
    await client.query("ROLLBACK");
  } finally {client.release();}
} finally {await source.end();}
await prepareTestEnvironment();
const schema=`test_personal_actions_${randomUUID().replaceAll("-","")}`;
const admin=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL});
const test=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,options:`-c search_path=${schema}`});
try {
  await admin.query(`CREATE SCHEMA ${schema}`);
  await test.query(`CREATE TABLE adm_rolemaster_ac(ruid text PRIMARY KEY,is_active boolean,is_deleted boolean);
    CREATE TABLE adm_menumaster_ac(muid text PRIMARY KEY,name text,is_active boolean,is_deleted boolean);
    CREATE TABLE adm_roleaccess_ac(role_id text,menu_id text,canview boolean,cancreate boolean,canedit boolean,candelete boolean,is_deleted boolean);
    INSERT INTO adm_menumaster_ac VALUES('personal-cd','Crew Database',true,false)`);
  await test.query(`INSERT INTO adm_rolemaster_ac SELECT ruid,is_active,is_deleted
    FROM jsonb_to_recordset($1::jsonb) AS r(ruid text,is_active boolean,is_deleted boolean)`,[JSON.stringify(roles!)]);
  await test.query(`INSERT INTO adm_roleaccess_ac SELECT role_id,'personal-cd',canview,cancreate,canedit,candelete,false
    FROM jsonb_to_recordset($1::jsonb) AS g(role_id text,canview boolean,cancreate boolean,canedit boolean,candelete boolean)`,
    [JSON.stringify(grants!)]);
  await test.query(await fs.readFile("migrations/0292_crew_briefing_overrides.sql","utf8"));
  await test.query(await fs.readFile(".local/staged-crew-part-migrations/0293_crew_personal_details.sql","utf8")
    .catch(()=>fs.readFile("migrations/0293_crew_personal_details.sql","utf8")));
  const rows=[];
  for(const role of roles!) {
    const own=grants!.filter(g=>g.role_id===role.ruid);
    assert.ok(own.length<=1,"STOP: ambiguous source grant");
    const before=Object.fromEntries(PERSONAL_ACTIONS.map(a=>[a,!!(role.is_active&&!role.is_deleted&&own[0]?.[`can${a}`])]));
    const effective=(rights:any)=>Object.fromEntries(PERSONAL_ACTIONS.map(a=>
      [a,rights[a]&&(a==="view"||!vesselClassified(role.roletype,null))]));
    const after=(await rolePersonalPermissions(drizzle(test),role.ruid)).effective;
    assert.deepEqual(effective(after),effective(before),`STOP: legitimate action delta for ${role.assigned_role}`);
    rows.push({role:role.assigned_role,roleId:role.ruid,category:role.roletype,before:effective(before),after:effective(after)});
  }
  await fs.mkdir("generated-artifacts/crew-personal-details",{recursive:true});
  await fs.writeFile("generated-artifacts/crew-personal-details/role-actions.json",JSON.stringify({
    at:new Date().toISOString(),rows,gains:0,inheritedActionLosses:0,developmentWrites:0,
    isolatedWrites:{roles:roles!.length,grants:grants!.length,menus:1,denials:0,schemaDropped:true},
  },null,2));
  console.log(`PASS actual Part B effective actions: ${rows.length} roles / ${rows.length*4} actions; 0 gains; 0 inherited-action losses; 0 development writes.`);
} finally {
  await test.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();
}
