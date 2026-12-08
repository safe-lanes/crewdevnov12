// Operator-run, read-only per-screen Access Control alignment report for the six cross-module paths.
const TRACKED_MENUS = [
  "Training",
  "Crew List",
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
    SELECT a.role_id, m.name, a.canview
    FROM public.adm_roleaccess_ac a
    JOIN public.adm_menumaster_ac m ON m.muid = a.menu_id
    WHERE NOT coalesce(a.is_deleted, false)
      AND m.is_active AND NOT coalesce(m.is_deleted, false)
      AND m.name = ANY($1::text[])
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
    officeDoctorVisitsWithoutCpMedical,
    reviewRequired: missingMenus.length > 0 || ambiguousMenus.length > 0 || officeDoctorVisitsWithoutCpMedical.length > 0,
  };
}
