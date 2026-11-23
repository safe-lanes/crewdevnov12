// @vitest-environment node
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import express from "express";
import request from "supertest";
import fs from "node:fs/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { screeningParents, screeningChildren } from "../../shared/recruitment-screening-access.mjs";
import { cleanupRecruitmentTestHistory } from "../helpers/recruitment-history-cleanup";
import { screeningQuestionnaires } from "../../shared/recruitment-screening-questions";

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const role = randomUUID(), user = randomUUID(), candidate = randomUUID(), other = randomUUID();
const roleName = `TEST ONLY section history ${role}`, secret = "synthetic-section-history-secret";
const domain = `history-fixture-${role}`, folder = `.private/${domain}/recruitment`;
const trigger = `test_only_history_${role.replaceAll("-", "")}`;
const otherSchema = `other_history_${role.replaceAll("-", "")}`;
const pdf = Buffer.from("%PDF-1.4\nsynthetic retained submission\n");
const upload = { clientKey: "upload", values: { fileName: "fixture.pdf", fileType: "application/pdf", fileSize: String(pdf.length), fileData: `data:application/pdf;base64,${pdf.toString("base64")}` } };
let app: express.Express, id: number, otherPool: Pool;
let headers: Record<string, string>;
const call = (method: string, path: string, body?: any) =>
  (request(app) as any)[method](`/api/v2/recruitment${path}`).set(headers).send(body);
