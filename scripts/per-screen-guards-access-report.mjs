// Operator-run, read-only per-screen Access Control alignment report for the six cross-module paths.
const TRACKED_MENUS = [
  "Training",
  "Crew List",
  "Crew List archived",
  "Handover",
  "Officer Matrix",
  "Planning",
  "Plan",
  "Onboard Medical",
  "Vessel",
  "CP Medical",
];

const GUARDED_PATHS = [
  { key: "trainingNeeds", endpoint: "GET /api/v2/training-needs", menu: "Training", previousGuard: "auth-only (plus borrowed Recruitment B7/Part A filter)" },
  { key: "vesselCrewListExport", endpoint: "GET /api/v2/vessel/:vesselUuid/crew-list-export", menu: "Crew List", previousGuard: "auth-only (plus borrowed Crew Database Part B mask)" },
  { key: "vesselOfficerMatrix", endpoint: "GET /api/v2/vessel/officer-matrix/:crewUuid", menu: "Officer Matrix", previousGuard: "auth-only (plus borrowed Crew Database Part B mask)" },
  { key: "vesselComplianceMatrix", endpoint: "GET/POST /api/v2/vessel/compliance/matrix/:vesselUuid*", menu: "Planning", previousGuard: "auth-only (plus borrowed Crew Database Part B mask)" },
  { key: "rotationComplianceFilter", endpoint: "POST /api/v2/rotation/crew/compliance-filter", menu: "Plan", previousGuard: "auth-only (plus borrowed Crew Database Part B mask)" },
];

