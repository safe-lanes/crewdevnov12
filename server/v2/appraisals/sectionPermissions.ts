import type { Request } from "express";
import { sql } from "drizzle-orm";
import { resolveRequestRole } from "../auth/roleResolutionService";
import {
  APPRAISAL_PARTS,
  effectiveAppraisalSectionRights,
  noAppraisalSectionRights,
  type AppraisalPartAccessMap,
  type AppraisalPartId,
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
  allGrants: AppraisalSectionRights;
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
      allGrants: noAppraisalSectionRights(),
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

  const moduleRows = (await tx.execute(sql`
    SELECT g.canview
    FROM adm_roleaccess_ac g
    JOIN adm_menumaster_ac m
      ON m.muid = g.menu_id
      AND m.is_active = true
      AND COALESCE(m.is_deleted, false) = false
    WHERE g.role_id = ${role.roleId}
      AND COALESCE(g.is_deleted, false) = false
      AND lower(btrim(m.name)) = 'crewing'
  `)).rows;
  const moduleView = moduleRows.length === 1 && moduleRows[0].canview === true;

  const { source, denies } = await roleAppraisalSectionPermissions(tx, role.roleId);
  const allGrants: AppraisalSectionRights = {
    view: moduleView && source.view,
    create: moduleView && source.create,
    edit: moduleView && source.edit,
    delete: moduleView && source.delete,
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
    allGrants,
    sections,
  };
}
