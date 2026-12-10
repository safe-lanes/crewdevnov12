// Read-only production preflight check for Appraisals Access Control (Layer a + Vessel Crew List dual path).
// Reports:
// - Missing menus ("Crewing", "Appraisals All", "Vessel", "Vessel Database", "Crew List", "/vessel/crew-list/appraisal")
// - Roles with Crewing grants but missing matching Appraisals All grants
// - Roles with Edit but without Create (starting new appraisals on the office module path)
// - Existing stored AP section View denials that migration 0294 copies into adm_appraisal_section_overrides
// - Ship roles with Appraisal Edit (server-blocked from Part G / Stage 3)
// - Vessel/Ship roles that will lose the Crew List Appraisal column (no Appraisal View),
//   lose Add (neither Create nor Edit), or lose Save/Submit (no Edit)
// - Roles losing authentication-only access to /api/v2/appraisals and promotion-recommendations

const LEGACY_AP_MENUS = [
  { menu: "ap seafarer info", key: "appraisal.part_a" },
  { menu: "ap start info", key: "appraisal.part_b" },
  { menu: "ap competence", key: "appraisal.part_c" },
  { menu: "ap behavioural", key: "appraisal.part_d" },
  { menu: "ap training needs", key: "appraisal.part_e" },
  { menu: "ap summary", key: "appraisal.part_f" },
  { menu: "ap office review", key: "appraisal.part_g" },
];

