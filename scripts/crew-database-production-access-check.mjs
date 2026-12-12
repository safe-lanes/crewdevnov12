// Operator-run read-only assessment; no app bootstrap, migrations or seeding.
import pg from "pg";
import { pathToFileURL } from "node:url";
import { crewWriteFamilies, crewWriteMenus, crewSingletons, vesselClassified } from "../shared/crew-write-policy.mjs";
import { onboardMedicalAccessReport } from "./onboard-medical-access-report.mjs";
import { crewMedicalAccessReport } from "./crew-medical-access-report.mjs";
import {crewPersonalAccessReport} from "./crew-personal-access-report.mjs";
import { perScreenGuardsAccessReport } from "./per-screen-guards-access-report.mjs";
import { crewDashboardAccessReport } from "./crew-dashboard-access-report.mjs";
import { crewScreenEnforcementAccessReport } from "./crew-screen-enforcement-access-report.mjs";
import { appraisalsAccessReport } from "./appraisals-access-report.mjs";
import { promotionsAccessReport } from "./promotions-access-report.mjs";

const quote = name => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error("Invalid internal identifier");
  return `"${name}"`;
};
const normalize = value => String(value ?? "").trim().toLowerCase();
export function crewGrantImpact(roles, grants) {
  const intendedNarrowing = [], gains = [], stage2Conflicts = [];
  for (const role of roles) {
    if (!role.is_active || role.is_deleted) continue;
    const own = grants.filter(g => g.role_id === role.ruid);
    const parent = own.find(g => g.resource === "Crew Database");
    for (const grant of own) {
      if (vesselClassified(role.roletype, null)) {
        for (const action of ["create", "edit", "delete"])
          if (grant[action]) intendedNarrowing.push({ roleId: role.ruid, role: role.assigned_role,
            resource: grant.resource, action, reason: "All vessel-classified Crew Database writes are closed." });
        continue;
      }
      if (grant.resource === "Crew Database") {
        for (const action of ["create", "delete"]) {
          if (grant.edit && !grant[action]) intendedNarrowing.push({
            roleId: role.ruid, role: role.assigned_role, resource: grant.resource, action,
            reason: "Photo addition/removal previously followed Edit; matching action is now required." });
          if (!grant.edit && grant[action]) gains.push({
            roleId: role.ruid, role: role.assigned_role, resource: grant.resource, action,
            reason: "Photo control would become available without former Edit. Stop for review." });
        }
      } else if (grant.resource !== "Terminated") {
        for (const action of ["create", "delete"]) {
          if (grant.edit && !grant[action]) intendedNarrowing.push({
            roleId: role.ruid, role: role.assigned_role, resource: grant.resource, action,
            reason: "Old Add/Delete controls followed Edit; matching action is now required." });
          if (!grant.edit && grant[action]) gains.push({
            roleId: role.ruid, role: role.assigned_role, resource: grant.resource, action,
            reason: "Matching action would expose a control previously hidden by Edit. Stop for review." });
        }
        for (const action of ["view", "create", "edit", "delete"])
          if (grant[action] && !parent?.[action]) stage2Conflicts.push({
            roleId: role.ruid, role: role.assigned_role, resource: grant.resource, action,
            reason: "Independent child action exceeds proposed Crew Database parent cap. No automatic lossless conversion." });
      }
    }
  }
  return { intendedNarrowing, gains, stage2Conflicts };
}

