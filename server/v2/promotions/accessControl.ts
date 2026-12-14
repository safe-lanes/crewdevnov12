import type { Request } from "express";
import { sql } from "drizzle-orm";
import { resolveRequestRole, type ResolvedRole } from "../auth/roleResolutionService";
import { resolveTrustedVesselScope } from "../company-forms/trustedPrincipalService";
import {
  PROMOTION_CHECKLIST_AREAS,
  PROMOTION_REVIEW_PARTS,
  effectivePromotionChecklistRights,
  effectivePromotionReviewSectionRights,
  noPromotionSectionRights,
  type PromotionChecklistAccessMap,
  type PromotionReviewSectionAccessMap,
  type PromotionSectionDenial,
} from "../../../shared/promotion-section-permissions";

export interface RolePromotionSectionState {
  reviewSource: {
    view: boolean;
    create: boolean;
    edit: boolean;
    delete: boolean;
  };
  checklistSource: {
    view: boolean;
  };
  denies: PromotionSectionDenial[];
}

export async function rolePromotionSectionPermissions(
  tx: any,
  roleId: string,
): Promise<RolePromotionSectionState> {
  const menuRows = (await tx.execute(sql`
    SELECT
      lower(btrim(m.name)) AS name,
      lower(btrim(COALESCE(m.route, ''))) AS route,
      a.canview,
      a.cancreate,
      a.canedit,
      a.candelete
    FROM adm_roleaccess_ac a
    JOIN adm_menumaster_ac m
      ON m.muid = a.menu_id
      AND m.is_active = true
      AND COALESCE(m.is_deleted, false) = false
    WHERE a.role_id = ${roleId}
      AND COALESCE(a.is_deleted, false) = false
      AND (
        lower(btrim(COALESCE(m.route, ''))) IN ('/promotions', '/promotions/all')
        OR lower(btrim(m.name)) IN ('promotions', 'promotions all')
      )
  `)).rows as Array<{
    name: string;
    route: string;
    canview: boolean;
    cancreate: boolean;
    canedit: boolean;
    candelete: boolean;
  }>;

  const singleByRouteOrName = (route: string, fallbackName: string) => {
    const byRoute = menuRows.filter((r) => r.route === route);
    if (byRoute.length === 1) return byRoute[0];
    if (byRoute.length > 1) return null;
    const byName = menuRows.filter((r) => r.name === fallbackName);
    return byName.length === 1 ? byName[0] : null;
  };

  const modRow = singleByRouteOrName("/promotions", "promotions");
  const allRow = singleByRouteOrName("/promotions/all", "promotions all");
  const moduleView = modRow?.canview === true;

  let denies: PromotionSectionDenial[] = [];
  try {
    denies = (await tx.execute(sql`
      SELECT resource_key AS resource, action
      FROM adm_promotion_section_overrides
      WHERE role_id = ${roleId}
      ORDER BY resource_key, action
    `)).rows;
  } catch (err: any) {
    if (err?.code !== "42P01") throw err;
    denies = [];
  }

  return {
    reviewSource: {
      view: moduleView,
      create: moduleView && allRow?.cancreate === true,
      edit: moduleView && allRow?.canedit === true,
      delete: moduleView && allRow?.candelete === true,
    },
    checklistSource: {
      view: moduleView,
    },
    denies,
  };
}

export async function resolveEffectivePromotionPermissionsForRole(
  tx: any,
  roleId: string,
  isShipUser: boolean,
): Promise<{
  sections: PromotionReviewSectionAccessMap;
  checklist: PromotionChecklistAccessMap;
  denies: PromotionSectionDenial[];
}> {
  const { reviewSource, checklistSource, denies } = await rolePromotionSectionPermissions(tx, roleId);
  const sections = {} as PromotionReviewSectionAccessMap;
  for (const part of PROMOTION_REVIEW_PARTS) {
    sections[part] = effectivePromotionReviewSectionRights(
      {
        moduleView: reviewSource.view,
        allCreate: reviewSource.create,
        allEdit: reviewSource.edit,
        allDelete: reviewSource.delete,
      },
      denies,
      part,
      { isShipUser },
    );
  }
  const checklist = {} as PromotionChecklistAccessMap;
  for (const area of PROMOTION_CHECKLIST_AREAS) {
    checklist[area] = effectivePromotionChecklistRights(checklistSource.view, denies, area);
  }
  return { sections, checklist, denies };
}