export async function appraisalsAccessReport(client) {
  const rows = async (text, params = []) => (await client.query(text, params)).rows;
  const menus = await rows(`
    SELECT m.muid,
           lower(btrim(m.name)) AS norm_name,
           lower(btrim(COALESCE(m.route, ''))) AS norm_route,
           lower(btrim(COALESCE(p.name, ''))) AS parent_name,
           m.name
    FROM adm_menumaster_ac m
    LEFT JOIN adm_menumaster_ac p
      ON p.muid = m.parent_menu
      AND p.is_active = true
      AND COALESCE(p.is_deleted, false) = false
    WHERE m.is_active = true AND COALESCE(m.is_deleted, false) = false
      AND (
        lower(btrim(m.name)) IN (
          'crewing', 'appraisals all', 'promotions', 'promotions all', 'dashboard',
          'vessel', 'vessel database', 'crew list', 'appraisal',
          'ap seafarer info', 'ap start info', 'ap competence', 'ap behavioural',
          'ap training needs', 'ap summary', 'ap office review'
        )
        OR lower(btrim(COALESCE(m.route, ''))) = '/vessel/crew-list/appraisal'
      )
  `);

  const menuByName = new Map();
  for (const m of menus) {
    if (!menuByName.has(m.norm_name)) menuByName.set(m.norm_name, []);
    menuByName.get(m.norm_name).push(m);
  }
  const vesselAppraisalMenus = menus.filter(
    (m) =>
      m.norm_route === "/vessel/crew-list/appraisal" ||
      (m.norm_name === "appraisal" && m.parent_name === "vessel"),
  );
  const dashboardMenus = menus.filter(
    (m) => m.norm_name === "dashboard" && (m.norm_route === "/dashboard" || m.parent_name === ""),
  );

  const missingMenus = ["crewing", "appraisals all", "vessel", "vessel database", "crew list"].filter(
    (n) => (menuByName.get(n)?.length ?? 0) !== 1,
  );
  if (vesselAppraisalMenus.length !== 1) {
    missingMenus.push("/vessel/crew-list/appraisal");
  }

  const roles = await rows(`
    SELECT r.ruid, r.assigned_role, r.roletype,
           COUNT(u.id)::int AS stored_user_count
    FROM adm_rolemaster_ac r
    LEFT JOIN master_users u ON lower(btrim(u.role)) = lower(btrim(r.assigned_role))
    WHERE r.is_active = true AND COALESCE(r.is_deleted, false) = false
    GROUP BY r.ruid, r.assigned_role, r.roletype
    ORDER BY r.assigned_role
  `);

  const allMenuIds = menus.map((m) => m.muid);
  const grants = allMenuIds.length
    ? await rows(
        `SELECT role_id, menu_id, canview, cancreate, canedit, candelete
         FROM adm_roleaccess_ac
         WHERE COALESCE(is_deleted, false) = false AND menu_id = ANY($1::text[])`,
        [allMenuIds],
      )
    : [];

  const grantForMenuList = (roleId, ms) => {
    if (!ms || ms.length !== 1) return { view: false, create: false, edit: false, delete: false };
    const matched = grants.filter((g) => g.role_id === roleId && g.menu_id === ms[0].muid);
    if (matched.length !== 1) return { view: false, create: false, edit: false, delete: false };
    return {
      view: matched[0].canview === true,
      create: matched[0].cancreate === true,
      edit: matched[0].canedit === true,
      delete: matched[0].candelete === true,
    };
  };
  const grantFor = (roleId, normName) => grantForMenuList(roleId, menuByName.get(normName) || []);

  const crewingWithoutAppraisalsAll = [];
  const editWithoutCreate = [];
  const copiedViewDenials = [];
  const shipPartGServerBlocks = [];
  const vesselRolesLosingAppraisalColumn = [];
  const vesselRolesLosingAdd = [];
  const vesselRolesLosingSave = [];
  const authOnlyReadGapClosed = [];
  const authOnlyPromoRecGapClosed = [];

  for (const role of roles) {
    const cr = grantFor(role.ruid, "crewing");
    const all = grantFor(role.ruid, "appraisals all");
    const promo = grantFor(role.ruid, "promotions");
    const promoAll = grantFor(role.ruid, "promotions all");
    const dash = grantForMenuList(role.ruid, dashboardMenus);
    const vMod = grantFor(role.ruid, "vessel");
    const vDb = grantFor(role.ruid, "vessel database");
    const vList = grantFor(role.ruid, "crew list");
    const vAppr = grantForMenuList(role.ruid, vesselAppraisalMenus);
    const vesselChainView = vMod.view && vDb.view && vList.view;
    const isShip = ["ship", "vessel"].includes(String(role.roletype || "").trim().toLowerCase());

    const missingActions = ["view", "create", "edit", "delete"].filter((a) => cr[a] && !all[a]);
    if (missingActions.length > 0) {
      crewingWithoutAppraisalsAll.push({
        roleId: role.ruid,
        role: role.assigned_role,
        roleType: role.roletype,
        storedUsers: role.stored_user_count,
        missingOnAppraisalsAll: missingActions,
      });
    }
    if (cr.view && all.edit && !all.create) {
      editWithoutCreate.push({
        roleId: role.ruid,
        role: role.assigned_role,
        roleType: role.roletype,
        storedUsers: role.stored_user_count,
      });
    }
    if (all.view) {
      const deniedParts = LEGACY_AP_MENUS.filter((item) => !grantFor(role.ruid, item.menu).view).map(
        (item) => item.key,
      );
      if (deniedParts.length > 0) {
        copiedViewDenials.push({
          roleId: role.ruid,
          role: role.assigned_role,
          roleType: role.roletype,
          storedUsers: role.stored_user_count,
          deniedParts,
        });
      }
    }
    if (isShip && ((cr.view && all.edit) || (vesselChainView && vAppr.edit))) {
      shipPartGServerBlocks.push({
        roleId: role.ruid,
        role: role.assigned_role,
        roleType: role.roletype,
        storedUsers: role.stored_user_count,
      });
    }

    if (isShip) {
      const roleSummary = {
        roleId: role.ruid,
        role: role.assigned_role,
        roleType: role.roletype,
        storedUsers: role.stored_user_count,
        vesselChainView,
        appraisalRow: vAppr,
      };
      if (!(vesselChainView && vAppr.view)) {
        vesselRolesLosingAppraisalColumn.push(roleSummary);
      }
      if (!(vesselChainView && (vAppr.create || vAppr.edit))) {
        vesselRolesLosingAdd.push(roleSummary);
      }
      if (!(vesselChainView && vAppr.edit)) {
        vesselRolesLosingSave.push(roleSummary);
      }
    }

    const canReadList = (cr.view && all.view) || (vesselChainView && vAppr.view) || dash.view;
    if (!canReadList) {
      authOnlyReadGapClosed.push({
        roleId: role.ruid,
        role: role.assigned_role,
        roleType: role.roletype,
        storedUsers: role.stored_user_count,
      });
    }
    if (!(promo.view || promoAll.view || (cr.view && all.view))) {
      authOnlyPromoRecGapClosed.push({
        roleId: role.ruid,
        role: role.assigned_role,
        roleType: role.roletype,
        storedUsers: role.stored_user_count,
      });
    }
  }

  return {
    missingMenus,
    crewingWithoutAppraisalsAll,
    editWithoutCreate,
    copiedViewDenials,
    shipPartGServerBlocks,
    vesselRolesLosingAppraisalColumn,
    vesselRolesLosingAdd,
    vesselRolesLosingSave,
    authOnlyReadGapClosedCount: authOnlyReadGapClosed.length,
    authOnlyPromoRecGapClosedCount: authOnlyPromoRecGapClosed.length,
    reviewRequired:
      missingMenus.length > 0 ||
      crewingWithoutAppraisalsAll.length > 0 ||
      editWithoutCreate.length > 0 ||
      copiedViewDenials.length > 0 ||
      vesselRolesLosingAppraisalColumn.length > 0 ||
      vesselRolesLosingAdd.length > 0 ||
      vesselRolesLosingSave.length > 0,
    stopRequired: missingMenus.length > 0,
    caveat:
      "Run per production tenant before release; development roles are synthetic test data. Tick Vessel -> Crew List -> Appraisal View/Create/Edit per tenant for any listed vessel role that should keep the Appraisal column, Add, or Save/Submit.",
  };
}
