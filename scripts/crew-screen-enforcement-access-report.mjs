// Operator-run, read-only per-tenant access-check report for:
// - Part E (CP Sea Service)
// - Part D (CP Training Certificates, plus Appraisals caller on GET /crew/:crewUuid/training)
// - Part G history (GET /crew/:crewUuid/assignments, plus Part E1 isVesselSynced caller)
// - Promotions (GET /crew/by-emp-no/:empNo/dashboard decoupled from borrowed Crew Database View)
const TRACKED_MENUS = [
  "Crew Database",
  "CP Sea Service",
  "CP Training Certificates",
  "Appraisals",
  "Promotions",
  "Promotions All",
];

const normalize = (value) => String(value ?? "").trim().toLowerCase();

export async function crewScreenEnforcementAccessReport(client) {
  const roles = (
    await client.query(`
      SELECT ruid, assigned_role, roletype
      FROM public.adm_rolemaster_ac
      WHERE is_active AND NOT coalesce(is_deleted, false)
      ORDER BY assigned_role, ruid
    `)
  ).rows;

  const users = (
    await client.query(`
      SELECT id, user_uuid, role, user_type
      FROM public.master_users
    `)
  ).rows;

  const menus = (
    await client.query(
      `
      SELECT muid, name
      FROM public.adm_menumaster_ac
      WHERE is_active AND NOT coalesce(is_deleted, false)
        AND name = ANY($1::text[])
    `,
      [TRACKED_MENUS],
    )
  ).rows;

  const grants = (
    await client.query(
      `
      SELECT a.role_id, m.name, a.canview
      FROM public.adm_roleaccess_ac a
      JOIN public.adm_menumaster_ac m ON m.muid = a.menu_id
      WHERE NOT coalesce(a.is_deleted, false)
        AND m.is_active AND NOT coalesce(m.is_deleted, false)
        AND m.name = ANY($1::text[])
    `,
      [TRACKED_MENUS],
    )
  ).rows;

  const missingMenus = TRACKED_MENUS.filter((name) => !menus.some((m) => m.name === name));
  const ambiguousMenus = TRACKED_MENUS.filter((name) => menus.filter((m) => m.name === name).length > 1);

  const hasSingleView = (roleId, menuName) => {
    const matches = grants.filter((g) => g.role_id === roleId && g.name === menuName);
    return matches.length === 1 && matches[0].canview === true;
  };
  const hasAnyView = (roleId, menuName) =>
    grants.some((g) => g.role_id === roleId && g.name === menuName && g.canview === true);
  const userCountForRole = (roleName) =>
    users.filter((u) => normalize(u.role) === normalize(roleName)).length;
  const isValidCategory = (roleType) =>
    ["ship", "vessel", "office", "sail admin"].includes(normalize(roleType));

  const seaServiceLosses = roles
    .filter(
      (role) =>
        !(
          isValidCategory(role.roletype) &&
          hasSingleView(role.ruid, "Crew Database") &&
          hasSingleView(role.ruid, "CP Sea Service")
        ),
    )
    .map((role) => ({
      roleId: role.ruid,
      role: role.assigned_role,
      roleType: role.roletype,
      storedUserCount: userCountForRole(role.assigned_role),
      crewDatabaseView: hasSingleView(role.ruid, "Crew Database"),
      cpSeaServiceView: hasSingleView(role.ruid, "CP Sea Service"),
    }));

  const trainingCertLosses = roles
    .filter(
      (role) =>
        !(
          isValidCategory(role.roletype) &&
          hasSingleView(role.ruid, "Crew Database") &&
          hasSingleView(role.ruid, "CP Training Certificates")
        ),
    )
    .map((role) => ({
      roleId: role.ruid,
      role: role.assigned_role,
      roleType: role.roletype,
      storedUserCount: userCountForRole(role.assigned_role),
      crewDatabaseView: hasSingleView(role.ruid, "Crew Database"),
      cpTrainingCertificatesView: hasSingleView(role.ruid, "CP Training Certificates"),
      appraisalsView: hasSingleView(role.ruid, "Appraisals"),
    }));

  const briefingDenies = (
    await client.query(`
      SELECT role_id
      FROM public.adm_crew_section_overrides
      WHERE resource_key = 'briefing_debriefing'
        AND action = 'view'
        AND NOT coalesce(is_deleted, false)
    `)
  ).rows;
  const briefingDeniedRoleIds = new Set(briefingDenies.map((row) => row.role_id));

  const assignmentsHistoryLosses = roles
    .filter(
      (role) =>
        !(
          isValidCategory(role.roletype) &&
          hasSingleView(role.ruid, "Crew Database") &&
          (!briefingDeniedRoleIds.has(role.ruid) ||
            hasSingleView(role.ruid, "CP Sea Service"))
        ),
    )
    .map((role) => ({
      roleId: role.ruid,
      role: role.assigned_role,
      roleType: role.roletype,
      storedUserCount: userCountForRole(role.assigned_role),
      crewDatabaseView: hasSingleView(role.ruid, "Crew Database"),
      partGViewAllowed: hasSingleView(role.ruid, "Crew Database") && !briefingDeniedRoleIds.has(role.ruid),
      cpSeaServiceView: hasSingleView(role.ruid, "CP Sea Service"),
    }));

  const promotionsDashboardGainsWithoutCrewDatabase = roles
    .filter(
      (role) =>
        (hasAnyView(role.ruid, "Promotions") || hasAnyView(role.ruid, "Promotions All")) &&
        !hasSingleView(role.ruid, "Crew Database"),
    )
    .map((role) => ({
      roleId: role.ruid,
      role: role.assigned_role,
      roleType: role.roletype,
      storedUserCount: userCountForRole(role.assigned_role),
      promotionsView: hasAnyView(role.ruid, "Promotions"),
      promotionsAllView: hasAnyView(role.ruid, "Promotions All"),
      crewDatabaseView: false,
    }));

  const paths = {
    seaService: {
      endpoints: [
        "GET /api/v2/crew-pool/crew/:crewUuid/profile (seaService)",
        "GET /api/v2/crew-pool/crew/:crewUuid/sea-service",
        "GET /api/v2/crew-pool/crew/:crewUuid/sea-service/by-type",
        "GET /api/v2/crew-pool/crew/:crewUuid/sea-service/experience",
        "GET /api/v2/crew-pool/sea-service/attachments/:attUuid/raw",
      ],
      requiredMenu: "Crew Database (View) + CP Sea Service (View)",
      rolesLosingAccessCount: seaServiceLosses.length,
      storedUsersLosingAccessCount: seaServiceLosses.reduce((sum, r) => sum + r.storedUserCount, 0),
      rolesLosingAccess: seaServiceLosses,
    },
    trainingCertificates: {
      endpoints: [
        "GET /api/v2/crew-pool/crew/:crewUuid/profile (education, licenses, trainingCourses)",
        "GET /api/v2/crew-pool/crew/:crewUuid/education",
        "GET /api/v2/crew-pool/crew/:crewUuid/licenses",
        "GET /api/v2/crew-pool/crew/:crewUuid/licenses/expiring",
        "GET /api/v2/crew-pool/crew/:crewUuid/training (also allows Appraisals View)",
        "GET /api/v2/crew-pool/crew/:crewUuid/training/expiring",
        "GET /api/v2/crew-pool/education/attachments/:attUuid/raw",
        "GET /api/v2/crew-pool/licenses/attachments/:attUuid/raw",
        "GET /api/v2/crew-pool/training/attachments/:attUuid/raw",
      ],
      requiredMenu: "Crew Database (View) + CP Training Certificates (View) [Appraisals View also allowed on /training]",
      rolesLosingAccessCount: trainingCertLosses.length,
      storedUsersLosingAccessCount: trainingCertLosses.reduce((sum, r) => sum + r.storedUserCount, 0),
      rolesLosingAccess: trainingCertLosses,
    },
    assignmentsHistory: {
      endpoints: ["GET /api/v2/crew-pool/crew/:crewUuid/assignments"],
      requiredMenu: "Crew Database (View) + (Part G effective View OR CP Sea Service (View))",
      rolesLosingAccessCount: assignmentsHistoryLosses.length,
      storedUsersLosingAccessCount: assignmentsHistoryLosses.reduce((sum, r) => sum + r.storedUserCount, 0),
      rolesLosingAccess: assignmentsHistoryLosses,
    },
    promotionsDashboardDecoupling: {
      endpoints: ["GET /api/v2/crew-pool/crew/by-emp-no/:empNo/dashboard"],
      requiredMenu: "Promotions (View) OR Promotions All (View) only (borrowed Crew Database View removed)",
      rolesRegainingOwnScreenAccessCount: promotionsDashboardGainsWithoutCrewDatabase.length,
      storedUsersRegainingOwnScreenAccessCount: promotionsDashboardGainsWithoutCrewDatabase.reduce(
        (sum, r) => sum + r.storedUserCount,
        0,
      ),
      rolesRegainingOwnScreenAccess: promotionsDashboardGainsWithoutCrewDatabase,
    },
  };

  return {
    missingMenus,
    ambiguousMenus,
    paths,
    reviewRequired:
      missingMenus.length > 0 ||
      ambiguousMenus.length > 0 ||
      seaServiceLosses.length > 0 ||
      trainingCertLosses.length > 0 ||
      assignmentsHistoryLosses.length > 0,
  };
}
