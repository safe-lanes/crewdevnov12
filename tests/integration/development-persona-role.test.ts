// @vitest-environment node
import {afterAll, beforeAll, expect, it, vi} from "vitest";
import {randomUUID} from "node:crypto";
import pg from "pg";
import {drizzle} from "drizzle-orm/node-postgres";
import {tenantConnectionManager} from "../../server/utils/tenantConnectionManager";
import {listDevelopmentPersonas, resolveDevelopmentPersona} from "../../server/development/personas";

const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const ids=[randomUUID(),randomUUID()],name=`TEST ONLY persona duplicate ${randomUUID()}`;
let userId:number;
beforeAll(async()=>{
  if(process.env.TEST_DATABASE_VERIFIED!=="true")throw Error("Guarded isolated database required");
  vi.stubEnv("NODE_ENV","development");vi.stubEnv("AUTH_BYPASS","true");
  await pool.query(`INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype,is_active,is_deleted)
    VALUES($1,$3,'Office',false,false),($2,$3,'Office',true,false)`,[...ids,name]);
  userId=(await pool.query(`INSERT INTO master_users(id,user_uuid,role,user_type,firstname)
    SELECT coalesce(max(id),0)+10000,$1,$2,'Office','TEST ONLY role resolution' FROM master_users RETURNING id`,
    [randomUUID(),name])).rows[0].id;
});
afterAll(async()=>{
  vi.unstubAllEnvs();
  await pool.query("DELETE FROM master_users WHERE id=$1",[userId]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=ANY($1::text[])",[ids]);
  await pool.end();
});
function scoped<T>(fn:()=>Promise<T>){
  return tenantConnectionManager.tenantStorage.run({db:drizzle(pool),tenantId:"persona-role-regression"},fn);
}
it("uses the unique active role when the same-named inactive role was inserted first",async()=>{
  const identity=await scoped(()=>resolveDevelopmentPersona(userId));
  expect(identity?.roleId).toBe(ids[1]);
  expect((await scoped(listDevelopmentPersonas)).find(p=>p.masterUserId===userId)?.roleId).toBe(ids[1]);
});
it("refuses two active same-named roles for selection and does not offer the ambiguous user",async()=>{
  await pool.query("UPDATE adm_rolemaster_ac SET is_active=true WHERE ruid=$1",[ids[0]]);
  expect(await scoped(()=>resolveDevelopmentPersona(userId))).toBeNull();
  expect((await scoped(listDevelopmentPersonas)).some(p=>p.masterUserId===userId)).toBe(false);
});
