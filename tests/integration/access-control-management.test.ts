import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { readFile } from "node:fs/promises";
import express, { type Request } from "express";
import {briefingReadScope} from "../../server/v2/crew-pool/briefingReadScope";
import { requireTrustedAccessControlAdmin } from "../../server/middleware/requireTrustedAccessControlAdmin";
import { hasCompanyFormPermission, emptyCompanyFormGrants } from "../../shared/v2/admin/companyFormPermissions";
import { AUDIT_ACTION_LABELS, liveAuditActionLabel, presentAccessAudit } from "../../shared/v2/admin/accessAuditPresentation";
const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock("@server/v2/db", () => ({ getDb: () => holder.db }));
import { accessControlAuthority, appendAudit, lockAccessControl, managedWrite, managementSnapshot,
  saveActionDecisions } from "@server/v2/admin/services/accessControlManagement";
import { roleSyncTransition, parentSyncActor } from "@server/v2/admin/services/accessControlParentSync";
import { writeCatalogue, writeMenuGrants, writeCombinedRoleGrants } from "@server/v2/admin/services/accessControlWrites";
import { accessControlController } from "@server/v2/admin/controllers/accessControlController";
import { trainingComplianceSettingsController } from "@server/v2/admin/controllers/trainingComplianceSettingsController";
import { actionPermissionsController } from "@server/v2/admin/controllers/actionPermissionsController";
import { MastersRepository } from "@server/v2/masters/repositories/mastersRepository";
import { readAccessAuditPage } from "@server/v2/admin/services/accessAuditRead";
import { accessAuditExportRow } from "../../shared/v2/admin/accessAuditExport";

const schema = `test_ac_${randomUUID().replaceAll("-", "")}`;
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, options: `-c search_path=${schema}`, max: 6 });
const adminPool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const source = { masterUserId: 1, userType: "Office", source: "trusted_parent_sync:fixture.invalid" };
const req = (id = 1, body: unknown = {}): Request => ({ user: { id, userType: "Office" }, body, params: {} }) as Request;
const management = (id: number, role: string, allowed: boolean) => saveActionDecisions(req(id), role, "access_control", { manage: allowed });
const authority = (id = 1) => accessControlAuthority(req(id));
const snapshotRows = (exclude: string[] = [], overrides: Record<string, any> = {}) =>
  [["admin", "Admin"], ["support", "Sail Admin"], ["super", "Super Admin"], ["ordinary", "Crewing Coordinator"], ["target", "Documentation Reviewer"]]
    .filter(([id]) => !exclude.includes(id))
    .map(([ruid, role]) => ({ ruid, role, roletype: "Office", isActive: true, ...overrides[ruid] }));
