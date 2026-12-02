/**
 * Read-only role/resource comparison for the display-only tree transform.
 * No application bootstrap, catalogue update, migration or grant write.
 */
import pg from "pg";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { buildMenuTree, transformCrewPoolDisplayTree } from "../client/src/modules/admin/crewPoolPermissionTree";
import type { MenuItemApi, MenuTreeItem } from "../client/src/modules/admin/crewPoolPermissionTree";

const root = "generated-artifacts/crew-pool-grid-hierarchy";
await fs.mkdir(root, { recursive: true });
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, options: "-c default_transaction_read_only=on" });
try {
  const c = await pool.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const menus = (await c.query(`SELECT id,muid,name,display_name AS "displayName",route,
      parent_menu AS "parentMenu",is_active AS "isActive",sort_order AS "sortOrder"
      FROM adm_menumaster_ac WHERE is_active AND NOT coalesce(is_deleted,false) ORDER BY sort_order,id`)).rows as MenuItemApi[];
    const roles = (await c.query(`SELECT ruid,assigned_role,is_active,is_deleted FROM adm_rolemaster_ac ORDER BY ruid`)).rows;
    const grants = (await c.query(`SELECT role_id,menu_id,canview,cancreate,canedit,candelete
      FROM adm_roleaccess_ac WHERE NOT coalesce(is_deleted,false)`)).rows;
    const original = JSON.stringify(menus);
    const flatten = (nodes: MenuTreeItem[]): MenuTreeItem[] => nodes.flatMap(node => [node, ...flatten(node.children)]);
    const rows = flatten(transformCrewPoolDisplayTree(buildMenuTree(menus)));
    const real = rows.filter(node => menus.some(menu => menu.muid === node.muid));
    assert.equal(JSON.stringify(menus), original, "Catalogue input mutated");
    assert.equal(real.length, menus.length, "A catalogue resource disappeared or was duplicated");
    for (const m of menus) {
      const found = real.filter(row => row.muid === m.muid);
      assert.equal(found.length, 1);
      assert.equal(found[0].name, m.name, "Authorization name changed");
    }
    const actions = ["canview", "cancreate", "canedit", "candelete"];
    const allRoles = roles.map(role => {
      const matrix = (resources: { muid: string; name: string }[]) => resources
        .map(resource => {
          const matches = grants.filter(g => g.role_id === role.ruid && g.menu_id === resource.muid);
          assert.ok(matches.length <= 1, "STOP: ambiguous source grants");
          return { key: resource.muid, name: resource.name, actions: actions.map(a =>
            Boolean(role.is_active && !role.is_deleted && matches[0]?.[a])) };
        }).sort((a, b) => a.key.localeCompare(b.key));
      const before = matrix(menus), after = matrix(real);
      assert.deepEqual(after, before, `STOP: role permission changed: ${role.assigned_role}`);
      return { role: role.assigned_role, roleId: role.ruid, comparedResources: before.length, gains: 0, losses: 0 };
    });
    const relevant = new Set(["Crew Pool", "Crew Database", "CP Dashboard", "CP Travel ID Documents",
      "CP Training Certificates", "CP Sea Service", "CP Medical", "Internal Comments", "Internal Actions", "Terminated"]);
    const report = {
      at: new Date().toISOString(), developmentWrites: 0, productionQueries: 0,
      comparison: { roles: roles.length, resources: menus.length, gains: 0, losses: 0 },
      resources: real.filter(r => relevant.has(r.name)).map(r => ({ key: r.muid, name: r.name, label: r.displayName ?? r.name })),
      medicalDenialResources: ["crew_database.medical.fitness", "crew_database.medical.clinical"],
      displayOnly: rows.filter(r => !menus.some(m => m.muid === r.muid)).map(r => ({ uiId: r.muid, label: r.displayName, kind: r.displayOnly })),
      roles: allRoles,
    };
    await fs.writeFile(`${root}/all-role-grid-comparison.json`, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ ...report, roles: `${roles.length} role comparisons retained in evidence` }, null, 2));
    await c.query("ROLLBACK");
  } finally { c.release(); }
} finally { await pool.end(); }
