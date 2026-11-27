// Manual before/after endpoint benchmark. Synthetic writers never use DATABASE_URL.
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import pg from "pg";
import express from "express";
import request from "supertest";
import { drizzle } from "drizzle-orm/node-postgres";
import { inspectTestTarget } from "./test-database-guard.mjs";

const phase=process.argv[2];
if(!["before","after"].includes(phase))throw Error("Use before or after.");
await inspectTestTarget();
const directory="generated-artifacts/recruitment-read-performance";
fs.mkdirSync(directory,{recursive:true});
const fixturePath=`${directory}/fixture.json`;
const synthetic=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL});
const development=new pg.Pool({connectionString:process.env.DATABASE_URL,options:"-c default_transaction_read_only=on"});
const {tenantConnectionManager}=await import("../server/utils/tenantConnectionManager");
const {default:routes}=await import("../server/routes/v2/recruitment");
let fixture:any;
const roles=["broad","restricted","part-a-denied"];
try{
  if(phase==="before"){
    if(fs.existsSync(fixturePath))throw Error("A benchmark fixture already exists; do not overwrite its teardown record.");
    fixture={marker:randomUUID(),roles:[],candidateIds:[]};
    fs.writeFileSync(fixturePath,JSON.stringify(fixture));
    for(const kind of roles){
      const role=randomUUID(),user=randomUUID(),name=`TEST ONLY read benchmark ${kind} ${fixture.marker}`;
      fixture.roles.push({kind,role,user,name});fs.writeFileSync(fixturePath,JSON.stringify(fixture));
      await synthetic.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')",[role,name]);
      const person=(await synthetic.query("INSERT INTO master_users(user_uuid,fullname,user_type,role) VALUES($1,'TEST ONLY benchmark','Office',$2) RETURNING id",[user,name])).rows[0];
      fixture.roles.at(-1).id=person.id;
      await synthetic.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview)
        SELECT gen_random_uuid()::text,$1,muid,true FROM adm_menumaster_ac WHERE NOT is_deleted AND is_active
        AND (name='Recruitment' OR name=ANY($2::text[]))`,[role,kind==="restricted"?["In Progress"]:["In Progress","Recruited","Waitlist","Rejected"]]);
      if(kind==="part-a-denied")await synthetic.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,decision,updated_by_uuid)
        VALUES($1,'recruitment.part_a','view','deny',$2)`,[role,user]);
      fs.writeFileSync(fixturePath,JSON.stringify(fixture));
    }
    // Generate explicit IDs before insertion so interrupted setup remains cleanable.
    fixture.candidateIds=Array.from({length:10000},()=>randomUUID());
    fs.writeFileSync(fixturePath,JSON.stringify(fixture));
    await synthetic.query(`INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,family_name,status)
      SELECT id,'TEST ONLY benchmark '||n,'Synthetic', (ARRAY['Applied','Recruited','Waitlisted','Rejected'])[(n%4)+1]
      FROM unnest($1::text[]) WITH ORDINALITY AS f(id,n)`,[fixture.candidateIds]);
  }else fixture=JSON.parse(fs.readFileSync(fixturePath,"utf8"));
  const results:any[]=[];
  for(const [dataset,pool] of [["development",development],["synthetic",synthetic]] as const){
    const actors=dataset==="synthetic"?fixture.roles:(await pool.query(`SELECT u.id,u.user_type AS "userType",r.assigned_role AS kind
      FROM master_users u JOIN adm_rolemaster_ac r ON lower(btrim(r.assigned_role))=lower(btrim(u.role))
      WHERE r.is_active AND NOT r.is_deleted AND lower(btrim(r.roletype)) IN('office','sail admin')
      AND lower(btrim(u.user_type)) IN('office','sail admin') ORDER BY u.id LIMIT 1`)).rows;
    const count=Number((await pool.query("SELECT count(*) FROM recruitment_candidates_v2 WHERE NOT coalesce(is_deleted,false)")).rows[0].count);
    for(const actor of actors){
      const app=express(),db=drizzle(pool);
      app.use((req,_res,next)=>{(req as any).user={id:actor.id,userType:"Office"};
        tenantConnectionManager.tenantStorage.run({db,tenantId:`read-benchmark-${dataset}`},next);});
      app.use("/api/v2/recruitment",routes);
      for(const [operation,path] of [["list","/candidates"],["search","/candidates?search=benchmark%20123"]] as const){
        const samples:number[]=[],counts:number[]=[];
        for(let n=0;n<21;n++){
          const start=performance.now(),response=await request(app).get(`/api/v2/recruitment${path}`);
          samples.push(performance.now()-start);
          if(response.status!==200)throw Error(`${dataset} ${actor.kind} ${operation}: HTTP ${response.status}`);
          counts.push(Array.isArray(response.body)?response.body.length:-1);
        }
        const warm=samples.slice(1).sort((a,b)=>a-b),round=(n:number)=>Math.round(n*100)/100;
        results.push({dataset,candidates:count,role:actor.kind,operation,requests:21,
          firstMs:round(samples[0]),warmMedianMs:round(warm[10]),warmP95Ms:round(warm[18]),
          maxMs:round(Math.max(...samples)),resultCounts:[...new Set(counts)],samplesMs:samples.map(round)});
      }
    }
  }
  fs.writeFileSync(`${directory}/${phase}.json`,JSON.stringify({phase,at:new Date().toISOString(),results},null,2));
  console.log(JSON.stringify(results.map(({samplesMs,...r})=>r),null,2));
}finally{
  if(phase==="after"&&fixture){
    await synthetic.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=ANY($1::text[])",[fixture.candidateIds]);
    for(const r of fixture.roles){
      await synthetic.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[r.role]);
      await synthetic.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1",[r.role]);
      await synthetic.query("DELETE FROM master_users WHERE user_uuid=$1",[r.user]);
      await synthetic.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1",[r.role]);
    }
    fs.renameSync(fixturePath,`${directory}/fixture-cleaned.json`);
  }
  await synthetic.end();await development.end();
}
