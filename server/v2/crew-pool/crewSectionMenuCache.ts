import type { Request } from "express";
import { sql } from "drizzle-orm";
import { getDb } from "../db";

export type CrewSectionMenuRow = { menu_name: string; canview: boolean | null };

const perRequestMenuRows = new WeakMap<Request, Map<string, CrewSectionMenuRow[]>>();

/**
 * Loads the Crew Database screen-level menu `canview` rows once per HTTP request
 * for a given roleId, avoiding redundant sequential DB round trips across
 * Part C, Part D, and Part E read-scope middlewares.
 *
 * Strictly request-scoped (WeakMap keyed by `req`) and bypassed when a custom
 * `db` executor is supplied, so Access Control Save changes always take effect
 * on the very next request.
 */
export async function loadCrewSectionMenuRows(
  req: Request,
  roleId: string,
  db?: any,
): Promise<CrewSectionMenuRow[]> {
  if (!db) {
    const cached = perRequestMenuRows.get(req)?.get(roleId);
    if (cached) return cached;
  }

  const conn = db ?? getDb();
  const rows = (
    await conn.execute(sql`SELECT lower(btrim(m.name)) AS menu_name, a.canview
      FROM adm_roleaccess_ac a
      JOIN adm_menumaster_ac m ON m.muid = a.menu_id AND m.is_active = true AND NOT coalesce(m.is_deleted, false)
      JOIN adm_rolemaster_ac r ON r.ruid = a.role_id AND r.is_active = true AND NOT coalesce(r.is_deleted, false)
      WHERE a.role_id = ${roleId}
        AND NOT coalesce(a.is_deleted, false)
        AND lower(btrim(m.name)) IN (
          'crew database',
          'cp travel id documents',
          'cp training certificates',
          'cp sea service',
          'appraisals'
        )`)
  ).rows as CrewSectionMenuRow[];

  if (!db) {
    let byRole = perRequestMenuRows.get(req);
    if (!byRole) {
      byRole = new Map();
      perRequestMenuRows.set(req, byRole);
    }
    byRole.set(roleId, rows);
  }

  return rows;
}
