/**
 * Crewing menu-access API for the SAIL landing page / menu dashboard
 * (GET /api/v2/admin/access-control/my-menus). Port of Technical's
 * /technical/api/access-control/my-menus with the same response shape.
 *
 * The role comes ONLY from the verified JWT `role` claim (role name), matched
 * case-insensitively against an active, non-deleted adm_rolemaster_ac.assigned_role.
 * The JWT `roleId` claim is the parent app's primary key, not our ruid, so it is ignored.
 */
import type { Request } from "express";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { admRoleMasterAc } from "../../../../shared/v2/admin/schema";
import type { ResolvedRole } from "../../auth/roleResolutionService";
import { AccessControlRepository } from "../repositories/accessControlRepository";
import { authorityFor, managementSnapshot } from "./accessControlManagement";

export type BinaryFlag = 0 | 1;

export interface CrewingMenuAccessItem {
  menuId: string;
  menuName: string;
  shortCode: string;
  displayName: string;
  iconName: string | null;
  route: string | null;
  moduleId: number;
  isMain: BinaryFlag;
  sortOrder: number | null;
  view: BinaryFlag;
  create: BinaryFlag;
  edit: BinaryFlag;
  delete: BinaryFlag;
  children: CrewingMenuAccessItem[];
}

export interface CrewingModuleAccess {
  /** true only when at least one menu (any level) has view = 1. */
  hasAccess: boolean;
  menus: CrewingMenuAccessItem[];
}

export interface CrewingMenuAccessResponse {
  scope: "crewing";
  role: { ruid: string };
  modules: CrewingModuleAccess;
}

// TODO: replace with the Crewing module id from the SAIL parent modules table.
export const CREWING_MODULE_ID = 0;

/** Landing menu (route "/"). */
const DEFAULT_MAIN_MENU_NAME = "crewing";
const ACCESS_CONTROL_MENU_NAME = "access control";
const ADMIN_MENU_NAME = "admin";

/** Lucide icon names keyed by lower-cased adm_menumaster_ac.name. */
const MENU_ICON_MAP: Readonly<Record<string, string>> = {
  crewing: "LayoutDashboard",
  recruitment: "UserPlus",
  "crew pool": "Users",
  vessel: "Ship",
  rotation: "RefreshCw",
  promotions: "TrendingUp",
  appraisals: "ClipboardCheck",
  "drugs alcohol": "FlaskConical",
  "rest hours": "Clock",
  reports: "FileText",
  admin: "Shield",
  forms: "File",
  "rank admin": "Users",
  masters: "AlignJustify",
  "admin training matrix": "Grid3x3",
  "access control": "ShieldCheck",
  "approval workflow": "Network",
  kpis: "Target",
};

export type MenuInput = {
  id: number;
  muid: string;
  name: string;
  displayName: string | null;
  route: string | null;
  parentMenu: string | null;
  sortOrder: number | null;
  isActive?: boolean | null;
  isDeleted?: boolean | null;
};

export type PermissionInput = {
  menuId: string;
  canview: boolean | null;
  cancreate: boolean | null;
  canedit: boolean | null;
  candelete: boolean | null;
  isDeleted?: boolean | null;
};

const norm = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();
const bit = (value: boolean | null | undefined): BinaryFlag => (value === true ? 1 : 0);

function compareMenuOrder(a: MenuInput, b: MenuInput): number {
  const aSort = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
  const bSort = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
  return aSort !== bSort ? aSort - bSort : a.id - b.id;
}

function hasAnyDescendantView(children: CrewingMenuAccessItem[]): boolean {
  return children.some((c) => c.view === 1 || hasAnyDescendantView(c.children));
}

