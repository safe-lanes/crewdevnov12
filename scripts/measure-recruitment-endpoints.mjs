// Diagnostic harness only. Run: node --import tsx scripts/measure-recruitment-endpoints.mjs
// Never imports server/index, runs migrations/seeds, or connects to production.
import fs from "node:fs";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {AsyncLocalStorage} from "node:async_hooks";
import {performance} from "node:perf_hooks";
import {execFileSync} from "node:child_process";
import pg from "pg";
import express from "express";
import {drizzle} from "drizzle-orm/node-postgres";
import {chromium} from "@playwright/test";
import {prepareTestEnvironment} from "./test-database-guard.mjs";

const identity=await prepareTestEnvironment();
if(identity.database!=="sail_automated_tests")throw Error("Only sail_automated_tests is permitted.");
const out=path.resolve("generated-artifacts/recruitment-list-measurement/instrumented");
fs.mkdirSync(out,{recursive:true});
if(fs.existsSync(`${out}/writes.json`))throw Error("Existing write inventory: use a separately reviewed run, not an overwrite/retry.");
const initialHead=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
const queries=new AsyncLocalStorage();
const rawQuery=pg.Client.prototype.query;
pg.Client.prototype.query=function(...args){
  const scope=queries.getStore(),config=args[0],text=typeof config==="string"?config:config?.text??"";
  // A read may take a SHARE lock. Do not disable a database guard to permit it.
  if(scope&&!/^\s*(SELECT|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|EXPLAIN)\b/i.test(text))
    throw Error(`Diagnostic read attempted non-read SQL: ${text.slice(0,50)}`);
  const start=performance.now();
  const params=config?.values??(Array.isArray(args[1])?args[1]:[]);
  const finish=(error,value)=>{
    if(error)scope.errors.push(String(error));
    else scope.queries.push({sql:text,params,ms:performance.now()-start,rows:value.rowCount});
  };
  // Pool.query uses the driver's callback form; transaction clients normally
  // use its promise form. Measure both, without changing their semantics.
  if(scope&&typeof args.at(-1)==="function"){
    const callback=args.at(-1);
    args[args.length-1]=function(error,value){finish(error,value);return callback.apply(this,arguments);};
    return rawQuery.apply(this,args);
  }
  const result=rawQuery.apply(this,args);
  if(scope&&result?.then)return result.then(value=>{
    finish(null,value);
    return value;
  },error=>{scope.errors.push(String(error));throw error;});
  return result;
};
const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,max:5});
const {tenantConnectionManager}=await import("../server/utils/tenantConnectionManager.ts");
const {registerRoutes}=await import("../server/routes.ts");
const fixture={marker:randomUUID(),role:randomUUID(),user:randomUUID(),candidates:[],writes:[],cleanup:[]};
const roleName=`TEST ONLY Recruitment read timing ${fixture.marker}`;
const persist=()=>fs.writeFileSync(`${out}/writes.json`,JSON.stringify(fixture,null,2));
const results={identity,head:initialHead,startedAt:new Date().toISOString(),methodology:{
  samplesPerOperation:11,firstReportedSeparately:true,warmSamples:10,
  application:"Real registered routes and fixed browser build; authenticated Office actor injected at harness boundary, production JWT/tenant discovery/network excluded",
  sqlWall:"pg query promise includes PostgreSQL, driver round trip and decoding; EXPLAIN ANALYZE separately measures PostgreSQL execution",
  frontend:"Existing fixed test build, real reads against same isolated DB, no response mocks",
},volumes:[],browser:[],writes:[]};
let server,browser;
const traces=new Map();
const counts=async()=>Object.fromEntries(await Promise.all([
  "recruitment_candidates_v2","cand_personal_details","cand_vessel_types_applied","cand_recruitment_decision",
  "cand_assigned_groups","master_users","adm_rolemaster_ac","adm_roleaccess_ac",
].map(async table=>[table,Number((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count)])));
const triggerState=async()=>(await pool.query(`SELECT tgrelid::regclass::text AS table_name,tgname,tgenabled
  FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1,2`)).rows;
const write=async(table,sql,params)=>{
  const result=await pool.query(sql,params);
  fixture.writes.push({at:new Date().toISOString(),table,rows:result.rowCount,operation:"INSERT"});
  persist();return result;
};
const save=()=>fs.writeFileSync(`${out}/results.json`,JSON.stringify(results,null,2));
const median=xs=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const stats=xs=>({first:xs[0],median:median(xs.slice(1)),p95:[...xs.slice(1)].sort((a,b)=>a-b).at(-1),min:Math.min(...xs),max:Math.max(...xs)});
try{
  results.before=await counts();results.triggersBefore=await triggerState();
  const baseline=Number((await pool.query("SELECT count(*) FROM recruitment_candidates_v2 WHERE NOT coalesce(is_deleted,false)")).rows[0].count);
  if(baseline>200)throw Error("Current isolated fixture count exceeds the planned 200-candidate volume; stop instead of deleting data.");
  persist();
  await write("adm_rolemaster_ac","INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')",[fixture.role,roleName]);
  const user=await write("master_users",`INSERT INTO master_users(user_uuid,fullname,user_type,role,designation)
    VALUES($1,'TEST ONLY Recruitment Timing Executive','Office',$2,'Crewing Executive') RETURNING id`,[fixture.user,roleName]);
  fixture.userId=user.rows[0].id;persist();
  await write("adm_roleaccess_ac",`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview)
    SELECT gen_random_uuid()::text,$1,muid,true FROM adm_menumaster_ac WHERE is_active AND NOT is_deleted
    AND name IN('Recruitment','In Progress','Recruited','Waitlist','Rejected')`,[fixture.role]);
  const app=express(),db=drizzle(pool);
  app.use((req,res,next)=>{
    if(!["GET","HEAD"].includes(req.method))return res.status(405).json({message:"Measurement harness is read-only."});
    req.user={id:fixture.userId,userType:"Office"};
    const trace={path:req.path,start:performance.now(),queries:[],errors:[],jsonMs:0};
    const json=res.json;
    res.json=function(body){
      trace.rows=Array.isArray(body)?body.length:null;
      const before=performance.now();
      const response=json.call(this,body);
      trace.jsonMs+=performance.now()-before;
      return response;
    };
    const id=randomUUID();res.setHeader("X-Measurement-Trace",id);
    res.on("finish",()=>{trace.serverMs=performance.now()-trace.start;trace.status=res.statusCode;traces.set(id,trace);});
    queries.run(trace,()=>tenantConnectionManager.tenantStorage.run({db,tenantId:"isolated-read-timing"},next));
  });
  server=await registerRoutes(app);
  app.use(express.static(path.resolve("generated-artifacts/browser-test-client")));
  app.get("*",(_req,res)=>res.sendFile(path.resolve("generated-artifacts/browser-test-client/index.html")));
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({headless:true,executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
    args:["--no-sandbox","--disable-dev-shm-usage"]});
  const vessel=(await pool.query("SELECT vt_uuid FROM master_vessel_types WHERE NOT coalesce(is_deleted,false) LIMIT 1")).rows[0]?.vt_uuid??randomUUID();
  let decisionCandidate;
  for(const target of [...new Set([baseline,...(baseline===0?[1]:[]),200,1000])]){
    const current=Number((await pool.query("SELECT count(*) FROM recruitment_candidates_v2 WHERE NOT coalesce(is_deleted,false)")).rows[0].count);
    const newIds=Array.from({length:Math.max(0,target-current)},()=>randomUUID());
    if(newIds.length){
      fixture.candidates.push(...newIds);decisionCandidate??=newIds[0];persist();
      await write("recruitment_candidates_v2",`INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,middle_name,family_name,status,rank_applied_for,present_rank,file_no)
        SELECT id,'TEST ONLY',n::text,'Read Timing','In Progress','Master','Master','TEST-TIMING-'||n
        FROM unnest($1::text[]) WITH ORDINALITY f(id,n)`,[newIds]);
      await write("cand_personal_details",`INSERT INTO cand_personal_details(cpd_uuid,rec_can_uuid,manning_agent)
        SELECT gen_random_uuid()::text,id,'TEST ONLY agency' FROM unnest($1::text[]) f(id)`,[newIds]);
      await write("cand_vessel_types_applied",`INSERT INTO cand_vessel_types_applied(cvta_uuid,rec_can_uuid,vessel_type_uuid,sort_order)
        SELECT gen_random_uuid()::text,id,$2,0 FROM unnest($1::text[]) f(id)`,[newIds,vessel]);
      await write("cand_recruitment_decision",`INSERT INTO cand_recruitment_decision(decision_uuid,rec_can_uuid,recruitment_status,recruitment_date)
        SELECT gen_random_uuid()::text,id,'Recruited','2026-12-01' FROM unnest($1::text[]) f(id)`,[newIds]);
      await write("cand_assigned_groups",`INSERT INTO cand_assigned_groups(cag_uuid,decision_uuid,sort_order)
        SELECT gen_random_uuid()::text,decision_uuid,0 FROM cand_recruitment_decision WHERE rec_can_uuid=ANY($1::text[])`,[newIds]);
    }
    const measured={candidates:target,operations:[]};
    for(const [operation,url] of [
      ["list","/api/v2/recruitment/candidates"],
      ["c3",`/api/v2/recruitment/candidates/${decisionCandidate??fixture.marker}/decision`],
    ]){
      const samples=[];
      let lastBody;
      for(let index=0;index<11;index++){
        const start=performance.now(),response=await fetch(`${base}${url}`);
        const body=await response.text(),end=performance.now(),trace=traces.get(response.headers.get("X-Measurement-Trace"));
        // The established unavailable() policy deliberately returns 403, not
        // 404, for a missing candidate. Zero rows cannot yield a valid C3 read.
        const expected=operation==="c3"&&!decisionCandidate?403:200;
        if(response.status!==expected)throw Error(`${operation} volume ${target}: HTTP ${response.status}: ${body}`);
        if(!trace)throw Error("Missing endpoint trace");
        lastBody=body;
        samples.push({endpointMs:end-start,bytes:Buffer.byteLength(body),...trace});
      }
      const primary=samples.at(-1).queries.find(q=>operation==="list"?q.sql.includes("AS data"):q.sql.includes('from "cand_recruitment_decision"'));
      if(!primary&&(operation==="list"||decisionCandidate))throw Error("Primary query was not captured; refuse incomplete timing attribution.");
      let plan;
      if(primary){
        plan=(await pool.query({text:`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${primary.sql}`,values:primary.params})).rows[0]["QUERY PLAN"];
        fs.writeFileSync(`${out}/${target}-${operation}-plan.json`,JSON.stringify(plan,null,2));
      }
      measured.operations.push({operation,url,status:samples[0].status,rows:samples.at(-1).rows,
        bytes:samples.at(-1).bytes,bytesPerRow:operation==="list"&&samples.at(-1).rows?samples.at(-1).bytes/samples.at(-1).rows:null,
        endpointMs:stats(samples.map(s=>s.endpointMs)),serverMs:stats(samples.map(s=>s.serverMs)),
        sqlWallMs:stats(samples.map(s=>s.queries.reduce((sum,q)=>sum+q.ms,0))),
        primaryQueryMs:stats(samples.map(s=>s.queries.find(q=>operation==="list"?q.sql.includes("AS data"):q.sql.includes('from "cand_recruitment_decision"'))?.ms??0)),
        serializationAndSendMs:stats(samples.map(s=>s.jsonMs)),postgresExecutionMs:plan?.[0]?.["Execution Time"],samples});
      fs.writeFileSync(`${out}/${target}-${operation}-response.json`,lastBody);
    }
    results.volumes.push(measured);save();
    // Three predetermined page loads, not retries. Fresh storage each time.
    for(let sample=0;sample<3;sample++){
      const context=await browser.newContext({viewport:{width:1440,height:900}});
      const profile={personaKey:"crewing-executive",masterUserId:fixture.userId,userId:String(fixture.userId),
        roleId:fixture.role,role:roleName,userType:"Office",myVessels:[]};
      await context.addInitScript(profile=>{
        localStorage.clear();sessionStorage.clear();
        localStorage.setItem("userProfile",JSON.stringify(profile));
        localStorage.setItem("devPersona",JSON.stringify(profile));
      },profile);
      const page=await context.newPage(),network=[],errors=[];
      page.setDefaultTimeout(5000);
      page.on("pageerror",e=>errors.push(String(e)));
      page.on("requestfailed",r=>errors.push(`${r.method()} ${new URL(r.url()).pathname}: ${r.failure()?.errorText}`));
      page.on("response",response=>{
        const pathname=new URL(response.url()).pathname;
        if(pathname.startsWith("/api/"))network.push({path:pathname,status:response.status(),at:performance.now(),request:response.request()});
      });
      const start=performance.now();
      let failure;
      try{
        await page.goto(`${base}/recruitment`,{waitUntil:"domcontentloaded"});
        await page.getByTestId("text-row-count").waitFor({state:"visible"});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      }catch(error){failure=String(error);}
      const end=performance.now();
      const data=await page.evaluate(()=>({
        rowCount:document.querySelector('[data-testid="text-row-count"]')?.textContent??null,
        renderedRows:document.querySelectorAll(".ag-center-cols-container .ag-row").length,
        resources:performance.getEntriesByType("resource").map(r=>({name:new URL(r.name).pathname,startTime:r.startTime,duration:r.duration,responseEnd:r.responseEnd})),
      }));
      const item={candidates:target,sample,navigationToRowsMs:end-start,failure,errors,...data,network:network.map(({request,...r})=>({...r,relativeMs:r.at-start,timing:request.timing()}))};
      results.browser.push(item);save();
      await context.close();
      if(failure)throw Error(`Browser measurement failed at volume ${target}: ${failure}`);
    }
    console.log(JSON.stringify({candidates:target,operations:measured.operations.map(({samples,...rest})=>rest),
      browser:results.browser.filter(b=>b.candidates===target).map(b=>({navigationToRowsMs:b.navigationToRowsMs,renderedRows:b.renderedRows,rowCount:b.rowCount,errors:b.errors}))}));
  }
}finally{
  if(browser)await browser.close();
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  for(const [table,sql,params] of [
    ["cand_assigned_groups","DELETE FROM cand_assigned_groups WHERE decision_uuid IN(SELECT decision_uuid FROM cand_recruitment_decision WHERE rec_can_uuid=ANY($1::text[]))",[fixture.candidates]],
    ...["cand_recruitment_decision","cand_vessel_types_applied","cand_personal_details","recruitment_candidates_v2"].map(table=>[table,`DELETE FROM ${table} WHERE rec_can_uuid=ANY($1::text[])`,[fixture.candidates]]),
    ["adm_roleaccess_ac","DELETE FROM adm_roleaccess_ac WHERE role_id=$1",[fixture.role]],
    ["master_users","DELETE FROM master_users WHERE user_uuid=$1",[fixture.user]],
    ["adm_rolemaster_ac","DELETE FROM adm_rolemaster_ac WHERE ruid=$1",[fixture.role]],
  ]){
    const deleted=await pool.query(sql,params);
    fixture.cleanup.push({at:new Date().toISOString(),table,rows:deleted.rowCount,operation:"DELETE"});persist();
  }
  results.after=await counts();results.triggersAfter=await triggerState();
  results.restoredCounts=JSON.stringify(results.before)===JSON.stringify(results.after);
  results.guardsUnchanged=JSON.stringify(results.triggersBefore)===JSON.stringify(results.triggersAfter);
  results.finishedAt=new Date().toISOString();save();
  await pool.end();
}
