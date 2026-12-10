import type { Request } from "express";
import { sql } from "drizzle-orm";
import { resolveRequestRole } from "../auth/roleResolutionService";
import {
  APPRAISAL_PARTS,
  effectiveAppraisalSectionRights,
  noAppraisalSectionRights,
  type AppraisalPartAccessMap,
  type AppraisalPartId,
  type AppraisalSectionAction,
  type AppraisalSectionDenial,
  type AppraisalSectionRights,
} from "../../../shared/appraisal-section-permissions";

export interface RoleAppraisalSectionState {
  source: AppraisalSectionRights;
  denies: AppraisalSectionDenial[];
}

export interface AppraisalActorPermissions {
  ok: boolean;
  roleId: string | null;
  roleType: string;
  isShipUser: boolean;
  moduleView: boolean;
  dashboardView: boolean;
  moduleGrants: AppraisalSectionRights;
  vesselGrants: AppraisalSectionRights;
  allGrants: AppraisalSectionRights;
  vesselScope: string[];
  sections: AppraisalPartAccessMap;
}

const emptySections = (): AppraisalPartAccessMap => ({
  A: noAppraisalSectionRights(),
  B: noAppraisalSectionRights(),
  C: noAppraisalSectionRights(),
  D: noAppraisalSectionRights(),
  E: noAppraisalSectionRights(),
  F: noAppraisalSectionRights(),
  G: noAppraisalSectionRights(),
});

