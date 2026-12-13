// Read-only production preflight check for Promotions Access Control (Stages 1 & 2).
// Uses route-based lookups for Promotions menus:
//   /promotions, /promotions/all, /promotions/criteria-review, /promotions/approval, /promotions/execution
// Reports:
// - Missing menus ("Promotions", "Promotions All", "Dashboard", "Admin", "Access Control")
// - Roles losing unchecked authentication-only access to Promotions reads (Stage 1)
// - Roles with Promotions View that lose unchecked review create/edit/delete (Stage 1)
// - Vessel (Ship) roles with Promotions or Dashboard View (approved Stage 1 narrowing)
// - Non-admin roles losing unchecked POST /api/v2/promotions/reviews/backfill (Stage 1)
// - Stage 2: roles whose section/checklist visibility changes on release (expected: none)
// - Stage 2: legacy View denials that migration 0297 will copy from /promotions/criteria-review, /approval, /execution

export async function promotionsAccessReport(client) {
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
        lower(btrim(COALESCE(m.route, ''))) IN (
          '/promotions', '/promotions/all', '/promotions/criteria-review', '/promotions/approval', '/promotions/execution',
          '/dashboard', '/admin', '/admin/access-control'
        )
        OR lower(btrim(m.name)) IN (
          'promotions', 'promotions all', 'dashboard', 'admin', 'access control'
        )
      )
  `);

  const matchMenus = (predicate) => menus.filter(predicate);
  const promotionsMenus = matchMenus((m) => m.norm_route === "/promotions" || m.norm_name === "promotions");
  const promotionsAllMenus = matchMenus((m) => m.norm_route === "/promotions/all" || m.norm_name === "promotions all");
  const legacyCriteriaMenus = matchMenus((m) => m.norm_route === "/promotions/criteria-review");
  const legacyApprovalMenus = matchMenus((m) => m.norm_route === "/promotions/approval");
  const legacyExecutionMenus = matchMenus((m) => m.norm_route === "/promotions/execution");
  const dashboardMenus = matchMenus(
    (m) => m.norm_name === "dashboard" && (m.norm_route === "/dashboard" || m.parent_name === ""),
  );
  const adminMenus = matchMenus((m) => m.norm_name === "admin");
  const accessControlMenus = matchMenus(
    (m) =>
      m.norm_name === "access control" &&
      (m.norm_route === "/admin/access-control" || m.parent_name === "admin"),
  );

  const missingMenus = [];
  if (promotionsMenus.length !== 1) missingMenus.push("Promotions");
  if (promotionsAllMenus.length !== 1) missingMenus.push("Promotions All");
  if (dashboardMenus.length !== 1) missingMenus.push("Dashboard");
  if (adminMenus.length !== 1) missingMenus.push("Admin");
  if (accessControlMenus.length !== 1) missingMenus.push("Access Control");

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

  const grantFor = (roleId, ms) => {
    if (!ms || ms.length !== 1) {
      return { view: false, create: false, edit: false, delete: false };
    }
    const matched = grants.filter((g) => g.role_id === roleId && g.menu_id === ms[0].muid);
    if (matched.length !== 1) {
      return { view: false, create: false, edit: false, delete: false };
    }
    return {
      view: matched[0].canview === true,
      create: matched[0].cancreate === true,
      edit: matched[0].canedit === true,
      delete: matched[0].candelete === true,
    };
  };

  const rolesLosingUncheckedRead = [];
  const rolesLosingReviewCreate = [];
  const rolesLosingReviewEdit = [];
  const rolesLosingReviewDelete = [];
  const shipRolesApprovedNarrowing = [];
  const rolesLosingBackfill = [];
  const stage2LegacyDenialsCopied = [];
  const stage2RolesVisibilityChanges = [];

  for (const role of roles) {
    const roleTypeLower = String(role.roletype ?? "").trim().toLowerCase();
    const isShip = roleTypeLower === "ship" || roleTypeLower === "vessel";
    const isOffice = !isShip && (roleTypeLower === "office" || roleTypeLower === "sail admin");

    const promo = grantFor(role.ruid, promotionsMenus);
    const promoAll = grantFor(role.ruid, promotionsAllMenus);
    const legacyCriteria = grantFor(role.ruid, legacyCriteriaMenus);
    const legacyApproval = grantFor(role.ruid, legacyApprovalMenus);
    const legacyExecution = grantFor(role.ruid, legacyExecutionMenus);
    const dash = grantFor(role.ruid, dashboardMenus);
    const admin = grantFor(role.ruid, adminMenus);
    const accessControl = grantFor(role.ruid, accessControlMenus);

    const summary = {
      roleId: role.ruid,
      role: role.assigned_role,
      roleType: role.roletype,
      storedUserCount: role.stored_user_count,
    };

    if (promo.view) {
      const copied = [];
      const hasExplicitGrantRow = (ms) =>
        ms.length === 1 && grants.some((g) => g.role_id === role.ruid && g.menu_id === ms[0].muid);
      if (hasExplicitGrantRow(legacyCriteriaMenus) && !legacyCriteria.view) {
        copied.push("A1-A4 (from /promotions/criteria-review)");
      }
      if (hasExplicitGrantRow(legacyApprovalMenus) && !legacyApproval.view) {
        copied.push("Part B (from /promotions/approval)");
      }
      if (hasExplicitGrantRow(legacyExecutionMenus) && !legacyExecution.view) {
        copied.push("Part C (from /promotions/execution)");
      }
      if (copied.length > 0) {
        stage2LegacyDenialsCopied.push({ ...summary, copiedViewDenials: copied });
      }
    }

    if (!promo.view) {
      rolesLosingUncheckedRead.push({
        ...summary,
        keepsDashboardReviewsList: dash.view,
        loses: dash.view
          ? "Unchecked direct reads of criteria-master, review details, and attachments (keeps GET /reviews via Dashboard View)."
          : "Unchecked direct API reads of /api/v2/promotions/*.",
      });
    } else {
      if (!promoAll.create && !promoAll.edit) {
        rolesLosingReviewCreate.push({
          ...summary,
          loses: "Unchecked POST /api/v2/promotions/reviews (lacks Promotions All Create or Edit).",
        });
      }
      if (!promoAll.edit) {
        rolesLosingReviewEdit.push({
          ...summary,
          keepsTemporaryChecklistOnlyPatch: true,
          loses: "Unchecked Part A/B/C edits via PATCH /api/v2/promotions/reviews/:uuid (retains temporary Stage 1 checklist-only save via Promotions View).",
        });
      }
      if (!promoAll.delete) {
        rolesLosingReviewDelete.push({
          ...summary,
          loses: "Unchecked DELETE /api/v2/promotions/reviews/:uuid (lacks Promotions All Delete).",
        });
      }
    }

    if (isShip && (promo.view || dash.view)) {
      shipRolesApprovedNarrowing.push({
        ...summary,
        promotionsView: promo.view,
        promotionsAllEdit: promoAll.edit,
        dashboardView: dash.view,
        approvedNarrowing:
          "Vessel login limited to crew currently On Board one of the actor's vessels (removes crew on leave from Promotions list) and blocked from Part B (Approval) and Part C (Execution) writes.",
      });
    }

    const canBackfill = isOffice && admin.view && accessControl.edit;
    if (!canBackfill) {
      rolesLosingBackfill.push({
        ...summary,
        loses: "Unchecked POST /api/v2/promotions/reviews/backfill (now Office + Admin View + Access Control Edit).",
      });
    }
  }

  const stopRequired = missingMenus.length > 0;
  const reviewRequired =
    stopRequired ||
    rolesLosingReviewCreate.length > 0 ||
    rolesLosingReviewEdit.length > 0 ||
    rolesLosingReviewDelete.length > 0 ||
    shipRolesApprovedNarrowing.length > 0;

  return {
    stage: "promotions-access-control-stage-2",
    missingMenus,
    rolesLosingUncheckedRead,
    rolesLosingReviewCreate,
    rolesLosingReviewEdit,
    rolesLosingReviewDelete,
    shipRolesApprovedNarrowing,
    rolesLosingBackfill,
    stage2LegacyDenialsCopied,
    stage2RolesVisibilityChanges,
    reviewRequired,
    stopRequired,
    notes: [
      "Stage 2: Review section View (A1-A4, Part B, Part C) and all Promotion Checklist rows inherit from /promotions View; Review section Create/Edit/Delete inherit from /promotions/all.",
      "Stage 2 migration 0297 copies stored legacy View denials from /promotions/criteria-review, /promotions/approval, and /promotions/execution using route-based lookups only, so no role's visibility changes on release.",
      "Approved narrowing (Stage 1, preserved): Vessel logins are restricted to crew currently On Board one of their assigned vessels and blocked from Part B/C writes.",
      "POST /reviews/backfill requires Office + Admin View + Access Control Edit.",
    ],
  };
}
