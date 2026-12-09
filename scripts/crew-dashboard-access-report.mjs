// Operator-run, read-only per-tenant access-check report for Part A Dashboard and its two sibling dashboard endpoints.
const TRACKED_MENUS = [
  "Crew Database",
  "CP Dashboard",
  "Promotions",
  "Promotions All",
  "Dashboard",
];

const normalize = (value) => String(value ?? "").trim().toLowerCase();

export async function crewDashboardAccessReport(client) {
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

  const crewDatabaseDashboardLosses = roles
    .filter(
      (role) =>
        !(
          isValidCategory(role.roletype) &&
          hasSingleView(role.ruid, "Crew Database") &&
          hasSingleView(role.ruid, "CP Dashboard")
        ),
    )
    .map((role) => ({
      roleId: role.ruid,
      role: role.assigned_role,
      roleType: role.roletype,
      storedUserCount: userCountForRole(role.assigned_role),
      crewDatabaseView: hasSingleView(role.ruid, "Crew Database"),
      cpDashboardView: hasSingleView(role.ruid, "CP Dashboard"),
    }));

  const promotionsDashboardLosses = roles
    .filter(
      (role) =>
        !(hasAnyView(role.ruid, "Promotions") || hasAnyView(role.ruid, "Promotions All")),
    )
    .map((role) => ({
      roleId: role.ruid,
      role: role.assigned_role,
      roleType: role.roletype,
      storedUserCount: userCountForRole(role.assigned_role),
      promotionsView: hasAnyView(role.ruid, "Promotions"),
      promotionsAllView: hasAnyView(role.ruid, "Promotions All"),
    }));

  const managementDashboardRanksAsOfLosses = roles
    .filter((role) => !hasAnyView(role.ruid, "Dashboard"))
    .map((role) => ({
      roleId: role.ruid,
      role: role.assigned_role,
      roleType: role.roletype,
      storedUserCount: userCountForRole(role.assigned_role),
      dashboardView: hasAnyView(role.ruid, "Dashboard"),
    }));

  const paths = {
    crewDatabaseDashboard: {
      endpoint: "GET /api/v2/crew-pool/crew/:crewUuid/dashboard",
      requiredMenu: "Crew Database (View) + CP Dashboard (View)",
      previousGuard: "authentication-only (Part B masked emergencyContact only)",
      rolesLosingAccessCount: crewDatabaseDashboardLosses.length,
      storedUsersLosingAccessCount: crewDatabaseDashboardLosses.reduce(
        (sum, r) => sum + r.storedUserCount,
        0,
      ),
      rolesLosingAccess: crewDatabaseDashboardLosses,
    },
    promotionsDashboard: {
      endpoint: "GET /api/v2/crew-pool/crew/by-emp-no/:empNo/dashboard",
      requiredMenu: "Promotions (View) OR Promotions All (View)",
      previousGuard: "authentication-only",
      rolesLosingAccessCount: promotionsDashboardLosses.length,
      storedUsersLosingAccessCount: promotionsDashboardLosses.reduce(
        (sum, r) => sum + r.storedUserCount,
        0,
      ),
      rolesLosingAccess: promotionsDashboardLosses,
    },
    managementDashboardRanksAsOf: {
      endpoint: "POST /api/v2/crew-pool/dashboard/ranks-as-of",
      requiredMenu: "Dashboard (View)",
      previousGuard: "authentication-only",
      rolesLosingAccessCount: managementDashboardRanksAsOfLosses.length,
      storedUsersLosingAccessCount: managementDashboardRanksAsOfLosses.reduce(
        (sum, r) => sum + r.storedUserCount,
        0,
      ),
      rolesLosingAccess: managementDashboardRanksAsOfLosses,
    },
  };

  return {
    missingMenus,
    ambiguousMenus,
    paths,
    reviewRequired:
      missingMenus.length > 0 ||
      ambiguousMenus.length > 0 ||
      crewDatabaseDashboardLosses.some((r) => r.storedUserCount > 0) ||
      promotionsDashboardLosses.some((r) => r.storedUserCount > 0) ||
      managementDashboardRanksAsOfLosses.some((r) => r.storedUserCount > 0),
  };
}
