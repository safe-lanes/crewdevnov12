// @vitest-environment node
import { beforeAll, afterAll, afterEach, it, expect } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import express from "express";
import request from "supertest";

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const role = randomUUID(), actor = randomUUID(), candidate = randomUUID(), b7 = randomUUID(), item = randomUUID();
const name = `TEST ONLY confidentiality ${role}`;
const form = randomUUID(), version = randomUUID(), part = randomUUID(), submission = randomUUID();
const suitability = randomUUID(), decision = randomUUID();
const statuses = ["Applied", "Recruited", "Waitlisted", "Rejected"];
let app: express.Express, id: number;
const get = (path: string) => request(app).get(path);
async function deny(resource: string) {
  await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,decision,updated_by_uuid)
    VALUES($1,$2,'view','deny',$3)`, [role, resource, actor]);
}
beforeAll(async () => {
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')", [role, name]);
  id = (await pool.query("INSERT INTO master_users(user_uuid,fullname,role,user_type) VALUES($1,$2,$2,'Office') RETURNING id", [actor, name])).rows[0].id;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,true,true,true FROM adm_menumaster_ac
    WHERE name=ANY($2::text[]) AND is_active AND NOT is_deleted`,
  [role, ["Recruitment", "In Progress", "Recruited", "Waitlist", "Rejected", "Training"]]);
  await pool.query("INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status) VALUES($1,$2,'Recruited')", [candidate, name]);
  await pool.query("INSERT INTO screening_b7_training(b7_uuid,rec_can_uuid) VALUES($1,$2)", [b7, candidate]);
  await pool.query("INSERT INTO screening_b7_training_items(train_item_uuid,b7_uuid,training) VALUES($1,$2,$3)", [item, b7, `B7-SECRET-${item}`]);
  const formId = (await pool.query(`INSERT INTO adm_forms_v2(form_uuid,name,category,rank_group,version_no,version_date,is_lock_form)
    VALUES($1,$2,'interview','TEST ONLY','01','04-Dec-2026',false) RETURNING id`, [form, name])).rows[0].id;
  await pool.query(`INSERT INTO adm_form_versions_v2(fv_uuid,form_id,version_no,version_date,status)
    VALUES($1,$2,'01','04-Dec-2026','draft')`, [version, formId]);
  await pool.query(`INSERT INTO frm_form_parts(form_part_uuid,form_uuid,form_version_uuid,part_code,part_title,part_type)
    VALUES($1,$2,$3,'B','TEST ONLY frozen interview','configurable')`, [part, form, version]);
  await pool.query(`INSERT INTO crew_interview_submissions(interview_submission_uuid,rec_can_uuid,form_uuid,form_version_uuid)
    VALUES($1,$2,$3,$4)`, [submission, candidate, form, version]);
  await pool.query("INSERT INTO cand_suitability(suit_uuid,rec_can_uuid) VALUES($1,$2)", [suitability, candidate]);
  await pool.query(`INSERT INTO cand_recruitment_decision(decision_uuid,rec_can_uuid,submitted_by_uuid)
    VALUES($1,$2,'TEST ONLY C3 confidential')`, [decision, candidate]);
  const { tenantConnectionManager } = await import("../../server/utils/tenantConnectionManager");
  const { default: training } = await import("../../server/v2/training-needs/routes");
  const { default: recruitment } = await import("../../server/routes/v2/recruitment");
  const { default: interviews } = await import("../../server/v2/interviews/routes");
  const { default: reports } = await import("../../server/v2/reports/routes");
  app = express(); app.use(express.json());
  const db = drizzle(pool);
  app.use((req, _res, next) => {
    (req as any).user = { id, userType: "Office" };
    tenantConnectionManager.tenantStorage.run({ db, tenantId: "confidentiality-test" }, next);
  });
  app.use("/training", training); app.use("/recruitment", recruitment);
  app.use("/interviews", interviews);
  app.use("/reports", reports);
});
afterEach(async () => {
  await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1", [role]);
  await pool.query("UPDATE adm_roleaccess_ac SET canview=true WHERE role_id=$1", [role]);
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Recruited' WHERE rec_can_uuid=$1", [candidate]);
});
afterAll(async () => {
  await pool.query("DELETE FROM cand_recruitment_decision WHERE decision_uuid=$1", [decision]);
  await pool.query("DELETE FROM cand_suitability WHERE suit_uuid=$1", [suitability]);
  await pool.query("DELETE FROM crew_interview_submissions WHERE interview_submission_uuid=$1", [submission]);
  await pool.query("DELETE FROM frm_form_parts WHERE form_part_uuid=$1", [part]);
  await pool.query("DELETE FROM adm_form_versions_v2 WHERE fv_uuid=$1", [version]);
  await pool.query("DELETE FROM adm_forms_v2 WHERE form_uuid=$1", [form]);
  await pool.query("DELETE FROM screening_b7_training_items WHERE train_item_uuid=$1", [item]);
  await pool.query("DELETE FROM screening_b7_training WHERE b7_uuid=$1", [b7]);
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1", [candidate]);
  await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1", [role]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1", [role]);
  await pool.query("DELETE FROM master_users WHERE user_uuid=$1", [actor]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1", [role]);
  await pool.end();
});
it.each(statuses)("withholds denied B7 in detail and export for %s while Training keeps Recruited-only", async status => {
  await pool.query("UPDATE recruitment_candidates_v2 SET status=$1 WHERE rec_can_uuid=$2", [status, candidate]);
  await deny("recruitment.part_b.b7");
  const feed = await get("/training");
  expect(feed.status).toBe(200);
  expect(feed.body.some((r: any) => r.sourceRefUuid === item)).toBe(status === "Recruited");
  const detail = await get(`/recruitment/candidates/${candidate}/screening/b7`);
  expect(detail.status).toBe(403);
  const exported = await get(`/recruitment/candidates/${candidate}/screening/export`);
  expect(exported.status).toBe(200);
  expect(exported.body.sections).not.toHaveProperty("7");
});
it("preserves recruited-only selection and shows identity under Training View regardless of Part A denial", async () => {
  const before = await get("/training");
  expect(before.status).toBe(200);
  expect(before.body.find((r: any) => r.sourceRefUuid === item)?.name).toBe(name);
  await deny("recruitment.part_a");
  const after = await get("/training");
  expect(after.status).toBe(200);
  expect(after.body.find((r: any) => r.sourceRefUuid === item)).toMatchObject({ name, training: `B7-SECRET-${item}` });
});
it("governs Training Needs by Training View independently of Recruitment Recruited tab", async () => {
  await pool.query(`UPDATE adm_roleaccess_ac a SET canview=false FROM adm_menumaster_ac m
    WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name='Recruited'`, [role]);
  const withTraining = await get("/training");
  expect(withTraining.status).toBe(200);
  expect(withTraining.body.some((r: any) => r.sourceRefUuid === item)).toBe(true);
  await pool.query(`UPDATE adm_roleaccess_ac a SET canview=false FROM adm_menumaster_ac m
    WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name='Training'`, [role]);
  const withoutTraining = await get("/training");
  expect(withoutTraining.status).toBe(403);
});
it.each(statuses)("authorises B6 list and frozen detail against the actual candidate in %s", async status => {
  await pool.query("UPDATE recruitment_candidates_v2 SET status=$1 WHERE rec_can_uuid=$2", [status, candidate]);
  const before = await get(`/interviews/submissions/${submission}`);
  expect(before.status).toBe(200);
  expect(before.body.parts[0].part_title).toBe("TEST ONLY frozen interview");
  expect((await get(`/interviews/submissions/candidate/${candidate}`)).body).toHaveLength(1);
  await deny("recruitment.part_b.b6");
  expect((await get(`/interviews/submissions/${submission}`)).status).toBe(404);
  expect((await get(`/interviews/submissions/candidate/${candidate}`)).body).toEqual([]);
  const exported = await get(`/recruitment/candidates/${candidate}/screening/export`);
  expect(exported.status).toBe(200);
  expect(exported.body.sections).not.toHaveProperty("6");
  expect((await pool.query("SELECT part_title FROM frm_form_parts WHERE form_part_uuid=$1", [part])).rows[0].part_title)
    .toBe("TEST ONLY frozen interview");
});
it("withholds B6 frozen reads when the candidate's current tab is hidden", async () => {
  await pool.query(`UPDATE adm_roleaccess_ac a SET canview=false FROM adm_menumaster_ac m
    WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name='Recruited'`, [role]);
  expect((await get(`/interviews/submissions/${submission}`)).status).toBe(404);
  expect((await get(`/interviews/submissions/candidate/${candidate}`)).body).toEqual([]);
});
it.each(statuses.flatMap(status => [1, 2, 3].map(section => ({ status, section }))))(
  "fresh Part C export and detail omit C$section for $status", async ({ status, section }) => {
    await pool.query("UPDATE recruitment_candidates_v2 SET status=$1 WHERE rec_can_uuid=$2", [status, candidate]);
    const path = `/recruitment/candidates/${candidate}`;
    const before = await get(`${path}/part-c/export`);
    expect(before.status).toBe(200);
    expect(before.body.sections).toHaveProperty(String(section));
    await deny(`recruitment.part_c.c${section}`);
    const after = await get(`${path}/part-c/export`);
    expect(after.status).toBe(200);
    expect(after.headers["cache-control"]).toContain("no-store");
    expect(after.body.rights[section - 1].view).toBe(false);
    expect(after.body.sections).not.toHaveProperty(String(section));
    for (const other of [1, 2, 3].filter(n => n !== section))
      expect(after.body.sections).toHaveProperty(String(other));
    expect((await get(`${path}/${["approvals", "suitability", "decision"][section - 1]}`)).status).toBe(403);
    if (section === 3) expect(JSON.stringify(after.body)).not.toContain("TEST ONLY C3 confidential");
  },
);
it.each(statuses)("keeps section content out of candidate lists and read-like reports in %s", async status => {
  await pool.query("UPDATE recruitment_candidates_v2 SET status=$1 WHERE rec_can_uuid=$2", [status, candidate]);
  for (const resource of ["recruitment.part_b.b6", "recruitment.part_b.b7", "recruitment.part_c.c3"]) await deny(resource);
  const list = await get("/recruitment/candidates");
  expect(list.status).toBe(200);
  const own = list.body.find((r: any) => r.recCanUuid === candidate);
  expect(own).toBeDefined(); // Part A is still legitimately visible.
  expect(JSON.stringify(own)).not.toMatch(/B7-SECRET|frozen interview|C3 confidential/);
  for (const reportId of ["rec-recruited", "rec-waitlist", "rec-rejected", "rec-applications-by-source"]) {
    const report = await request(app).post("/reports/run").send({ reportId, page: 1, pageSize: 100, filters: {} });
    expect(report.status).toBe(200);
    expect(JSON.stringify(report.body)).not.toMatch(/B7-SECRET|frozen interview|C3 confidential/);
    if (reportId !== "rec-applications-by-source")
      expect(JSON.stringify(report.body.rows)).not.toContain(name);
  }
});
