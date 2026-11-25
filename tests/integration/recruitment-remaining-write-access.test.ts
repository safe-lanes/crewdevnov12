// @vitest-environment node
import {beforeAll,afterAll,afterEach,it,expect,vi} from "vitest";
import {Pool} from "pg";
import {randomUUID} from "node:crypto";
import {drizzle} from "drizzle-orm/node-postgres";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import fs from "node:fs";
const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL,application_name:"remaining-write-fixture"});
const role=randomUUID(),user=randomUUID(),candidate=randomUUID(),second=randomUUID(),fixtureFleet=randomUUID();
const inventoryCandidate=randomUUID(),otherSchema=`remaining_${randomUUID().replaceAll("-","")}`;
const aliasCandidate=randomUUID(),fixtureNationality=randomUUID(),fixtureCountry=randomUUID(),fixtureLanguage=randomUUID();
const aliasMasters:Record<string,string>={master_nationalities:fixtureNationality,master_countries:fixtureCountry,master_languages:fixtureLanguage};
let otherPool:Pool;
const roleName=`TEST ONLY remaining writes ${role}`,secret="synthetic-remaining-write-key";
let app:express.Express,userId:number;
let actorType="Office";
const created:string[]=[];
afterEach(()=>vi.restoreAllMocks());
const families=[
  ["documents","cand_documents","doc_uuid","cand_documents_attachments"],
  ["visas","cand_visas","visa_uuid","cand_visas_attachments"],
  ["education","cand_education","edu_uuid","cand_education_attachments"],
  ["licenses","cand_licenses","lic_uuid","cand_licenses_attachments"],
  ["training","cand_training_courses","train_uuid","cand_training_attachments"],
  ["sea-service","cand_sea_service","sea_uuid","cand_sea_service_attachments"],
  ["additional-info","cand_additional_info","info_uuid","cand_additional_info_attachments"],
];
const call=(method:string,path:string,body:any={})=>(request(app) as any)[method](`/api/v2/recruitment${path}`)
  .set("Authorization",`Bearer ${jwt.sign({id:userId,userType:actorType,domain:"fixture.invalid"},secret)}`).send(body);