const sync = (rows: any[]) => new MastersRepository().syncMasterData("roles", rows, source);
async function audit() { return (await pool.query("SELECT * FROM adm_access_control_audit ORDER BY id")).rows; }
async function response(fn: any, request: Request) {
  const res: any = { statusCode: 200, data: null, status(n: number) { this.statusCode = n; return this; }, json(data: any) { this.data = data; return this; } };
  await fn(request, res); return res;
}
beforeAll(async () => { await adminPool.query(`CREATE SCHEMA ${schema}`); holder.db = drizzle(pool); });
afterAll(async () => { await pool.end(); await adminPool.query(`DROP SCHEMA ${schema} CASCADE`); await adminPool.end(); });
beforeEach(async () => {
  // All data is isolated in a newly created test-only schema; never alter the tenant's mirror.
  await adminPool.query(`DROP SCHEMA ${schema} CASCADE; CREATE SCHEMA ${schema}`);
  await pool.query(`CREATE TABLE master_users(id serial PRIMARY KEY,user_uuid text,user_type text,role text,
      firstname text,lastname text,email text,fullname text,designation text,department text,display_name text,
      vessel_ids varchar(255),synched_at timestamptz DEFAULT now());
    CREATE TABLE adm_rolemaster_ac(id serial PRIMARY KEY,ruid text UNIQUE NOT NULL,assigned_role text NOT NULL,
      roletype text NOT NULL,is_active boolean DEFAULT true,is_deleted boolean DEFAULT false,
      orderby integer,sort_order integer DEFAULT 0,is_sync boolean DEFAULT false,
      created_at timestamp DEFAULT now(),updated_at timestamp DEFAULT now(),created_by_uuid text,updated_by_uuid text);
    CREATE TABLE adm_menumaster_ac(id serial PRIMARY KEY,muid text UNIQUE NOT NULL,name text UNIQUE NOT NULL,
      display_name text,route text UNIQUE NOT NULL,parent_menu text,is_active boolean DEFAULT true,sort_order integer DEFAULT 0,
      is_deleted boolean DEFAULT false,is_sync boolean DEFAULT false,created_at timestamp DEFAULT now(),
      updated_at timestamp DEFAULT now(),created_by_uuid text,updated_by_uuid text);
    CREATE TABLE adm_roleaccess_ac(id serial PRIMARY KEY,rauid text UNIQUE NOT NULL,role_id text NOT NULL,
      menu_id text NOT NULL,canview boolean NOT NULL DEFAULT false,cancreate boolean NOT NULL DEFAULT false,
      canedit boolean NOT NULL DEFAULT false,candelete boolean NOT NULL DEFAULT false,sort_order integer DEFAULT 0,
      is_deleted boolean DEFAULT false,is_sync boolean DEFAULT false,created_at timestamp DEFAULT now(),
      updated_at timestamp DEFAULT now(),created_by_uuid text,updated_by_uuid text);`);
  await pool.query(await readFile("migrations/0233_resource_action_permissions.sql", "utf8"));
  await pool.query(await readFile("migrations/0235_preserve_company_grants_on_role_sync.sql", "utf8"));
  await pool.query(await readFile("migrations/0236_access_control_management.sql", "utf8"));
  await pool.query("INSERT INTO adm_permission_actions(resource,action,label,sort_order) VALUES ('company_forms','override_checklist','Override checklist',7)");
  await pool.query("INSERT INTO adm_permission_actions(resource,action,label,sort_order) VALUES ('training_compliance','override','Override deployment block',1)");
  await pool.query(await readFile("migrations/0267_access_audit_actor_name.sql", "utf8"));
  await pool.query(await readFile("migrations/0268_access_audit_affected_role_name.sql", "utf8"));
  await pool.query(await readFile("migrations/0269_access_audit_permission_label.sql", "utf8"));
  await pool.query(await readFile("migrations/0275_access_audit_search.sql", "utf8"));
  await pool.query(await readFile("migrations/0276_access_audit_menu_search_parts.sql", "utf8"));
  await pool.query(await readFile("migrations/0277_access_audit_menu_label.sql", "utf8"));
  await pool.query(await readFile("migrations/0281_recruitment_section_permissions.sql","utf8"));
  for (const migration of ["0289_crew_medical_overrides.sql","0290_crew_medical_override_check.sql","0291_crew_medical_doctor_visits.sql","0292_crew_briefing_overrides.sql"])
    await pool.query(await readFile(`migrations/${migration}`,"utf8"));
  const rows = snapshotRows();
  for (let i = 0; i < rows.length; i++) {
    await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype,parent_owned) VALUES ($1,$2,$3,true)", [rows[i].ruid, rows[i].role, rows[i].roletype]);
    await pool.query("INSERT INTO master_users(id,user_uuid,role,user_type) VALUES ($1,$2,$3,'Office')", [i + 1, `user-${i + 1}`, rows[i].role]);
  }
  await pool.query("INSERT INTO adm_menumaster_ac(muid,name,route) VALUES ('crew','Crew Database','/crew'),('admin-menu','Admin','/admin')");
});
describe("Access Control real database authority, audit and parent synchronization", () => {
  async function combinedHttp(body: unknown,probe?:(origin:string,phase:"before"|"after")=>Promise<void>) {
    const app = express();
    app.use(express.json());
    app.use((request: any,_response,next) => { request.user={id:request.method==="GET"?5:1,userType:"Office"}; next(); });
    app.use(briefingReadScope);
    app.get("/api/v2/crew-pool/crew/fixture/briefings",(_req,res)=>res.json({protected:"fixture G record"}));
    app.put("/api/v2/admin/access-control/roles/:ruid/combined-permissions",
      requireTrustedAccessControlAdmin(),accessControlController.saveCombinedPermissions);
    const server = app.listen(0,"127.0.0.1");
    await new Promise<void>(resolve => server.once("listening",resolve));
    try {
      const address = server.address() as import("node:net").AddressInfo;
      const origin=`http://127.0.0.1:${address.port}`;
      await probe?.(origin,"before");
      const result=await new Promise<{status:number;body:any}>((resolve,reject) => {
        const request=httpRequest(`http://127.0.0.1:${address.port}/api/v2/admin/access-control/roles/target/combined-permissions`,{
          method:"PUT",headers:{"Content-Type":"application/json"},
        },response => {
          const chunks:Buffer[]=[];
          response.on("data",chunk => chunks.push(Buffer.from(chunk)));
          response.on("end",() => {
            try { resolve({status:response.statusCode!,body:JSON.parse(Buffer.concat(chunks).toString())}); }
            catch(error) { reject(error); }
          });
          response.on("error",reject);
        });
        request.on("error",reject);
        request.end(JSON.stringify(body));
      });
      await probe?.(origin,"after");
      return result;
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
  }
  const localRoleBody = () => ({
    permissions:[{menuId:"crew",canview:true,cancreate:false,canedit:false,candelete:false}],
    companyFormGrants:emptyCompanyFormGrants(),trainingComplianceAllowed:false,kpiTargetsAllowed:false,
    recruitmentSectionDenials:[],
    medicalSectionDenials:[{resource:"crew_database.medical.doctor_visits",action:"view"}],
  });
  it("persists a local role's real menu and F2 changes through the screen's combined HTTP Save",async () => {
    await pool.query("UPDATE adm_rolemaster_ac SET parent_owned=false WHERE ruid='target'");
    const result = await combinedHttp(localRoleBody());
    expect(result.status).toBe(200);
    expect((await pool.query("SELECT canview FROM adm_roleaccess_ac WHERE role_id='target' AND menu_id='crew'")).rows)
      .toEqual([{canview:true}]);
    expect((await pool.query("SELECT resource_key,action FROM adm_crew_medical_overrides WHERE role_id='target'")).rows)
      .toEqual([{resource_key:"crew_database.medical.doctor_visits",action:"view"}]);
    expect((await pool.query("SELECT * FROM adm_resource_action_grants WHERE role_id='target'")).rows).toHaveLength(0);
    expect((await audit()).some(entry => entry.resource==="menu:crew")).toBe(true);
    expect((await audit()).some(entry => entry.resource==="crew_database.medical.doctor_visits")).toBe(true);
  });
  it("keeps the HTTP Save atomic when a local role actually requests a forbidden parent-only grant",async () => {
    await pool.query("UPDATE adm_rolemaster_ac SET parent_owned=false WHERE ruid='target'");
    const body={...localRoleBody(),briefingSectionDenials:[{resource:"crew_database.briefing",action:"view"}]};
    body.companyFormGrants.witness=true;
    const result=await combinedHttp(body);
    expect(result.status).toBe(400);
    expect(result.body.message).toBe("Active eligible parent role not found.");
    expect((await pool.query("SELECT * FROM adm_roleaccess_ac")).rows).toHaveLength(0);
    expect((await pool.query("SELECT * FROM adm_crew_medical_overrides")).rows).toHaveLength(0);
    expect((await pool.query("SELECT * FROM adm_crew_section_overrides")).rows).toHaveLength(0);
    expect((await pool.query("SELECT * FROM adm_resource_action_grants")).rows).toHaveLength(0);
    expect(await audit()).toHaveLength(0);
  });
  it("saves and enforces a real G denial for a local role through the screen's atomic HTTP path",async()=>{
    await pool.query(`UPDATE adm_rolemaster_ac SET parent_owned=false WHERE ruid='target';
      INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
      VALUES('g-before','target','crew',true,false,false,false)`);
    const body={...localRoleBody(),medicalSectionDenials:[],
      briefingSectionDenials:[{resource:"crew_database.briefing",action:"view"}]};
    const result=await combinedHttp(body,async(origin,phase)=>{
      const response=await new Promise<{status:number;body:any}>((resolve,reject)=>{
        const request=httpRequest(`${origin}/api/v2/crew-pool/crew/fixture/briefings`,res=>{
          const chunks:Buffer[]=[];res.on("data",c=>chunks.push(Buffer.from(c)));
          res.on("end",()=>resolve({status:res.statusCode!,body:JSON.parse(Buffer.concat(chunks).toString())}));
          res.on("error",reject);
        });request.on("error",reject);request.end();
      });
      expect(response.status).toBe(phase==="before"?200:403);
      expect(response.body).toEqual(phase==="before"?{protected:"fixture G record"}:
        {error:"Restricted",message:"Restricted",briefingAccess:"Restricted"});
    });
    expect(result.status).toBe(200);
    expect((await pool.query("SELECT resource_key,action,decision,updated_by_uuid FROM adm_crew_section_overrides WHERE role_id='target'")).rows)
      .toEqual([{resource_key:"crew_database.briefing",action:"view",decision:"deny",updated_by_uuid:"1"}]);
    expect((await audit()).some(row=>row.resource==="crew_database.briefing"&&row.affected_role_name==="Documentation Reviewer"&&
      row.permission_display_label.includes("G — Briefing & debriefing"))).toBe(true);
    const frozen=(await audit()).find(row=>row.resource==="crew_database.briefing");
    expect(presentAccessAudit(frozen).sentence).toContain("denied");
    await pool.query("UPDATE adm_rolemaster_ac SET assigned_role='TEST ONLY renamed target' WHERE ruid='target'");
    expect((await audit()).find(row=>row.resource==="crew_database.briefing")).toEqual(frozen);
  });
  const combinedBody = () => ({
    permissions: [{ menuId: "crew", canview: true, cancreate: false, canedit: false, candelete: false }],
    companyFormGrants: { ...emptyCompanyFormGrants(), view: true, witness: true },
    trainingComplianceAllowed: true,
  });
  it("atomically saves grid and Company Forms with frozen audit names and no-change suppression", async () => {
    await pool.query("UPDATE master_users SET firstname='Original',lastname='Manager' WHERE id=1");
    const request = req(1, combinedBody());
    request.params = { ruid: "target" };
    expect((await response(accessControlController.saveCombinedPermissions, request)).statusCode).toBe(200);
    expect((await pool.query("SELECT canview FROM adm_roleaccess_ac WHERE role_id='target' AND menu_id='crew'")).rows[0].canview).toBe(true);
    expect((await pool.query("SELECT allowed FROM adm_resource_action_grants WHERE role_id='target' AND resource='company_forms' AND action='witness'")).rows[0].allowed).toBe(true);
    const entries = await audit();
    expect(entries).toHaveLength(12); // four grid, seven form, one deployment-block decision
    expect(entries.find(e => e.resource === "training_compliance" && e.action === "override"))
      .toMatchObject({ before_value: null, after_value: true });
    for (const entry of entries) expect(entry).toMatchObject({
      actor_display_name: "Original Manager", affected_role_name: "Documentation Reviewer",
      role_id: "target", event: "grant_change",
    });
    expect(entries.find(e => e.resource === "company_forms" && e.action === "void_completed"))
      .toMatchObject({ before_value: null, after_value: false });
    const before = await pool.query("SELECT * FROM adm_resource_action_grants ORDER BY role_id,resource,action");
    await writeCombinedRoleGrants(req(1, combinedBody()), "target");
    expect(await audit()).toEqual(entries);
    expect((await pool.query("SELECT * FROM adm_resource_action_grants ORDER BY role_id,resource,action")).rows).toEqual(before.rows);
    await pool.query("UPDATE master_users SET firstname='Changed' WHERE id=1; UPDATE adm_rolemaster_ac SET assigned_role='Changed role' WHERE ruid='target'");
    expect(await audit()).toEqual(entries);
  });
  it("saves deny-only Recruitment narrowing and freezes restoration labels without no-op audits",async()=>{
    const denial={resource:"recruitment.part_b.b3",action:"view"};
    const body={...combinedBody(),recruitmentSectionDenials:[denial]};
    await writeCombinedRoleGrants(req(1,body),"target");
    const before=(await pool.query("SELECT * FROM adm_access_control_audit WHERE resource=$1",[denial.resource])).rows;
    expect(before).toHaveLength(1);expect(before[0].after_value).toBe("deny");
    expect(before[0].permission_display_label).toContain("B3");
    expect(before[0].actor.masterUserId).toBe(1);
    await writeCombinedRoleGrants(req(1,body),"target");
    expect((await pool.query("SELECT * FROM adm_access_control_audit WHERE resource=$1",[denial.resource])).rows).toEqual(before);
    await writeCombinedRoleGrants(req(1,{...combinedBody(),recruitmentSectionDenials:[]}),"target");
    const rows=(await pool.query("SELECT * FROM adm_access_control_audit WHERE resource=$1 ORDER BY id",[denial.resource])).rows;
    expect(rows).toHaveLength(2);expect(rows[1].permission_display_label).toContain("uses inherited permissions");
    expect((await pool.query("SELECT * FROM adm_recruitment_section_overrides")).rows).toEqual([]);
    await writeCombinedRoleGrants(req(1,{...combinedBody(),recruitmentSectionDenials:[]}),"target");
    expect((await pool.query("SELECT count(*)::int n FROM adm_access_control_audit WHERE resource=$1",[denial.resource])).rows[0].n).toBe(2);
  });
  it("rolls back section decisions and their audit if another permission group fails; refuses unsafe rollback",async()=>{
    const body={...combinedBody(),recruitmentSectionDenials:[{resource:"recruitment.part_b.b1",action:"delete"}],
      permissions:[{menuId:"missing-menu",canview:true,cancreate:false,canedit:false,candelete:false}]};
    await expect(writeCombinedRoleGrants(req(1,body),"target")).rejects.toThrow("Menu not found");
    expect((await pool.query("SELECT * FROM adm_recruitment_section_overrides")).rows).toEqual([]);
    expect((await pool.query("SELECT * FROM adm_access_control_audit WHERE resource LIKE 'recruitment.part_b.%'")).rows).toEqual([]);
    await writeCombinedRoleGrants(req(1,{...combinedBody(),recruitmentSectionDenials:body.recruitmentSectionDenials}),"target");
    await expect(pool.query(await readFile("migrations/rollback/0281_recruitment_section_permissions.sql","utf8"))).rejects.toThrow("Rollback refused");
    expect((await pool.query("SELECT * FROM adm_recruitment_section_overrides")).rows).toHaveLength(1);
    await expect(pool.query("UPDATE adm_recruitment_section_overrides SET decision='allow'")).rejects.toMatchObject({code:"23514"});
  });
  it("rolls back grid writes and their audit if Company Forms eligibility rejects the second writer", async () => {
    await pool.query("UPDATE adm_rolemaster_ac SET parent_owned=false WHERE ruid='target'");
    await expect(writeCombinedRoleGrants(req(1, combinedBody()), "target")).rejects.toThrow("Active eligible parent role not found");
    expect((await pool.query("SELECT * FROM adm_roleaccess_ac")).rows).toHaveLength(0);
    expect((await pool.query("SELECT * FROM adm_resource_action_grants")).rows).toHaveLength(0);
    expect(await audit()).toHaveLength(0);
  });
  it("rolls back both groups and every audit row on a real database failure after grid writes", async () => {
    await writeCombinedRoleGrants(req(1, combinedBody()), "target");
    const beforeMenus = (await pool.query("SELECT * FROM adm_roleaccess_ac ORDER BY id")).rows;
    const beforeForms = (await pool.query("SELECT * FROM adm_resource_action_grants ORDER BY role_id,resource,action")).rows;
    const beforeAudit = await audit();
    await pool.query(`CREATE FUNCTION refuse_form_write() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Deliberate isolated-test Company Forms write failure'; END $$;
      CREATE TRIGGER refuse_form_write BEFORE UPDATE ON adm_resource_action_grants
      FOR EACH ROW EXECUTE FUNCTION refuse_form_write()`);
    const body = combinedBody();
    body.permissions[0].canview = false;
    body.companyFormGrants.view = false;
    const request = req(1, body); request.params = { ruid: "target" };
    const result = await response(accessControlController.saveCombinedPermissions, request);
    expect(result.statusCode).toBe(500);
    expect(result.data.message).toBe("Access Control operation failed.");
    expect((await pool.query("SELECT * FROM adm_roleaccess_ac ORDER BY id")).rows).toEqual(beforeMenus);
    expect((await pool.query("SELECT * FROM adm_resource_action_grants ORDER BY role_id,resource,action")).rows).toEqual(beforeForms);
    expect(await audit()).toEqual(beforeAudit);
  });
  it("refuses an invalid menu without writing form grants or audit", async () => {
    const body = combinedBody(); body.permissions[0].menuId = "does-not-exist";
    await expect(writeCombinedRoleGrants(req(1, body), "target")).rejects.toThrow("Menu not found");
    expect((await pool.query("SELECT * FROM adm_resource_action_grants")).rows).toHaveLength(0);
    expect(await audit()).toHaveLength(0);
  });
  it("rolls back menu and Company Forms changes and audit when the third writer fails", async () => {
    await writeCombinedRoleGrants(req(1, combinedBody()), "target");
    const snapshot = async () => ({
      menus: (await pool.query("SELECT * FROM adm_roleaccess_ac ORDER BY id")).rows,
      grants: (await pool.query("SELECT * FROM adm_resource_action_grants ORDER BY role_id,resource,action")).rows,
      audit: await audit(),
    });
    const before = await snapshot();
    await pool.query(`CREATE FUNCTION refuse_training_write() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.resource='training_compliance' THEN RAISE EXCEPTION 'Deliberate third-writer failure'; END IF;
      RETURN NEW; END $$;
      CREATE TRIGGER refuse_training_write BEFORE UPDATE ON adm_resource_action_grants
      FOR EACH ROW EXECUTE FUNCTION refuse_training_write()`);
    const body = combinedBody();
    body.permissions[0].canview = false;
    body.companyFormGrants.view = false;
    body.trainingComplianceAllowed = false;
    await expect(writeCombinedRoleGrants(req(1, body), "target")).rejects.toThrow("Deliberate third-writer failure");
    expect(await snapshot()).toEqual(before);
  });
  it.each([undefined, null, "true", 1])("refuses invalid deployment override %s before any write", async value => {
    await expect(writeCombinedRoleGrants(req(1, { ...combinedBody(), trainingComplianceAllowed: value }), "target"))
      .rejects.toThrow("Invalid payload");
    expect((await pool.query("SELECT * FROM adm_roleaccess_ac")).rows).toHaveLength(0);
    expect((await pool.query("SELECT * FROM adm_resource_action_grants")).rows).toHaveLength(0);
    expect(await audit()).toHaveLength(0);
  });
  it("refuses unauthorised combined writes without changing either group", async () => {
    await management(1, "ordinary", true); // disables the name fallback for Admin
    const before = await audit();
    await expect(writeCombinedRoleGrants(req(1, combinedBody()), "target")).rejects.toThrow("permission to manage Access Control");
    expect((await pool.query("SELECT * FROM adm_roleaccess_ac")).rows).toHaveLength(0);
    expect((await pool.query("SELECT * FROM adm_resource_action_grants WHERE resource='company_forms'")).rows).toHaveLength(0);
    expect(await audit()).toEqual(before);
  });
  it.each(["actor", "actor_display_name", "permission_display_label", "category", "timestamp"])("rejects browser-owned %s in the atomic payload", async key => {
    await expect(writeCombinedRoleGrants(req(1, { ...combinedBody(), [key]: "spoof" }), "target"))
      .rejects.toThrow("server-owned");
    expect(await audit()).toHaveLength(0);
  });
  it("validates the complete form map and duplicate menus before any writes", async () => {
    await expect(writeCombinedRoleGrants(req(1, { ...combinedBody(), companyFormGrants: { view: true } }), "target")).rejects.toThrow("Invalid payload");
    const body = combinedBody(); body.permissions.push({ ...body.permissions[0] });
    await expect(writeCombinedRoleGrants(req(1, body), "target")).rejects.toThrow("Duplicate menu grants");
    expect((await pool.query("SELECT * FROM adm_roleaccess_ac")).rows).toHaveLength(0);
    expect(await audit()).toHaveLength(0);
  });
  it("returns an empty explicit list and the server-resolved role during name bootstrap", async () => {
    const result = await response(accessControlController.state, req(1));
    expect(result.statusCode).toBe(200);
    expect(result.data).toMatchObject({ mode: "name_bootstrap", explicitManagers: [], currentRoleId: "admin" });
  });
  it("lists all explicit holders, including unlinked roles, without trusting browser identity or writing audit", async () => {
    await management(1, "ordinary", true);
    await management(4, "support", true);
    await pool.query(`INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype,parent_owned)
      VALUES ('unlinked','Orphaned Manager','Office',true);
      INSERT INTO adm_resource_action_grants(role_id,resource,action,allowed)
      VALUES ('unlinked','access_control','manage',true)`);
    const before = await audit();
    const grantsBefore = (await pool.query("SELECT * FROM adm_resource_action_grants ORDER BY role_id,resource,action")).rows;
    const result = await response(accessControlController.state,
      req(4, { currentRoleId: "support", explicitManagers: [{ roleId: "fake", roleName: "Fake" }] }));
    expect(result.data).toMatchObject({ mode: "management", currentRoleId: "ordinary", eligibleManagerCount: 2 });
    expect(result.data.explicitManagers).toEqual([
      { roleId: "ordinary", roleName: "Crewing Coordinator" },
      { roleId: "unlinked", roleName: "Orphaned Manager" },
      { roleId: "support", roleName: "Sail Admin" },
    ]);
    expect(await audit()).toEqual(before);
    expect((await pool.query("SELECT * FROM adm_resource_action_grants ORDER BY role_id,resource,action")).rows).toEqual(grantsBefore);
  });
  it("keeps the actual fallback authority unchanged when only an unlinked explicit holder exists", async () => {
    await pool.query(`INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype,parent_owned)
      VALUES ('unlinked','Unlinked Manager','Office',true);
      INSERT INTO adm_resource_action_grants(role_id,resource,action,allowed)
      VALUES ('unlinked','access_control','manage',true)`);
    const result = await response(accessControlController.state, req(1));
    expect(result.data).toMatchObject({ mode: "name_bootstrap", eligibleManagerCount: 0,
      explicitManagers: [{ roleId: "unlinked", roleName: "Unlinked Manager" }] });
    expect(await authority(1)).toMatchObject({ mode: "name_bootstrap", allowed: true });
  });
  it("saves both training settings successfully without an audit entry for unchanged values, then records only the changed setting", async () => {
    await pool.query(`CREATE TABLE adm_training_compliance_settings(singleton boolean PRIMARY KEY,
      block_expiring_during_contract boolean NOT NULL, block_missing_expiry boolean NOT NULL);
      INSERT INTO adm_training_compliance_settings VALUES(true,false,false)`);
    const unchanged = await response(trainingComplianceSettingsController.save,
      req(1, { blockExpiringDuringContract: false, blockMissingExpiry: false }));
    expect(unchanged.statusCode).toBe(200);
    expect(unchanged.data).toMatchObject({ blockExpiringDuringContract: false, blockMissingExpiry: false });
    expect(await audit()).toEqual([]);
    const changed = await response(trainingComplianceSettingsController.save,
      req(1, { blockExpiringDuringContract: true, blockMissingExpiry: false }));
    expect(changed.statusCode).toBe(200);
    const records = await audit();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ event: "training_setting_changed",
      action: "block_expiring_during_contract", before_value: false, after_value: true });
    const repeated = await response(trainingComplianceSettingsController.save,
      req(1, { blockExpiringDuringContract: true, blockMissingExpiry: false }));
    expect(repeated.statusCode).toBe(200);
    expect(await audit()).toEqual(records);
    expect((await pool.query("SELECT * FROM adm_training_compliance_settings")).rows).toEqual([{
      singleton: true, block_expiring_during_contract: true, block_missing_expiry: false,
    }]);
  });
  it.each(["grant_change", "training_setting_changed", "training_override", "checklist_override",
    "role_eligibility_change", "company_document_branding", "parent_sync_management_eligibility",
    "parent_sync_category_readiness", "parent_sync_rejected"])(
    "suppresses identical JSON values centrally for %s, but records an actual change", async event => {
      const actor = { ...source, displayName: "Test editor" };
      await holder.db.transaction(async (tx: any) => {
        for (const [before, after] of [[false, false], [true, true], [null, null],
          [{ active: true, nested: { a: 1, b: 2 } }, { nested: { b: 2, a: 1 }, active: true }]]) {
          await appendAudit(tx, actor, event, "target", "access_control", "manage", before, after);
        }
      });
      expect(await audit()).toEqual([]);
      await holder.db.transaction((tx: any) => appendAudit(tx, actor, event, "target",
        "access_control", "manage", false, true));
      expect(await audit()).toHaveLength(1);
      expect((await audit())[0]).toMatchObject({ event, before_value: false, after_value: true,
        affected_role_name: "Documentation Reviewer" });
    });
  it("freezes the server permission label across a later display-name change, without altering stored events", async () => {
    const originalLabel = AUDIT_ACTION_LABELS.override;
    await saveActionDecisions(req(1, { permission_display_label: "Browser forged label" }), "target", "training_compliance", { override: true });
    const original = (await audit())[0];
    expect(original.permission_display_label).toBe("Override deployment block");
    try {
      // Change the actual live display-label registry in this test process.
      // This is the same isolated DB path as a later server label deployment.
      AUDIT_ACTION_LABELS.override = "A later training permission name";
      const result = await readAccessAuditPage({ query: { page: "1" } } as unknown as Request);
      expect(result.items[0].sentence).toContain("Override deployment block");
      expect(result.items[0].sentence).not.toContain("A later training permission name");
      expect(accessAuditExportRow(result.items[0])).toMatchObject({
        permission: "A later training permission name", frozenPermission: "Override deployment block",
      });
      expect(await audit()).toEqual([original]);
      await saveActionDecisions(req(), "target", "training_compliance", { override: false });
      expect((await audit()).at(-1).permission_display_label).toBe("A later training permission name");
    } finally { AUDIT_ACTION_LABELS.override = originalLabel; }
  });
  it("adds the permission label column idempotently without backfilling legacy events", async () => {
    await pool.query(`DROP TRIGGER adm_audit_index_capture ON adm_access_control_audit;
      DROP FUNCTION adm_audit_has_frozen_sentence(adm_access_control_audit);
      DROP FUNCTION adm_audit_frozen_sentence(adm_access_control_audit);
      DROP FUNCTION adm_audit_menu_parts(adm_access_control_audit)`);
    await pool.query("ALTER TABLE adm_access_control_audit DROP COLUMN permission_display_label");
    await pool.query(`INSERT INTO adm_access_control_audit(event,actor,resource,action,before_value,after_value)
      VALUES ('grant_change','{}','training_compliance','override','false','true')`);
    const before = (await audit())[0];
    await pool.query(await readFile("migrations/0269_access_audit_permission_label.sql", "utf8"));
    await pool.query(await readFile("migrations/0269_access_audit_permission_label.sql", "utf8"));
    const after = (await audit())[0];
    expect(after).toEqual({ ...before, permission_display_label: null });
    await pool.query(await readFile("migrations/0275_access_audit_search.sql", "utf8"));
    await pool.query(await readFile("migrations/0276_access_audit_menu_search_parts.sql", "utf8"));
    await pool.query(await readFile("migrations/0277_access_audit_menu_label.sql", "utf8"));
    expect((await readAccessAuditPage({ query: { page: "1" } } as unknown as Request)).items[0].sentence)
      .toContain(liveAuditActionLabel(after));
  });
  it("matches the previous audit sentences, search, filters, pages and export across capture eras", async () => {
    // Simulate records written before 0277, including the old details hint.
    await pool.query("ALTER TABLE adm_access_control_audit DISABLE TRIGGER adm_audit_capture_menu_label");
    await pool.query(`UPDATE master_users SET fullname='Álvaro İpek' WHERE id=1;
      UPDATE adm_menumaster_ac SET display_name='Live menu 100%_!' WHERE muid='crew';
      INSERT INTO adm_access_control_audit(event,actor,role_id,resource,action,before_value,after_value,
        details,recorded_at,actor_display_name,affected_role_name,permission_display_label) VALUES
      ('grant_change','{"masterUserId":1}','target','menu:crew','edit','false','true',
        '{"menuName":"Captured menu"}','2026-09-30T23:59:00Z',NULL,NULL,NULL),
      ('grant_change','{}','target','access_control','manage','false','true','{}',
        '2026-10-01T00:00:00Z','Frozen Actor',NULL,NULL),
      ('grant_change','{}','target','company_forms','void_completed','false','true','{}',
        '2026-10-01T01:00:00Z','Frozen Actor','Frozen Role',NULL),
      ('grant_change','{}','target','training_compliance','override','false','true','{}',
        '2026-10-01T23:59:00Z','Frozen Actor','Frozen Role','Original permission'),
      ('grant_change','{}','target','menu:crew','edit','false','true','{"menuName":"Captured menu"}',
        '2026-10-01T23:59:00Z','Frozen Actor','Frozen Role','Original permission'),
      ('parent_sync_category_readiness','{"source":"trusted_parent_sync:fixture"}',NULL,'access_control',
        'category_readiness','false','true','{}','2026-10-02T00:00:00Z',NULL,NULL,NULL),
      ('legacy_unknown','{}','target','other','unknown_action',NULL,'true','{}',
        '2026-10-02T00:01:00Z',NULL,NULL,NULL),
      ('grant_change','{}','target','menu:missing','view','false','true','{}',
        '2026-10-02T00:02:00Z',NULL,NULL,NULL);
      INSERT INTO adm_access_control_audit(event,actor,role_id,resource,action,before_value,after_value,
        recorded_at,actor_display_name,affected_role_name,permission_display_label)
      SELECT 'grant_change','{}','target','training_compliance','override','false','true',
        '2026-10-01T20:00:00Z','Page test','Frozen Role','Original permission' FROM generate_series(1,24);
    `);
    await pool.query("ALTER TABLE adm_access_control_audit ENABLE TRIGGER adm_audit_capture_menu_label");
    expect((await pool.query("SELECT count(*)::int AS n FROM adm_access_control_audit_search")).rows[0].n).toBe(26);
    const old = async () => (await holder.db.execute(sql`SELECT a.*, coalesce(nullif(u.fullname,''),nullif(u.display_name,''),
      nullif(trim(concat_ws(' ',u.firstname,u.lastname)),'')) AS actor_name, r.assigned_role AS role_name,
      coalesce(nullif(m.display_name,''),m.name) AS menu_name
      FROM adm_access_control_audit a LEFT JOIN master_users u ON u.id::text=a.actor->>'masterUserId'
      LEFT JOIN adm_rolemaster_ac r ON r.ruid=a.role_id LEFT JOIN adm_menumaster_ac m
        ON m.muid=substring(a.resource from 6) AND a.resource LIKE 'menu:%' ORDER BY a.id DESC`)).rows;
    async function compare(query: Record<string, string>) {
      const scope = (await old()).filter(row =>
        (!query.roleId || row.role_id === query.roleId) &&
        (!query.from || new Date(row.recorded_at).toISOString().slice(0, 10) >= query.from) &&
        (!query.to || new Date(row.recorded_at).toISOString().slice(0, 10) <= query.to) &&
        (query.filter === "management" ? row.resource === "access_control" && row.action === "manage" :
          query.filter === "void_completed" ? row.resource === "company_forms" && row.action === "void_completed" :
            query.filter === "parent_sync" ? row.event.startsWith("parent_sync") : true));
      const unmapped = new Set<string>();
      const all = scope.flatMap(row => {
        const result = presentAccessAudit(row);
        result.unmapped.forEach(key => unmapped.add(key));
      return result.sentence.toLocaleLowerCase("en-GB").includes((query.search ?? "").trim().toLocaleLowerCase("en-GB"))
          ? [{ ...row, sentence: result.sentence }] : [];
      });
      const page = Number(query.page), size = Number(query.pageSize ?? 20);
      const selected = query.export === "all" ? all : all.slice((page - 1) * size, page * size);
      const result = await readAccessAuditPage({ query } as unknown as Request);
      expect(result).toEqual({ items: selected, total: all.length, page, pageSize: size, unmappedKeys: [...unmapped] });
      expect(result.items.map(accessAuditExportRow)).toEqual(selected.map(accessAuditExportRow));
    }
    for (const query of [
      { page: "1" }, { page: "2" }, { page: "20" },
      { page: "1", search: "ÁLVARO İPEK GRANTED" }, { page: "1", search: "100%_!" },
      { page: "1", search: "01 oct 2026" }, { page: "1", search: "Captured menu" },
      { page: "1", search: "Original permission", roleId: "target", from: "2026-10-01", to: "2026-10-01", export: "all" },
      { page: "1", filter: "parent_sync", search: "the parent application" },
      { page: "1", filter: "management" }, { page: "1", filter: "void_completed" },
    ]) await compare(query as Record<string, string>);
    await pool.query("UPDATE adm_menumaster_ac SET display_name='Renamed menu' WHERE muid='crew'");
    await compare({ page: "1", search: "Renamed menu" });
    await pool.query("DELETE FROM adm_menumaster_ac WHERE muid='crew'");
    await compare({ page: "1", search: "Captured menu" });
  });
  it("freezes all four menu grant labels while legacy display, exact search and CSV keep their own semantics", async () => {
    await pool.query(`ALTER TABLE adm_access_control_audit DISABLE TRIGGER adm_audit_capture_menu_label;
      INSERT INTO adm_access_control_audit(event,actor,role_id,resource,action,before_value,after_value,
        details,actor_display_name,affected_role_name,permission_display_label) VALUES
        ('grant_change','{}','target','menu:crew','view','false','true','{"menuName":"Old details hint"}',
          'Historical editor','Historical role','View');
      ALTER TABLE adm_access_control_audit ENABLE TRIGGER adm_audit_capture_menu_label;
      UPDATE adm_menumaster_ac SET display_name='Original 100%_! Crew' WHERE muid='crew'`);
    const legacy = (await audit())[0];
    expect(legacy.menu_display_label).toBeNull();
    const liveCount = async () => (await pool.query(`SELECT count(*)::int AS n
      FROM adm_access_control_audit a LEFT JOIN adm_access_control_audit_search s ON a.id=s.audit_id
      WHERE s.sentence_folded IS NULL`)).rows[0].n;
    expect(await liveCount()).toBe(1);
    const grants = (enabled: boolean) => writeMenuGrants(req(1, { permissions: [{
      menuId: "crew", canview: enabled, cancreate: enabled, canedit: enabled, candelete: enabled,
    }] }), "target");
    await grants(true);
    const originals = (await audit()).slice(1);
    expect(originals.map(row => row.action).sort()).toEqual(["create", "delete", "edit", "view"]);
    expect(originals.map(row => row.menu_display_label)).toEqual(Array(4).fill("Original 100%_! Crew"));
    await pool.query("UPDATE adm_menumaster_ac SET display_name='Renamed Crew' WHERE muid='crew'");
    await grants(false);
    expect(await liveCount()).toBe(1);
    expect((await audit()).slice(-4).map(row => row.menu_display_label)).toEqual(Array(4).fill("Renamed Crew"));
    expect((await audit())[0]).toEqual(legacy);

    const read = (search = "") => readAccessAuditPage({ query: { page: "1", export: "all", search } } as unknown as Request);
    const shown = (await read()).items;
    for (const query of ["Original 100%_! Crew", "Renamed Crew", "View — Renamed Crew” permission",
      "Edit — Original 100%_! Crew” permission", "Old details hint", "Crew Database", "100XX!"]) {
      const expected = shown.filter(row => row.sentence.toLowerCase().includes(query.toLowerCase()));
      expect((await read(query)).items).toEqual(expected);
    }
    expect((await read("Original 100%_! Crew")).total).toBe(4);
    expect((await read("Renamed Crew")).total).toBe(5);
    expect(accessAuditExportRow(shown.find(row => row.id === originals[0].id)!))
      .toMatchObject({ menu: "Renamed Crew", frozenMenu: "Original 100%_! Crew" });
    expect(accessAuditExportRow(shown.find(row => row.id === legacy.id)!))
      .toMatchObject({ menu: "Renamed Crew", frozenMenu: "" });
    await pool.query("DELETE FROM adm_menumaster_ac WHERE muid='crew'");
    expect((await read("Original 100%_! Crew")).total).toBe(4);
    expect((await read("Renamed Crew")).total).toBe(4);
    expect((await read("Old details hint")).total).toBe(1);
    // The clinical catalogue rename must change only presentation: retained
    // grants/keys and old frozen labels survive, while new events capture it.
    const medical = "a4790000-0000-4000-8000-000000000001";
    await pool.query(`INSERT INTO adm_menumaster_ac(muid,name,display_name,route)
      VALUES($1,'Onboard Medical','Onboard Medical','/vessel/onboard-medical')`, [medical]);
    const medicalGrants = (enabled: boolean) => writeMenuGrants(req(1, { permissions: [{
      menuId: medical, canview: enabled, cancreate: false, canedit: false, candelete: false,
    }] }), "target");
    await medicalGrants(true);
    const medicalBefore = (await pool.query("SELECT * FROM adm_menumaster_ac WHERE muid=$1", [medical])).rows[0];
    const grantsBefore = (await pool.query("SELECT * FROM adm_roleaccess_ac WHERE menu_id=$1 ORDER BY id", [medical])).rows;
    const auditsBefore = await audit();
    expect(auditsBefore.at(-1).menu_display_label).toBe("Onboard Medical");
    const migration = await readFile("migrations/0288_doctor_visits_display_label.sql", "utf8");
    await pool.query(migration);
    await pool.query(migration); // Idempotent without touching a timestamp.
    expect((await pool.query("SELECT * FROM adm_menumaster_ac WHERE muid=$1", [medical])).rows[0])
      .toEqual({ ...medicalBefore, display_name: "Doctor Visits" });
    expect((await pool.query("SELECT * FROM adm_roleaccess_ac WHERE menu_id=$1 ORDER BY id", [medical])).rows)
      .toEqual(grantsBefore);
    expect(await audit()).toEqual(auditsBefore);
    await medicalGrants(false);
    expect((await audit()).at(-1).menu_display_label).toBe("Doctor Visits");
    expect((await read("Onboard Medical")).items.map(row => row.menu_display_label)).toEqual(Array(4).fill("Onboard Medical"));
    expect((await read("Doctor Visits")).items.map(row => row.menu_display_label)).toEqual(["Doctor Visits"]);
  });
  it("freezes the affected role name across rename and deletion, with separate current/frozen export values", async () => {
    await saveActionDecisions(req(), "target", "company_forms", { view: true });
    const original = (await audit())[0];
    expect(original.affected_role_name).toBe("Documentation Reviewer");
    await pool.query("UPDATE adm_rolemaster_ac SET assigned_role='Renamed Reviewer' WHERE ruid='target'");
    const read = async () => (await readAccessAuditPage({
      query: { page: "1", search: "Documentation Reviewer" },
    } as unknown as Request)).items[0];
    const renamed = await read();
    expect(renamed.sentence).toContain("Documentation Reviewer");
    expect(renamed.sentence).not.toContain("Renamed Reviewer");
    expect(accessAuditExportRow(renamed)).toMatchObject({
      role: "Renamed Reviewer", frozenRole: "Documentation Reviewer",
    });
    await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid='target'");
    const deleted = await read();
    expect(deleted.sentence).toBe(renamed.sentence);
    expect(accessAuditExportRow(deleted)).toMatchObject({ role: "", frozenRole: "Documentation Reviewer" });
    expect((await audit())[0]).toEqual(original);
  });
  it("adds the role snapshot without rewriting legacy entries, preserving live fallback", async () => {
    await pool.query(`INSERT INTO adm_access_control_audit(event,actor,role_id,resource,action,before_value,after_value)
      VALUES ('grant_change','{"masterUserId":1}','target','company_forms','view','false','true')`);
    const original = await audit();
    await pool.query(await readFile("migrations/0268_access_audit_affected_role_name.sql", "utf8"));
    expect(await audit()).toEqual(original);
    const row = (await readAccessAuditPage({ query: { page: "1" } } as unknown as Request)).items[0];
    expect(row.affected_role_name).toBeNull();
    expect(row.sentence).toContain("Documentation Reviewer");
    expect(accessAuditExportRow(row)).toMatchObject({ role: "Documentation Reviewer", frozenRole: "" });
  });
  it("freezes a server-derived actor name and role across rename, reassignment and deletion", async () => {
    await pool.query("UPDATE master_users SET fullname='Original Person' WHERE id=1");
    await saveActionDecisions(req(1, { actor_display_name: "Browser forgery",
      actor: { displayName: "Browser forgery" } }), "ordinary", "access_control", { manage: true });
    const original = (await audit())[0];
    expect(original.actor_display_name).toBe("Original Person");
    expect(original.actor).toMatchObject({ masterUserId: 1, roleName: "Admin" });
    expect(original.actor).not.toHaveProperty("displayName");
    await pool.query("UPDATE master_users SET fullname='Renamed Person',role='Documentation Reviewer' WHERE id=1");
    await pool.query("UPDATE adm_rolemaster_ac SET assigned_role='Renamed Admin' WHERE ruid='admin'");
    const read = () => readAccessAuditPage({ query: { page: "1", search: "Original Person" } } as unknown as Request);
    const renamed = (await read()).items[0];
    expect(renamed.actor_display_name).toBe("Original Person");
    expect(renamed.actor_name).toBe("Renamed Person");
    expect(renamed.sentence).toContain("Original Person granted");
    expect(renamed.sentence).not.toContain("Renamed Person");
    expect(accessAuditExportRow(renamed)).toMatchObject({ person: "Renamed Person", frozenPerson: "Original Person" });
    await pool.query("DELETE FROM master_users WHERE id=1");
    const deleted = (await read()).items[0];
    expect(deleted.actor_name).toBeNull();
    expect(deleted.sentence).toBe(renamed.sentence);
    expect(accessAuditExportRow(deleted)).toMatchObject({ person: "", frozenPerson: "Original Person" });
    expect((await audit())[0]).toEqual(original);
  });
  it("keeps legacy entries null and uses their live lookup without a backfill", async () => {
    await pool.query("UPDATE master_users SET fullname='Legacy Person' WHERE id=1");
    await pool.query(`INSERT INTO adm_access_control_audit(event,actor,role_id,resource,action,before_value,after_value)
      VALUES ('grant_change','{"masterUserId":1,"roleName":"Admin"}','ordinary','company_forms','view','false','true')`);
    const result = await readAccessAuditPage({ query: { page: "1" } } as unknown as Request);
    expect(result.items[0].actor_display_name).toBeNull();
    expect(result.items[0].sentence).toContain("Legacy Person granted");
    expect(accessAuditExportRow(result.items[0])).toMatchObject({ person: "Legacy Person", frozenPerson: "" });
  });
  it("snapshots parent-sync identity before the source user is removed by replacement", async () => {
    await pool.query("UPDATE master_users SET fullname='Parent Operator' WHERE id=1");
    const captured = await parentSyncActor(req(1), "fixture.invalid");
    await holder.db.transaction(async (tx: any) => {
      await tx.execute(sql`DELETE FROM master_users WHERE id=1`);
      await appendAudit(tx, captured, "parent_sync_category_readiness", null, "access_control",
        "category_readiness", false, true);
    });
    expect((await audit())[0]).toMatchObject({ actor_display_name: "Parent Operator",
      actor: { masterUserId: 1, source: "trusted_parent_sync:fixture.invalid" } });
  });
  it("the additive migration is idempotent and does not backfill or rewrite existing audit rows", async () => {
    await pool.query(`INSERT INTO adm_access_control_audit(event,actor,resource,action)
      VALUES ('grant_change','{"masterUserId":1}','company_forms','view')`);
    const before = await audit();
    await pool.query(await readFile("migrations/0267_access_audit_actor_name.sql", "utf8"));
    expect(await audit()).toEqual(before);
    expect(before[0].actor_display_name).toBeNull();
  });
  it("records an unavailable name explicitly instead of borrowing a later name", async () => {
    await management(1, "ordinary", true);
    expect((await audit())[0].actor_display_name).toBe("A user whose name was not recorded");
    await pool.query("UPDATE master_users SET fullname='Later Name' WHERE id=1");
    const result = await readAccessAuditPage({ query: { page: "1" } } as unknown as Request);
    expect(result.items[0].sentence).toContain("A user whose name was not recorded granted");
    expect(result.items[0].sentence).not.toContain("Later Name");
  });
  it("fresh bootstrap uses exactly the original normalized whitelist", async () => {
    for (const id of [1, 2, 3]) expect((await authority(id)).mode).toBe("name_bootstrap");
    expect((await authority(4)).allowed).toBe(false);
    expect((await authority(500)).allowed).toBe(false);
    await pool.query("UPDATE adm_rolemaster_ac SET assigned_role='  aDmIn  ' WHERE ruid='admin'; UPDATE master_users SET role=' admin ' WHERE id=1");
    expect((await authority()).allowed).toBe(true);
  });
  it("ordinary UUID-keyed manager can grant Company Forms View without other permissions", async () => {
    await management(1, "ordinary", true);
    expect((await authority(4)).mode).toBe("management");
    await saveActionDecisions(req(4), "target", "company_forms", { view: true });
    expect((await pool.query("SELECT count(*)::int AS n FROM adm_roleaccess_ac WHERE role_id='ordinary'")).rows[0].n).toBe(0);
    const records = await audit();
    expect(records[1]).toMatchObject({ role_id: "target", resource: "company_forms", action: "view",
      before_value: null, after_value: true, actor: { masterUserId: 4, roleId: "ordinary", roleName: "Crewing Coordinator" } });
  });
  it("client-only bootstrap immediately disables all ungranted whitelisted roles", async () => {
    await management(2, "ordinary", true);
    for (const id of [1, 2, 3]) expect((await authority(id)).allowed).toBe(false);
    await expect(management(2, "support", true)).rejects.toThrow("permission");
  });
  it("support can self-grant first, grant the client, then revoke its own non-last grant", async () => {
    await management(2, "support", true);
    await management(2, "ordinary", true);
    await management(2, "support", false);
    expect((await authority(2)).allowed).toBe(false);
    expect((await audit()).map(r => [r.role_id, r.before_value, r.after_value]))
      .toEqual([["support", null, true], ["ordinary", null, true], ["support", true, false]]);
  });
  it("support's last management grant cannot be revoked via name fallback", async () => {
    await management(2, "support", true);
    await expect(management(2, "support", false)).rejects.toThrow("last eligible");
    expect((await authority(2)).mode).toBe("management");
    expect(await audit()).toHaveLength(1);
  });
  it.each(["delete", "update"] as const)("refuses last-manager role %s atomically", async operation => {
    await management(1, "ordinary", true);
    await expect(writeCatalogue(req(4, operation === "update" ? { isActive: false } : {}), "role", operation, "ordinary"))
      .rejects.toThrow("last eligible");
    expect((await authority(4)).allowed).toBe(true);
    expect(await audit()).toHaveLength(1);
  });
  it("refuses a sole manager's self-rename that strands its persisted trusted user", async () => {
    await management(1, "ordinary", true);
    await expect(writeCatalogue(req(4, { assignedRole: "Unresolvable new title" }), "role", "update", "ordinary"))
      .rejects.toThrow("last eligible");
    expect((await authority(4)).mode).toBe("management");
    expect((await pool.query("SELECT assigned_role FROM adm_rolemaster_ac WHERE ruid='ordinary'")).rows[0].assigned_role).toBe("Crewing Coordinator");
    expect(await audit()).toHaveLength(1);
  });
  it.each(["delete", "deactivate", "rename", "duplicate"] as const)("refuses zero-manager loss of the final trusted named recovery role by %s", async operation => {
    await pool.query("UPDATE adm_rolemaster_ac SET is_active=false WHERE ruid IN ('support','super')");
    const body = operation === "deactivate" ? { isActive: false } : operation === "rename" ? { assignedRole: "No named recovery" } :
      operation === "duplicate" ? { assignedRole: "Admin" } : {};
    await expect(writeCatalogue(req(1, body), "role", operation === "delete" ? "delete" : operation === "duplicate" ? "create" : "update", "admin"))
      .rejects.toThrow("last valid trusted");
    expect((await authority()).mode).toBe("name_bootstrap");
    expect(await audit()).toHaveLength(0);
  });
  it("refuses removal of the final explicit-category recovery principal at zero managers", async () => {
    await sync(snapshotRows([], { support: { roletype: "SAIL Admin" } }));
    const prior = await audit();
    await expect(writeCatalogue(req(2), "role", "delete", "support")).rejects.toThrow("last valid trusted");
    expect((await authority(2)).mode).toBe("category_recovery");
    expect(await audit()).toHaveLength(prior.length);
  });
  it("allows a role rename when another resolvable manager remains, without changing grants", async () => {
    await management(1, "support", true);
    await management(2, "ordinary", true);
    await writeCatalogue(req(4, { assignedRole: "Waiting for parent user mapping" }), "role", "update", "ordinary");
    expect((await authority(2)).eligibleManagerCount).toBe(1);
    expect((await authority(4)).allowed).toBe(false);
    expect((await pool.query("SELECT allowed FROM adm_resource_action_grants WHERE role_id='ordinary' AND resource='access_control'")).rows[0].allowed).toBe(true);
  });
  it("does not disable recovery by counting a stored grant with no trusted user as an eligible manager", async () => {
    await pool.query("DELETE FROM master_users WHERE id=4");
    await management(1, "ordinary", true);
    expect((await authority()).mode).toBe("name_bootstrap");
    expect((await authority()).eligibleManagerCount).toBe(0);
  });
  it("unknown, inactive, ambiguous and non-parent roles cannot manage", async () => {
    await management(1, "ordinary", true);
    await pool.query("UPDATE adm_rolemaster_ac SET is_active=false WHERE ruid='ordinary'");
    expect((await authority(4)).allowed).toBe(false);
    await pool.query("UPDATE adm_rolemaster_ac SET is_active=true,parent_owned=false WHERE ruid='ordinary'");
    expect((await authority(4)).allowed).toBe(false);
    await pool.query("UPDATE adm_rolemaster_ac SET parent_owned=true WHERE ruid='ordinary'; INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype,parent_owned) VALUES ('duplicate','Crewing Coordinator','Office',true)");
    expect((await authority(4)).allowed).toBe(false);
    expect((await managementSnapshot(holder.db)).eligibleManagerCount).toBe(0);
  });
  it("parent category replaces names permanently, but explicit other-category managers remain authorized", async () => {
    await sync(snapshotRows([], { support: { roletype: "SAIL ADMIN" } }));
    expect((await authority(1)).allowed).toBe(false);
    expect((await authority(2)).mode).toBe("category_recovery");
    await management(2, "ordinary", true);
    expect((await authority(4)).mode).toBe("management");
    expect((await authority(2)).allowed).toBe(false);
    await sync(snapshotRows(["ordinary"], { support: { roletype: "SAIL ADMIN" } }));
    expect((await authority(2)).mode).toBe("category_recovery");
    await sync(snapshotRows([], { support: { roletype: "SAIL ADMIN" } }));
    expect((await authority(4)).mode).toBe("management");
    await sync(snapshotRows([], { support: { isActive: false } }));
    expect((await authority(1)).allowed).toBe(false);
    expect((await authority(4)).categoryReady).toBe(true);
  });
  it("does not infer category readiness from a role name or local category edit", async () => {
    expect((await authority(2)).categoryReady).toBe(false);
    await expect(writeCatalogue(req(1, { roletype: "SAIL Admin" }), "role", "update", "support")).rejects.toThrow("server-owned");
    expect((await authority(1)).categoryReady).toBe(false);
  });
  it.each(["roletype", "roleType", "category", "parentOwned", "isSync", "auditUserUuid", "actor", "identity", "createdByUuid", "updatedAt", "authority", "categoryReady"])("rejects spoofed role metadata %s", async key => {
    await expect(writeCatalogue(req(1, { assignedRole: "New role", [key]: { id: 999, category: "SAIL Admin" } }), "role", "create"))
      .rejects.toThrow("server-owned");
    expect(await audit()).toHaveLength(0);
  });
  it("local role creation cannot fabricate a parent category/support identity", async () => {
    const role = await writeCatalogue(req(1, { assignedRole: "Sail Admin local" }), "role", "create");
    expect(role).toMatchObject({ roletype: "Unclassified", parentOwned: false });
    await expect(management(1, role.ruid, true)).rejects.toThrow("parent role");
  });
  it.each([{ auditUserUuid: "attacker" }, { actor: { id: 1 } }, { grants: { actor: { id: 1 } } }])("rejects top/nested spoofed Company Forms identity %j", async spoof => {
    const grants = { view: true, fill_in: false, witness: false, sign_representative: false, void: false, void_completed: false };
    const request = req(1, { grants, ...spoof }); request.params = { ruid: "target" };
    const res = await response(actionPermissionsController.save, request);
    expect(res.statusCode).toBe(400);
    expect(await audit()).toHaveLength(0);
  });
  it("rejects management audit/category flags rather than ignoring them", async () => {
    const request = req(1, { allowed: true, categoryReady: true, auditUserUuid: "spoof" }); request.params = { ruid: "ordinary" };
    expect((await response(accessControlController.saveManagement, request)).statusCode).toBe(400);
  });
  it("menu CRUD audit is atomic, exact and no-op aware", async () => {
    const flags = { menuId: "crew", canview: true, cancreate: false, canedit: false, candelete: false };
    await writeMenuGrants(req(1, { permissions: [flags] }), "target");
    expect(await audit()).toHaveLength(4);
    await writeMenuGrants(req(1, { permissions: [flags] }), "target");
    expect(await audit()).toHaveLength(4);
    await writeMenuGrants(req(1, { permissions: [{ ...flags, canview: false }] }), "target");
    expect((await audit()).at(-1)).toMatchObject({ action: "view", before_value: true, after_value: false, actor: { masterUserId: 1 } });
    await expect(writeMenuGrants(req(1, { permissions: [{ ...flags, canview: true }, { ...flags, menuId: "missing" }] }), "target")).rejects.toThrow("Menu not found");
    expect(await audit()).toHaveLength(5);
    expect((await pool.query("SELECT canview FROM adm_roleaccess_ac WHERE role_id='target'")).rows[0].canview).toBe(false);
  });
  it("action no-op saves do not create false changes, missing and false remain distinct", async () => {
    await management(1, "target", false);
    await management(1, "target", false);
    expect(await audit()).toHaveLength(1);
    expect((await audit())[0]).toMatchObject({ before_value: null, after_value: false });
  });
  it("a failed audit insert rolls back the successful-looking grant write", async () => {
    await pool.query(`CREATE FUNCTION fail_test_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test audit failure'; END $$;
      CREATE TRIGGER fail_test_audit BEFORE INSERT ON adm_access_control_audit FOR EACH ROW EXECUTE FUNCTION fail_test_audit()`);
    await expect(management(1, "ordinary", true)).rejects.toThrow("test audit failure");
    expect((await managementSnapshot(holder.db)).eligibleManagerCount).toBe(0);
    expect(await audit()).toHaveLength(0);
  });
  it("audit storage rejects update, delete and truncate", async () => {
    await management(1, "ordinary", true);
    for (const statement of ["UPDATE adm_access_control_audit SET action='spoof'", "DELETE FROM adm_access_control_audit", "TRUNCATE adm_access_control_audit, adm_access_control_audit_search"])
      await expect(pool.query(statement)).rejects.toThrow("append-only");
  });
  it("audit API exposes Management, Void completed and parent-sync events by UUID", async () => {
    await management(1, "ordinary", true);
    await saveActionDecisions(req(4), "target", "company_forms", { void_completed: true });
    await sync(snapshotRows(["ordinary"]));
    const request = req(2); request.query = { filter: "parent_sync" };
    const records = (await response(accessControlController.audit, request)).data;
    expect(records).toEqual(expect.arrayContaining([expect.objectContaining({ event: "parent_sync_management_eligibility", role_id: "ordinary" })]));
    request.query = { filter: "void_completed", roleId: "target" };
    expect((await response(accessControlController.audit, request)).data).toHaveLength(1);
  });
  it.each(["removal", "deactivation"])("completed parent %s of last manager retains grant and activates trusted recovery", async mode => {
    await management(1, "ordinary", true);
    await sync(mode === "removal" ? snapshotRows(["ordinary"]) : snapshotRows([], { ordinary: { isActive: false } }));
    expect((await authority(4)).allowed).toBe(false);
    expect((await authority(2)).mode).toBe("name_bootstrap");
    expect((await pool.query("SELECT allowed FROM adm_resource_action_grants WHERE role_id='ordinary'")).rows[0].allowed).toBe(true);
    expect((await audit()).at(-1)).toMatchObject({ event: "parent_sync_management_eligibility", role_id: "ordinary",
      before_value: { eligible: true, storedManagementDecision: true }, after_value: { eligible: false, storedManagementDecision: true },
      details: { eligibleHolderCountBefore: 1, eligibleHolderCountAfter: 0, recoveryActive: true, recoveryRoute: "interim_names" },
      actor: { source: source.source, masterUserId: 1 } });
  });
  it("unchanged refresh causes no false loss and grants/history survive rename by UUID", async () => {
    await management(1, "ordinary", true);
    await sync(snapshotRows());
    expect(await audit()).toHaveLength(1);
    const renamed = snapshotRows([], { ordinary: { role: "Fleet Permissions Lead" } });
    await new MastersRepository().syncIdentitySnapshot(renamed.map((row, index) =>
      ({ id: index + 1, uuid: `user-${index + 1}`, userType: "Office", role: row.role })), renamed, source);
    expect((await authority(4)).allowed).toBe(true);
    expect((await audit())[0].role_id).toBe("ordinary");
    expect(await audit()).toHaveLength(1);
  });
  it("rejects an unrecoverable parent snapshot atomically, visibly preserving roles/grants/readiness", async () => {
    await management(1, "ordinary", true);
    await expect(sync(snapshotRows(["ordinary", "admin", "super", "support"]))).rejects.toThrow("PARENT SYNC REJECTED");
    expect((await authority(4)).allowed).toBe(true);
    expect((await audit()).at(-1)).toMatchObject({ event: "parent_sync_rejected", details: { existingStatePreserved: true } });
    // A support-category role with no trusted master user is not a valid recovery principal.
    await expect(sync([{ ruid: "new-support", role: "Unknown upstream support", roletype: "SAIL Admin" }])).rejects.toThrow("PARENT SYNC REJECTED");
    expect((await authority(4)).categoryReady).toBe(false);
  });
  it("retains locally created roles, their menu grants and unrelated audit history across parent replacement", async () => {
    const local = await writeCatalogue(req(1, { assignedRole: "Local training observer" }), "role", "create");
    await writeMenuGrants(req(1, { permissions: [{ menuId: "crew", canview: true, cancreate: false, canedit: false, candelete: false }] }), local.ruid);
    await sync(snapshotRows());
    const row = (await pool.query("SELECT * FROM adm_rolemaster_ac WHERE ruid=$1", [local.ruid])).rows[0];
    expect(row).toMatchObject({ parent_owned: false, is_deleted: false, assigned_role: "Local training observer" });
    expect((await pool.query("SELECT canview FROM adm_roleaccess_ac WHERE role_id=$1", [local.ruid])).rows[0].canview).toBe(true);
    expect(await audit()).toHaveLength(4);
  });
  it("rejects a parent user mapping change that orphans every manager and recovery principal", async () => {
    await management(1, "ordinary", true);
    const users = snapshotRows().map((row, index) => ({ id: index + 1, uuid: `user-${index + 1}`, userType: "Office", role: "Unmatched upstream identity" }));
    await expect(new MastersRepository().syncIdentitySnapshot(users, snapshotRows(), source)).rejects.toThrow("PARENT SYNC REJECTED");
    expect((await authority(4)).mode).toBe("management");
    expect((await audit()).at(-1)).toMatchObject({ event: "parent_sync_rejected", details: { existingStatePreserved: true } });
  });
  it("category readiness never reverts when a later snapshot eliminates support", async () => {
    await sync(snapshotRows([], { support: { roletype: "SAIL Admin" } }));
    await management(2, "ordinary", true);
    await sync(snapshotRows(["support"]));
    expect((await authority(4)).categoryReady).toBe(true);
    await expect(sync(snapshotRows(["support", "ordinary"]))).rejects.toThrow("PARENT SYNC REJECTED");
    expect((await authority(1)).allowed).toBe(false);
  });
  it("failed database replacement preserves state and records rejection, not successful loss", async () => {
    await management(1, "ordinary", true);
    await expect(roleSyncTransition(holder.db, source, async tx => {
      await tx.execute(sql`UPDATE adm_rolemaster_ac SET is_deleted=true`);
      throw Error("fixture replacement failed");
    })).rejects.toThrow("fixture replacement failed");
    expect((await authority(4)).allowed).toBe(true);
    expect((await audit()).map(r => r.event)).toEqual(["grant_change", "parent_sync_rejected"]);
  });
  it("rejects user-plus-role snapshots that would remove all recovery principals, rolling back both mappings and roles", async () => {
    await management(1, "ordinary", true);
    const users = snapshotRows().map((row, index) => ({ id: index + 1, uuid: `user-${index + 1}`,
      userType: "Office", role: index < 3 ? "No surviving support role" : row.role }));
    await expect(new MastersRepository().syncIdentitySnapshot(users, snapshotRows(["ordinary"]), source)).rejects.toThrow("PARENT SYNC REJECTED");
    expect((await authority(4)).allowed).toBe(true);
    expect((await pool.query("SELECT role FROM master_users WHERE id=1")).rows[0].role).toBe("Admin");
    expect((await audit()).at(-1)).toMatchObject({ event: "parent_sync_rejected", details: { existingStatePreserved: true } });
  });
  it("commits user renames and parent role renames together while preserving UUID authority", async () => {
    await management(1, "ordinary", true);
    const rows = snapshotRows([], { ordinary: { role: "Identity Snapshot Manager" } });
    const users = rows.map((row, index) => ({ id: index + 1, uuid: `user-${index + 1}`, userType: "Office", role: row.role }));
    await new MastersRepository().syncIdentitySnapshot(users, rows, source);
    expect((await authority(4)).mode).toBe("management");
    expect(await audit()).toHaveLength(1);
  });
  it("two concurrent self-revocations of different managers cannot remove the last manager", async () => {
    await management(1, "admin", true);
    await management(1, "ordinary", true);
    const results = await Promise.allSettled([management(1, "admin", false), management(4, "ordinary", false)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect((await managementSnapshot(holder.db)).eligibleManagerCount).toBe(1);
  });
  it("revoked editor queued behind the serialization lock cannot write", async () => {
    await management(1, "admin", true); await management(1, "ordinary", true);
    let release!: () => void, entered!: () => void;
    const ready = new Promise<void>(r => { entered = r; });
    const block = new Promise<void>(r => { release = r; });
    const revocation = managedWrite(req(1), async (tx, actor) => {
      await tx.execute(sql`UPDATE adm_resource_action_grants SET allowed=false WHERE role_id='ordinary' AND resource='access_control'`);
      await appendAudit(tx, actor, "grant_change", "ordinary", "access_control", "manage", true, false);
      entered(); await block;
    });
    await ready;
    const queued = management(4, "target", true);
    release(); await revocation;
    await expect(queued).rejects.toThrow("permission");
    expect((await audit()).filter(r => r.role_id === "target")).toHaveLength(0);
  });
  it("incomplete parent replacement cannot expose fallback, and queued removed editors fail closed", async () => {
    await management(1, "ordinary", true);
    let release!: () => void, entered!: () => void;
    const ready = new Promise<void>(r => { entered = r; }), block = new Promise<void>(r => { release = r; });
    const replacing = roleSyncTransition(holder.db, source, async tx => {
      await tx.execute(sql`UPDATE adm_rolemaster_ac SET is_deleted=true`);
      entered(); await block;
      await tx.execute(sql`UPDATE adm_rolemaster_ac SET is_deleted=false WHERE ruid IN ('admin','support','super','target')`);
    });
    await ready;
    let authoritySettled = false;
    const pendingAuthority = authority(2).then(value => { authoritySettled = true; return value; });
    const queuedWrite = management(4, "target", true);
    await new Promise(resolve => setTimeout(resolve, 80));
    expect(authoritySettled).toBe(false);
    release(); await replacing;
    expect((await pendingAuthority).mode).toBe("name_bootstrap");
    await expect(queuedWrite).rejects.toThrow("permission");
    expect((await managementSnapshot(holder.db)).eligibleManagerCount).toBe(0);
  });
  it("concurrent sync and revocation evaluate complete committed states", async () => {
    await management(1, "admin", true); await management(1, "ordinary", true);
    const results = await Promise.allSettled([management(4, "ordinary", false), sync(snapshotRows(["admin"]))]);
    expect(results[1].status).toBe("fulfilled");
    const state = await managementSnapshot(holder.db);
    expect(state.eligibleManagerCount).toBeGreaterThanOrEqual(0);
    if (state.eligibleManagerCount === 0) expect((await authority(2)).mode).toBe("name_bootstrap");
    else expect((await authority(4)).mode).toBe("management");
  });
  it("sync audit identity comes from authenticated master user and configured host", async () => {
    await pool.query("UPDATE master_users SET fullname='Parent Account' WHERE id=1");
    const request = req(1, { auditUserUuid: "spoof", actor: { id: 99, displayName: "Browser forgery" } });
    expect(await parentSyncActor(request, "parent.example")).toEqual({ masterUserId: 1, userType: "Office",
      source: "trusted_parent_sync:parent.example", displayName: "Parent Account" });
    await expect(parentSyncActor({ ...request, user: { id: 1, userType: "Ship" } } as Request, "parent.example")).rejects.toThrow("identity mismatch");
    await expect(new MastersRepository().syncMasterData("roles", snapshotRows())).rejects.toThrow("source required");
  });
  it("Company Forms categories remain independent from management and names", async () => {
    for (const action of ["fill_in", "witness", "sign_representative", "void", "void_completed"] as const)
      expect(hasCompanyFormPermission({ [action]: true }, "SAIL Admin", action)).toBe(false);
    expect(hasCompanyFormPermission({ sign_representative: true }, "Ship", "sign_representative")).toBe(false);
    expect(hasCompanyFormPermission({ view: true }, "Unclassified", "view")).toBe(false);
    expect(hasCompanyFormPermission({ view: true }, "SAIL Admin", "view")).toBe(true);
  });
});