export async function crewDatabaseAccessReport(client) {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const rows = async (query, params = []) => (await client.query(query, params)).rows;
    const metadata = await rows("SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public'");
    const roles = await rows("SELECT ruid,assigned_role,roletype,is_active,is_deleted FROM public.adm_rolemaster_ac");
    const grants = await rows(`SELECT r.ruid AS role_id,m.muid AS menu_id,m.name AS resource,
      count(a.rauid)::int AS grant_rows,
      coalesce(bool_or(a.canview),false) AS view,coalesce(bool_or(a.cancreate),false) AS create,
      coalesce(bool_or(a.canedit),false) AS edit,coalesce(bool_or(a.candelete),false) AS delete
      FROM public.adm_rolemaster_ac r CROSS JOIN public.adm_menumaster_ac m
      LEFT JOIN public.adm_roleaccess_ac a ON a.role_id=r.ruid AND a.menu_id=m.muid AND NOT a.is_deleted
      WHERE m.name=ANY($1::text[]) AND m.is_active AND NOT m.is_deleted GROUP BY r.ruid,m.muid,m.name`, [crewWriteMenus]);
    const missingMenus = crewWriteMenus.filter(name => !grants.some(g => g.resource === name));
    const ambiguousGrants = grants.filter(g => g.grant_rows > 1 ||
      grants.filter(other => other.role_id === g.role_id && other.resource === g.resource).length > 1);
    const users = await rows("SELECT id,user_uuid,role,user_type FROM public.master_users");
    const actorResolution = users.map(user => {
      const matches = roles.filter(role => role.is_active && !role.is_deleted &&
        normalize(role.assigned_role) === normalize(user.role));
      return { userId: user.id, role: user.role, userType: user.user_type,
        roleId: matches.length === 1 ? matches[0].ruid : null, matches: matches.length,
        vesselWritesClosed: vesselClassified(matches[0]?.roletype, user.user_type) };
    });
    // Pre-deployment review: the old live-form read check accepted Office
    // identity alone. Do not assume development's role names exist here.
    const officeBriefingReadBypasses=roles.filter(role=>role.is_active&&!role.is_deleted).flatMap(role=>{
      const readers=users.filter(user=>normalize(user.role)===normalize(role.assigned_role)&&normalize(user.user_type)==="office");
      const parent=grants.filter(g=>g.role_id===role.ruid&&g.resource==="Crew Database");
      const view=parent.length===1&&parent[0].grant_rows===1&&parent[0].view===true;
      return readers.length&&!view?[{roleId:role.ruid,role:role.assigned_role,roleType:role.roletype,
        officeUserIds:readers.map(u=>u.id),officeUserCount:readers.length,crewDatabaseView:false,
        loses:"Office-only direct reads of G1/G2 live-submission lists, details/recorded history and resolve-creation.",
        requiredAction:"Review and approve this narrowing with the client before deployment; no grant is changed."}]:[];
    });
    const unresolvedOfficeBriefingReaders=actorResolution.filter(a=>normalize(a.userType)==="office"&&a.matches!==1);
    const tables = new Map([
      ["crew_members_v2", "Crew Database"], ["crew_terminations", "CP Dashboard"],
      ["crew_reactivations", "Terminated"], ["crew_vessel_types_applied", "Crew Database"],
      ...Object.values(crewSingletons).map(table => [table, "Crew Database"]),
      ...Object.values(crewWriteFamilies).flatMap(family => [
        [family.table, family.menu], ...(family.attachment ? [[family.attachment, family.menu]] : []),
      ]),
      ["crew_briefing_submissions", "Crew Database"], ["crew_debriefing_submissions", "Crew Database"],
    ]);
    const writerImpact = [], missingTables = [], auditGaps = [];
    for (const [table, resource] of tables) {
      const columns = metadata.filter(m => m.table_name === table).map(m => m.column_name);
      if (!columns.length) { missingTables.push(table); continue; }
      const fields = ["created_by_uuid", "updated_by_uuid", "uploaded_by_uuid", "submitted_by_user_id"]
        .filter(field => columns.includes(field));
      const total = Number((await rows(`SELECT count(*)::int AS n FROM public.${quote(table)}`))[0].n);
      if (!fields.length) { if (total) auditGaps.push({ table, records: total, reason: "No actor pointer columns." }); continue; }
      const missing = Number((await rows(`SELECT count(*)::int AS n FROM public.${quote(table)}
        WHERE ${fields.map(field => `nullif(btrim(${quote(field)}::text),'') IS NULL`).join(" AND ")}`))[0].n);
      if (missing) auditGaps.push({ table, records: missing, reason: "Missing actor pointer; historical author not verified." });
      for (const field of fields) {
        const pointers = await rows(`SELECT ${quote(field)}::text AS pointer,count(*)::int AS records
          FROM public.${quote(table)} WHERE nullif(btrim(${quote(field)}::text),'') IS NOT NULL GROUP BY 1`);
        for (const pointer of pointers) {
          const matched = users.filter(user => user.user_uuid === pointer.pointer || String(user.id) === pointer.pointer);
          const actor = matched.length === 1 ? actorResolution.find(a => a.userId === matched[0].id) : null;
          const right = actor?.roleId ? grants.filter(g => g.role_id === actor.roleId && g.resource === resource) : [];
          writerImpact.push({ table, field, records: pointer.records, resource,
            userId: actor?.userId ?? null, roleId: actor?.roleId ?? null, role: actor?.role ?? null,
            vesselWritesClosed: actor?.vesselWritesClosed ?? null,
            currentActions: right.length === 1 && right[0].grant_rows === 1 ? {
              create: right[0].create, edit: right[0].edit, delete: right[0].delete,
            } : null,
            identityVerified: false,
            reason: "Stored pointers and current roles do not prove historical authenticated identity, action or vessel." });
        }
      }
    }
    const impact = crewGrantImpact(roles, grants);
    const onboardMedical = await onboardMedicalAccessReport(client);
    const medicalParts = await crewMedicalAccessReport(client);
    const personalPart=crewPersonalAccessReport(roles,grants,users);
    const perScreenGuardAlignment = await perScreenGuardsAccessReport(client);
    const dashboardPart = await crewDashboardAccessReport(client);
    const screenEnforcementParts = await crewScreenEnforcementAccessReport(client);
    const appraisalsAccess = await appraisalsAccessReport(client);
    const promotionsAccess = await promotionsAccessReport(client);
    return { readOnly: true, roles, grants, actorResolution, ...impact, writerImpact, auditGaps,
      missingMenus, missingTables, ambiguousGrants, onboardMedical, medicalParts,personalPart,
      perScreenGuardAlignment, dashboardPart, screenEnforcementParts, appraisalsAccess, promotionsAccess,
      tenantDatabase:(await rows("SELECT current_database() AS name"))[0].name,
      officeBriefingReadBypasses,unresolvedOfficeBriefingReaders,
      reviewRequired: promotionsAccess.reviewRequired||appraisalsAccess.reviewRequired||screenEnforcementParts.reviewRequired||dashboardPart.reviewRequired||perScreenGuardAlignment.reviewRequired||personalPart.reviewRequired||medicalParts.rows.some(row => row.medicalDirectReadGapClosed ||
          row.officeDoctorVisitsSourceReview || row.ambiguousSources.length) ||
         officeBriefingReadBypasses.length>0||unresolvedOfficeBriefingReaders.length>0||
         impact.intendedNarrowing.length > 0 || impact.gains.length > 0 ||
        missingMenus.length > 0 || missingTables.length > 0 || ambiguousGrants.length > 0 ||
        auditGaps.length > 0 || actorResolution.some(a => a.matches !== 1) || !onboardMedical.readyForOnboardRecording,
      stopRequired: promotionsAccess.stopRequired || appraisalsAccess.stopRequired || medicalParts.rows.some(row => row.officeDoctorVisitsSourceReview || row.ambiguousSources.length) ||
        impact.gains.length > 0 || missingMenus.length > 0 || ambiguousGrants.length > 0 ||
        onboardMedical.responsibilityFlags.length > 0 || onboardMedical.legacyResponsibilityFlags.length > 0 ||
        onboardMedical.recorderFactGaps.length > 0,
      releaseCoupling: "Every vessel Crew Database write, including doctor visits and attachments, closes. Ship with the separately approved Vessel doctor-visit route/tab.",
      caveats: [
        "Run per production tenant and review all flags before deployment; development uses dummy roles.",
        "No role grants are changed. Edit-only Add/Delete losses and all vessel write closures are approved narrowing.",
        "A configured right is not proof of a legitimate historical workflow; unresolved attribution is not clearance.",
        "Missing menus/duplicate grants, unexpected losses and every gain require review before enforcement/release.",
         "Medical's three leaves and G are independently deny-only. CP source grants are untouched. G narrows Crew Database G3 only, never operational Company Forms. Review every Office briefing-read bypass before release.",
      ] };
  } finally { await client.query("ROLLBACK"); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL,
    options: "-c default_transaction_read_only=on" });
  try {
    if (!process.env.DATABASE_URL) throw new Error("Database connection is required.");
    await client.connect();
    const report = await crewDatabaseAccessReport(client);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.reviewRequired ? 2 : 0;
  } catch {
    console.error("Incomplete Crew Database access report. Check the database connection and required schema. No writes were requested.");
    process.exitCode = 1;
  } finally { await client.end(); }
}
