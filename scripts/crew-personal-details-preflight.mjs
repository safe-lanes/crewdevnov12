/**
 * Read-only development preflight, not an authorization implementation.
 * No app bootstrap, requests, migrations, fixtures, or grant writes.
 * Names/contact details of stored users and crew are never selected.
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import pg from "pg";

const output = "generated-artifacts/crew-personal-details-preflight";
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  options: "-c default_transaction_read_only=on",
});
const normalize = value => (value ?? "").trim().toLowerCase();
const ship = value => ["ship", "vessel"].includes(normalize(value));
const office = value => ["office", "sail admin"].includes(normalize(value));
const actions = ["view", "create", "edit", "delete"];

try {
  const db = await pool.connect();
  let report;
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    assert.equal((await db.query("SHOW transaction_read_only")).rows[0].transaction_read_only, "on");
    const roles = (await db.query(`SELECT ruid,assigned_role,roletype,is_active,is_deleted
      FROM adm_rolemaster_ac ORDER BY assigned_role,ruid`)).rows;
    const menus = (await db.query(`SELECT muid,name,is_active,is_deleted
      FROM adm_menumaster_ac ORDER BY muid`)).rows;
    const grants = (await db.query(`SELECT role_id,menu_id,canview,cancreate,canedit,candelete
      FROM adm_roleaccess_ac WHERE NOT coalesce(is_deleted,false)`)).rows;
    const users = (await db.query(`SELECT lower(btrim(role)) AS role,
      lower(btrim(user_type)) AS category,count(*)::int AS count
      FROM master_users GROUP BY lower(btrim(role)),lower(btrim(user_type))
      ORDER BY role,category`)).rows;
    const counts = (await db.query(`SELECT
      (SELECT count(*)::int FROM crew_members_v2) AS crew,
      (SELECT count(*)::int FROM master_users) AS users`)).rows[0];
    const activeRoles = roles.filter(r => r.is_active === true && r.is_deleted === false);
    const problems = [];
    const rows = roles.map(role => {
      const matched = users.filter(u => u.role === normalize(role.assigned_role));
      const activeMatches = activeRoles.filter(r => normalize(r.assigned_role) === normalize(role.assigned_role));
      const compatible = u => (ship(role.roletype) && ship(u.category)) ||
        (office(role.roletype) && office(u.category));
      const rights = name => {
        const sources = menus.filter(m => m.is_active === true && !m.is_deleted &&
          normalize(m.name) === normalize(name));
        const records = grants.filter(g => g.role_id === role.ruid &&
          sources.some(m => m.muid === g.menu_id));
        if (sources.length !== 1 || records.length > 1)
          problems.push({ role: role.assigned_role, source: name, reason: "Ambiguous catalogue or grant" });
        return Object.fromEntries(actions.map(a => [a,
          role.is_active === true && role.is_deleted === false &&
          sources.length === 1 && records.length === 1 && records[0][`can${a}`] === true]));
      };
      const source = rights("Crew Database");
      return {
        role: role.assigned_role, roleId: role.ruid, category: role.roletype,
        active: role.is_active === true && role.is_deleted === false,
        uniqueActiveName: activeMatches.length === 1,
        storedUsers: matched.reduce((n, u) => n + u.count, 0),
        compatibleStoredUsers: matched.filter(compatible).reduce((n, u) => n + u.count, 0),
        storedUserCategories: matched.map(u => ({ category: u.category, count: u.count })),
        source, crewPool: rights("Crew Pool"), planning: rights("Planning"),
        vessel: rights("Vessel"), training: rights("Training"),
        // Empty deny set is the identity function, not a new grant.
        proposedInheritedActions: { ...source },
      };
    });
    for (const row of rows) assert.deepEqual(row.proposedInheritedActions, row.source);
    const cohort = predicate => {
      const selected = rows.filter(r => r.active && predicate(r));
      return {
        roles: selected.map(({ role, category, storedUsers, compatibleStoredUsers }) =>
          ({ role, category, storedUsers, compatibleStoredUsers })),
        roleCount: selected.length,
        storedUsers: selected.reduce((n, r) => n + r.storedUsers, 0),
        compatibleStoredUsers: selected.reduce((n, r) => n + r.compatibleStoredUsers, 0),
      };
    };
    const unresolved = users.filter(u =>
      activeRoles.filter(r => normalize(r.assigned_role) === u.role).length !== 1);
    const ambiguousRoles = activeRoles.filter(r =>
      activeRoles.filter(other => normalize(other.assigned_role) === normalize(r.assigned_role)).length !== 1);
    report = {
      at: new Date().toISOString(), sourceHead: process.env.PREFLIGHT_HEAD ?? null,
      mode: "DEVELOPMENT READ ONLY; no production query; no hypothetical role counts called successful reads",
      counts, roles: rows, problems, ambiguousRoles: ambiguousRoles.map(r => r.assigned_role),
      unresolvedStoredUserGroups: unresolved,
      cohorts: {
        cdView: cohort(r => r.source.view && (ship(r.category) || office(r.category))),
        noCdView: cohort(r => !r.source.view),
        officeNoCdView: cohort(r => office(r.category) && !r.source.view),
        planningWithoutCd: cohort(r => r.planning.view && !r.source.view),
        trainingWithoutCd: cohort(r => r.training.view && !r.source.view),
        crewPoolWithoutCd: cohort(r => r.crewPool.view && !r.source.view),
        mutationWithoutView: cohort(r => !r.source.view && actions.slice(1).some(a => r.source[a])),
      },
      proposedEmptyDenialModel: {
        gains: 0, inheritedActionLosses: 0,
        note: "Source-action model only; does not prove endpoint coverage or successful scoped reads.",
      },
      writes: 0, productionQueries: 0,
    };
    await db.query("ROLLBACK");
  } finally {
    db.release();
  }
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(`${output}/roles.json`, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({
    at: report.at, counts: report.counts,
    cohorts: report.cohorts, problems: report.problems,
    unresolvedStoredUserGroups: report.unresolvedStoredUserGroups,
    ambiguousRoles: report.ambiguousRoles,
    proposedEmptyDenialModel: report.proposedEmptyDenialModel,
    writes: report.writes, productionQueries: report.productionQueries,
  }, null, 2));
} finally {
  await pool.end();
}
