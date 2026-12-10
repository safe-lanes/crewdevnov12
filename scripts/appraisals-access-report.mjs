// Read-only production preflight check for Appraisals Access Control (Layer a).
// Reports:
// - Missing menus ("Crewing", "Appraisals All")
// - Roles with Crewing grants but missing matching Appraisals All grants
// - Roles with Edit but without Create (starting new appraisals)
// - Existing stored AP section View denials that migration 0294 copies into adm_appraisal_section_overrides
// - Ship roles with Appraisals All Edit (server-blocked from Part G / Stage 3)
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
    SELECT muid, lower(btrim(name)) AS norm_name, name
    FROM adm_menumaster_ac
    WHERE is_active = true AND COALESCE(is_deleted, false) = false
      AND lower(btrim(name)) IN (
        'crewing', 'appraisals all', 'promotions', 'promotions all',
        'ap seafarer info', 'ap start info', 'ap competence', 'ap behavioural',
        'ap training needs', 'ap summary', 'ap office review'
      )
  `);
  const menuByName = new Map();
  for (const m of menus) {
    if (!menuByName.has(m.norm_name)) menuByName.set(m.norm_name, []);
    menuByName.get(m.norm_name).push(m);
  }
  const missingMenus = ["crewing", "appraisals all"].filter(
    (n) => (menuByName.get(n)?.length ?? 0) !== 1,
  );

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

  const grantFor = (roleId, normName) => {
    const ms = menuByName.get(normName) || [];
    if (ms.length !== 1) return { view: false, create: false, edit: false, delete: false };
    const matched = grants.filter((g) => g.role_id === roleId && g.menu_id === ms[0].muid);
    if (matched.length !== 1) return { view: false, create: false, edit: false, delete: false };
    return {
      view: matched[0].canview === true,
      create: matched[0].cancreate === true,
      edit: matched[0].canedit === true,
      delete: matched[0].candelete === true,
    };
  };

  const crewingWithoutAppraisalsAll = [];
  const editWithoutCreate = [];
  const copiedViewDenials = [];
  const shipPartGServerBlocks = [];
  const authOnlyReadGapClosed = [];
  const authOnlyPromoRecGapClosed = [];

  for (const role of roles) {
    const cr = grantFor(role.ruid, "crewing");
    const all = grantFor(role.ruid, "appraisals all");
    const promo = grantFor(role.ruid, "promotions");
    const promoAll = grantFor(role.ruid, "promotions all");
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
    if (isShip && cr.view && all.edit) {
      shipPartGServerBlocks.push({
        roleId: role.ruid,
        role: role.assigned_role,
        roleType: role.roletype,
        storedUsers: role.stored_user_count,
      });
    }
    if (!(cr.view && all.view)) {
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
    authOnlyReadGapClosedCount: authOnlyReadGapClosed.length,
    authOnlyPromoRecGapClosedCount: authOnlyPromoRecGapClosed.length,
    reviewRequired:
      missingMenus.length > 0 ||
      crewingWithoutAppraisalsAll.length > 0 ||
      editWithoutCreate.length > 0 ||
      copiedViewDenials.length > 0,
    stopRequired: missingMenus.length > 0,
    caveat:
      "Run per production tenant before release; development roles are synthetic test data. Migration 0294 copies only existing AP section View denials without modifying adm_roleaccess_ac.",
  };
}
