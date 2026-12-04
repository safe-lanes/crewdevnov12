// Run with: node --import tsx scripts/measure-recruitment-confidentiality.mjs <baseline-commit>
// Development only, read-only. Never prints candidate or user identities.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import pg from "pg";
import ts from "typescript";
import { drizzle } from "drizzle-orm/node-postgres";
import { tenantConnectionManager } from "../server/utils/tenantConnectionManager.ts";
import { TrainingNeedsRepository } from "../server/v2/training-needs/repository.ts";
import { recruitmentStatusTabs } from "../shared/recruitment-screening-access.mjs";

if (process.env.NODE_ENV === "production") throw Error("Development evidence only; do not run in production.");
const baseline = process.argv[2];
if (!baseline || !/^[a-f0-9]{7,40}$/.test(baseline)) throw Error("Supply the reviewed baseline commit.");
const sourcePath = "server/v2/training-needs/repository.ts";
const oldSource = execFileSync("git", ["show", `${baseline}:${sourcePath}`], { encoding: "utf8" });
const js = ts.transpileModule(oldSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  .replace(/from ["']([^"']+)["']/g, (_match, specifier) => {
    if (!specifier.startsWith(".")) return `from ${JSON.stringify(import.meta.resolve(specifier))}`;
    const resolved = path.resolve(path.dirname(sourcePath), specifier);
    const file = [resolved, `${resolved}.ts`, `${resolved}/index.ts`].find(f => fs.existsSync(f) && fs.statSync(f).isFile());
    if (!file) throw Error(`Cannot resolve historical import ${specifier}`);
    return `from ${JSON.stringify(pathToFileURL(file).href)}`;
  });
const { TrainingNeedsRepository: Before } = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, options: "-c default_transaction_read_only=on" });
const client = await pool.connect();
try {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const roles = (await client.query(`SELECT ruid,assigned_role,roletype,is_active,is_deleted
    FROM adm_rolemaster_ac ORDER BY assigned_role,ruid`)).rows;
  const grants = (await client.query(`SELECT a.role_id,m.name,p.name AS parent,a.canview,a.cancreate,a.canedit,a.candelete
    FROM adm_roleaccess_ac a JOIN adm_menumaster_ac m ON m.muid=a.menu_id AND m.is_active AND NOT m.is_deleted
    LEFT JOIN adm_menumaster_ac p ON p.muid=m.parent_menu AND p.is_active AND NOT p.is_deleted
    WHERE NOT a.is_deleted`)).rows;
  const denies = (await client.query("SELECT role_id,resource_key,action FROM adm_recruitment_section_overrides")).rows;
  const users = (await client.query("SELECT id,role,user_type FROM master_users")).rows;
  const counts = (await client.query(`SELECT c.status,count(*)::int AS candidates,
    (SELECT count(*)::int FROM screening_b7_training_items i JOIN screening_b7_training b ON b.b7_uuid=i.b7_uuid
      WHERE b.rec_can_uuid=c.rec_can_uuid AND NOT b.is_deleted AND NOT i.is_deleted) AS b7_items
    FROM recruitment_candidates_v2 c WHERE NOT coalesce(c.is_deleted,false)
    GROUP BY c.status,c.rec_can_uuid`)).rows;
  const totals = Object.fromEntries(Object.values(recruitmentStatusTabs).flat().map(s => [s, { candidates: 0, b7: 0 }]));
  for (const c of counts) {
    totals[c.status] ??= { candidates: 0, b7: 0 };
    totals[c.status].candidates += c.candidates; totals[c.status].b7 += c.b7_items;
  }
  const totalCandidates = counts.reduce((sum, c) => sum + c.candidates, 0);
  const totalB7 = totals.Recruited?.b7 ?? 0; // Historical feed's exact status predicate, not a widening.
  const roleMatrix = roles.map(r => {
    const active = r.is_active && !r.is_deleted;
    const office = active && ["office", "sail admin"].includes(r.roletype?.trim().toLowerCase());
    const own = grants.filter(g => g.role_id === r.ruid);
    const menu = name => { const rows = own.filter(g => g.name.trim().toLowerCase() === name); return rows.length === 1 && rows[0].canview; };
    const denied = resource => denies.some(d => d.role_id === r.ruid && d.resource_key === resource && d.action === "view");
    const visibleStatuses = Object.entries(recruitmentStatusTabs)
      .filter(([tab]) => own.some(g => g.parent === "Recruitment" && g.name === tab && g.canview)).flatMap(([, ss]) => ss);
    const rec = office && menu("recruitment");
    const training = active && menu("training") && (office || ["vessel", "ship"].includes(r.roletype?.trim().toLowerCase()));
    const authorisedCandidates = counts.filter(c => visibleStatuses.includes(c.status)).reduce((sum, c) => sum + c.candidates, 0);
    const b7After = training && rec && visibleStatuses.includes("Recruited") && !denied("recruitment.part_b.b7") ? totalB7 : 0;
    const b6After = rec && !denied("recruitment.part_b.b6") ? authorisedCandidates : 0;
    const assignedUsers = users.filter(u => u.role?.trim().toLowerCase() === r.assigned_role.trim().toLowerCase());
    return { roleId: r.ruid, role: r.assigned_role, active, type: r.roletype, storedUsers: assignedUsers.length,
      b7FeedBefore: training ? totalB7 : 0, b7FeedAfter: b7After,
      b7IdentityMasked: b7After > 0 && denied("recruitment.part_a"),
      // Authority coverage, not a claim that every candidate has an Interview submission.
      b6CandidateCoverageBefore: active && assignedUsers.some(u => u.user_type?.trim().toLowerCase() === "office") ? totalCandidates : 0,
      b6CandidateCoverageAfter: assignedUsers.some(u => u.user_type?.trim().toLowerCase() === "office") ? b6After : 0,
      b6DetailCoverageBefore: rec && assignedUsers.some(u => u.user_type?.trim().toLowerCase() === "office") ? totalCandidates : 0,
      partCView: [1, 2, 3].map(n => rec && !denied(`recruitment.part_c.c${n}`) ? authorisedCandidates : 0),
      visibleStatuses,
    };
  });
  const eligible = users.find(u => {
    const matches = roles.filter(r => r.is_active && !r.is_deleted && r.assigned_role.trim().toLowerCase() === u.role?.trim().toLowerCase());
    if (matches.length !== 1 || u.user_type?.trim().toLowerCase() !== "office") return false;
    const row = roleMatrix.find(r => r.role === matches[0].assigned_role);
    return row?.b7FeedAfter > 0;
  });
  const timings = {};
  if (eligible) {
    const req = { user: { id: eligible.id, userType: eligible.user_type } };
    await tenantConnectionManager.tenantStorage.run({ db: drizzle(client), tenantId: "development-read-only-evidence" }, async () => {
      for (const [label, repository] of [["before", new Before()], ["after", new TrainingNeedsRepository()]]) {
        const samples = []; let rows = [];
        for (let n = 0; n < 7; n++) {
          // Fresh request role-resolution cache each time; no warm identity shortcut.
          const start = performance.now();
          rows = await repository.aggregateAll({ ...req });
          samples.push(Number((performance.now() - start).toFixed(3)));
        }
        timings[label] = { samplesMs: samples, medianMs: [...samples].sort((a,b) => a-b)[3], rows: rows.length,
          recruitmentRows: rows.filter(r => r.source === "Recruitment").length };
      }
    });
  }
  const gains = roleMatrix.filter(r => r.b7FeedAfter > r.b7FeedBefore || r.b6CandidateCoverageAfter > r.b6CandidateCoverageBefore);
  const report = { baseline, at: new Date().toISOString(), environment: "development, repeatable-read read-only transaction",
    notes: ["Role-level authority coverage, not impersonation or production clearance.",
      "Part C effective rights are unchanged; only stale export inputs are removed. B6 raw signature routes remain an external gap.",
      "Feed timings include aggregateAll's four sources and new scope queries, not HTTP, JSON serialisation or complianceNeedRows (unchanged).",
      "B6 counts measure candidate coverage, not stored submission counts. Ambiguous stored role names must fail closed at sign-in."],
    totalCandidates, totalRecruitedB7Items: totalB7, roleMatrix, timings, gains };
  fs.mkdirSync("generated-artifacts/recruitment-confidentiality", { recursive: true });
  fs.writeFileSync("generated-artifacts/recruitment-confidentiality/access-and-timings.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ totalCandidates, totalRecruitedB7Items: totalB7, roleMatrix, timings, gains }, null, 2));
  if (gains.length) process.exitCode = 1;
  await client.query("ROLLBACK");
} finally { client.release(); await pool.end(); }
