// Next-release operator report. No application imports, migrations or writes.
import pg from "pg";
import {pathToFileURL} from "node:url";
import {recruitmentAccessReport} from "./recruitment-production-access-check.mjs";
import {partCImpact} from "./lib/recruitment-part-c-access-report.mjs";
export async function recruitmentPartCAccessReport(client) {
  const existing=await recruitmentAccessReport(client);
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try{
    const rows=async query=>(await client.query(query)).rows;
    const users=await rows("SELECT id,user_uuid,role,user_type FROM public.master_users");
    const roles=await rows("SELECT ruid,assigned_role,roletype,is_active,is_deleted FROM public.adm_rolemaster_ac");
    const denials=await rows("SELECT role_id,resource_key,action FROM public.adm_recruitment_section_overrides WHERE decision='deny'");
    const approvals=await rows(`SELECT a.*,c.status AS candidate_status,c.is_deleted AS candidate_deleted
      FROM public.cand_approvals a LEFT JOIN public.recruitment_candidates_v2 c ON c.rec_can_uuid=a.rec_can_uuid ORDER BY a.id`);
    const nominations=await rows(`SELECT b.*,c.status AS candidate_status
      FROM public.screening_b8_shortlisting b JOIN public.recruitment_candidates_v2 c ON c.rec_can_uuid=b.rec_can_uuid
      WHERE NOT coalesce(b.is_deleted,false) AND NOT coalesce(c.is_deleted,false) ORDER BY b.id`);
    const children=await rows("SELECT b8_uuid,user_uuid FROM public.screening_b8_selected_approvers WHERE NOT coalesce(is_deleted,false)");
    const partC=partCImpact({users,roles,denials,approvals,nominations,grants:existing.roles});
    const b8StorageDifferences=nominations.filter(b=>JSON.stringify([...(b.selected_approver_uuids??[])].sort())!==
      JSON.stringify(children.filter(c=>c.b8_uuid===b.b8_uuid).map(c=>c.user_uuid).sort()))
      .map(b=>({b8Id:b.id,candidateUuid:b.rec_can_uuid,parentCount:(b.selected_approver_uuids??[]).length,
        legacyChildCount:children.filter(c=>c.b8_uuid===b.b8_uuid).length}));
    return {readOnly:true,existing,partC,b8StorageDifferences,reviewRequired:existing.reviewRequired||partC.reviewRequired||b8StorageDifferences.length>0};
  }finally{await client.query("ROLLBACK");}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const client=new pg.Client({connectionString:process.env.DATABASE_URL,options:"-c default_transaction_read_only=on"});
  try{
    if(!process.env.DATABASE_URL)throw Error("Missing connection");
    await client.connect();
    const report=await recruitmentPartCAccessReport(client);
    console.log(JSON.stringify(report,null,2));process.exitCode=report.reviewRequired?2:0;
  }catch(error){
    console.error(`Part C access report incomplete (${error.code??"connection/schema unavailable"}). No writes requested.`);
    process.exitCode=1;
  }finally{await client.end();}
}
