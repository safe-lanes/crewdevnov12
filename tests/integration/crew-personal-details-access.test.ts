import {beforeAll,afterAll,describe,it,expect,vi} from "vitest";
import pg from "pg";
import {drizzle} from "drizzle-orm/node-postgres";
import {randomUUID} from "node:crypto";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {performance} from "node:perf_hooks";
import express from "express";
import {request as httpRequest} from "node:http";
import {bootstrapMissingTestTables} from "../helpers/private-schema";
import {PERSONAL_RESOURCE,effectivePersonalRights} from "../../shared/crew-personal-permissions";
import {emptyCompanyFormGrants} from "../../shared/v2/admin/companyFormPermissions";
const holder=vi.hoisted(()=>({db:null as any}));
vi.mock("@server/v2/db",()=>({getDb:()=>holder.db}));
import {personalReadScope,withPersonalReadState} from "../../server/v2/crew-pool/personalReadScope";
import {rolePersonalPermissions} from "../../server/v2/crew-pool/personalPermissions";
import {crewMembersService} from "../../server/v2/crew-pool/services/crewMembersService";
import {accessControlController} from "../../server/v2/admin/controllers/accessControlController";
import {requireTrustedAccessControlAdmin} from "../../server/middleware/requireTrustedAccessControlAdmin";
import crewRoutes from "../../server/v2/crew-pool/routes";
import {crewContactDetailsReport} from "../../server/v2/reports/handlers/crewPool";
import {CrewPersonalRepository} from "../../server/v2/crew-pool/repositories/crewPersonalRepository";
import {sql} from "drizzle-orm";

