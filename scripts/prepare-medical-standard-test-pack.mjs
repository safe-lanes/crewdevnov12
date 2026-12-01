// Deliberately retained MAIN-PREVIEW fixtures. Not run by tests or startup.
import fs from "node:fs/promises";
import pg from "pg";
if (!process.argv.includes("--prepare")) throw Error("Explicit --prepare required.");
const f = JSON.parse(await fs.readFile("docs/onboard-medical-persona-fixtures.json", "utf8"));
if (!f.standardPack?.length) throw Error("Registered standard pack required.");
const registered = JSON.parse(await fs.readFile("docs/company-form-verification-vessels.json", "utf8"));
if (!registered.vesselUuids.includes(f.vesselUuid)) throw Error("Unregistered vessel.");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const writes = [];
try {
  await db.query("BEGIN");
  const identity = (await db.query(`SELECT current_database() AS name,
    (SELECT oid::int FROM pg_database WHERE datname=current_database()) AS oid`)).rows[0];
  if (process.env.NODE_ENV === "production" || identity.name !== f.database || identity.oid !== f.databaseOid)
    throw Error("Not the registered main-preview database.");
  const vessel = (await db.query(`SELECT id,vessel FROM master_vessels
    WHERE vessel_uuid=$1 AND is_active AND NOT is_deleted FOR UPDATE`, [f.vesselUuid])).rows[0];
  const crew = (await db.query(`SELECT c.first_name,c.crew_uuid,a.assign_uuid,a.assignment_type,
    a.sign_on_date,a.sign_off_date FROM crew_assignments a JOIN crew_members_v2 c USING(crew_uuid)
    WHERE a.vessel_uuid=$1 AND a.is_current AND NOT a.is_deleted AND NOT c.is_deleted FOR UPDATE OF a,c`,
  [f.vesselUuid])).rows;
  if (vessel?.vessel !== f.vesselName || !vessel.vessel.startsWith("TEST ONLY") || !crew.length ||
      crew.some(c => !c.first_name.startsWith("TEST ONLY")) ||
      !crew.some(c => c.crew_uuid === f.crewUuid && c.assign_uuid === f.assignmentUuid &&
        c.assignment_type === "OnBoard" && !c.sign_off_date &&
        /^\d{4}-\d{2}-\d{2}$/.test(c.sign_on_date) && c.sign_on_date <= new Date().toISOString().slice(0,10)))
    throw Error("Fixture-only vessel with registered current onboard crew required.");
  async function insertOrVerify(table, key, record) {
    // Identifiers are internal constants only, never from the fixture register.
    const existing = (await db.query(`SELECT * FROM ${table} WHERE ${key}=$1`, [record[key]])).rows[0];
    if (existing) {
      if (existing.is_deleted || Object.entries(record).some(([k,v]) => existing[k] !== v))
        throw Error(`Fixture mismatch in ${table}; never updating existing rows.`);
      return;
    }
    const keys = Object.keys(record);
    await db.query(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((_,i)=>`$${i+1}`).join(",")})`,
      Object.values(record));
    writes.push({table,key,value:record[key],record});
  }
  for (const p of f.standardPack) {
    if (!p.name.startsWith("TEST ONLY ") || !p.roleName.startsWith("TEST ONLY ") ||
        !["Ship","Office"].includes(p.userType) || !Number.isInteger(p.userId))
      throw Error("Invalid test-only persona.");
    const collisions = (await db.query(`SELECT ruid FROM adm_rolemaster_ac
      WHERE lower(btrim(assigned_role))=lower(btrim($1)) AND ruid<>$2`, [p.roleName,p.roleUuid])).rows;
    if (collisions.length) throw Error(`Role collision: ${p.roleName}`);
    const members = (await db.query(`SELECT id FROM master_users
      WHERE lower(btrim(role))=lower(btrim($1)) AND id<>$2`, [p.roleName,p.userId])).rows;
    if (members.length) throw Error("Fixture role not exclusive; no grants permitted.");
    await insertOrVerify("adm_rolemaster_ac","ruid",{
      ruid:p.roleUuid,assigned_role:p.roleName,roletype:p.userType,is_active:true,is_deleted:false,
    });
    await insertOrVerify("master_users","id",{
      id:p.userId,user_uuid:p.userUuid,fullname:p.name,firstname:"TEST ONLY",
      lastname:p.name.slice(10),user_type:p.userType,designation:p.designation,role:p.roleName,
      vessel_ids:p.userType === "Ship" ? String(vessel.id) : null,
    });
    for (const g of p.grants) {
      const menus = (await db.query(`SELECT muid FROM adm_menumaster_ac
        WHERE name=$1 AND is_active AND NOT is_deleted`,[g.resourceKey ?? g.menu])).rows;
      if (menus.length !== 1) throw Error(`Ambiguous/missing menu ${g.menu}`);
      const duplicates = (await db.query(`SELECT rauid FROM adm_roleaccess_ac
        WHERE role_id=$1 AND menu_id=$2 AND rauid<>$3`,[p.roleUuid,menus[0].muid,g.uuid])).rows;
      if (duplicates.length) throw Error("Unexpected fixture grant; refusing changes.");
      await insertOrVerify("adm_roleaccess_ac","rauid",{
        rauid:g.uuid,role_id:p.roleUuid,menu_id:menus[0].muid,is_deleted:false,
        canview:g.actions.includes("view"),cancreate:g.actions.includes("create"),
        canedit:g.actions.includes("edit"),candelete:g.actions.includes("delete"),
      });
    }
  }
  await db.query("COMMIT");
  const output=`generated-artifacts/medical-standard-pack-writes-${Date.now()}.json`;
  await fs.writeFile(output,JSON.stringify({at:new Date().toISOString(),writes,
    reusedVessel:f.vesselUuid,reusedCrew:f.crewUuid,reusedAssignment:f.assignmentUuid},null,2));
  console.log(`Registered standard pack: ${writes.length} inserts; no existing rows changed. ${output}`);
} catch (error) { await db.query("ROLLBACK"); throw error; }
finally { await db.end(); }