export async function perScreenGuardsAccessReport(client) {
  const roles = (await client.query(`
    SELECT ruid, assigned_role, roletype
    FROM public.adm_rolemaster_ac
    WHERE is_active AND NOT coalesce(is_deleted, false)
    ORDER BY assigned_role, ruid
  `)).rows;

  const menus = (await client.query(`
    SELECT muid, name
    FROM public.adm_menumaster_ac
    WHERE is_active AND NOT coalesce(is_deleted, false)
      AND name = ANY($1::text[])
  `, [TRACKED_MENUS])).rows;

  const grants = (await client.query(`
    SELECT a.role_id, m.name, lower(btrim(coalesce(m.route, ''))) AS route,
           a.canview, a.cancreate, a.canedit, a.candelete
    FROM public.adm_roleaccess_ac a
    JOIN public.adm_menumaster_ac m ON m.muid = a.menu_id
    WHERE NOT coalesce(a.is_deleted, false)
      AND m.is_active AND NOT coalesce(m.is_deleted, false)
      AND (m.name = ANY($1::text[]) OR lower(btrim(coalesce(m.route, ''))) IN ('/vessel/crew-list', '/vessel/crew-list/handover', '/vessel/crew-list/archived'))
  `, [TRACKED_MENUS])).rows;

  const overridesInstalled = (await client.query(
    "SELECT to_regclass('public.adm_crew_medical_overrides') IS NOT NULL AS installed"
  )).rows[0].installed;
  const f2Denies = overridesInstalled ? (await client.query(`
    SELECT role_id
    FROM public.adm_crew_medical_overrides
    WHERE resource_key = 'crew_database.medical.doctor_visits' AND action = 'view'
  `)).rows : [];

  const missingMenus = TRACKED_MENUS.filter(name => !menus.some(m => m.name === name));
  const ambiguousMenus = TRACKED_MENUS.filter(name => menus.filter(m => m.name === name).length > 1);

  const hasView = (roleId, menuName) => {
    const matches = grants.filter(g => g.role_id === roleId && g.name === menuName);
    return matches.length === 1 && matches[0].canview === true;
  };
  const hasEdit = (roleId, menuName) => {
    const matches = grants.filter(g => g.role_id === roleId && g.name === menuName);
    return matches.length === 1 && matches[0].canedit === true;
  };
  const routeGrant = (roleId, route) => {
    const matches = grants.filter(g => g.role_id === roleId && g.route === route);
    return matches.length === 1 ? matches[0] : null;
  };
  const isVessel = role => ["vessel", "ship"].includes(String(role.roletype ?? "").trim().toLowerCase());

  const rolesLosingAccess = {};
  for (const pathDef of GUARDED_PATHS) {
    rolesLosingAccess[pathDef.key] = {
      endpoint: pathDef.endpoint,
      requiredMenu: `${pathDef.menu} (View)`,
      previousGuard: pathDef.previousGuard,
      roles: roles
        .filter(role => !hasView(role.ruid, pathDef.menu))
        .map(role => ({
          roleId: role.ruid,
          role: role.assigned_role,
          roleType: role.roletype,
        })),
    };
  }
  rolesLosingAccess.vesselDoctorVisits = {
    endpoint: "GET /api/v2/vessel/:vesselUuid/onboard-medical*",
    requiredMenu: "Onboard Medical (View) [+ Vessel (View) for Office]",
    previousGuard: "Onboard Medical (View) [+ Vessel (View) + borrowed F2 Doctor visits (View) for Office]",
    roles: [],
    note: "No role loses access on this path; removing the borrowed F2 check means Office access is governed solely by Onboard Medical View plus Vessel View.",
  };

  rolesLosingAccess.vesselPlanningPatch = {
    endpoint: "PATCH /api/v2/vessel/planning/:planUuid",
    requiredMenu: "Crew List (Edit) OR Planning (Edit) [+ Crew List archived (View) on fully archived rows]",
    previousGuard: "auth-only (unchecked write)",
    roles: roles
      .filter(role => !hasEdit(role.ruid, "Crew List") && !hasEdit(role.ruid, "Planning"))
      .map(role => ({
        roleId: role.ruid,
        role: role.assigned_role,
        roleType: role.roletype,
      })),
  };
  rolesLosingAccess.vesselCrewListArchived = {
    endpoint: "GET /api/v2/vessel/:vesselUuid/planning (archived rows) & archived row reads",
    requiredMenu: "Crew List archived (View)",
    previousGuard: "Crew List (View) or Planning (View)",
    roles: roles
      .filter(role => hasView(role.ruid, "Crew List") && !hasView(role.ruid, "Crew List archived"))
      .map(role => ({
        roleId: role.ruid,
        role: role.assigned_role,
        roleType: role.roletype,
      })),
    note: "Migration 0295 seeds Crew List archived View from each role's existing Crew List View so no role loses access on release; administrators can then untick it for vessel roles.",
  };

  const vesselRolesWithCrewListArchived = roles
    .filter(role => isVessel(role) && hasView(role.ruid, "Crew List archived"))
    .map(role => ({
      roleId: role.ruid,
      role: role.assigned_role,
      roleType: role.roletype,
    }));

  const shipRolesSeededByMigration0296 = roles
    .filter(role => {
      if (!isVessel(role)) return false;
      const cl = routeGrant(role.ruid, "/vessel/crew-list");
      if (!cl || cl.canview !== true) return false;
      const ho = routeGrant(role.ruid, "/vessel/crew-list/handover");
      return !ho || (!ho.canview && !ho.cancreate && !ho.canedit && !ho.candelete);
    })
    .map(role => ({
      roleId: role.ruid,
      role: role.assigned_role,
      roleType: role.roletype,
    }));

  rolesLosingAccess.vesselHandoverShip = {
    endpoint: "Vessel -> Crew List Handover column & /api/v2/vessel/planning/:planUuid/attachments*",
    requiredMenu: "Handover (/vessel/crew-list/handover) View / Create / Delete",
    previousGuard: "UI: isShipUser bypass; GET attachments: Planning View; POST/DELETE attachments: unchecked",
    roles: roles
      .filter(role => {
        if (!isVessel(role)) return false;
        const cl = routeGrant(role.ruid, "/vessel/crew-list");
        const ho = routeGrant(role.ruid, "/vessel/crew-list/handover");
        return cl?.canview === true && ho?.canview !== true;
      })
      .map(role => ({
        roleId: role.ruid,
        role: role.assigned_role,
        roleType: role.roletype,
      })),
    note: "Migration 0296 seeds Handover View, Create, and Delete for Ship roles holding Crew List View whose Handover row is all false so no Ship role loses access on release.",
  };

  rolesLosingAccess.vesselHandoverOfficeAttachments = {
    endpoint: "GET/POST/DELETE /api/v2/vessel/planning/:planUuid/attachments*",
    requiredMenu: "Handover (/vessel/crew-list/handover) View (read), Create (upload), Delete (delete)",
    previousGuard: "GET: Planning View; POST/DELETE: unchecked",
    roles: roles
      .filter(role => {
        if (isVessel(role)) return false;
        const ho = routeGrant(role.ruid, "/vessel/crew-list/handover");
        return (hasView(role.ruid, "Planning") || hasView(role.ruid, "Crew List")) && ho?.canview !== true;
      })
      .map(role => ({
        roleId: role.ruid,
        role: role.assigned_role,
        roleType: role.roletype,
      })),
    note: "Office roles are not auto-seeded by migration 0296 because their Handover column already followed Handover View.",
  };

  const officeDoctorVisitsWithoutCpMedical = roles
    .filter(role => !isVessel(role) && hasView(role.ruid, "Onboard Medical") && !hasView(role.ruid, "CP Medical"))
    .map(role => ({
      roleId: role.ruid,
      role: role.assigned_role,
      roleType: role.roletype,
      vesselView: hasView(role.ruid, "Vessel"),
      hasF2DenyOverride: f2Denies.some(d => d.role_id === role.ruid),
    }));

  return {
    missingMenus,
    ambiguousMenus,
    rolesLosingAccess,
    vesselRolesWithCrewListArchived,
    shipRolesSeededByMigration0296,
    officeDoctorVisitsWithoutCpMedical,
    reviewRequired: missingMenus.length > 0 || ambiguousMenus.length > 0 || officeDoctorVisitsWithoutCpMedical.length > 0,
  };
}