function extractVesselScope(req: Request): string[] {
  const raw = (req.user as any)?.vessels;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export async function roleAppraisalSectionPermissions(
  tx: any,
  roleId: string,
): Promise<RoleAppraisalSectionState> {
  const grants = (await tx.execute(sql`
    SELECT lower(btrim(m.name)) AS name, a.canview, a.cancreate, a.canedit, a.candelete
    FROM adm_roleaccess_ac a
    JOIN adm_menumaster_ac m
      ON m.muid = a.menu_id
      AND m.is_active = true
      AND COALESCE(m.is_deleted, false) = false
    WHERE a.role_id = ${roleId}
      AND COALESCE(a.is_deleted, false) = false
      AND lower(btrim(m.name)) = 'appraisals all'
  `)).rows;

  const row = grants.length === 1 ? grants[0] : null;
  const source: AppraisalSectionRights = {
    view: row?.canview === true,
    create: row?.cancreate === true,
    edit: row?.canedit === true,
    delete: row?.candelete === true,
  };

  const denies: AppraisalSectionDenial[] = (await tx.execute(sql`
    SELECT resource_key AS resource, action
    FROM adm_appraisal_section_overrides
    WHERE role_id = ${roleId}
    ORDER BY resource_key, action
  `)).rows;

  return { source, denies };
}

export async function resolveAppraisalActorPermissions(
  tx: any,
  req: Request,
): Promise<AppraisalActorPermissions> {
  const resolution = await resolveRequestRole(req, tx);
  if (!resolution.ok) {
    return {
      ok: false,
      roleId: null,
      roleType: "",
      isShipUser: false,
      moduleView: false,
      dashboardView: false,
      moduleGrants: noAppraisalSectionRights(),
      vesselGrants: noAppraisalSectionRights(),
      allGrants: noAppraisalSectionRights(),
      vesselScope: [],
      sections: emptySections(),
    };
  }

  const role = resolution.role;
  const roleTypeLower = role.roleType.trim().toLowerCase();
  const masterUserTypeLower = role.masterUserType.trim().toLowerCase();
  const isShipUser =
    roleTypeLower === "ship" ||
    roleTypeLower === "vessel" ||
    masterUserTypeLower === "ship" ||
    masterUserTypeLower === "vessel";

  const menuRows = (await tx.execute(sql`
    SELECT
      lower(btrim(m.name)) AS name,
      lower(btrim(COALESCE(m.route, ''))) AS route,
      lower(btrim(COALESCE(p.name, ''))) AS parent_name,
      g.canview,
      g.cancreate,
      g.canedit,
      g.candelete
    FROM adm_roleaccess_ac g
    JOIN adm_menumaster_ac m
      ON m.muid = g.menu_id
      AND m.is_active = true
      AND COALESCE(m.is_deleted, false) = false
    LEFT JOIN adm_menumaster_ac p
      ON p.muid = m.parent_menu
      AND p.is_active = true
      AND COALESCE(p.is_deleted, false) = false
    WHERE g.role_id = ${role.roleId}
      AND COALESCE(g.is_deleted, false) = false
      AND (
        lower(btrim(m.name)) IN ('crewing', 'dashboard', 'vessel', 'vessel database', 'crew list', 'appraisal')
        OR lower(btrim(COALESCE(m.route, ''))) = '/vessel/crew-list/appraisal'
      )
  `)).rows as Array<{
    name: string;
    route: string;
    parent_name: string;
    canview: boolean;
    cancreate: boolean;
    canedit: boolean;
    candelete: boolean;
  }>;

  const singleCanView = (name: string) => {
    const matched = menuRows.filter((r) => r.name === name);
    return matched.length === 1 && matched[0].canview === true;
  };

  const moduleView = singleCanView("crewing");
  const dashboardView = menuRows.some(
    (r) => r.name === "dashboard" && (r.route === "/dashboard" || r.parent_name === "") && r.canview === true,
  );

  // Path 2: Vessel -> Vessel Database -> Crew List -> Appraisal (/vessel/crew-list/appraisal)
  const vesselChainView =
    singleCanView("vessel") &&
    singleCanView("vessel database") &&
    singleCanView("crew list");

  const vesselAppraisalRows = menuRows.filter(
    (r) =>
      r.route === "/vessel/crew-list/appraisal" ||
      (r.name === "appraisal" && r.parent_name === "vessel"),
  );
  const vesselRow = vesselAppraisalRows.length === 1 ? vesselAppraisalRows[0] : null;
  const vesselGrants: AppraisalSectionRights = {
    view: vesselChainView && vesselRow?.canview === true,
    // On the vessel path, Add accepts Create or Edit because onboard users start and fill in an appraisal in one sitting.
    create: vesselChainView && (vesselRow?.cancreate === true || vesselRow?.canedit === true),
    edit: vesselChainView && vesselRow?.canedit === true,
    delete: vesselChainView && vesselRow?.candelete === true,
  };

  const { source, denies } = await roleAppraisalSectionPermissions(tx, role.roleId);
  const moduleGrants: AppraisalSectionRights = {
    view: moduleView && source.view,
    create: moduleView && source.create,
    edit: moduleView && source.edit,
    delete: moduleView && source.delete,
  };

  // Effective base grants are the union of both authorised paths; deny-only section overrides apply on top.
  const allGrants: AppraisalSectionRights = {
    view: moduleGrants.view || vesselGrants.view,
    create: moduleGrants.create || vesselGrants.create,
    edit: moduleGrants.edit || vesselGrants.edit,
    delete: moduleGrants.delete || vesselGrants.delete,
  };

  const sections = Object.fromEntries(
    APPRAISAL_PARTS.map((part: AppraisalPartId) => [
      part,
      effectiveAppraisalSectionRights(allGrants, denies, part, { isShipUser }),
    ]),
  ) as AppraisalPartAccessMap;

  return {
    ok: true,
    roleId: role.roleId,
    roleType: role.roleType,
    isShipUser,
    moduleView,
    dashboardView,
    moduleGrants,
    vesselGrants,
    allGrants,
    vesselScope: extractVesselScope(req),
    sections,
  };
}

export function isVesselPathOnlyFor(
  actor: AppraisalActorPermissions | undefined,
  action: AppraisalSectionAction,
): boolean {
  if (!actor) return false;
  return !actor.moduleGrants[action] && actor.vesselGrants[action];
}

/**
 * Returns the set of crew identifiers (crew_uuid and emp_no) for crew members
 * currently assigned OnBoard on any of the actor's vessels.
 * Strict onboard rule: is_current=true, assignment_type='OnBoard', not deleted,
 * empty sign_off_date, vessel_uuid in actor's vessel scope.
 */
export async function getCurrentlyOnboardCrewIdentifiers(
  tx: any,
  vesselUuids: string[],
): Promise<Set<string>> {
  const result = new Set<string>();
  if (!vesselUuids || vesselUuids.length === 0) return result;
  const vesselSqlList = sql.join(
    vesselUuids.map((v) => sql`${v}`),
    sql`, `,
  );
  const rows = (await tx.execute(sql`
    SELECT c.crew_uuid AS "crewUuid", c.emp_no AS "empNo"
    FROM crew_assignments a
    JOIN crew_members_v2 c ON c.crew_uuid = a.crew_uuid
    WHERE a.vessel_uuid IN (${vesselSqlList})
      AND a.is_current = true
      AND a.assignment_type = 'OnBoard'
      AND NOT COALESCE(a.is_deleted, false)
      AND COALESCE(a.sign_off_date, '') = ''
      AND NOT COALESCE(c.is_deleted, false)
  `)).rows as Array<{ crewUuid: string | null; empNo: string | null }>;

  for (const row of rows) {
    if (row.crewUuid) result.add(row.crewUuid);
    if (row.empNo) result.add(row.empNo);
  }
  return result;
}

export async function isCrewCurrentlyOnboardInVessels(
  tx: any,
  crewMemberId: string | null | undefined,
  vesselUuids: string[],
): Promise<boolean> {
  if (!crewMemberId || !vesselUuids || vesselUuids.length === 0) return false;
  const vesselSqlList = sql.join(
    vesselUuids.map((v) => sql`${v}`),
    sql`, `,
  );
  const rows = (await tx.execute(sql`
    SELECT 1
    FROM crew_assignments a
    JOIN crew_members_v2 c ON c.crew_uuid = a.crew_uuid
    WHERE a.vessel_uuid IN (${vesselSqlList})
      AND (c.crew_uuid = ${crewMemberId} OR c.emp_no = ${crewMemberId})
      AND a.is_current = true
      AND a.assignment_type = 'OnBoard'
      AND NOT COALESCE(a.is_deleted, false)
      AND COALESCE(a.sign_off_date, '') = ''
      AND NOT COALESCE(c.is_deleted, false)
    LIMIT 1
  `)).rows;
  return rows.length > 0;
}