export class PromotionsAccessError extends Error {
  public readonly status: number;
  constructor(status: number, message = "You do not have permission to perform this action.") {
    super(message);
    this.name = "PromotionsAccessError";
    this.status = status;
  }
}

export interface PromotionsActorPermissions {
  ok: boolean;
  masterUserId: number | null;
  roleId: string | null;
  roleName: string;
  roleType: string;
  isShipUser: boolean;
  isOfficeUser: boolean;
  actorUuid: string | null;
  actorLogin: string | null;
  promotionsView: boolean;
  dashboardView: boolean;
  allCreate: boolean;
  allEdit: boolean;
  allDelete: boolean;
  canBackfill: boolean;
  vesselScope: string[];
  sections: PromotionReviewSectionAccessMap;
  checklist: PromotionChecklistAccessMap;
}

declare global {
  namespace Express {
    interface Request {
      promotionsPermissions?: PromotionsActorPermissions;
    }
  }
}

function normalizeText(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function extractJwtVesselScope(req: Request): string[] | null {
  const raw = (req.user as any)?.vessels;
  if (raw === undefined || raw === null) return null;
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

async function resolvePromotionsVesselScope(
  req: Request,
  role: ResolvedRole,
  db: any,
): Promise<string[]> {
  const userRows = (await db.execute(sql`
    SELECT vessel_ids AS "vesselIds"
    FROM master_users
    WHERE id = ${role.masterUserId}
    LIMIT 1
  `)).rows as Array<{ vesselIds: string | null }>;

  const rawVesselIds = userRows[0]?.vesselIds ?? null;
  const jwtVessels = extractJwtVesselScope(req);

  if (rawVesselIds && rawVesselIds.trim().length > 0) {
    const trusted = await resolveTrustedVesselScope(role.masterUserId, db);
    if (!trusted || trusted.length === 0) return [];
    if (jwtVessels !== null) {
      const jwtSet = new Set(jwtVessels);
      return trusted.filter((v) => jwtSet.has(v));
    }
    return [...trusted];
  }

  return jwtVessels ?? [];
}

async function resolveActorIdentity(
  req: Request,
  role: ResolvedRole,
  db: any,
): Promise<{ actorUuid: string | null; actorLogin: string | null }> {
  const rows = (await db.execute(sql`
    SELECT user_uuid AS "userUuid", email
    FROM master_users
    WHERE id = ${role.masterUserId}
    LIMIT 1
  `)).rows as Array<{ userUuid: string | null; email: string | null }>;
  const masterUuid = rows[0]?.userUuid?.trim() || null;
  const masterEmail = rows[0]?.email?.trim().toLowerCase() || null;
  const actorUuid = masterUuid ?? (req.user?.id != null ? String(req.user.id) : null);
  const actorLogin =
    masterEmail ??
    (typeof (req.user as any)?.email === "string" && (req.user as any).email.trim()
      ? (req.user as any).email.trim().toLowerCase()
      : actorUuid);
  return { actorUuid, actorLogin };
}

function emptyPromotionSections(): PromotionReviewSectionAccessMap {
  return {
    A1: noPromotionSectionRights(),
    A2: noPromotionSectionRights(),
    A3: noPromotionSectionRights(),
    A4: noPromotionSectionRights(),
    B: noPromotionSectionRights(),
    C: noPromotionSectionRights(),
  };
}

function emptyPromotionChecklist(): PromotionChecklistAccessMap {
  return {
    checklist: noPromotionSectionRights(),
    completed: noPromotionSectionRights(),
    comments: noPromotionSectionRights(),
    verify: noPromotionSectionRights(),
  };
}

export async function resolvePromotionsActorPermissions(
  db: any,
  req: Request,
): Promise<PromotionsActorPermissions> {
  const resolution = await resolveRequestRole(req, db);
  if (!resolution.ok) {
    return {
      ok: false,
      masterUserId: null,
      roleId: null,
      roleName: "",
      roleType: "",
      isShipUser: false,
      isOfficeUser: false,
      actorUuid: null,
      actorLogin: null,
      promotionsView: false,
      dashboardView: false,
      allCreate: false,
      allEdit: false,
      allDelete: false,
      canBackfill: false,
      vesselScope: [],
      sections: emptyPromotionSections(),
      checklist: emptyPromotionChecklist(),
    };
  }

  const role = resolution.role;
  const roleTypeLower = normalizeText(role.roleType);
  const masterUserTypeLower = normalizeText(role.masterUserType);

  const isShipUser =
    roleTypeLower === "ship" ||
    roleTypeLower === "vessel" ||
    masterUserTypeLower === "ship" ||
    masterUserTypeLower === "vessel";

  const isOfficeUser =
    !isShipUser &&
    (roleTypeLower === "office" || roleTypeLower === "sail admin") &&
    (masterUserTypeLower === "office" || masterUserTypeLower === "sail admin");

  const menuRows = (await db.execute(sql`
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
      AND lower(btrim(m.name)) IN ('promotions', 'promotions all', 'dashboard', 'admin', 'access control')
  `)).rows as Array<{
    name: string;
    route: string;
    parent_name: string;
    canview: boolean;
    cancreate: boolean;
    canedit: boolean;
    candelete: boolean;
  }>;

  const singleRow = (predicate: (r: (typeof menuRows)[number]) => boolean) => {
    const matched = menuRows.filter(predicate);
    return matched.length === 1 ? matched[0] : null;
  };

  const promotionsRow = singleRow((r) => r.name === "promotions");
  const promotionsAllRow = singleRow((r) => r.name === "promotions all");
  const dashboardRow = singleRow(
    (r) => r.name === "dashboard" && (r.route === "/dashboard" || r.parent_name === ""),
  );
  const adminRow = singleRow((r) => r.name === "admin");
  const accessControlRow = singleRow(
    (r) =>
      r.name === "access control" &&
      (r.route === "/admin/access-control" || r.parent_name === "admin"),
  );

  const promotionsView = promotionsRow?.canview === true;
  const dashboardView = dashboardRow?.canview === true;
  const allCreate = promotionsView && promotionsAllRow?.cancreate === true;
  const allEdit = promotionsView && promotionsAllRow?.canedit === true;
  const allDelete = promotionsView && promotionsAllRow?.candelete === true;
  const canBackfill =
    isOfficeUser && adminRow?.canview === true && accessControlRow?.canedit === true;

  const vesselScope = isShipUser ? await resolvePromotionsVesselScope(req, role, db) : [];
  const { actorUuid, actorLogin } = await resolveActorIdentity(req, role, db);
  const { sections, checklist } = await resolveEffectivePromotionPermissionsForRole(
    db,
    role.roleId,
    isShipUser,
  );

  return {
    ok: true,
    masterUserId: role.masterUserId,
    roleId: role.roleId,
    roleName: role.roleName,
    roleType: role.roleType,
    isShipUser,
    isOfficeUser,
    actorUuid,
    actorLogin,
    promotionsView,
    dashboardView,
    allCreate,
    allEdit,
    allDelete,
    canBackfill,
    vesselScope,
    sections,
    checklist,
  };
}

/**
 * Strict currently-OnBoard predicate matching Appraisals:
 * is_current = true, assignment_type = 'OnBoard', not deleted, empty sign_off_date,
 * vessel_uuid in actor's vessel scope, and non-deleted crew_members_v2 row.
 */
export async function getCurrentlyOnboardCrewIdentifiers(
  db: any,
  vesselUuids: string[],
): Promise<Set<string>> {
  const result = new Set<string>();
  if (!vesselUuids || vesselUuids.length === 0) return result;
  const vesselSqlList = sql.join(
    vesselUuids.map((v) => sql`${v}`),
    sql`, `,
  );
  const rows = (await db.execute(sql`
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
  db: any,
  crewMemberId: string | null | undefined,
  vesselUuids: string[],
): Promise<boolean> {
  if (!crewMemberId || !vesselUuids || vesselUuids.length === 0) return false;
  const vesselSqlList = sql.join(
    vesselUuids.map((v) => sql`${v}`),
    sql`, `,
  );
  const rows = (await db.execute(sql`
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

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

function canonicalJsonString(raw: unknown, fallback: unknown): string {
  if (raw === undefined || raw === null || raw === "") {
    return JSON.stringify(canonicalizeValue(fallback));
  }
  if (typeof raw === "string") {
    try {
      return JSON.stringify(canonicalizeValue(JSON.parse(raw)));
    } catch {
      return JSON.stringify(raw.trim());
    }
  }
  return JSON.stringify(canonicalizeValue(raw));
}

function normStr(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function normStatus(value: unknown): string {
  return normStr(value).toLowerCase().replace(/\s+/g, "_");
}

function normStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      if (typeof entry === "string") return entry.trim();
      if (entry && typeof entry === "object") {
        const obj = entry as Record<string, unknown>;
        return normStr(obj.name ?? obj.vesselType ?? obj.fleetGroup);
      }
      return normStr(entry);
    })
    .filter(Boolean);
}

function parseApprovers(raw: unknown): Array<Record<string, unknown>> {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter((r) => r && typeof r === "object");
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((r) => r && typeof r === "object") : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeApproverRow(row: Record<string, unknown>) {
  return {
    id: normStr(row.id ?? row.approverUuid),
    date: normStr(row.date),
    approver: normStr(row.approver),
    status: normStr(row.status),
    approval: normStr(row.approval),
    comments: normStr(row.comments),
    isFromPartA: Boolean(row.isFromPartA),
  };
}

/**
 * Checks whether an incoming approvalData change is strictly limited to Part A's
 * "Submit for Approval" workflow (adding/preserving isFromPartA=true rows with blank
 * Part B decision fields while leaving all non-Part-A rows unchanged).
 */
export function isApprovalDataPartAOnlyChange(
  existingApprovalData: unknown,
  incomingApprovalData: unknown,
): boolean {
  const existingRows = parseApprovers(existingApprovalData).map(normalizeApproverRow);
  const incomingRows = parseApprovers(incomingApprovalData).map(normalizeApproverRow);

  if (JSON.stringify(existingRows) === JSON.stringify(incomingRows)) {
    return true;
  }

  const existingNonPartA = existingRows.filter((r) => !r.isFromPartA);
  const incomingNonPartA = incomingRows.filter((r) => !r.isFromPartA);
  if (JSON.stringify(existingNonPartA) !== JSON.stringify(incomingNonPartA)) {
    return false;
  }

  const existingPartAById = new Map(
    existingRows.filter((r) => r.isFromPartA).map((r) => [r.id, r]),
  );
  for (const row of incomingRows.filter((r) => r.isFromPartA)) {
    const prev = existingPartAById.get(row.id);
    if (prev) {
      if (
        row.status !== prev.status ||
        row.approval !== prev.approval ||
        row.comments !== prev.comments
      ) {
        return false;
      }
    } else {
      if (row.status !== "" || row.approval !== "" || row.comments !== "") {
        return false;
      }
    }
  }
  return true;
}

/**
 * Enforces that Vessel (Ship) logins cannot write Part B (Approval) or Part C (Execution)
 * fields or advance status to approved/completed. Compares against existing stored values
 * so echoing unchanged fields does not falsely trigger 403.
 */
export function assertNoShipPartBOrPartCWrites(
  existing: Record<string, any> | null,
  incoming: Record<string, any>,
): void {
  // Part B scalar/list fields
  if (
    incoming.partBNotes !== undefined &&
    normStr(incoming.partBNotes) !== normStr(existing?.partBNotes)
  ) {
    throw new PromotionsAccessError(
      403,
      "Vessel users cannot modify Part B (Approval) or Part C (Execution).",
    );
  }
  if (
    incoming.promotionConfirmed !== undefined &&
    normStr(incoming.promotionConfirmed) !== normStr(existing?.promotionConfirmed)
  ) {
    throw new PromotionsAccessError(
      403,
      "Vessel users cannot modify Part B (Approval) or Part C (Execution).",
    );
  }
  if (
    incoming.promotionTiming !== undefined &&
    normStr(incoming.promotionTiming) !== normStr(existing?.promotionTiming)
  ) {
    throw new PromotionsAccessError(
      403,
      "Vessel users cannot modify Part B (Approval) or Part C (Execution).",
    );
  }
  if (
    incoming.b2VesselTypes !== undefined &&
    JSON.stringify(normStringList(incoming.b2VesselTypes)) !==
      JSON.stringify(normStringList(existing?.b2VesselTypes))
  ) {
    throw new PromotionsAccessError(
      403,
      "Vessel users cannot modify Part B (Approval) or Part C (Execution).",
    );
  }
  if (
    incoming.b2FleetGroups !== undefined &&
    JSON.stringify(normStringList(incoming.b2FleetGroups)) !==
      JSON.stringify(normStringList(existing?.b2FleetGroups))
  ) {
    throw new PromotionsAccessError(
      403,
      "Vessel users cannot modify Part B (Approval) or Part C (Execution).",
    );
  }
  if (
    incoming.approvalData !== undefined &&
    !isApprovalDataPartAOnlyChange(existing?.approvalData, incoming.approvalData)
  ) {
    throw new PromotionsAccessError(
      403,
      "Vessel users cannot modify Part B (Approval) or Part C (Execution).",
    );
  }

  // Part C fields
  if (
    incoming.selectedPosition !== undefined &&
    normStr(incoming.selectedPosition) !== normStr(existing?.selectedPosition)
  ) {
    throw new PromotionsAccessError(
      403,
      "Vessel users cannot modify Part B (Approval) or Part C (Execution).",
    );
  }
  if (
    incoming.vesselAssigned !== undefined &&
    normStr(incoming.vesselAssigned) !== normStr(existing?.vesselAssigned)
  ) {
    throw new PromotionsAccessError(
      403,
      "Vessel users cannot modify Part B (Approval) or Part C (Execution).",
    );
  }
  if (
    incoming.promotionDate !== undefined &&
    normStr(incoming.promotionDate) !== normStr(existing?.promotionDate)
  ) {
    throw new PromotionsAccessError(
      403,
      "Vessel users cannot modify Part B (Approval) or Part C (Execution).",
    );
  }
  if (
    incoming.partCNotes !== undefined &&
    normStr(incoming.partCNotes) !== normStr(existing?.partCNotes)
  ) {
    throw new PromotionsAccessError(
      403,
      "Vessel users cannot modify Part B (Approval) or Part C (Execution).",
    );
  }

  // Part B / Part C workflow status transitions
  if (incoming.status !== undefined) {
    const nextStatus = normStatus(incoming.status);
    const prevStatus = normStatus(existing?.status);
    if ((nextStatus === "approved" || nextStatus === "completed") && nextStatus !== prevStatus) {
      throw new PromotionsAccessError(
        403,
        "Vessel users cannot modify Part B (Approval) or Part C (Execution).",
      );
    }
  }
}

/**
 * Temporary Stage 1 rule (to be replaced by Stage 2 checklist rows):
 * Returns true if a PATCH payload changes ONLY checklist data (checklistProgressData)
 * relative to the stored review, with zero changes to Part A, Part B, Part C, or status/lock fields.
 */
export function isChecklistOnlyPatch(
  existing: Record<string, any>,
  incoming: Record<string, any>,
): boolean {
  if (incoming.checklistProgressData === undefined) {
    return false;
  }

  // Reject any unexpected non-checklist key changes (ignoring client-sent auditUserUuid).
  const allowedKnownKeys = new Set([
    "checklistProgressData",
    "auditUserUuid",
    "crewMemberId",
    "promotionToRank",
    "selectedVesselTypeForA2_3b",
    "selectedVesselTypeForA23b",
    "criteriaVerifiedStatus",
    "criteriaMeetsStatus",
    "cesTestsData",
    "criteriaComments",
    "trainingNeeds",
    "approvalData",
    "selectedApproversForSubmission",
    "promotionConfirmed",
    "vesselAssigned",
    "promotionDate",
    "promotionTiming",
    "selectedPosition",
    "partANotes",
    "partBNotes",
    "partCNotes",
    "status",
    "isLockForm",
    "b2VesselTypes",
    "b2FleetGroups",
  ]);
  for (const key of Object.keys(incoming)) {
    if (incoming[key] !== undefined && !allowedKnownKeys.has(key)) {
      return false;
    }
  }

  if (
    incoming.crewMemberId !== undefined &&
    normStr(incoming.crewMemberId) !== normStr(existing.crewMemberId)
  ) {
    return false;
  }
  if (
    incoming.promotionToRank !== undefined &&
    normStr(incoming.promotionToRank) !== normStr(existing.promotionToRank)
  ) {
    return false;
  }

  const incomingVesselType =
    incoming.selectedVesselTypeForA2_3b !== undefined
      ? incoming.selectedVesselTypeForA2_3b
      : incoming.selectedVesselTypeForA23b;
  if (
    incomingVesselType !== undefined &&
    normStr(incomingVesselType) !==
      normStr(existing.selectedVesselTypeForA2_3b ?? existing.selectedVesselTypeForA23b)
  ) {
    return false;
  }

  const jsonFields: Array<{ key: string; fallback: unknown }> = [
    { key: "criteriaVerifiedStatus", fallback: {} },
    { key: "criteriaMeetsStatus", fallback: {} },
    { key: "cesTestsData", fallback: [] },
    { key: "criteriaComments", fallback: {} },
    { key: "trainingNeeds", fallback: [] },
    { key: "approvalData", fallback: [] },
    { key: "selectedApproversForSubmission", fallback: [] },
  ];
  for (const { key, fallback } of jsonFields) {
    if (
      incoming[key] !== undefined &&
      canonicalJsonString(incoming[key], fallback) !== canonicalJsonString(existing[key], fallback)
    ) {
      return false;
    }
  }

  const scalarFields = [
    "promotionConfirmed",
    "vesselAssigned",
    "promotionDate",
    "promotionTiming",
    "selectedPosition",
    "partANotes",
    "partBNotes",
    "partCNotes",
  ] as const;
  for (const key of scalarFields) {
    if (incoming[key] !== undefined && normStr(incoming[key]) !== normStr(existing[key])) {
      return false;
    }
  }

  if (incoming.status !== undefined && normStatus(incoming.status) !== normStatus(existing.status)) {
    return false;
  }
  if (incoming.isLockForm !== undefined && Boolean(incoming.isLockForm) !== Boolean(existing.isLockForm)) {
    return false;
  }
  if (
    incoming.b2VesselTypes !== undefined &&
    JSON.stringify(normStringList(incoming.b2VesselTypes)) !==
      JSON.stringify(normStringList(existing.b2VesselTypes))
  ) {
    return false;
  }
  if (
    incoming.b2FleetGroups !== undefined &&
    JSON.stringify(normStringList(incoming.b2FleetGroups)) !==
      JSON.stringify(normStringList(existing.b2FleetGroups))
  ) {
    return false;
  }

  return true;
}
