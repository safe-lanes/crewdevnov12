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
  await pool.query("INSERT INTO screening_b7_training_items(train_item_uuid,b7_uuid,training) VALUES($1,$2,$3)", [item, b7, name]);
  const { tenantConnectionManager } = await import("../../server/utils/tenantConnectionManager");
  const { default: training } = await import("../../server/v2/training-needs/routes");
  const { default: recruitment } = await import("../../server/routes/v2/recruitment");
  app = express(); app.use(express.json());
  const db = drizzle(pool);
  app.use((req, _res, next) => {
    (req as any).user = { id, userType: "Office" };
    tenantConnectionManager.tenantStorage.run({ db, tenantId: "confidentiality-test" }, next);
  });
  app.use("/training", training); app.use("/recruitment", recruitment);
});
afterEach(async () => {
  await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1", [role]);
  await pool.query("UPDATE adm_roleaccess_ac SET canview=true WHERE role_id=$1", [role]);
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Recruited' WHERE rec_can_uuid=$1", [candidate]);
});
afterAll(async () => {
  await pool.query("DELETE FROM screening_b7_training_items WHERE train_item_uuid=$1", [item]);
  await pool.query("DELETE FROM screening_b7_training WHERE b7_uuid=$1", [b7]);
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1", [candidate]);
  await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1", [role]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1", [role]);
  await pool.query("DELETE FROM master_users WHERE user_uuid=$1", [actor]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1", [role]);
  await pool.end();
});
it.each(statuses)("withholds denied B7 in feed, detail and export for %s", async status => {
  await pool.query("UPDATE recruitment_candidates_v2 SET status=$1 WHERE rec_can_uuid=$2", [status, candidate]);
  await deny("recruitment.part_b.b7");
  const feed = await get("/training");
  expect(feed.status).toBe(200);
  expect(feed.body.some((r: any) => r.sourceRefUuid === item)).toBe(false);
  const detail = await get(`/recruitment/candidates/${candidate}/screening/b7`);
  expect(detail.status).toBe(403);
  const exported = await get(`/recruitment/candidates/${candidate}/screening/export`);
  expect(exported.status).toBe(200);
  expect(exported.body.sections).not.toHaveProperty("7");
});
it("preserves recruited-only selection and masks Part A identity in SQL", async () => {
  const before = await get("/training");
  expect(before.status).toBe(200);
  expect(before.body.find((r: any) => r.sourceRefUuid === item)?.name).toBe(name);
  await deny("recruitment.part_a");
  const masked = await get("/training");
  expect(masked.status).toBe(200);
  expect(masked.body.find((r: any) => r.sourceRefUuid === item)).toMatchObject({ name: null, rank: null, training: name });
});
it("does not expose B7 through Training when the candidate's current tab is hidden", async () => {
  await pool.query(`UPDATE adm_roleaccess_ac a SET canview=false FROM adm_menumaster_ac m
    WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name='Recruited'`, [role]);
  const feed = await get("/training");
  expect(feed.status).toBe(200);
  expect(feed.body.some((r: any) => r.sourceRefUuid === item)).toBe(false);
});