const base = (n: number) => `/candidates/${candidate}/screening/b${n}`;
const history = async (n: number) => (await call("get", `${base(n)}/history`)).body;
const fingerprints = async (except: number) => {
  const result: any = {};
  for (let n = 1; n <= 8; n++) if (n !== except) {
    const key = `b${n}_uuid`, table = screeningParents[n - 1];
    result[table] = (await pool.query(`SELECT row_to_json(t) r FROM ${table} t WHERE rec_can_uuid=$1 ORDER BY id`, [candidate])).rows;
    for (const child of screeningChildren.filter(c => c.section === n)) result[child.table] =
      (await pool.query(`SELECT row_to_json(t) r FROM ${child.table} t WHERE ${key} IN(SELECT ${key} FROM ${table} WHERE rec_can_uuid=$1) ORDER BY id`, [candidate])).rows;
  }
  for (const table of ["cand_approvals", "cand_suitability", "cand_recruitment_decision"])
    result[table] = (await pool.query(`SELECT row_to_json(t) r FROM ${table} t WHERE rec_can_uuid=$1 ORDER BY id`, [candidate])).rows;
  result.candidate = (await pool.query("SELECT row_to_json(t) r FROM recruitment_candidates_v2 t WHERE rec_can_uuid=$1", [candidate])).rows;
  return result;
};
beforeAll(async () => {
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')", [role, roleName]);
  id = (await pool.query("INSERT INTO master_users(user_uuid,fullname,designation,user_type,role) VALUES($1,'Frozen test author','Crew Executive','Office',$2) RETURNING id", [user, roleName])).rows[0].id;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,true,true,true FROM adm_menumaster_ac
    WHERE name IN('Recruitment','In Progress','Recruited','Waitlist','Rejected') AND NOT is_deleted`, [role]);
  for (const c of [candidate, other]) await pool.query("INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status) VALUES($1,'TEST ONLY section history','Screening')", [c]);
  vi.stubEnv("JWT_SECRET", secret); vi.stubEnv("AUTH_BYPASS", "false");
  const { authMiddleware } = await import("../../server/middleware/authMiddleware");
  const { default: routes } = await import("../../server/routes/v2/recruitment");
  const { tenantConnectionManager } = await import("../../server/utils/tenantConnectionManager");
  const db = drizzle(pool);
  await pool.query(`CREATE SCHEMA "${otherSchema}"`);
  for (const table of ["master_users", "adm_rolemaster_ac", "adm_roleaccess_ac", "adm_menumaster_ac", "recruitment_candidates_v2"])
    await pool.query(`CREATE TABLE "${otherSchema}".${table} (LIKE public.${table} INCLUDING ALL)`);
  otherPool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${otherSchema}` });
  await pool.query(`INSERT INTO "${otherSchema}".master_users SELECT * FROM public.master_users WHERE id=$1`, [id]);
  await pool.query(`INSERT INTO "${otherSchema}".adm_rolemaster_ac SELECT * FROM public.adm_rolemaster_ac WHERE ruid=$1`, [role]);
  await pool.query(`INSERT INTO "${otherSchema}".adm_menumaster_ac SELECT * FROM public.adm_menumaster_ac
    WHERE muid IN(SELECT menu_id FROM public.adm_roleaccess_ac WHERE role_id=$1)`, [role]);
  await pool.query(`INSERT INTO "${otherSchema}".adm_roleaccess_ac SELECT * FROM public.adm_roleaccess_ac WHERE role_id=$1`, [role]);
  const otherDb = drizzle(otherPool);
  app = express(); app.use(express.json({ limit: "10mb" })); app.use(authMiddleware);
  app.use((req, _res, next) => tenantConnectionManager.tenantStorage.run({
    db: req.headers["x-other-fixture-tenant"] ? otherDb : db,
    tenantId: req.headers["x-other-fixture-tenant"] ? `${domain}-other` : domain,
    domain: req.headers["x-other-fixture-tenant"] ? `${domain}-other` : domain,
  } as any, next));
  app.use("/api/v2/recruitment", routes);
  headers = { Authorization: `Bearer ${jwt.sign({ id, userType: "Office", domain }, secret)}` };
});
afterAll(async () => {
  await pool.query(`DROP TRIGGER IF EXISTS "${trigger}" ON recruitment_screening_submissions`);
  await pool.query(`DROP FUNCTION IF EXISTS "${trigger}"()`);
  await cleanupRecruitmentTestHistory(pool, [candidate, other]);
  for (const child of screeningChildren) await pool.query(`DELETE FROM ${child.table} WHERE b${child.section}_uuid IN(
    SELECT b${child.section}_uuid FROM ${screeningParents[child.section - 1]} WHERE rec_can_uuid=ANY($1::text[]))`, [[candidate, other]]);
  for (const table of screeningParents) await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=ANY($1::text[])`, [[candidate, other]]);
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=ANY($1::text[])", [[candidate, other]]);
  await pool.query("DELETE FROM master_users WHERE user_uuid=$1", [user]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1", [role]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1", [role]);
  await otherPool?.end();
  await pool.query(`DROP SCHEMA IF EXISTS "${otherSchema}" CASCADE`);
  await fs.rm(`.private/${domain}`, { recursive: true, force: true });
  await pool.end(); vi.unstubAllEnvs();
});

const rowValues: Record<number, Record<string, string>> = {
  2: { nameDesignation: "Reference", refDate: "2026-10-01" },
  3: { authority: "Fixture authority", checkDate: "2026-10-02" },
  4: { certificate: "Fixture certificate", authority: "Fixture issuer" },
  5: { subject: "Fixture subject", result: "Pass" },
  6: { interviewerUuid: user, comments: "Frozen interview", status: "Scheduled" },
  7: { training: "Fixture training", category: "Mandatory", dueDate: "2026-12-01", identifiedByUuid: user },
};
it.each([1, 2, 3, 4, 5, 6, 8])("B%i records verified authors and separate editors on both write paths, rejecting forged stamps", async n => {
  const response = await call("put", `${base(n)}/aggregate`, { answers: {},
    comments: [{ clientKey: "verified", values: { fieldKey: "general", commentText: "Original verified comment" } }] });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  const saved = response.body.comments[0], parent = response.body.parent[`b${n}Uuid`];
  expect(saved).toMatchObject({ authorUuid: user, authorName: "Frozen test author",
    authorDesignation: "Crew Executive", userUuid: null, editorUuid: null });
  expect(Number.isNaN(Date.parse(saved.authoredAt))).toBe(false);
  const direct = `/screening/b${n}/${parent}/comments`;
  const edit = `/screening/b${n}/comments/${saved.commentUuid}`;
  for (const [key, value] of Object.entries({ userUuid: user, author: "Forged", authorUuid: user,
    authorName: "Forged", authorDesignation: "Role is not a designation", authoredAt: "2001-01-01",
    editorUuid: user, editorName: "Forged", editorDesignation: "Forged", editedAt: "2001-01-01",
    createdAt: "2001-01-01", updatedAt: "2001-01-01", auditUserUuid: user })) {
    const before = await fingerprints(0);
    for (const [method, path, body] of [
      ["post", direct, { commentText: "forged", [key]: value }],
      ["put", edit, { commentText: "forged", [key]: value }],
      ["put", `${base(n)}/aggregate`, { answers: {}, comments: [{ values: { commentText: "forged", [key]: value } }] }],
    ] as const) expect((await call(method, path, body)).status, `${n} ${key} ${path}`).toBe(400);
    expect(await fingerprints(0)).toEqual(before);
  }
  // A different authenticated master user edits; a role name is never substituted.
  const editor = randomUUID();
  const editorId = (await pool.query(`INSERT INTO master_users(user_uuid,fullname,designation,user_type,role)
    VALUES($1,'Verified editor',NULL,'Office',$2) RETURNING id`, [editor, roleName])).rows[0].id;
  const oldHeaders = headers;
  try {
    await pool.query("UPDATE master_users SET fullname='Renamed author',designation='Changed designation' WHERE user_uuid=$1", [user]);
    headers = { Authorization: `Bearer ${jwt.sign({ id: editorId, userType: "Office", domain }, secret)}` };
    const changed = await call("put", edit, { commentText: "Edited via child route" });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body).toMatchObject({ authorUuid: user, authorName: saved.authorName,
      authorDesignation: saved.authorDesignation, authoredAt: saved.authoredAt,
      editorUuid: editor, editorName: "Verified editor", editorDesignation: "designation not recorded" });
    const submitted = await call("put", `${base(n)}/aggregate`, { answers: {}, comments: [
      { id: saved.commentUuid, values: { fieldKey: "general", commentText: "Edited via aggregate" } }], submitSection: true });
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
    const frozen = await call("get", `${base(n)}/history/${submitted.body.history.entries[0].submissionUuid}`);
    expect(frozen.body.snapshot.comments[0]).toMatchObject({ authorUuid: user, authorName: "Frozen test author",
      authorDesignation: "Crew Executive", editorUuid: editor, editorName: "Verified editor",
      editorDesignation: "designation not recorded", commentText: "Edited via aggregate" });
    await pool.query("UPDATE master_users SET fullname='Renamed editor',designation='Now changed' WHERE user_uuid=$1", [editor]);
    expect((await call("get", `${base(n)}/history/${submitted.body.history.entries[0].submissionUuid}`)).body).toEqual(frozen.body);
    const created = await call("post", direct, { fieldKey: "general", commentText: "Direct route create" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ authorUuid: editor, authorName: "Renamed editor", authorDesignation: "Now changed" });
  } finally {
    headers = oldHeaders;
    await pool.query("UPDATE master_users SET fullname='Frozen test author',designation='Crew Executive' WHERE user_uuid=$1", [user]);
    await pool.query("DELETE FROM master_users WHERE user_uuid=$1", [editor]);
  }
});

it.each([1, 2, 3, 4, 5, 6, 8])("B%i preserves legacy authors through ordinary saves and records only the editor on change", async n => {
  const parent = (await call("get", `${base(n)}/aggregate`)).body.parent[`b${n}Uuid`];
  const legacy = randomUUID(), text = "SAIL, other — exact legacy string";
  await pool.query(`INSERT INTO screening_b${n}_comments(comment_uuid,b${n}_uuid,field_key,user_uuid,comment_text)
    VALUES($1,$2,'general',$3,'Legacy text')`, [legacy, parent, text]);
  const old = (await pool.query(`SELECT row_to_json(t) AS r FROM screening_b${n}_comments t WHERE comment_uuid=$1`, [legacy])).rows[0].r;
  const existing = (await call("get", `${base(n)}/aggregate`)).body.comments;
  const saved = await call("put", `${base(n)}/aggregate`, { answers: {}, comments: existing.map((r: any) => ({
    id: r.commentUuid, values: { fieldKey: r.fieldKey, commentText: r.commentText } })) });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  const unchanged = saved.body.comments.find((r: any) => r.commentUuid === legacy);
  expect(unchanged).toMatchObject({ userUuid: text, authorUuid: null, editorUuid: null });
  const changed = await call("put", `/screening/b${n}/comments/${legacy}`, { commentText: "Changed legacy comment" });
  expect(changed.status).toBe(200);
  expect(changed.body).toMatchObject({ userUuid: text, authorUuid: null, editorUuid: user, editorName: "Frozen test author" });
  expect((await pool.query(`SELECT user_uuid,created_at FROM screening_b${n}_comments WHERE comment_uuid=$1`, [legacy])).rows[0])
    .toEqual({ user_uuid: old.user_uuid, created_at: new Date(old.created_at) });
});

it.each([1, 2, 3, 4, 5, 6, 7, 8])("B%i Submit snapshots fully saved own content, never other sections or Part C", async n => {
  const before = await fingerprints(n);
  const response = await call("put", `${base(n)}/aggregate`, { answers: n === 8 ? { selectedApproverUuids: [user] } : {},
    rows: rowValues[n] ? [{ clientKey: `row-${n}`, values: rowValues[n] }] : [],
    comments: n === 7 ? [] : [{ clientKey: `comment-${n}`, values: { fieldKey: `b${n}`, commentText: `Frozen B${n} comment` } }],
    attachments: [], submitSection: true });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  expect(await fingerprints(n)).toEqual(before);
  expect(response.body.parent.submittedByUuid).toBe(user);
  expect(response.body.parent.submittedByName).toBe("Frozen test author");
  const readback = await call("get", `${base(n)}/aggregate`);
  expect(readback.status).toBe(200);
  expect(readback.body.parent).toEqual(response.body.parent);
  expect(readback.body.rows).toEqual(response.body.rows);
  const entry = (await history(n)).entries[0];
  const frozen = await call("get", `${base(n)}/history/${entry.submissionUuid}`);
  expect(frozen.body.snapshot.schemaVersion).toBe(1);
  expect(frozen.body.snapshot.questionnaire).toEqual(screeningQuestionnaires[n]);
  if ([6, 7, 8].includes(n))
    expect(frozen.body.snapshot.labels[user]).toEqual({ name: "Frozen test author", designation: "Crew Executive" });
  expect(frozen.body.snapshot.section).toBe(n);
  expect(frozen.body.snapshot.rows).toHaveLength(rowValues[n] ? 1 : 0);
  expect(frozen.body.snapshot.comments).toHaveLength(n === 7 ? 0 : 1);
  if (n === 8) expect(frozen.body.snapshot.answers.selectedApproverUuids).toEqual([user]);
});
it("retains frozen question wording after the live question definition changes", async () => {
  const entry = (await history(1)).entries[0];
  const first = (await call("get", `${base(1)}/history/${entry.submissionUuid}`)).body.snapshot;
  const question = screeningQuestionnaires[1].questions[1], original = question.label;
  try {
    question.label = "A future question wording";
    const reread = (await call("get", `${base(1)}/history/${entry.submissionUuid}`)).body.snapshot;
    expect(reread).toEqual(first);
    expect(reread.questionnaire.questions[1].label).toBe("Experience meets Company Criteria for the Rank applied for?");
  } finally { question.label = original; }
});
for (const section of [6, 7]) it(`B${section} rejects names as actor IDs before aggregate or legacy writes`, async () => {
  const before = await fingerprints(0);
  const field = section === 6 ? "interviewerUuid" : "identifiedByUuid";
  const aggregate = (await call("get", `${base(section)}/aggregate`)).body;
  const parent = aggregate.parent[`b${section}Uuid`], child = aggregate.rows[0];
  const id = child[section === 6 ? "intUuid" : "trainItemUuid"];
  const childType = section === 6 ? "interview-items" : "training-items";
  for (const value of ["Frozen test author", "Frozen test author, Crew Executive", "3", " "]) {
    const rejected = await call("put", `${base(section)}/aggregate`, { answers: {}, attachments: section === 6 ? [upload] : [],
      rows: [{ id, values: { ...rowValues[section], [field]: value } }], submitSection: true });
    expect(rejected.status).toBe(400); expect(rejected.body.message).toContain("Names cannot be saved as user identifiers");
    expect((await call("post", `/screening/b${section}/${parent}/${childType}`, { [field]: value, training: "Do not create" })).status).toBe(400);
    expect((await call("put", `/screening/b${section}/${childType}/${id}`, { [field]: value })).status).toBe(400);
  }
  expect(await fingerprints(0)).toEqual(before);
});
it("Save Draft appends nothing; no-ops stay clear; edit-and-revert stays changed; explicit resubmission appends", async () => {
  const first = await history(1), parent = (await call("get", base(1))).body;
  expect(first.state.changedSinceSubmitted).toBe(false);
  expect((await call("put", `${base(1)}/aggregate`, { answers: {} })).status).toBe(200);
  expect((await history(1)).state.changedSinceSubmitted).toBe(false);
  await call("put", `${base(1)}/aggregate`, { answers: { shortlisted: "changed" } });
  expect((await history(1)).entries).toHaveLength(first.entries.length);
  await call("put", base(1), { shortlisted: parent.shortlisted });
  expect((await history(1)).state.changedSinceSubmitted).toBe(true);
  await call("put", `${base(1)}/aggregate`, { answers: {}, submitSection: true });
  const second = await history(1);
  expect(second.state.changedSinceSubmitted).toBe(false);
  expect(second.entries).toHaveLength(first.entries.length + 1);
  expect(second.entries[0].submissionUuid).not.toBe(first.entries[0].submissionUuid);
});
it("parent-only Submit callers append frozen history, not a stamp-only bypass", async () => {
  const before = await history(2);
  const r = await call("put", base(2), { referencesCompleted: "yes", submitSection: true });
  expect(r.status).toBe(200);
  expect((await history(2)).entries).toHaveLength(before.entries.length + 1);
});
it("retains the original frozen author, labels, content and file after live edits and file removal", async () => {
  const saved = await call("put", `${base(1)}/aggregate`, { answers: { shortlisted: "yes" }, attachments: [upload], submitSection: true });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  const entry = saved.body.history.entries[0], attachment = saved.body.attachments[0];
  const path = `${base(1)}/history/${entry.submissionUuid}`;
  const original = (await call("get", path)).body;
  const download = await call("get", `${path}/attachments/${attachment.attUuid}`);
  expect(download.status).toBe(200); expect(download.body).toEqual(pdf);
  await pool.query("UPDATE master_users SET fullname='Renamed live author',designation='Changed live designation' WHERE user_uuid=$1", [user]);
  await call("put", base(1), { shortlisted: "no" });
  expect((await call("delete", `/screening/b1/attachments/${attachment.id}`)).status).toBe(200);
  expect((await call("get", path)).body).toEqual(original);
  const retained = await call("get", `${path}/attachments/${attachment.attUuid}`);
  expect(retained.status).toBe(200); expect(retained.body).toEqual(pdf);
  await pool.query("UPDATE master_users SET fullname='Frozen test author',designation='Crew Executive' WHERE user_uuid=$1", [user]);
});
it("refuses foreign child identifiers before staging files and preserves every section on failure", async () => {
  const b2 = (await call("get", base(2))).body;
  const before = await fingerprints(0);
  const r = await call("put", `${base(1)}/aggregate`, { answers: { shortlisted: "attempt" },
    comments: [{ id: b2.b2Uuid, values: { commentText: "not owned" } }], attachments: [upload], submitSection: true });
  expect(r.status).toBe(403); expect(await fingerprints(0)).toEqual(before);
});
it("rolls back content, stamp, history and staged bytes when history insertion fails", async () => {
  await pool.query(`CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Synthetic history failure'; END $$`);
  await pool.query(`CREATE TRIGGER "${trigger}" BEFORE INSERT ON recruitment_screening_submissions FOR EACH ROW
    WHEN(NEW.candidate_uuid='${candidate}' AND NEW.snapshot->'answers'->>'shortlisted'='rollback marker') EXECUTE FUNCTION "${trigger}"()`);
  const before = await fingerprints(0), oldHistory = await history(1);
  const files = async () => (await fs.readdir(folder, { recursive: true }).catch(() => [] as string[])).sort();
  const beforeFiles = await files();
  const r = await call("put", `${base(1)}/aggregate`, { answers: { shortlisted: "rollback marker" }, attachments: [upload], submitSection: true });
  expect(r.status).toBe(500); expect(r.body.message).not.toContain("Synthetic");
  expect(await fingerprints(0)).toEqual(before); expect(await history(1)).toEqual(oldHistory);
  expect(await files()).toEqual(beforeFiles);
  await pool.query(`DROP TRIGGER "${trigger}" ON recruitment_screening_submissions`);
  await pool.query(`DROP FUNCTION "${trigger}"()`);
});
it("a failed file write rolls the section back without appending a submission", async () => {
  const { fileStorageService } = await import("../../server/v2/shared/fileStorageService");
  const write = vi.spyOn(fileStorageService, "writeAttachment").mockRejectedValueOnce(Error("Synthetic file failure"));
  try {
    const before = await fingerprints(0), h = await history(1);
    const r = await call("put", `${base(1)}/aggregate`, { answers: { shortlisted: "failed file" }, attachments: [upload], submitSection: true });
    expect(r.status).toBe(500); expect(await fingerprints(0)).toEqual(before); expect(await history(1)).toEqual(h);
  } finally { write.mockRestore(); }
});
it("removes a partially written file when the filesystem fails before returning its path", async () => {
  const originalWrite = fs.writeFile.bind(fs);
  let allocated: string | undefined;
  const write = vi.spyOn(fs, "writeFile").mockImplementationOnce(async (path, bytes) => {
    allocated = String(path);
    await originalWrite(path, Buffer.from(bytes as Buffer).subarray(0, 8));
    throw Error("Synthetic disk failure after partial bytes");
  });
  try {
    const before = await fingerprints(0), h = await history(1);
    const r = await call("put", `${base(1)}/aggregate`, { answers: { shortlisted: "partial file" }, attachments: [upload], submitSection: true });
    expect(r.status).toBe(500); expect(write).toHaveBeenCalledOnce();
    expect(await fingerprints(0)).toEqual(before); expect(await history(1)).toEqual(h);
    expect(allocated).toBeTruthy();
    await expect(fs.stat(allocated!)).rejects.toMatchObject({ code: "ENOENT" });
  } finally { write.mockRestore(); if (allocated) await fs.rm(allocated, { force: true }); }
});
it("a later child-row failure rolls back earlier rows, the parent, revision and submission stamp", async () => {
  const table = screeningChildren.find(c => c.section === 2 && c.table.includes("reference_items"))!.table;
  const rowTrigger = `${trigger}_row`;
  await pool.query(`CREATE FUNCTION "${rowTrigger}"() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.name_designation='TEST ONLY forced row failure' THEN RAISE EXCEPTION 'synthetic row failure'; END IF; RETURN NEW; END $$`);
  await pool.query(`CREATE TRIGGER "${rowTrigger}" BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION "${rowTrigger}"()`);
  try {
    const before = await fingerprints(0), h = await history(2);
    const response = await call("put", `${base(2)}/aggregate`, { answers: { employerFeedback: "must roll back" }, submitSection: true,
      rows: [{ clientKey: "first", values: { nameDesignation: "First staged row" } },
        { clientKey: "second", values: { nameDesignation: "TEST ONLY forced row failure" } }] });
    expect(response.status).toBe(500);
    expect(await fingerprints(0)).toEqual(before);
    expect(await history(2)).toEqual(h);
  } finally {
    await pool.query(`DROP TRIGGER "${rowTrigger}" ON "${table}"`);
    await pool.query(`DROP FUNCTION "${rowTrigger}"()`);
  }
});
it("concurrent child writes produce a complete snapshot or a persisted changed flag, never a torn submission", async () => {
  const parent = (await call("get", base(3))).body;
  const [submit, child] = await Promise.all([
    call("put", `${base(3)}/aggregate`, { answers: {}, submitSection: true }),
    call("post", `/screening/b3/${parent.b3Uuid}/comments`, { commentText: "Concurrent comment", fieldKey: "b3" }),
  ]);
  expect(submit.status).toBe(200); expect(child.status).toBe(201);
  const h = await history(3), frozen = (await call("get", `${base(3)}/history/${h.entries[0].submissionUuid}`)).body.snapshot;
  const included = frozen.comments.some((c: any) => c.commentText === "Concurrent comment");
  expect(h.state.changedSinceSubmitted).toBe(!included);
});
it("requires current-tab View and candidate/category scope for every history and retained-file read", async () => {
  expect((await request(app).get(`/api/v2/recruitment${base(1)}/history`)).status).toBe(401);
  const h = await history(1), entry = h.entries.find((e: any) => e.hasSnapshot);
  for (const suffix of ["/aggregate", "/history", `/history/${entry.submissionUuid}`, `/history/${entry.submissionUuid}/attachments/unknown`])
    expect((await call("get", `${base(1)}${suffix}`).set("x-other-fixture-tenant", "yes")).status).toBe(404);
  expect((await call("get", `/candidates/${other}/screening/b1/history/${entry.submissionUuid}`)).status).toBe(404);
  await pool.query("UPDATE adm_roleaccess_ac SET canview=false WHERE role_id=$1", [role]);
  for (const suffix of ["", `/${entry.submissionUuid}`, `/${entry.submissionUuid}/attachments/unknown`])
    expect((await call("get", `${base(1)}/history${suffix}`)).status).toBe(403);
  await pool.query("UPDATE adm_roleaccess_ac SET canview=true WHERE role_id=$1", [role]);
  await pool.query("UPDATE adm_rolemaster_ac SET roletype='Ship' WHERE ruid=$1", [role]);
  expect((await call("get", `${base(1)}/history`)).status).toBe(403);
  await pool.query("UPDATE adm_rolemaster_ac SET roletype='Office' WHERE ruid=$1", [role]);
  await pool.query("UPDATE recruitment_candidates_v2 SET is_deleted=true WHERE rec_can_uuid=$1", [candidate]);
  expect((await call("get", `${base(1)}/history`)).status).toBe(404);
  await pool.query("UPDATE recruitment_candidates_v2 SET is_deleted=false WHERE rec_can_uuid=$1", [candidate]);
});
