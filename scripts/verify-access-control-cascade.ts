/** Read-only compatibility check: no app bootstrap, grant writes or editor actions. */
import pg from "pg";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { buildMenuTree, transformCrewPoolDisplayTree } from "../client/src/modules/admin/crewPoolPermissionTree";
import {
  CASCADE_ACTIONS, cascadeForest, cascadeMarker, cascadeValue, flattenCascade,
  type CascadeDraft,
} from "../client/src/modules/admin/accessControlCascade";
import { FITNESS_RESOURCE } from "../shared/crew-medical-permissions";
import {PERSONAL_RESOURCE} from "../shared/crew-personal-permissions";
import {BRIEFING_RESOURCE} from "../shared/crew-briefing-permissions";

const out = "generated-artifacts/access-control-cascade";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, options: "-c default_transaction_read_only=on" });
await fs.mkdir(out, { recursive: true });
try {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const menus = (await db.query(`SELECT id,muid,name,display_name AS "displayName",route,
      parent_menu AS "parentMenu",is_active AS "isActive",sort_order AS "sortOrder"
      FROM adm_menumaster_ac WHERE is_active AND NOT coalesce(is_deleted,false) ORDER BY sort_order,id`)).rows;
    const roles = (await db.query(`SELECT ruid,assigned_role,roletype,is_active,is_deleted FROM adm_rolemaster_ac ORDER BY ruid`)).rows;
    const grants = (await db.query(`SELECT role_id,menu_id,canview,cancreate,canedit,candelete
      FROM adm_roleaccess_ac WHERE NOT coalesce(is_deleted,false)`)).rows;
    const recruitment = (await db.query(`SELECT role_id,resource_key AS resource,action FROM adm_recruitment_section_overrides ORDER BY role_id,resource_key,action`)).rows;
    const medical = (await db.query(`SELECT role_id,resource_key AS resource,action FROM adm_crew_medical_overrides ORDER BY role_id,resource_key,action`)).rows;
    const briefing = (await db.query(`SELECT role_id,resource_key AS resource,action FROM adm_crew_section_overrides WHERE NOT coalesce(is_deleted,false) ORDER BY role_id,resource_key,action`)).rows;
    const tree = transformCrewPoolDisplayTree(buildMenuTree(menus));
    const roots = cascadeForest(tree), nodes = flattenCascade(roots);
    const sourceMenu = (name: string) => menus.find(m => m.name.trim().toLowerCase() === name)?.muid;
    const rows = roles.map(role => {
      const permissions: CascadeDraft["menus"] = {};
      for (const menu of menus) {
        const matches = grants.filter(g => g.role_id === role.ruid && g.menu_id === menu.muid);
        assert.ok(matches.length <= 1, "STOP: ambiguous source grant");
        permissions[menu.muid] = Object.fromEntries(CASCADE_ACTIONS.map(a =>
          [`can${a}`, matches[0]?.[`can${a}`] === true])) as CascadeDraft["menus"][string];
      }
      const forRole = (items: typeof medical) => items.filter(d => d.role_id === role.ruid)
        .map(({ resource, action }) => ({ resource, action }));
      const draft: CascadeDraft = { menus: permissions, recruitment: forRole(recruitment),
        medical: forRole(medical), briefing: forRole(briefing.filter(d=>d.resource===BRIEFING_RESOURCE)),
        personal:forRole(briefing.filter(d=>d.resource===PERSONAL_RESOURCE)) };
      const before = JSON.stringify(draft);
      const active = role.is_active && !role.is_deleted;
      const options = { vessel: ["ship", "vessel"].includes(role.roletype?.trim().toLowerCase()),
        operationalFitness: !!permissions[sourceMenu("vessel") ?? ""]?.canview &&
          !!permissions[sourceMenu("vessel database") ?? ""]?.canview };
      const comparison = nodes.filter(n => n.kind !== "heading" && n.kind !== "mirror").map(node => {
        const actions = CASCADE_ACTIONS.map(action => {
          let old: boolean;
          if (node.kind === "menu") old = !!permissions[node.id]?.[`can${action}`];
          else {
            const source = node.kind === "recruitment"
              ? menus.filter(m => m.parentMenu === node.source).some(m => permissions[m.muid]?.[`can${action}`])
              : !!permissions[node.source ?? ""]?.[`can${action}`];
            old = (source || (node.id === FITNESS_RESOURCE && action === "view" && options.operationalFitness)) &&
              !(node.kind==="personal"?(draft.personal??[]):draft[node.kind]).some(d => d.resource === node.id && d.action === action);
            if (node.kind !== "recruitment" && options.vessel && action !== "view") old = false;
            if (node.kind === "briefing" && action !== "view" && draft.briefing.some(d => d.action === "view")) old = false;
            if (node.kind === "personal" && action !== "view" && draft.personal?.some(d => d.action === "view")) old = false;
          }
          const next = cascadeValue(node, action, draft, roots, options);
          assert.equal(next, old, `STOP: effective editor action changed at ${node.label} ${action}`);
          return { action, before: !!active && old, after: !!active && next };
        });
        return { resource: node.id, label: node.label, actions };
      });
      nodes.filter(n => n.kind === "menu" && n.children.length).forEach(node =>
        cascadeMarker(node, roots, draft, options, new Set()));
      assert.equal(JSON.stringify(draft), before, "STOP: loading/rendering mutated configured permissions");
      return { role: role.assigned_role, roleId: role.ruid, comparedCells: comparison.length * 4,
        gains: 0, losses: 0, configuredBytesUnchanged: true, comparison };
    });
    await db.query("ROLLBACK");
    const report = { at: new Date().toISOString(), roles: rows, gains: 0, losses: 0,
      comparedCells: rows.reduce((sum, role) => sum + role.comparedCells, 0), writes: 0,
      note: "Editor-effective projections, including inactive-role suppression. Server enforcement is untouched; no click/save was performed." };
    await fs.writeFile(`${out}/effective-actions.json`, JSON.stringify(report, null, 2));
    console.log(`PASS unchanged initial effective actions: ${rows.length} roles, ${report.comparedCells} cells, 0 gains, 0 losses, 0 writes.`);
  } finally { db.release(); }
} finally { await pool.end(); }
