// Pure read-only report component. The caller supplies a per-tenant snapshot.
const normalize=value=>String(value??"").trim().toLowerCase();
export const personalReadPaths=[
  {path:"GET /api/crew-members",fields:"DOB, age, gender, birthplace, physical/language particulars, address/contact, family/spouse/children/NOK",source:"authentication only"},
  {path:"GET /api/v2/crew-pool/crew/:crewUuid/profile (and core/employee aliases)",fields:"private core/profile fields and private-row existence",source:"Crew Database View already enforced"},
  {path:"GET /api/v2/crew-pool/crew/:crewUuid/dashboard (and employee alias)",fields:"emergency-contact fields and existence",source:"Crew Database View already enforced"},
  {path:"GET /api/v2/vessel/:vesselUuid/crew-list-export",fields:"DOB, gender and birthplace",source:"authentication only"},
  {path:"GET /api/v2/vessel/officer-matrix/:crewUuid; GET /api/v2/vessel/compliance/matrix/:vesselUuid; POST /api/v2/vessel/compliance/matrix/:vesselUuid/simulated",fields:"English proficiency, actual values, rule outcomes and derived summaries",source:"authentication only"},
  {path:"POST /api/v2/reports/run [cp-contact-details]",fields:"mobile, email and private-dependent ordering",source:"authentication only"},
];
export function crewPersonalAccessReport(roles,grants,users) {
  const active=roles.filter(r=>r.is_active&&!r.is_deleted);
  const lacking=active.filter(r=>{
    const g=grants.filter(g=>g.role_id===r.ruid&&g.resource==="Crew Database");
    return g.length!==1||g[0].grant_rows!==1||!g[0].view;
  }).map(r=>{
    const assigned=users.filter(u=>normalize(u.role)===normalize(r.assigned_role));
    return {roleId:r.ruid,role:r.assigned_role,category:r.roletype,activeUserCount:assigned.length,
      ambiguousRole:active.filter(a=>normalize(a.assigned_role)===normalize(r.assigned_role)).length!==1};
  });
  const unresolved=users.filter(u=>active.filter(r=>normalize(r.assigned_role)===normalize(u.role)).length!==1);
  const unresolvedGroups=[...new Set(unresolved.map(u=>normalize(u.role)))].map(role=>({
    role,activeUserCount:unresolved.filter(u=>normalize(u.role)===role).length,
  }));
  return {
    paths:personalReadPaths.map(path=>({...path,
      rolesCurrentlyWithoutSourceView:path.source==="authentication only"?lacking:[],
      activeUserCount:path.source==="authentication only"?lacking.reduce((n,r)=>n+r.activeUserCount,0):0,
      unresolvedRoleGroups:path.source==="authentication only"?unresolvedGroups:[],
    })),
    reviewRequired:lacking.length>0||unresolved.length>0,
    note:"Pre-release boundary assessment, not a successful-request log. master_users has no active/deleted fields; all stored users are active under production role resolution. Run separately for every tenant. All operational identity and crewing fields retain their existing authority.",
    fileBoundary:"B controls live structured particulars and every newly generated B-derived export, PDF and report. Files and frozen records owned by other workflows keep their existing permissions and are not redacted.",
  };
}
