import type {Request,Response} from "express";
import {sql} from "drizzle-orm";
import {getDb} from "../db";
import {authorizeAttachmentMenu,AttachmentAccessError} from "../shared/attachmentAccess";
import {recruitmentStatusTabs} from "../../../shared/recruitment-screening-access.mjs";
import {roleSectionPermissions} from "./sectionPermissions";
import {withRemainingWriteDb} from "./remainingWriteDb";
import {candidateService,documentsService} from "./services";

export type RecruitmentReadScope={statuses:string[];partA:boolean;c3:boolean};
/** Resolve role/grants once per request, not once per candidate. */
export async function recruitmentReadScope(req:Request):Promise<RecruitmentReadScope>{
  const {role,ship}=await authorizeAttachmentMenu(req,"Recruitment");
  if(ship)throw new AttachmentAccessError(403);
  const state=await roleSectionPermissions(getDb(),role.roleId);
  return {statuses:Object.entries(recruitmentStatusTabs).filter(([tab])=>state.tabs[tab]?.view)
    .flatMap(([,statuses])=>[...statuses]),
    partA:!state.denies.some(d=>d.resource==="recruitment.part_a"&&d.action==="view"),
    c3:!state.denies.some(d=>d.resource==="recruitment.part_c.c3"&&d.action==="view")};
}
const identifier=sql.identifier;
const coreFields:Record<string,string>={
  id:"id",recCanUuid:"rec_can_uuid",status:"status",firstName:"first_name",middleName:"middle_name",
  familyName:"family_name",gender:"gender",dob:"dob",nationalityUuid:"nationality_uuid",
  presentRank:"present_rank",rankAppliedFor:"rank_applied_for",fileNo:"file_no",uploadedPhoto:"uploaded_photo",
  screeningDate:"screening_date",createdAt:"created_at",updatedAt:"updated_at",createdByUuid:"created_by_uuid",
  updatedByUuid:"updated_by_uuid",isDeleted:"is_deleted",isSync:"is_sync",
};
const coreJson=sql`jsonb_build_object(${sql.join(Object.entries(coreFields).flatMap(([key,col])=>[
  sql`${key}::text`,sql`c.${identifier(col)}`]),sql`,`)})`;
/** Both the row predicate and withheld fields are evaluated by PostgreSQL. */
export async function readCandidates(req:Request,res:Response){
  try{
    const scope=await recruitmentReadScope(req);
    const candidate=req.params.recCanUuid;
    const term=typeof req.query.search==="string"?req.query.search.trim():"";
    const search=term.replace(/[\\%_]/g,"\\$&");
    const rows=(await getDb().execute(sql`
      SELECT CASE WHEN ${scope.partA} THEN ${coreJson} || jsonb_build_object(
        'partAView',true,'nationalityName',n.nationality,'nationality',coalesce(n.nationality,c.nationality_uuid,''),
        'manningAgent',coalesce(pd.manning_agent,''),'crewPool',cp.crew_pool,
        'vesselType',coalesce(vt.vessel_type,''),'recruitmentDate',
          CASE WHEN ${scope.c3} THEN rd.recruitment_date ELSE NULL END)
      ELSE jsonb_build_object('id',c.id,'recCanUuid',c.rec_can_uuid,'status',c.status,'partAView',false) END AS data
      FROM recruitment_candidates_v2 c
      LEFT JOIN master_nationalities n ON ${scope.partA} AND n.nat_uuid=c.nationality_uuid AND NOT coalesce(n.is_deleted,false)
      LEFT JOIN LATERAL (SELECT manning_agent FROM cand_personal_details WHERE ${scope.partA}
        AND rec_can_uuid=c.rec_can_uuid AND NOT coalesce(is_deleted,false) ORDER BY id LIMIT 1) pd ON true
      LEFT JOIN (SELECT DISTINCT ON (m.source_rec_can_uuid) m.source_rec_can_uuid,p.crew_pool
        FROM crew_members_v2 m JOIN crew_personal_details p
          ON p.crew_uuid=m.crew_uuid AND NOT coalesce(p.is_deleted,false)
        WHERE ${scope.partA} AND m.source_rec_can_uuid IS NOT NULL AND NOT coalesce(m.is_deleted,false)
        ORDER BY m.source_rec_can_uuid,p.id) cp ON cp.source_rec_can_uuid=c.rec_can_uuid
      LEFT JOIN LATERAL (SELECT coalesce(v.vessel_type,a.vessel_type_uuid) AS vessel_type FROM cand_vessel_types_applied a
        LEFT JOIN master_vessel_types v ON v.vt_uuid=a.vessel_type_uuid
        WHERE ${scope.partA} AND a.rec_can_uuid=c.rec_can_uuid AND NOT coalesce(a.is_deleted,false)
        ORDER BY a.sort_order,a.id LIMIT 1) vt ON true
      LEFT JOIN LATERAL (SELECT recruitment_date FROM cand_recruitment_decision WHERE ${scope.partA} AND ${scope.c3}
        AND rec_can_uuid=c.rec_can_uuid AND NOT coalesce(is_deleted,false) ORDER BY id DESC LIMIT 1) rd ON true
      WHERE NOT coalesce(c.is_deleted,false) AND c.status=ANY(${sql.param(scope.statuses)}::text[])
        ${candidate?sql`AND c.rec_can_uuid=${candidate}`:sql``}
        ${term?sql`AND ${scope.partA} AND concat_ws(' ',c.first_name,c.middle_name,c.family_name,c.file_no)
          ILIKE ${`%${search}%`} ESCAPE '\\'`:sql``}
      ORDER BY c.id`)).rows;
    res.setHeader("Cache-Control","private, no-store");
    if(candidate&&!rows.length)throw new AttachmentAccessError(404);
    return res.json(candidate?rows[0].data:rows.map((r:any)=>r.data));
  }catch(error){
    if(!(error instanceof AttachmentAccessError))console.error("[Recruitment] Read failed",error);
    return res.status(error instanceof AttachmentAccessError?error.status:500)
      .json({message:"This Recruitment record is unavailable or you do not have permission to view it."});
  }
}
const families:Record<string,{table:string;key:string;attachments:string}>={
  documents:{table:"cand_documents",key:"doc_uuid",attachments:"cand_documents_attachments"},
  visas:{table:"cand_visas",key:"visa_uuid",attachments:"cand_visas_attachments"},
  education:{table:"cand_education",key:"edu_uuid",attachments:"cand_education_attachments"},
  licenses:{table:"cand_licenses",key:"lic_uuid",attachments:"cand_licenses_attachments"},
  training:{table:"cand_training_courses",key:"train_uuid",attachments:"cand_training_attachments"},
  "sea-service":{table:"cand_sea_service",key:"sea_uuid",attachments:"cand_sea_service_attachments"},
  "additional-info":{table:"cand_additional_info",key:"info_uuid",attachments:"cand_additional_info_attachments"},
};
const partAPaths=new Set(["vessel-types","personal-details","address","family-info","children","next-of-kin",
  ...Object.keys(families),"compliance-screening"]);