/** Pure builder for the Crewing menu-access payload. */
export function buildCrewingMenuAccessResponse(params: {
  ruid: string;
  menus: MenuInput[];
  permissions: PermissionInput[];
  accessControlManagement: boolean;
}): CrewingMenuAccessResponse {
  const { ruid, permissions, accessControlManagement } = params;
  const menus = params.menus.filter((m) => m.isActive !== false && m.isDeleted !== true);

  const permsByMuid = new Map<string, PermissionInput>();
  for (const p of permissions) if (p.isDeleted !== true) permsByMuid.set(p.menuId, p);

  const muids = new Set(menus.map((m) => m.muid));
  const childrenByParent = new Map<string | null, MenuInput[]>();
  for (const m of menus) {
    const parent = m.parentMenu && muids.has(m.parentMenu) ? m.parentMenu : null;
    const bucket = childrenByParent.get(parent) ?? [];
    bucket.push(m);
    childrenByParent.set(parent, bucket);
  }

  const buildNode = (menu: MenuInput, visited: Set<string>, isTopLevel: boolean): CrewingMenuAccessItem => {
    const nextVisited = new Set(visited).add(menu.muid);
    const children = (childrenByParent.get(menu.muid) ?? [])
      .filter((c) => !nextVisited.has(c.muid))
      .sort(compareMenuOrder)
      .map((c) => buildNode(c, nextVisited, false));

    const perm = permsByMuid.get(menu.muid);
    const name = norm(menu.name);
    let view: BinaryFlag = bit(perm?.canview);
    if (isTopLevel && children.length > 0) view = hasAnyDescendantView(children) ? 1 : 0;
    // Mirror PermissionsContext.canView: Access Control follows the management grant,
    // Admin is visible to managers as well as through child access.
    if (name === ACCESS_CONTROL_MENU_NAME) view = accessControlManagement ? 1 : 0;
    if (name === ADMIN_MENU_NAME && accessControlManagement) view = 1;

    return {
      menuId: menu.muid,
      menuName: menu.name,
      shortCode: menu.name,
      displayName: menu.displayName ?? menu.name,
      iconName: MENU_ICON_MAP[name] ?? null,
      route: menu.route ?? null,
      moduleId: CREWING_MODULE_ID,
      isMain: name === DEFAULT_MAIN_MENU_NAME ? 1 : 0,
      sortOrder: menu.sortOrder ?? null,
      view,
      create: bit(perm?.cancreate),
      edit: bit(perm?.canedit),
      delete: bit(perm?.candelete),
      children,
    };
  };

  const topLevel = (childrenByParent.get(null) ?? [])
    .slice()
    .sort(compareMenuOrder)
    .map((m) => buildNode(m, new Set(), true));

  return {
    scope: "crewing",
    role: { ruid },
    modules: {
      hasAccess: hasAnyDescendantView(topLevel),
      menus: topLevel,
    },
  };
}

export type TokenRoleResolution =
  | { ok: true; ruid: string }
  | { ok: false; reason: "role_claim_missing" | "role_not_matched" | "role_ambiguous" };

/** Resolve the caller's ruid from the verified JWT `role` claim (role name). */
export async function resolveRoleFromTokenClaim(req: Request, executor?: any): Promise<TokenRoleResolution> {
  const claim = (req.user as { role?: unknown } | undefined)?.role;
  const roleName = typeof claim === "string" ? norm(claim) : "";
  if (!roleName) return { ok: false, reason: "role_claim_missing" };

  const db = executor ?? getDb();
  const roles: { ruid: string }[] = await db
    .select({ ruid: admRoleMasterAc.ruid })
    .from(admRoleMasterAc)
    .where(and(
      eq(admRoleMasterAc.isDeleted, false),
      eq(admRoleMasterAc.isActive, true),
      sql`lower(btrim(${admRoleMasterAc.assignedRole})) = ${roleName}`,
    ));

  if (roles.length === 0) return { ok: false, reason: "role_not_matched" };
  if (roles.length > 1) {
    console.error("[MenuAccess] role_ambiguous", { roleName, matchingRoleIds: roles.map((r) => r.ruid) });
    return { ok: false, reason: "role_ambiguous" };
  }
  return { ok: true, ruid: roles[0].ruid };
}

/** Same rule the UI applies (accessControlAuthority), evaluated for the claimed ruid. Fails closed. */
async function accessControlManagementFor(ruid: string): Promise<boolean> {
  try {
    const snapshot = await managementSnapshot(getDb());
    return authorityFor({ roleId: ruid } as ResolvedRole, snapshot).allowed;
  } catch (error) {
    console.error("[MenuAccess] access-control authority lookup failed", error);
    return false;
  }
}

const repo = new AccessControlRepository();

export async function getCrewingMenuAccessForRole(ruid: string): Promise<CrewingMenuAccessResponse> {
  const [menus, permissions, accessControlManagement] = await Promise.all([
    repo.findAllMenus(),
    repo.findPermissionsByRoleUuid(ruid),
    accessControlManagementFor(ruid),
  ]);
  return buildCrewingMenuAccessResponse({ ruid, menus, permissions, accessControlManagement });
}
