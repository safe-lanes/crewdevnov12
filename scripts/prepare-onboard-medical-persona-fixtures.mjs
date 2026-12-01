// Deliberate retained MAIN-PREVIEW setup. Never called by npm test or startup.
import fs from "node:fs/promises";
import pg from "pg";
if (!process.argv.includes("--prepare")) throw Error("Explicit --prepare required.");
const f = JSON.parse(await fs.readFile("docs/onboard-medical-persona-fixtures.json", "utf8"));
const registered = JSON.parse(await fs.readFile("docs/company-form-verification-vessels.json", "utf8"));
if (!registered.vesselUuids.includes(f.vesselUuid)) throw Error("Vessel is not registered.");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const writes = [];
try {
  await db.query("BEGIN");
  const identity = (await db.query(`SELECT current_database() AS name,
    (SELECT oid::int FROM pg_database WHERE datname=current_database()) AS oid`)).rows[0];
  if (process.env.NODE_ENV === "production" || identity.name !== f.database || identity.oid !== f.databaseOid)
    throw Error("Not the explicitly registered main-preview database.");
  const vessel = (await db.query(`SELECT id,vessel FROM master_vessels
    WHERE vessel_uuid=$1 AND NOT is_deleted AND is_active FOR UPDATE`, [f.vesselUuid])).rows[0];
  if (vessel?.vessel !== f.vesselName || !vessel.vessel.startsWith("TEST ONLY"))
    throw Error("Fixture-only vessel not established.");
  const occupants = (await db.query(`SELECT a.assign_uuid,a.crew_uuid,a.sign_on_date,a.assignment_type,
    a.sign_off_date,c.first_name,c.emp_no FROM crew_assignments a
    JOIN crew_members_v2 c USING(crew_uuid) WHERE a.vessel_uuid=$1
      AND a.is_current AND NOT a.is_deleted AND NOT c.is_deleted FOR UPDATE OF a,c`, [f.vesselUuid])).rows;
  if (!occupants.length || occupants.some(c => !c.first_name.startsWith("TEST ONLY")) ||
      !occupants.some(c => c.assign_uuid === f.assignmentUuid && c.crew_uuid === f.crewUuid &&
        c.emp_no === f.crewEmployeeNumber && c.assignment_type === "OnBoard" && !c.sign_off_date && c.sign_on_date))
    throw Error("Registered fixture crew/current assignment missing, or nonfixture crew on vessel.");
  async function insertOrVerify(table, key, record) {
    const existing = (await db.query(`SELECT * FROM ${table} WHERE ${key}=$1`, [record[key]])).rows[0];
    if (existing) {
      if (existing.is_deleted || Object.entries(record).some(([k,v]) => existing[k] !== v))
        throw Error(`Existing fixture differs: ${table}; refusing to update.`);
      return;
    }
    const keys = Object.keys(record);
    await db.query(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((_,i)=>`$${i+1}`).join(",")})`,
      Object.values(record));
    writes.push({table,key,value:record[key]});
  }
  const collisions = (await db.query(`SELECT ruid FROM adm_rolemaster_ac
    WHERE lower(btrim(assigned_role))=lower($1) AND ruid<>$2`, [f.roleName,f.roleUuid])).rows;
  if (collisions.length) throw Error("Fixture role name collision.");
  await insertOrVerify("adm_rolemaster_ac","ruid", {
    ruid:f.roleUuid,assigned_role:f.roleName,roletype:"Ship",is_active:true,is_deleted:false,
  });
  const otherMembers = (await db.query(`SELECT id FROM master_users
    WHERE lower(btrim(role))=lower($1) AND id<>$2`, [f.roleName,f.userId])).rows;
  if (otherMembers.length) throw Error("Fixture role is not exclusive; no grants permitted.");
  await insertOrVerify("master_users","id", {
    id:f.userId,user_uuid:f.userUuid,fullname:f.userName,firstname:"TEST ONLY",lastname:"Vessel Admin",
    user_type:"Ship",designation:f.designation,role:f.roleName,vessel_ids:String(vessel.id),
  });
  for (const grant of f.grants) {
    const menus = (await db.query(`SELECT muid FROM adm_menumaster_ac
      WHERE name=$1 AND is_active AND NOT is_deleted`, [grant.resourceKey ?? grant.menu])).rows;
    if (menus.length !== 1) throw Error(`Ambiguous fixture menu: ${grant.menu}`);
    const unexpected = (await db.query(`SELECT rauid FROM adm_roleaccess_ac
      WHERE role_id=$1 AND menu_id=$2 AND rauid<>$3`, [f.roleUuid,menus[0].muid,grant.uuid])).rows;
    if (unexpected.length) throw Error("Unexpected existing fixture grant; will not change it.");
    await insertOrVerify("adm_roleaccess_ac","rauid",{
      rauid:grant.uuid,role_id:f.roleUuid,menu_id:menus[0].muid,
      canview:grant.actions.includes("view"),cancreate:grant.actions.includes("create"),
      canedit:grant.actions.includes("edit"),candelete:grant.actions.includes("delete"),is_deleted:false,
    });
  }
  await db.query("COMMIT");
  await fs.writeFile("generated-artifacts/medical-persona-fixture-writes.json",
    JSON.stringify({at:new Date().toISOString(),writes,reusedVessel:f.vesselUuid,reusedCrew:f.crewUuid,
      reusedAssignment:f.assignmentUuid},null,2));
  console.log(`Registered fixture setup: ${writes.length} new rows; no existing row updated.`);
} catch (error) { await db.query("ROLLBACK"); throw error; }
finally { await db.end(); }
