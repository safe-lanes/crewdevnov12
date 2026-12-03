import {afterAll,beforeAll,describe,expect,it,vi} from "vitest";
import pg from "pg";
import {drizzle} from "drizzle-orm/node-postgres";
import {randomUUID} from "node:crypto";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {bootstrapMissingTestTables} from "../helpers/private-schema";
import {BRIEFING_RESOURCE,effectiveBriefingRights} from "../../shared/crew-briefing-permissions";
const holder=vi.hoisted(()=>({db:null as any}));
vi.mock("@server/v2/db",()=>({getDb:()=>holder.db}));
import {crewMembersService} from "../../server/v2/crew-pool/services/crewMembersService";
import {CrewBriefingRepository} from "../../server/v2/crew-pool/repositories/crewBriefingRepository";
import {withBriefingReadState,briefingReadScope} from "../../server/v2/crew-pool/briefingReadScope";
import {roleBriefingPermissions} from "../../server/v2/crew-pool/briefingPermissions";
import {authorizeAttachment,crewAttachmentOwners} from "../../server/v2/shared/attachmentAccess";

const schema=`test_g_${randomUUID().replaceAll("-","")}`;
const admin=new pg.Pool({connectionString:process.env.DATABASE_URL});
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema}`});
const repo=new CrewBriefingRepository();
const source={view:true,create:true,edit:true,delete:true};
const state=(denied:boolean)=>({source,denies:denied?[{resource:BRIEFING_RESOURCE,action:"view" as const}]:[],
  effective:effectiveBriefingRights(source,denied?[{resource:BRIEFING_RESOURCE,action:"view"}]:[])});
beforeAll(async()=>{
  if(process.env.TEST_DATABASE_VERIFIED!=="true")throw Error("Verified isolated database required.");
  await admin.query(`CREATE SCHEMA ${schema}`);
  await bootstrapMissingTestTables(admin,schema);
  holder.db=drizzle(pool);
  await pool.query(`DROP TABLE IF EXISTS adm_crew_section_overrides;
    INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype,is_active,is_deleted)
      VALUES('g-role','TEST ONLY G role','Office',true,false);
    INSERT INTO adm_menumaster_ac(muid,name,route,is_active,is_deleted)
      VALUES('g-menu','Crew Database','/test-g',true,false);
    INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
      VALUES('g-grant','g-role','g-menu',true,true,true,true)`);
  await pool.query(await readFile("migrations/0292_crew_briefing_overrides.sql","utf8"));
  await pool.query(`INSERT INTO crew_members_v2(crew_uuid,emp_no,first_name,family_name)
      SELECT 'g-crew-'||i,'TEST-G-'||i,'TEST ONLY G',i::text FROM generate_series(1,10000)i;
    INSERT INTO crew_briefings(briefing_uuid,crew_uuid)
      SELECT 'g-brief-'||i,'g-crew-'||((i-1)%10000+1) FROM generate_series(1,50000)i;
    INSERT INTO crew_debriefings(debriefing_uuid,crew_uuid)
      SELECT 'g-debrief-'||i,'g-crew-'||i FROM generate_series(1,10000)i;
    ANALYZE crew_members_v2;ANALYZE crew_briefings;ANALYZE crew_debriefings;`);
});
afterAll(async()=>{await pool.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();});
describe("Part G query-side isolation",()=>{
  it("projects Restricted rather than materialising G records and restores inheritance without granting",async()=>{
    const allowed=await withBriefingReadState(state(false),()=>crewMembersService.getFullProfile("g-crew-1"));
    expect(allowed?.briefings).toHaveLength(5);expect(allowed?.debriefings).toHaveLength(1);
    const denied=await withBriefingReadState(state(true),()=>crewMembersService.getFullProfile("g-crew-1"));
    expect(denied?.briefingAccess).toBe("Restricted");
    expect(denied?.briefings).toBeNull();expect(denied?.debriefings).toBeNull();
    await pool.query("INSERT INTO adm_crew_section_overrides(role_id,resource_key,action,updated_by_uuid) VALUES('g-role',$1,'view','test')",[BRIEFING_RESOURCE]);
    expect((await roleBriefingPermissions(holder.db,"g-role")).effective).toEqual({view:false,create:false,edit:false,delete:false});
    await expect(pool.query("UPDATE adm_crew_section_overrides SET decision='allow'")).rejects.toMatchObject({code:"23514"});
    await pool.query("DELETE FROM adm_crew_section_overrides WHERE role_id='g-role'");
    expect((await roleBriefingPermissions(holder.db,"g-role")).effective).toEqual(source);
    await pool.query("UPDATE adm_roleaccess_ac SET canedit=false WHERE role_id='g-role'");
    expect((await roleBriefingPermissions(holder.db,"g-role")).effective.edit).toBe(false);
  });
  it("blocks both G attachment owners before ownership or file queries",async()=>{
    for(const owner of [crewAttachmentOwners.briefing,crewAttachmentOwners.debriefing]){
      await expect(withBriefingReadState(state(true),()=>authorizeAttachment({} as any,owner,"not-a-real-attachment")))
        .rejects.toMatchObject({status:403,message:"Restricted"});
    }
  });
  it("leaves the operational workflow outside G while denying every Crew Database G doorway",async()=>{
    await pool.query("INSERT INTO master_users(id,user_uuid,role,user_type) VALUES(91001,'g-user','TEST ONLY G role','Office')");
    await pool.query("INSERT INTO adm_crew_section_overrides(role_id,resource_key,action,updated_by_uuid) VALUES('g-role',$1,'view','test')",[BRIEFING_RESOURCE]);
    const g3="/api/v2/crew-pool/company-forms";
    const frozen=Buffer.from("TEST ONLY frozen original; never redact");
    const check=async(path:string)=>{
      let continued=false,status=200,body:any;
      const req={path,originalUrl:path,method:"GET",user:{id:91001,userType:"Office"}} as any;
      const res={set:()=>res,status:(n:number)=>{status=n;return res;},json:(value:any)=>{body=value;return res;}} as any;
      await briefingReadScope(req,res,()=>{continued=true;body=frozen;});
      return {continued,status,body};
    };
    for(const path of ["/api/v2/briefings/submissions/crew/g-crew-1","/api/v2/debriefings/submissions/frozen",
      "/api/v2/crew-pool/crew/g-crew-1/briefings","/api/v2/crew-pool/briefing-attachments/frozen/raw",`${g3}/frozen/pdf`]){
      const result=await check(path);expect(result.status).toBe(403);expect(result.continued).toBe(false);
      expect(result.body.message).toBe("Restricted");
    }
    const operational=await check("/api/v2/company-form-submissions/frozen/pdf");
    expect(operational.continued).toBe(true);expect(operational.body).toBe(frozen);
    expect(frozen.toString()).toBe("TEST ONLY frozen original; never redact");
    await pool.query("DELETE FROM adm_crew_section_overrides");
  });
  it("measures real crew-profile and G-list queries at 10000 crew and 60000 G records",async()=>{
    const measures:any[]=[];
    for(const denied of [false,true]){
      const profile:number[]=[],list:number[]=[];
      for(let run=0;run<6;run++){
        let start=performance.now();
        await withBriefingReadState(state(denied),()=>crewMembersService.getFullProfile("g-crew-1"));
        if(run)profile.push(performance.now()-start);
        start=performance.now();
        const rows=await withBriefingReadState(state(denied),()=>repo.findBriefingsByCrewUuidWithAttachments("g-crew-1"));
        expect(rows).toHaveLength(denied?0:5);
        if(run)list.push(performance.now()-start);
      }
      const median=(values:number[])=>Number([...values].sort((a,b)=>a-b)[2].toFixed(2));
      measures.push({denied,crewProfileMedianMs:median(profile),briefingListMedianMs:median(list),
        profileSamplesMs:profile,listSamplesMs:list,deniedHttpStatus:denied?403:200});
      expect(median(profile)).toBeLessThan(1000);expect(median(list)).toBeLessThan(1000);
    }
    await mkdir("generated-artifacts/crew-g",{recursive:true});
    await writeFile("generated-artifacts/crew-g/query-times.json",JSON.stringify({crew:10000,briefings:50000,debriefings:10000,measures},null,2));
    console.log("G_QUERY_TIMES",JSON.stringify(measures));
  });
});
