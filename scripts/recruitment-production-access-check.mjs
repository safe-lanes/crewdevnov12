// Operator-run only. No application imports, startup, migrations, or fixture setup.
import pg from "pg";
import { pathToFileURL } from "node:url";
import { recruitmentTab, screeningParents, screeningChildren } from "../shared/recruitment-screening-access.mjs";
import { remainingRecruitmentAccessReport } from "./lib/recruitment-remaining-access-report.mjs";
import { recruitmentReadAccessReport } from "./recruitment-read-access-check.mjs";
import { crewDatabaseAccessReport } from "./crew-database-production-access-check.mjs";

export class IncompleteAccessReport extends Error {}
const quote = value => `"${value.replaceAll('"', '""')}"`;
export function sectionActionInheritanceChanges(grants, denials = []) {
  // Match runtime "some grant permits this right", including duplicate rows.
  const grouped = new Map();
  for (const grant of grants) {
    const key = JSON.stringify([grant.ruid, grant.tab]);
    if (!grouped.has(key)) grouped.set(key, { ...grant, view:false, create:false, edit:false, delete:false });
    const combined = grouped.get(key);
    for (const action of ["view","create","edit","delete"])
      combined[action] ||= grant[action] === true;
  }
  return [...grouped.values()].flatMap(grant => ["create","delete"].flatMap(action => {
    if (grant.edit === grant[action]) return [];
    const sections = Array.from({length:8},(_,i)=>i+1).filter(n=>!denials.some(d =>
      d.role_id === grant.ruid && d.resource_key === `recruitment.part_b.b${n}` && d.action === action));
    return sections.length ? [{ roleId:grant.ruid, role:grant.assigned_role, category:grant.roletype,
      roleActive:grant.is_active === true && !grant.is_deleted, tab:grant.tab, action,
      change:grant[action] ? "gain" : "loss", oldInherited:grant.edit, proposedInherited:grant[action],
      sections:sections.map(n=>`B${n}`) }] : [];
  }));
}
export async function recruitmentAccessReport(client) {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const metadata = (await client.query(`SELECT table_name,column_name FROM information_schema.columns
      WHERE table_schema='public'`)).rows;
    const required = {
      recruitment_candidates_v2: ["rec_can_uuid", "status", "is_deleted"],
      master_users: ["id", "user_uuid", "role", "user_type"],
      adm_rolemaster_ac: ["ruid", "assigned_role", "roletype", "is_active", "is_deleted"],
      adm_menumaster_ac: ["muid", "name", "parent_menu", "is_active", "is_deleted"],
      adm_roleaccess_ac: ["role_id", "menu_id", "canview", "cancreate", "canedit", "candelete", "is_deleted"],
    };
    for (const [i, table] of screeningParents.entries())
      required[table] = [`b${i + 1}_uuid`, "rec_can_uuid", "is_deleted", "created_by_uuid", "updated_by_uuid", "submitted_by_uuid", "submitted_at"];
    for (const child of screeningChildren)
      required[child.table] = [child.key, `b${child.section}_uuid`, "is_deleted", "created_by_uuid", "updated_by_uuid"];
    for (const [table, columns] of Object.entries(required)) {
      for (const column of columns)
        if (!metadata.some(m => m.table_name === table && m.column_name === column))
          throw new IncompleteAccessReport(`Incomplete report: required column public.${table}.${column} is missing.`);
    }
    const rows = query => client.query(query).then(r => r.rows);
    const users = await rows("SELECT id,user_uuid,role,user_type FROM public.master_users");
    const roles = await rows("SELECT ruid,assigned_role,roletype,is_active,is_deleted FROM public.adm_rolemaster_ac");
    const roleGrants = await rows(`SELECT r.ruid,r.assigned_role,r.roletype,r.is_active,r.is_deleted,m.name AS tab,
      COALESCE(a.canview,false) AS view,COALESCE(a.cancreate,false) AS create,
      COALESCE(a.canedit,false) AS edit,COALESCE(a.candelete,false) AS delete
      FROM public.adm_rolemaster_ac r CROSS JOIN public.adm_menumaster_ac m
      JOIN public.adm_menumaster_ac p ON p.muid=m.parent_menu AND p.name='Recruitment' AND p.is_active AND NOT p.is_deleted
      LEFT JOIN public.adm_roleaccess_ac a ON a.role_id=r.ruid AND a.menu_id=m.muid AND NOT a.is_deleted
      WHERE m.name IN ('In Progress','Recruited','Waitlist','Rejected') AND m.is_active AND NOT m.is_deleted`);
    const candidates = await rows("SELECT rec_can_uuid,status,is_deleted FROM public.recruitment_candidates_v2");
    let sectionDenials = [];
    if (metadata.some(m=>m.table_name === "adm_recruitment_section_overrides")) {
      for (const column of ["role_id","resource_key","action","decision"])
        if (!metadata.some(m=>m.table_name === "adm_recruitment_section_overrides" && m.column_name === column))
          throw new IncompleteAccessReport(`Incomplete report: required column public.adm_recruitment_section_overrides.${column} is missing.`);
      sectionDenials = await rows("SELECT role_id,resource_key,action FROM public.adm_recruitment_section_overrides WHERE decision='deny'");
    }
    const sectionActionChanges = sectionActionInheritanceChanges(roleGrants,sectionDenials);
    const sectionCreateDeleteLosses = sectionActionChanges.filter(change=>change.change === "loss");
    const sectionCreateDeleteGains = sectionActionChanges.filter(change=>change.change === "gain");
    const writerImpact = [], auditGaps = [];
    for (const table of [...screeningParents, ...screeningChildren.map(c => c.table)]) {
      const n = screeningParents.indexOf(table);
      const section = n >= 0 ? n + 1 : screeningChildren.find(c => c.table === table).section;
      const parent = screeningParents[section - 1];
      const cols = metadata.filter(m => m.table_name === table).map(m => m.column_name);
      const fields = ["created_by_uuid", "updated_by_uuid", "submitted_by_uuid", "uploaded_by_uuid",
        ...(table.endsWith("_comments") ? ["user_uuid"] : [])].filter(f => cols.includes(f));
      const records = await rows(`SELECT t.*,${n >= 0 ? "t" : "p"}.rec_can_uuid AS candidate_uuid
        FROM public.${quote(table)} t ${n >= 0 ? "" :
        `LEFT JOIN public.${quote(parent)} p ON p.b${section}_uuid=t.b${section}_uuid`}`);
      let missing = 0;
      for (const record of records) {
        let hasPointer = false;
        for (const field of fields) {
          const pointer = record[field];
          if (pointer === null || pointer === undefined || pointer === "") continue;
          hasPointer = true;
          const verified = field === "submitted_by_uuid" && record.submitted_at !== null;
          const matchingUsers = users.filter(u => u.user_uuid === String(pointer) || (!verified && String(u.id) === String(pointer)));
          const user = matchingUsers.length === 1 ? matchingUsers[0] : null;
          const normalize = value => String(value ?? "").trim().toLowerCase();
          const matchingRoles = user ? roles.filter(r => r.is_active && !r.is_deleted &&
            normalize(r.assigned_role) === normalize(user.role)) : [];
          const role = matchingRoles.length === 1 ? matchingRoles[0] : null;
          const candidate = candidates.find(c => c.rec_can_uuid === record.candidate_uuid);
          const tab = candidate ? recruitmentTab(candidate.status) : null;
          const grant = roleGrants.some(g => g.ruid === role?.ruid && g.tab === tab && g.edit);
          const reasons = [];
          if (!user) reasons.push("Writer identity missing or ambiguous");
          if (!role) reasons.push("Current active role missing or ambiguous");
          if (!candidate) reasons.push("Candidate missing or orphaned");
          else if (candidate.is_deleted) reasons.push("Candidate deleted");
          if (candidate && !tab) reasons.push("Stored status has no mapped tab");
          if (role && tab && !grant) reasons.push(`No Edit grant on ${tab}`);
          writerImpact.push({ table, field, pointer, provenance: verified ? "verified server submission stamp" : "legacy/unverified pointer",
            candidateUuid: record.candidate_uuid, candidateStatus: candidate?.status ?? null, tab,
            currentRole: role?.assigned_role ?? user?.role ?? null, currentRoleUuid: role?.ruid ?? null,
            currentUserType: user?.user_type ?? null, edit: grant,
            result: reasons.length ? "FLAGGED" : "ALLOWED_BY_CURRENT_GRANT", reasons });
        }
        if (!hasPointer) missing++;
      }
      if (missing) auditGaps.push({ table, rowsWithoutWriterPointer: missing });
    }
    const statuses = [];
    for (const c of candidates) {
      let group = statuses.find(s => s.status === c.status && s.deleted === c.is_deleted);
      if (!group) { group = { status: c.status, deleted: c.is_deleted, tab: recruitmentTab(c.status), candidates: 0 }; statuses.push(group); }
      group.candidates++;
    }
    const unmappedStatuses = statuses.filter(s => !s.tab);
    const unmappedWriters = writerImpact.filter(w => w.tab === null && w.candidateUuid);
    const remainingWrites = await remainingRecruitmentAccessReport(client,metadata,users,roles,roleGrants,sectionDenials);
    return {
      remainingWrites,
      readOnly: true, roles: roleGrants, statuses, writerImpact, auditGaps, unmappedStatuses, unmappedWriters,
      sectionCreateDeleteLosses, sectionCreateDeleteGains,
      reviewRequired: remainingWrites.reviewRequired || writerImpact.some(w => w.result === "FLAGGED") || auditGaps.length > 0 || unmappedStatuses.length > 0 ||
        sectionActionChanges.length > 0,
      caveats: ["Roles and grants are current, not proven historical roles or permissions.",
        "Legacy/browser-supplied pointers and labels do not prove authenticated authorship.",
        "Unknown identities, missing audit pointers and orphaned records are not clearance.",
        "Counts include deleted candidates and candidates with no screening writer.",
        "Section Create/Delete changes compare configured tab rights after section denials; inactive roles are marked, not silently omitted.",
        "Review section Create/Delete losses before release. Any reported gain is a stop condition, not authorization to grant access.",
        "Run against each production tenant database and review every flag before deployment."],
    };
  } finally { await client.query("ROLLBACK"); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is required. Supply the production tenant's database connection through the environment.");
    process.exitCode = 1;
  } else {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL,
      options: "-c default_transaction_read_only=on" });
    try {
      await client.connect();
      const report = await recruitmentAccessReport(client);
      const reads = await recruitmentReadAccessReport(client);
      const crewDatabase = await crewDatabaseAccessReport(client);
      console.log(JSON.stringify({ ...report, reads, crewDatabase }, null, 2));
      process.exitCode = report.reviewRequired || reads.reviewRequired || crewDatabase.reviewRequired ? 2 : 0;
    } catch (error) {
      console.error(error instanceof IncompleteAccessReport ? error.message :
        `Incomplete report: database connection/query failed (code ${error.code ?? "unavailable"}). No writes were requested.`);
      process.exitCode = 1;
    } finally { await client.end(); }
  }
}