async function grants(create:boolean,edit:boolean,remove:boolean,destination=false){
  await pool.query(`UPDATE adm_roleaccess_ac a SET cancreate=$2,canedit=$3,candelete=$4
    FROM adm_menumaster_ac m WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name='In Progress'`,[role,create,edit,remove]);
  await pool.query(`UPDATE adm_roleaccess_ac a SET canedit=$2 FROM adm_menumaster_ac m
    WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name='Recruited'`,[role,destination]);
}
beforeAll(async()=>{
  await pool.query("INSERT INTO master_nationalities(nat_uuid,nationality) VALUES($1,$2)",[fixtureNationality,`TEST ONLY nationality ${fixtureNationality}`]);
  await pool.query("INSERT INTO master_countries(country_uuid,country_name) VALUES($1,$2)",[fixtureCountry,`TEST ONLY country ${fixtureCountry}`]);
  await pool.query("INSERT INTO master_languages(lang_uuid,language_name) VALUES($1,$2)",[fixtureLanguage,`TEST ONLY language ${fixtureLanguage}`]);
  await pool.query("INSERT INTO master_fleet_groups(fg_uuid,name) VALUES($1,'TEST ONLY remaining fleet')",[fixtureFleet]);
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')",[role,roleName]);
  userId=(await pool.query("INSERT INTO master_users(user_uuid,fullname,user_type,role) VALUES($1,'TEST ONLY remaining writer','Office',$2) RETURNING id",[user,roleName])).rows[0].id;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,true,true,true FROM adm_menumaster_ac
    WHERE name=ANY($2::text[]) AND NOT is_deleted`,[role,["Recruitment","In Progress","Recruited","Waitlist","Rejected"]]);
  await pool.query("INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status) VALUES($1,'TEST ONLY remaining','Screening'),($2,'TEST ONLY other','Screening'),($3,'TEST ONLY inventory','Screening')",[candidate,second,inventoryCandidate]);
  await pool.query("INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status) VALUES($1,'TEST ONLY alias edits','Screening')",[aliasCandidate]);
  await pool.query(`CREATE SCHEMA "${otherSchema}"`);
  const tables=["recruitment_candidates_v2","master_users","adm_rolemaster_ac","adm_roleaccess_ac","adm_menumaster_ac","adm_recruitment_section_overrides",
    "cand_vessel_types_applied","cand_personal_details","cand_addresses","cand_family_info","cand_children","cand_next_of_kin","cand_approvals",
    "cand_suitability","cand_suitability_vessel_types","cand_suitability_fleet_groups","cand_recruitment_decision","cand_assigned_groups","rec_candidate_screening",
    ...families.flatMap(([,table,,attachments])=>[table,attachments])];
  for(const table of tables)await pool.query(`CREATE TABLE "${otherSchema}"."${table}" (LIKE public."${table}" INCLUDING ALL)`);
  otherPool=new Pool({connectionString:process.env.TEST_DATABASE_URL,options:`-c search_path=${otherSchema}`});
  vi.stubEnv("JWT_SECRET",secret);vi.stubEnv("AUTH_BYPASS","false");
  const {authMiddleware}=await import("../../server/middleware/authMiddleware");
  const {tenantConnectionManager}=await import("../../server/utils/tenantConnectionManager");
  const {default:routes}=await import("../../server/routes/v2/recruitment");
  const db=drizzle(pool);
  app=express();app.use(express.json());app.use(authMiddleware);
  app.use((req,_res,next)=>tenantConnectionManager.tenantStorage.run(
    req.headers["x-other-fixture-tenant"]?{db:drizzle(otherPool),tenantId:"other-remaining-writes"}:{db,tenantId:"isolated-remaining-writes"},next));
  app.use("/api/v2/recruitment",routes);
});
afterAll(async()=>{
  const ids=[candidate,second,inventoryCandidate,aliasCandidate,...created];
  await pool.query("DELETE FROM rec_candidate_screening WHERE rec_can_uuid=ANY($1::text[])",[ids]);
  await pool.query(`DELETE FROM cand_assigned_groups WHERE decision_uuid IN(SELECT decision_uuid FROM cand_recruitment_decision WHERE rec_can_uuid=ANY($1::text[]))`,[ids]);
  for(const table of ["cand_suitability_vessel_types","cand_suitability_fleet_groups"])
    await pool.query(`DELETE FROM ${table} WHERE suit_uuid IN(SELECT suit_uuid FROM cand_suitability WHERE rec_can_uuid=ANY($1::text[]))`,[ids]);
  for(const table of ["cand_approvals","cand_suitability","cand_recruitment_decision"])
    await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=ANY($1::text[])`,[ids]);
  for(const [,table,key,attachments] of families){
    await pool.query(`DELETE FROM ${attachments} WHERE ${key} IN(SELECT ${key} FROM ${table} WHERE rec_can_uuid=ANY($1::text[]))`,[ids]);
    await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=ANY($1::text[])`,[ids]);
  }
  for(const table of ["cand_children","cand_personal_details","cand_addresses","cand_family_info","cand_next_of_kin","cand_vessel_types_applied"])
    await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=ANY($1::text[])`,[ids]);
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=ANY($1::text[])",[ids]);
  await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM master_users WHERE user_uuid=$1",[user]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1",[role]);
  await pool.query("DELETE FROM master_fleet_groups WHERE fg_uuid=$1",[fixtureFleet]);
  await pool.query("DELETE FROM master_nationalities WHERE nat_uuid=$1",[fixtureNationality]);
  await pool.query("DELETE FROM master_countries WHERE country_uuid=$1",[fixtureCountry]);
  await pool.query("DELETE FROM master_languages WHERE lang_uuid=$1",[fixtureLanguage]);
  await otherPool.end();await pool.query(`DROP SCHEMA "${otherSchema}" CASCADE`);
  await pool.end();vi.unstubAllEnvs();
});
it("requires In Progress Create before manual creation and either import POST parses files",async()=>{
  await grants(false,true,true);
  expect((await call("post","/candidates",{firstName:"TEST ONLY forbidden"})).status).toBe(403);
  for(const action of ["validate","execute"])
    expect((await call("post",`/import/${action}`,{fileData:"malformed"})).status).toBe(403);
  await grants(true,false,false);
  const response=await call("post","/candidates",{firstName:"TEST ONLY permitted",status:"Applied"});
  expect(response.status,JSON.stringify(response.body)).toBe(201);
  created.push(response.body.recCanUuid);
});
it("requires both source and destination Edit, refusing the entire mixed PATCH",async()=>{
  await grants(true,true,true,false);
  const denied=await call("patch",`/candidates/${candidate}`,{status:"Recruited",firstName:"must not change"});
  expect(denied.status).toBe(403);
  expect((await pool.query("SELECT first_name,status FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1",[candidate])).rows[0])
    .toEqual({first_name:"TEST ONLY remaining",status:"Screening"});
  await grants(true,true,true,true);
  expect((await call("patch",`/candidates/${candidate}`,{status:"Recruited"})).status).toBe(200);
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1",[candidate]);
});
it("uses Delete rather than Edit for candidate removal and rejects forged ownership",async()=>{
  await grants(true,true,false);
  expect((await call("delete",`/candidates/${second}`)).status).toBe(403);
  expect((await call("patch",`/candidates/${candidate}`,{recCanUuid:second})).status).toBe(403);
  await grants(false,false,true);
  expect((await call("delete",`/candidates/${second}`)).status).toBe(200);
  await pool.query("UPDATE recruitment_candidates_v2 SET is_deleted=false WHERE rec_can_uuid=$1",[second]);
});
for(const [family,table,key,attachments] of families)it(`authorizes ${family} and files by matching Part A actions before effects`,async()=>{
  await grants(false,true,false);
  expect((await call("post",`/candidates/${candidate}/${family}`,{})).status).toBe(403);
  await grants(true,false,false);
  const record=await call("post",`/candidates/${candidate}/${family}`,{});
  expect(record.status,JSON.stringify(record.body)).toBe(201);
  expect((await call("patch",`/${family}/${record.body.id}`,{sortOrder:7})).status).toBe(403);
  const parent=record.body[key.replace(/_([a-z])/g,(_m:string,c:string)=>c.toUpperCase())];
  const file={fileName:"TEST ONLY remaining.png",fileType:"image/png",
    fileData:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII="};
  await grants(false,true,true);
  expect((await call("post",`/${family}/${parent}/attachments`,file)).status).toBe(403);
  await grants(true,true,true);
  const {fileStorageService}=await import("../../server/v2/shared/fileStorageService");
  const write=vi.spyOn(fileStorageService,"writeAttachment"),unlink=vi.spyOn(fileStorageService,"deleteAttachment");
  const foreignPath=`other-tenant/foreign-${randomUUID()}.png`;
  for(const alias of ["fileData","fileUrl","data"]){
    for(const empty of ["",false,0,null,[],{}]){
      const denied=await call("post",`/${family}/${parent}/attachments`,
        {[alias]:empty,filePath:foreignPath,file_path:foreignPath,fileName:"TEST ONLY forged.png"});
      expect(denied.status,`${family} ${alias} ${JSON.stringify(empty)}: ${JSON.stringify(denied.body)}`).toBe(400);
    }
  }
  expect(write).not.toHaveBeenCalled();expect(unlink).not.toHaveBeenCalled();
  expect(Number((await pool.query(`SELECT count(*) FROM ${attachments} WHERE ${key}=$1`,[parent])).rows[0].count)).toBe(0);
  const uploaded=await call("post",`/${family}/${parent}/attachments`,
    {...file,filePath:foreignPath,file_path:foreignPath,fileSize:1,fileType:"text/html",attUuid:randomUUID()});
  expect(uploaded.status,JSON.stringify(uploaded.body)).toBe(201);
  expect(uploaded.body.filePath).not.toBe(foreignPath);
  expect(uploaded.body.filePath).toMatch(/^isolated-remaining-writes\//);
  expect(uploaded.body.fileType).toBe("image/png");
  expect(Number(uploaded.body.fileSize)).toBeGreaterThan(1);
  expect((await call("patch",`/${family}/${record.body.id}`,{recCanUuid:second})).status).toBe(403);
  await grants(true,true,false);
  expect((await call("delete",`/${family}/attachments/${uploaded.body.id}`)).status).toBe(403);
  expect((await call("delete",`/${family}/${record.body.id}`)).status).toBe(403);
  await grants(false,false,true);
  expect((await call("delete",`/${family}/attachments/${uploaded.body.id}`)).status).toBe(200);
  expect((await call("delete",`/${family}/${record.body.id}`)).status).toBe(200);
  await grants(true,true,true);
  expect((await call("post",`/${family}/${parent}/attachments`,file)).status).toBe(403);
  expect((await pool.query(`SELECT is_deleted FROM ${table} WHERE id=$1`,[record.body.id])).rows[0].is_deleted).toBe(true);
});
for(const [alias,table,column,path,master,uuidKey,labelKey] of [
  ["nationality","recruitment_candidates_v2","nationality_uuid","", "master_nationalities","nat_uuid","nationality"],
  ["nativeLanguage","cand_personal_details","native_language_uuid","personal-details","master_languages","lang_uuid","language_name"],
  ["placeOfBirthCountry","cand_personal_details","place_of_birth_country_uuid","personal-details","master_countries","country_uuid","country_name"],
  ["countryOfResidence","cand_addresses","country_of_residence_uuid","address","master_countries","country_uuid","country_name"],
]){
  it(`resolves alias-only ${alias} changes before Edit and no-op decisions`,async()=>{
    const candidate=aliasCandidate;
    await grants(true,true,true);
    const method=path?"put":"patch",url=`/candidates/${candidate}${path?"/"+path:""}`;
    if(path)expect((await call(method,url,{})).status).toBe(200);
    const value=(await pool.query(`SELECT ${uuidKey} AS uuid,${labelKey} AS label FROM ${master} WHERE ${uuidKey}=$1`,[aliasMasters[master]])).rows[0];
    expect(value).toBeTruthy();
    await pool.query(`UPDATE ${table} SET ${column}=NULL WHERE rec_can_uuid=$1`,[candidate]);
    await grants(true,false,true);
    expect((await call(method,url,{[alias]:value.label})).status).toBe(403);
    expect((await pool.query(`SELECT ${column} AS value FROM ${table} WHERE rec_can_uuid=$1`,[candidate])).rows[0].value).toBeNull();
    await grants(true,true,true);
    const saved=await call(method,url,{[alias]:value.label});
    expect(saved.status,JSON.stringify(saved.body)).toBe(200);
    expect((await pool.query(`SELECT ${column} AS value FROM ${table} WHERE rec_can_uuid=$1`,[candidate])).rows[0].value).toBe(value.uuid);
    const before=(await pool.query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE rec_can_uuid=$1`,[candidate])).rows;
    await grants(true,false,true);
    expect((await call(method,url,{[alias]:value.label})).status).toBe(200);
    expect((await pool.query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE rec_can_uuid=$1`,[candidate])).rows).toEqual(before);
    await grants(true,true,true);
    await pool.query(`UPDATE ${table} SET ${column}=NULL WHERE rec_can_uuid=$1`,[candidate]);
    await pool.query("INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid) VALUES($1,'recruitment.part_a','edit',$2)",[role,user]);
    try{
      expect((await call(method,url,{[alias]:value.label})).status).toBe(403);
      expect((await pool.query(`SELECT ${column} AS value FROM ${table} WHERE rec_can_uuid=$1`,[candidate])).rows[0].value).toBeNull();
    }finally{await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);}
  });
}
it("does not demand Part A Edit for a status change carrying an unchanged nationality alias",async()=>{
  const candidate=aliasCandidate;
  const value=(await pool.query("SELECT nat_uuid,nationality FROM master_nationalities WHERE nat_uuid=$1",[fixtureNationality])).rows[0];
  await pool.query("UPDATE recruitment_candidates_v2 SET nationality_uuid=$2 WHERE rec_can_uuid=$1",[candidate,value.nat_uuid]);
  await grants(true,true,true,true);
  await pool.query("INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid) VALUES($1,'recruitment.part_a','edit',$2)",[role,user]);
  try{
    const response=await call("patch",`/candidates/${candidate}`,{status:"Recruited",nationality:value.nationality});
    expect(response.status,JSON.stringify(response.body)).toBe(200);
    expect((await pool.query("SELECT status,nationality_uuid FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1",[candidate])).rows[0])
      .toEqual({status:"Recruited",nationality_uuid:value.nat_uuid});
  }finally{
    await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
    await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1",[candidate]);
  }
});
it("refuses a mixed child replacement before adding or removing anything",async()=>{
  await grants(true,true,true);
  const child=await call("post",`/candidates/${candidate}/children`,{firstName:"TEST ONLY child"});
  expect(child.status).toBe(201);
  await grants(true,true,false);
  expect((await call("put",`/candidates/${candidate}/children`,[{firstName:"TEST ONLY replacement"}])).status).toBe(403);
  const current=(await pool.query("SELECT first_name FROM cand_children WHERE rec_can_uuid=$1 AND NOT is_deleted",[candidate])).rows;
  expect(current).toEqual([{first_name:"TEST ONLY child"}]);
});
it("lets a Part A denial narrow the matching action without changing its tab grant",async()=>{
  await grants(true,true,true);
  await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid)
    VALUES($1,'recruitment.part_a','create',$2)`,[role,user]);
  try{expect((await call("post",`/candidates/${candidate}/documents`,{})).status).toBe(403);}
  finally{await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);}
});
it("refuses name-based C1 assignments and preserves pending verified identity",async()=>{
  await grants(true,true,true);
  expect((await call("post",`/candidates/${candidate}/approvals`,{approverUuid:"Legacy display text"})).status).toBe(400);
  const created=await call("post",`/candidates/${candidate}/approvals`,{approverUuid:user});
  expect(created.status,JSON.stringify(created.body)).toBe(201);
  await grants(false,false,false);
  const mixed=await call("patch",`/approvals/${created.body.id}`,{approverUuid:"Changed name",approvalResult:"No"});
  expect(mixed.status).toBe(400);
  expect((await pool.query("SELECT approver_uuid,approval_result FROM cand_approvals WHERE id=$1",[created.body.id])).rows[0])
    .toEqual({approver_uuid:user,approval_result:null});
  try{
    await pool.query("UPDATE master_users SET user_type='Ship' WHERE user_uuid=$1",[user]);
    await pool.query("UPDATE adm_rolemaster_ac SET roletype='Ship' WHERE ruid=$1",[role]);actorType="Ship";
    expect((await call("patch",`/approvals/${created.body.id}`,{approvalResult:"No"})).status).toBe(403);
  }finally{
    actorType="Office";await pool.query("UPDATE master_users SET user_type='Office' WHERE user_uuid=$1",[user]);
    await pool.query("UPDATE adm_rolemaster_ac SET roletype='Office' WHERE ruid=$1",[role]);
  }
});
it("uses matching tab Create and Edit for C2/C3 rather than Part A denials",async()=>{
  await grants(false,true,true);
  for(const path of ["suitability","decision"])
    expect((await call("put",`/candidates/${candidate}/${path}`,{})).status).toBe(403);
  await grants(true,true,true);
  for(const path of ["suitability","decision"]){
    const result=await call("put",`/candidates/${candidate}/${path}`,{});
    expect(result.status,JSON.stringify(result.body)).toBe(200);
  }
  await grants(true,false,true);
  expect((await call("put",`/candidates/${candidate}/decision`,{recruitmentStatus:"Not recruited"})).status).toBe(403);
});
it("authorizes compliance before invocation and rolls back results after an in-flight grant loss",async()=>{
  const {screeningService}=await import("../../server/v2/recruitment/services/complianceScreeningService");
  const {screeningRepository}=await import("../../server/v2/recruitment/repositories/complianceScreeningRepository");
  const spy=vi.spyOn(screeningService,"screen");
  try{
    await grants(true,false,true);
    expect((await call("post",`/candidates/${candidate}/compliance-screening/screen`)).status).toBe(403);
    expect(spy).not.toHaveBeenCalled();
    await grants(true,true,true);
    spy.mockImplementationOnce(async()=>{
      await grants(true,false,true);
      const screening=await screeningRepository.upsert(candidate,{overallStatus:"PENDING"});
      return {screening,validationIssues:[]};
    });
    const result=await call("post",`/candidates/${candidate}/compliance-screening/screen`);
    expect(result.status).toBe(403);
    expect(result.body).not.toHaveProperty("screening");
    expect((await pool.query("SELECT id FROM rec_candidate_screening WHERE rec_can_uuid=$1",[candidate])).rows).toEqual([]);
  }finally{spy.mockRestore();}
});
it("does not make a Part A denial block a separate status-only transition",async()=>{
  await grants(true,true,true,true);
  await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid)
    VALUES($1,'recruitment.part_a','edit',$2)`,[role,user]);
  try{
    expect((await call("patch",`/candidates/${candidate}`,{status:"Recruited"})).status).toBe(200);
    expect((await call("patch",`/candidates/${candidate}`,{status:"Screening",firstName:"forbidden"})).status).toBe(403);
  }finally{
    await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1",[candidate]);
    await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
  }
});
for(const [path,field,key] of [
  ["personal-details","heightCm","cpdUuid"],["address","addressLine1","addrUuid"],
  ["family-info","fatherName","famUuid"],["next-of-kin","firstName","nokUuid"],
])it(`uses Create for first ${path} save and Edit for later changes, retaining its identity`,async()=>{
  await grants(false,true,true);
  expect((await call("put",`/candidates/${candidate}/${path}`,{[field]:"TEST ONLY"})).status).toBe(403);
  await grants(true,false,true);
  const added=await call("put",`/candidates/${candidate}/${path}`,{[field]:"TEST ONLY"});
  expect(added.status,JSON.stringify(added.body)).toBe(200);
  expect((await call("put",`/candidates/${candidate}/${path}`,{[field]:"changed"})).status).toBe(403);
  await grants(false,true,true);
  const changed=await call("put",`/candidates/${candidate}/${path}`,{[field]:"changed"});
  expect(changed.status,JSON.stringify(changed.body)).toBe(200);
  expect(changed.body[key]).toBe(added.body[key]);
});
it("requires Delete for C2/C3 collection removal before saving any mixed replacement",async()=>{
  await grants(true,true,true);
  const type=(await pool.query("SELECT vt_uuid FROM master_vessel_types WHERE NOT is_deleted LIMIT 1")).rows[0].vt_uuid;
  const saved=await call("put",`/candidates/${candidate}/suitability`,{vesselTypes:[{vesselTypeUuid:type}]});
  expect(saved.status,JSON.stringify(saved.body)).toBe(200);
  await grants(true,true,false);
  expect((await call("put",`/candidates/${candidate}/suitability`,{vesselTypes:[]})).status).toBe(403);
  const state=(await pool.query("SELECT suit_uuid FROM cand_suitability WHERE rec_can_uuid=$1",[candidate])).rows[0];
  expect(state.suit_uuid).toBe(saved.body.suitUuid);
  expect((await pool.query("SELECT vessel_type_uuid FROM cand_suitability_vessel_types WHERE suit_uuid=$1 AND NOT is_deleted",[state.suit_uuid])).rows)
    .toEqual([{vessel_type_uuid:type}]);
});
it("keeps all 62 non-Part-B main mutations explicitly wrapped",()=>{
  const source=fs.readFileSync("server/routes/v2/recruitment.ts","utf8");
  const mutations=source.split("\n").filter(line=>/^router\.(post|put|patch|delete)\(/.test(line)&&
    !/screening\/b[1-8](\/|")/.test(line));
  expect(mutations).toHaveLength(62);
  for(const line of mutations)expect(line).toMatch(/remainingWrite\(|partAWrite\(|partCWrite\(|c1Write\(|complianceWrite\(/);
});
it("returns unchanged Part A records without Edit and without a timestamp/content write",async()=>{
  await grants(true,true,true);
  const row=(await pool.query("SELECT * FROM cand_documents WHERE rec_can_uuid=$1 LIMIT 1",[candidate])).rows[0];
  await grants(true,false,false);
  const before=(await pool.query("SELECT row_to_json(t) AS value FROM cand_documents t WHERE id=$1",[row.id])).rows[0].value;
  const response=await call("patch",`/documents/${row.id}`,{sortOrder:row.sort_order});
  // The earlier family test removed its row; no-op must not revive deleted data.
  expect(response.status).toBe(403);
  expect((await pool.query("SELECT row_to_json(t) AS value FROM cand_documents t WHERE id=$1",[row.id])).rows[0].value).toEqual(before);
  const rootBefore=(await pool.query("SELECT row_to_json(t) AS value FROM recruitment_candidates_v2 t WHERE rec_can_uuid=$1",[candidate])).rows[0].value;
  expect((await call("patch",`/candidates/${candidate}`,{firstName:rootBefore.first_name})).status).toBe(200);
  expect((await pool.query("SELECT row_to_json(t) AS value FROM recruitment_candidates_v2 t WHERE rec_can_uuid=$1",[candidate])).rows[0].value).toEqual(rootBefore);
});
it("uses the current tab for every stored status alias, and refuses unmapped status",async()=>{
  const {recruitmentStatusTabs}=await import("../../shared/recruitment-screening-access.mjs");
  await grants(true,true,true,true);
  try{
    for(const [tab,statuses] of Object.entries(recruitmentStatusTabs)){
      await pool.query(`UPDATE adm_roleaccess_ac a SET canedit=(m.name=$2) FROM adm_menumaster_ac m
        WHERE a.menu_id=m.muid AND a.role_id=$1`,[role,tab]);
      for(const status of statuses as string[]){
        await pool.query("UPDATE recruitment_candidates_v2 SET status=$2 WHERE rec_can_uuid=$1",[candidate,status]);
        const response=await call("patch",`/candidates/${candidate}`,{firstName:`TEST ONLY ${status}`});
        expect(response.status,`${tab}: ${status}: ${JSON.stringify(response.body)}`).toBe(200);
      }
    }
    await pool.query("UPDATE recruitment_candidates_v2 SET status='UNMAPPED FIXTURE' WHERE rec_can_uuid=$1",[candidate]);
    expect((await call("patch",`/candidates/${candidate}`,{firstName:"refused"})).status).toBe(403);
  }finally{await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1",[candidate]);}
});

let inventory:Promise<Map<string,any>>;
const routes=fs.readFileSync("server/routes/v2/recruitment.ts","utf8").split("\n")
  .filter(line=>/^router\.(post|put|patch|delete)\(/.test(line)&&!/screening\/b[1-8](\/|")/.test(line))
  .map(line=>{const m=line.match(/^router\.(\w+)\("([^"]+)"/)!;return{method:m[1],path:m[2],line};});
async function inventoryRows(){
  return inventory??=(async()=>{
    const map=new Map<string,any>();
    const insert=async(table:string,key:string,extra:Record<string,any>)=>{
      const values={[key]:randomUUID(),...extra},keys=Object.keys(values);
      const row=(await pool.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((_,i)=>`$${i+1}`).join(",")}) RETURNING *`,Object.values(values))).rows[0];
      map.set(table,row);return row;
    };
    for(const [,table,key,attachments] of families){
      const root=await insert(table,key,{rec_can_uuid:inventoryCandidate});
      await insert(attachments,"att_uuid",{[key]:root[key],file_name:"TEST ONLY orphanless",file_path:"fixture-only-not-a-real-path"});
    }
    for(const [table,key] of [["cand_vessel_types_applied","cvta_uuid"],["cand_personal_details","cpd_uuid"],["cand_addresses","addr_uuid"],
      ["cand_family_info","fam_uuid"],["cand_children","child_uuid"],["cand_next_of_kin","nok_uuid"],["cand_approvals","approval_uuid"],
      ["cand_suitability","suit_uuid"],["cand_recruitment_decision","decision_uuid"]])
      await insert(table,key,{rec_can_uuid:inventoryCandidate,...(table==="cand_approvals"?
        {approver_uuid:user,assigned_name:"TEST ONLY remaining writer",assigned_designation:"Fixture reviewer",
          assigned_at:new Date(),assigned_by_uuid:user}:{})});
    return map;
  })();
}
for(const route of routes)it(`refuses unauthenticated, unmatched-role and cross-tenant ${route.method.toUpperCase()} ${route.path} before effects`,async()=>{
  const records=await inventoryRows();
  const fingerprint=async()=>(await pool.query(`SELECT md5(coalesce(string_agg(value,E'\\n' ORDER BY value),'')) AS fingerprint FROM (
    ${[...new Set(["recruitment_candidates_v2",...records.keys()])].map(table=>`SELECT '${table}:'||row_to_json(t)::text AS value FROM ${table} t`).join(" UNION ALL ")}
  ) s`)).rows[0].fingerprint;
  const before=await fingerprint();
  const {fileStorageService}=await import("../../server/v2/shared/fileStorageService");
  const fileWrites=vi.spyOn(fileStorageService,"writeAttachment"),fileDeletes=vi.spyOn(fileStorageService,"deleteAttachment");
  const {screeningService}=await import("../../server/v2/recruitment/services/complianceScreeningService");
  const provider=vi.spyOn(screeningService,"screen");
  const table=route.line.match(/table:"([^"]+)"/)?.[1]??
    (route.path.includes("approvals")?"cand_approvals":route.path.includes("suitability")?"cand_suitability":"recruitment_candidates_v2");
  let path=route.path.replace(":recCanUuid",inventoryCandidate);
  path=path.replace(":id",String(records.get(table)?.id??1));
  for(const [param,table,key] of [
    ["docUuid","cand_documents","doc_uuid"],["visaUuid","cand_visas","visa_uuid"],["eduUuid","cand_education","edu_uuid"],
    ["licUuid","cand_licenses","lic_uuid"],["trainUuid","cand_training_courses","train_uuid"],["seaUuid","cand_sea_service","sea_uuid"],
    ["infoUuid","cand_additional_info","info_uuid"],["suitUuid","cand_suitability","suit_uuid"],
    ["decisionUuid","cand_recruitment_decision","decision_uuid"],
  ])path=path.replace(`:${param}`,records.get(table)?.[key]);
  expect((await (request(app) as any)[route.method](`/api/v2/recruitment${path}`).send({})).status).toBe(401);
  await pool.query("UPDATE master_users SET role='TEST ONLY nonexistent role' WHERE user_uuid=$1",[user]);
  try{expect((await call(route.method,path,{approverUuid:"changed"})).status).toBe(403);}
  finally{await pool.query("UPDATE master_users SET role=$2 WHERE user_uuid=$1",[user,roleName]);}
  expect((await call(route.method,path,{}).set("x-other-fixture-tenant","true")).status).toBe(403);
  expect(await fingerprint()).toBe(before);
  expect(fileWrites).not.toHaveBeenCalled();expect(fileDeletes).not.toHaveBeenCalled();expect(provider).not.toHaveBeenCalled();
  fileWrites.mockRestore();fileDeletes.mockRestore();provider.mockRestore();
});
it("permits matching child and applied-vessel Create/Edit/Delete operations",async()=>{
  await grants(true,true,true);
  const child=await call("post",`/candidates/${inventoryCandidate}/children`,{firstName:"TEST ONLY permitted child"});
  expect(child.status).toBe(201);
  expect((await call("patch",`/candidates/${inventoryCandidate}/children/${child.body.id}`,{firstName:"TEST ONLY changed child"})).status).toBe(200);
  expect((await call("delete",`/candidates/${inventoryCandidate}/children/${child.body.id}`)).status).toBe(200);
  const type=(await pool.query("SELECT vt_uuid FROM master_vessel_types WHERE NOT is_deleted LIMIT 1")).rows[0].vt_uuid;
  const applied=await call("post",`/candidates/${inventoryCandidate}/vessel-types`,{vesselTypeUuid:type});
  expect(applied.status,JSON.stringify(applied.body)).toBe(201);
  expect((await call("delete",`/candidates/${inventoryCandidate}/vessel-types/${applied.body.id}`)).status).toBe(200);
  expect((await call("put",`/candidates/${inventoryCandidate}/vessel-types`,[type])).status).toBe(200);
});
it("permits Part C child creation and matching approver-list removal",async()=>{
  await grants(true,true,true);
  const records=await inventoryRows(),suit=records.get("cand_suitability"),decision=records.get("cand_recruitment_decision");
  const type=(await pool.query("SELECT vt_uuid FROM master_vessel_types WHERE NOT is_deleted LIMIT 1")).rows[0].vt_uuid;
  const fleet=fixtureFleet;
  for(const [path,body] of [
    [`/suitability/${suit.suit_uuid}/vessel-types`,{vesselTypeUuid:type}],
    [`/suitability/${suit.suit_uuid}/fleet-groups`,{fleetGroupUuid:fleet}],
    [`/decisions/${decision.decision_uuid}/assigned-groups`,{groupUuid:randomUUID()}],
  ] as const){
    const response=await call("post",path,body);expect(response.status,JSON.stringify(response.body)).toBe(201);
  }
  expect((await call("delete",`/approvals/${records.get("cand_approvals").id}`)).status).toBe(200);
});
it("permits compliance checks and remarks with Edit and refuses a later remark without it",async()=>{
  await grants(true,true,true);
  const response=await call("post",`/candidates/${inventoryCandidate}/compliance-screening/screen`);
  expect(response.status,JSON.stringify(response.body)).toBe(201);
  expect((await call("put",`/candidates/${inventoryCandidate}/compliance-screening/remark`,{remark:"TEST ONLY reviewed"})).status).toBe(200);
  await grants(true,false,true);
  expect((await call("put",`/candidates/${inventoryCandidate}/compliance-screening/remark`,{remark:"forbidden"})).status).toBe(403);
  expect((await pool.query("SELECT remark FROM rec_candidate_screening WHERE rec_can_uuid=$1",[inventoryCandidate])).rows[0].remark).toBe("TEST ONLY reviewed");
});
it("removes a newly uploaded binary after metadata failure, not before authorization",async()=>{
  await grants(true,true,true);
  const {documentsService}=await import("../../server/v2/recruitment/services/documentsService");
  const {fileStorageService}=await import("../../server/v2/shared/fileStorageService");
  const record=(await inventoryRows()).get("cand_documents");
  const files=vi.spyOn(fileStorageService,"writeAttachment"),remove=vi.spyOn(fileStorageService,"deleteAttachment");
  vi.spyOn(documentsService,"createDocumentAttachment").mockRejectedValueOnce(new Error("Synthetic fixture metadata failure"));
  const response=await call("post",`/documents/${record.doc_uuid}/attachments`,{fileName:"TEST ONLY rollback.png",fileType:"image/png",
    fileData:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII="});
  expect(response.status).toBe(500);expect(files).toHaveBeenCalledOnce();expect(remove).toHaveBeenCalledOnce();
  const newPath=await files.mock.results[0].value;
  expect(remove).toHaveBeenCalledWith(newPath);
});
it("requires destination Create for nondefault candidate creation and reaches import parsing only with Create",async()=>{
  await grants(true,true,true);
  await pool.query(`UPDATE adm_roleaccess_ac a SET cancreate=false FROM adm_menumaster_ac m
    WHERE a.role_id=$1 AND a.menu_id=m.muid AND m.name='Recruited'`,[role]);
  try{expect((await call("post","/candidates",{firstName:"TEST ONLY refused destination",status:"Recruited"})).status).toBe(403);}
  finally{await pool.query(`UPDATE adm_roleaccess_ac a SET cancreate=true FROM adm_menumaster_ac m WHERE a.role_id=$1 AND a.menu_id=m.muid AND m.name='Recruited'`,[role]);}
  const createdCandidate=await call("post","/candidates",{firstName:"TEST ONLY destination",status:"Recruited"});
  expect(createdCandidate.status).toBe(201);created.push(createdCandidate.body.recCanUuid);
  for(const action of ["validate","execute"])
    expect((await call("post",`/import/${action}`,{fileData:"malformed"})).status).toBe(400);
});
it("rechecks the stored current status after waiting for the candidate lock",async()=>{
  await grants(true,true,true,false);
  const locked=await pool.connect();
  let pending:Promise<any>|undefined;
  try{
    await locked.query("BEGIN");
    await locked.query("SELECT id FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1 FOR UPDATE",[candidate]);
    pending=call("patch",`/candidates/${candidate}`,{firstName:"forbidden stale-status update"}).then((r:any)=>r);
    let waiting=false;
    for(let i=0;i<100&&!waiting;i++){
      waiting=(await pool.query(`SELECT 1 FROM pg_stat_activity WHERE application_name='remaining-write-fixture'
        AND wait_event_type='Lock' AND query LIKE '%FROM recruitment_candidates_v2%'`)).rows.length>0;
      if(!waiting)await new Promise(resolve=>setTimeout(resolve,10));
    }
    expect(waiting).toBe(true);
    await locked.query("UPDATE recruitment_candidates_v2 SET status='Recruited' WHERE rec_can_uuid=$1",[candidate]);
    await locked.query("COMMIT");
    expect((await pending).status).toBe(403);
  }finally{
    await locked.query("ROLLBACK");locked.release();
    if(pending)await pending;
    await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1",[candidate]);
  }
});
it("reports production-impact identities using read-only SQL on the test database",async()=>{
  const {recruitmentAccessReport}=await import("../../scripts/recruitment-production-access-check.mjs");
  await pool.query("UPDATE recruitment_candidates_v2 SET created_by_uuid=$2 WHERE rec_can_uuid=$1",[inventoryCandidate,user]);
  const client=await pool.connect();
  const queries=vi.spyOn(client,"query");
  try{
    const report=await recruitmentAccessReport(client);
    expect(report.remainingWrites.creatorImporters.some((r:any)=>r.userUuid===user&&r.role===roleName)).toBe(true);
    expect(report.remainingWrites.partAGains).toEqual([]);
    for(const [query] of queries.mock.calls)expect(String(query).trim()).toMatch(/^(BEGIN|SELECT|COMMIT|ROLLBACK)\b/i);
  }finally{queries.mockRestore();client.release();}
});