const schema=`test_personal_${randomUUID().replaceAll("-","")}`;
const admin=new pg.Pool({connectionString:process.env.DATABASE_URL});
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema}`,max:4});
const source={view:true,create:true,edit:true,delete:true};
const state=(denied:boolean)=>({source,denies:denied?[{resource:PERSONAL_RESOURCE,action:"view" as const}]:[],
  effective:effectivePersonalRights(source,denied?[{resource:PERSONAL_RESOURCE,action:"view"}]:[])});
let server:ReturnType<express.Express["listen"]>;
let origin:string;
const call=(method:string,path:string,body?:unknown,user=81002)=>new Promise<{status:number;body:any}>((resolve,reject)=>{
  const request=httpRequest(origin+path,{method,headers:{"content-type":"application/json","x-fixture-user":String(user)}},response=>{
    const chunks:Buffer[]=[];
    response.on("data",chunk=>chunks.push(chunk));
    response.on("end",()=>{
      const text=Buffer.concat(chunks).toString();
      try{resolve({status:response.statusCode!,body:text?JSON.parse(text):null});}catch(error){reject(error);}
    });
  });
  request.on("error",reject);request.end(body===undefined?undefined:JSON.stringify(body));
});
beforeAll(async()=>{
  if(process.env.TEST_DATABASE_VERIFIED!=="true")throw Error("Verified isolated database required.");
  await admin.query(`CREATE SCHEMA ${schema}`);
  await bootstrapMissingTestTables(admin,schema);
  holder.db=drizzle(pool);
  // LIKE does not copy trigger bodies or the singleton seed. Install the
  // genuine authority/audit DDL, not a fixture bypass of those checks.
  await pool.query(await readFile("migrations/0236_access_control_management.sql","utf8"));
  await pool.query(`DELETE FROM master_users;
    DROP TABLE adm_crew_section_overrides;
    INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype,parent_owned)
      VALUES('personal-admin','Admin','Office',true),
      ('personal-reader','TEST ONLY Personal details reader','Office',false),
      ('personal-no-source','TEST ONLY Personal details no source','Office',false);
    INSERT INTO master_users(id,user_uuid,user_type,role,fullname,designation)
      VALUES(81001,'personal-admin-user','Office','Admin','TEST ONLY B administrator','Fixture Administrator'),
      (81002,'personal-reader-user','Office','TEST ONLY Personal details reader','TEST ONLY B reader','Fixture Reader'),
      (81003,'personal-no-source-user','Office','TEST ONLY Personal details no source','TEST ONLY B no source','Fixture Reader');
    INSERT INTO adm_menumaster_ac(muid,name,route)
      VALUES('personal-cd','Crew Database','/personal-cd'),('personal-dashboard','CP Dashboard','/personal-dashboard');
    INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
      VALUES('personal-grant','personal-reader','personal-cd',true,true,true,true),
      ('personal-admin-grant','personal-admin','personal-cd',true,true,true,true);`);
  await pool.query(await readFile("migrations/0292_crew_briefing_overrides.sql","utf8"));
  const ddl=await readFile(".local/staged-crew-part-migrations/0293_crew_personal_details.sql","utf8")
    .catch(()=>readFile("migrations/0293_crew_personal_details.sql","utf8"));
  await pool.query(ddl);await pool.query(ddl);
  await pool.query(`INSERT INTO crew_members_v2(crew_uuid,emp_no,employee_id,first_name,family_name,dob,gender,status)
      SELECT 'personal-crew-'||i,'TEST-PERSONAL-'||i,'TEST-EMP-'||i,'TEST ONLY Personal',i::text,'1980-01-02','Male','On Leave'
      FROM generate_series(1,10000)i;
    INSERT INTO crew_personal_details(cpd_uuid,crew_uuid,height_cm,age_in_years,english_proficiency,manning_agent,crew_pool)
      SELECT 'personal-details-'||i,'personal-crew-'||i,'180','46','Excellent','TEST ONLY Agent','TEST ONLY Pool'
      FROM generate_series(1,10000)i;
    INSERT INTO crew_addresses(addr_uuid,crew_uuid,mobile,email)
      SELECT 'personal-address-'||i,'personal-crew-'||i,'PRIVATE-PHONE-'||i,'private-'||i||'@example.invalid'
      FROM generate_series(1,10000)i;
    INSERT INTO crew_family_info(fam_uuid,crew_uuid,marital_status,spouse_first_name)
      VALUES('personal-family','personal-crew-1','Married','PRIVATE SPOUSE');
    INSERT INTO crew_children(child_uuid,crew_uuid,first_name,sort_order)
      VALUES('personal-child','personal-crew-1','PRIVATE CHILD',9);
    INSERT INTO crew_next_of_kin(nok_uuid,crew_uuid,first_name,telephone)
      VALUES('personal-nok','personal-crew-1','PRIVATE NOK','PRIVATE PHONE');
    ANALYZE crew_members_v2;ANALYZE crew_personal_details;ANALYZE crew_addresses;`);
  const app=express();app.use(express.json());
  app.use((req:any,_res,next)=>{req.user={id:Number(req.headers["x-fixture-user"]),userType:"Office"};next();});
  app.use(personalReadScope);
  app.put("/api/v2/admin/access-control/roles/:ruid/combined-permissions",
    requireTrustedAccessControlAdmin(),accessControlController.saveCombinedPermissions);
  app.use("/api/v2/crew-pool",crewRoutes);
  server=app.listen(0,"127.0.0.1");
  await new Promise<void>(resolve=>server.once("listening",resolve));
  origin=`http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(async()=>{
  if(server)await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  await pool.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();
});
describe("Part B real persistence and SQL-side privacy",()=>{
  it("saves a locally created role's denial through the screen HTTP path, audits it, and enforces it",async()=>{
    const before=await call("GET","/api/v2/crew-pool/crew/personal-crew-1/profile");
    expect(before.status).toBe(200);expect(before.body.crew.dob).toBe("1980-01-02");
    const saved=await call("PUT","/api/v2/admin/access-control/roles/personal-reader/combined-permissions",{
      permissions:[],companyFormGrants:emptyCompanyFormGrants(),trainingComplianceAllowed:false,
      personalSectionDenials:[{resource:PERSONAL_RESOURCE,action:"view"}],
    },81001);
    expect(saved.status).toBe(200);
    expect((await pool.query("SELECT action FROM adm_crew_section_overrides WHERE role_id='personal-reader'")).rows)
      .toEqual([{action:"view"}]);
    expect((await rolePersonalPermissions(holder.db,"personal-reader")).effective)
      .toEqual({view:false,create:false,edit:false,delete:false});
    const audit=(await pool.query("SELECT * FROM adm_access_control_audit WHERE role_id='personal-reader'")).rows;
    expect(JSON.stringify(audit)).toContain("B — Personal details");
    expect(JSON.stringify(audit)).toContain("TEST ONLY B administrator");
    const denied=await call("GET","/api/v2/crew-pool/crew/personal-crew-1/profile");
    expect(denied.status).toBe(200);
    expect(denied.body.crew).toMatchObject({dob:"Restricted",gender:"Restricted",firstName:"TEST ONLY Personal",employeeId:"TEST-EMP-1"});
    for(const key of ["address","familyInfo","children","nextOfKin"])expect(denied.body[key]).toBe("Restricted");
    expect(denied.body.personalDetails).toMatchObject({heightCm:"Restricted",ageInYears:"Restricted",
      englishProficiency:"Restricted",manningAgent:"TEST ONLY Agent",crewPool:"TEST ONLY Pool"});
    for(const suffix of ["address","family","children","next-of-kin"])
      for(const crew of ["personal-crew-1","personal-crew-2"])
        expect((await call("GET",`/api/v2/crew-pool/crew/${crew}/${suffix}`)).body).toBe("Restricted");
    expect((await call("PATCH","/api/v2/crew-pool/crew/personal-crew-1",{dob:"1981-01-01"})).status).toBe(403);
    expect((await call("PATCH","/api/v2/crew-pool/crew/personal-crew-1",{dob:"1980-01-02"})).status).toBe(403);
    expect((await call("DELETE","/api/v2/crew-pool/crew/personal-crew-1")).status).toBe(403);
    expect((await call("POST","/api/v2/crew-pool/crew",{
      firstName:"TEST ONLY",familyName:"Refused private creation",empNo:"TEST-PERSONAL-REFUSE",dob:"1981-02-03",
    })).status).toBe(403);
    expect((await call("PUT","/api/v2/crew-pool/crew/personal-crew-1/personal",{nextAvailability:"2027-02-01"})).status).toBe(200);
    expect((await pool.query("SELECT next_availability FROM crew_personal_details WHERE crew_uuid='personal-crew-1'")).rows[0].next_availability)
      .toBe("2027-02-01");
    expect((await call("PATCH","/api/v2/crew-pool/crew/personal-crew-1",{firstName:"TEST ONLY Operational rename"})).status).toBe(200);
    expect((await pool.query("SELECT dob FROM crew_members_v2 WHERE crew_uuid='personal-crew-1'")).rows[0].dob).toBe("1980-01-02");
    const noSource=await call("GET","/api/v2/crew-pool/crew/personal-crew-1/profile",undefined,81003);
    expect(noSource.status).toBe(403);
  });
  it("rejects an allow override and rolls the entire Save back on an invalid group",async()=>{
    const before=(await pool.query("SELECT count(*)::int n FROM adm_access_control_audit")).rows[0].n;
    const invalid=await call("PUT","/api/v2/admin/access-control/roles/personal-reader/combined-permissions",{
      permissions:[],companyFormGrants:emptyCompanyFormGrants(),trainingComplianceAllowed:false,
      personalSectionDenials:[{resource:PERSONAL_RESOURCE,action:"edit",decision:"allow"}],
    },81001);
    expect(invalid.status).toBe(400);
    expect((await pool.query("SELECT count(*)::int n FROM adm_access_control_audit")).rows[0].n).toBe(before);
    await expect(pool.query("UPDATE adm_crew_section_overrides SET decision='allow' WHERE role_id='personal-reader'"))
      .rejects.toMatchObject({code:"23514"});
  });
  it("projects contact report values and ordering inside SQL, preserving operational identity",async()=>{
    const denied=await withPersonalReadState(state(true),()=>crewContactDetailsReport.run({} as any,
      {page:1,pageSize:10,sort:{key:"mobile",direction:"asc"}} as any));
    expect(JSON.stringify(denied)).not.toContain("PRIVATE-PHONE");
    expect(JSON.stringify(denied)).not.toContain("@example.invalid");
    expect(JSON.stringify(denied)).toContain("Restricted");
    const operational=await withPersonalReadState(state(true),()=>new CrewPersonalRepository().findPersonalDetailsByCrewUuid("personal-crew-1"));
    expect(operational?.manningAgent).toBe("TEST ONLY Agent");
  });
  it("measures list, search and full profile at 10,000 crew with B inherited and denied",async()=>{
    const measurements:any[]=[];
    for(const denied of [false,true])for(const [name,query] of [
      ["crew list",()=>crewMembersService.getAllWithDetails({limit:10000,offset:0})],
      ["crew search",()=>crewMembersService.getAllWithDetails({search:"TEST-PERSONAL-999",limit:10000,offset:0})],
      ["full profile",()=>crewMembersService.getFullProfile("personal-crew-1")],
    ] as const) {
      const times:number[]=[];
      for(let i=0;i<5;i++) {
        const start=performance.now();
        const value=await withPersonalReadState(state(denied),query);
        times.push(performance.now()-start);
        expect(JSON.stringify(value)).not.toContain(denied?"1980-01-02":"NEVER-PRESENT-PRIVATE-MARKER");
      }
      times.sort((a,b)=>a-b);
      measurements.push({name,denied,crew:10000,samplesMs:times,medianMs:times[2]});
    }
    await mkdir("generated-artifacts/crew-personal-details",{recursive:true});
    await writeFile("generated-artifacts/crew-personal-details/query-times.json",JSON.stringify(measurements,null,2));
    console.log("PART B 10,000-CREW MEASUREMENTS",JSON.stringify(measurements));
    const [plan]=await holder.db.execute(sql`EXPLAIN (FORMAT JSON) SELECT crew_uuid FROM crew_members_v2 WHERE emp_no ILIKE '%999%'`)
      .then((r:any)=>r.rows);
    await writeFile("generated-artifacts/crew-personal-details/search-plan.json",JSON.stringify(plan,null,2));
  });
});