export async function partAExport(req:Request,res:Response){
  const id=req.params.recCanUuid;
  const entries:Array<[string,()=>Promise<unknown>]>= [
    ["core",()=>candidateService.getCandidateByUuid(id)],["personal",()=>candidateService.getPersonalDetails(id)],
    ["address",()=>candidateService.getAddress(id)],["family",()=>candidateService.getFamilyInfo(id)],
    ["children",()=>candidateService.getChildren(id)],["nok",()=>candidateService.getNextOfKin(id)],
    ["vesselTypes",()=>candidateService.getVesselTypesApplied(id)],["documents",()=>documentsService.getDocuments(id)],
    ["visas",()=>documentsService.getVisas(id)],["education",()=>documentsService.getEducation(id)],
    ["licenses",()=>documentsService.getLicenses(id)],["training",()=>documentsService.getTrainingCourses(id)],
    ["seaService",()=>documentsService.getSeaService(id)],["additionalInfo",()=>documentsService.getAdditionalInfo(id)],
  ];
  const data:Record<string,unknown>={};
  for(const [key,load] of entries)data[key]=await load();
  return res.json(data);
}
/**
 * In-scope reads only. Never wrap mutations or existing B/C routes.
 * Candidate SHARE and the protected handler use the same transaction/connection.
 */
export function remainingRead(handler:(req:Request,res:Response)=>Promise<any>){
 return async(req:Request,res:Response)=>{
  const direct=req.path.match(/^\/candidates\/([^/]+)\/([^/]+)(?:\/|$)/i);
  const child=req.path.match(/^\/([^/]+)\/([^/]+)\/attachments\/?$/i);
  const raw=req.path.match(/^\/([^/]+)\/attachments\/([^/]+)\/raw\/?$/i);
  const family=child?.[1]??raw?.[1],owner=family?families[family]:undefined;
  const partA=!!(direct&&partAPaths.has(direct[2]))||!!owner||/\/part-a\/export\/?$/i.test(req.path);
  const accessOnly=direct?.[2]==="part-a";
  if(!partA&&!accessOnly)throw Error("Unclassified remaining Recruitment read");
  try{
    const scope=await recruitmentReadScope(req);
    if(partA&&!scope.partA)throw new AttachmentAccessError(403);
    const base=getDb();
    await base.transaction(async(tx:any)=>{
      let candidate=direct?.[1];
      if(owner){
        const rows=(await tx.execute(sql`SELECT p.rec_can_uuid FROM ${identifier(owner.table)} p
          ${raw?sql`JOIN ${identifier(owner.attachments)} a ON a.${identifier(owner.key)}=p.${identifier(owner.key)}
            AND a.att_uuid=${raw[2]} AND NOT coalesce(a.is_deleted,false)`:sql``}
          WHERE NOT coalesce(p.is_deleted,false)
          ${child?sql`AND p.${identifier(owner.key)}=${child[2]}`:sql``}`)).rows;
        if(rows.length!==1)throw new AttachmentAccessError(404);
        candidate=rows[0].rec_can_uuid;
      }
      const rows=(await tx.execute(sql`SELECT rec_can_uuid FROM recruitment_candidates_v2 WHERE rec_can_uuid=${candidate}
        AND NOT coalesce(is_deleted,false) AND status=ANY(${sql.param(scope.statuses)}::text[]) FOR SHARE`)).rows;
      if(rows.length!==1)throw new AttachmentAccessError(404);
      res.setHeader("Cache-Control","private, no-store");
      await withRemainingWriteDb({base,tx,active:true,commit:[],rollback:[]},()=>handler(req,res));
    });
  }catch(error){
    if(!res.headersSent)res.status(error instanceof AttachmentAccessError?error.status:500)
      .json({message:"This Recruitment record is unavailable or you do not have permission to view it."});
  }
 };
}
