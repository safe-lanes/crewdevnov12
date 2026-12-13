import { AccessControlRepository } from "../repositories/accessControlRepository";
import { readCompanyFormGrants } from "./actionPermissionsService";
import { getDb } from "../../db";
import { resolveEffectivePromotionPermissionsForRole } from "../../promotions/accessControl";
import { applyAuditUser } from "../utils/auditUser";
import type { AdmMenuMasterAc, InsertAdmMenuMasterAc, AdmRoleMasterAc, InsertAdmRoleMasterAc, AdmRoleAccessAc } from "../../../../shared/v2/admin/types";

const accessControlRepo = new AccessControlRepository();

export const accessControlService = {
  async getAllMenus(): Promise<AdmMenuMasterAc[]> {
    return accessControlRepo.findAllMenus();
  },

  async getMenuByUuid(muid: string): Promise<AdmMenuMasterAc> {
    const record = await accessControlRepo.findMenuByUuid(muid);
    if (!record) throw new Error(`Menu not found: ${muid}`);
    return record;
  },

  async createMenu(data: Omit<InsertAdmMenuMasterAc, "muid">): Promise<AdmMenuMasterAc> {
    return accessControlRepo.createMenu(applyAuditUser(data, true));
  },

  async updateMenuByUuid(muid: string, data: Partial<InsertAdmMenuMasterAc>): Promise<AdmMenuMasterAc> {
    const updated = await accessControlRepo.updateMenuByUuid(muid, applyAuditUser(data));
    if (!updated) throw new Error(`Menu not found: ${muid}`);
    return updated;
  },

  async deleteMenuByUuid(muid: string): Promise<boolean> {
    const existing = await accessControlRepo.findMenuByUuid(muid);
    if (!existing) throw new Error(`Menu not found: ${muid}`);
    return accessControlRepo.softDeleteMenuByUuid(muid);
  },

  async getAllRoles(includeInactive = false): Promise<AdmRoleMasterAc[]> {
    return accessControlRepo.findAllRoles(includeInactive);
  },

  async getRoleByUuid(ruid: string): Promise<AdmRoleMasterAc> {
    const record = await accessControlRepo.findRoleByUuid(ruid);
    if (!record) throw new Error(`Role not found: ${ruid}`);
    return record;
  },

  async createRole(data: Omit<InsertAdmRoleMasterAc, "ruid">): Promise<AdmRoleMasterAc> {
    return accessControlRepo.createRole(applyAuditUser(data, true));
  },

  async updateRoleByUuid(ruid: string, data: Partial<InsertAdmRoleMasterAc>): Promise<AdmRoleMasterAc> {
    const updated = await accessControlRepo.updateRoleByUuid(ruid, applyAuditUser(data));
    if (!updated) throw new Error(`Role not found: ${ruid}`);
    return updated;
  },

  async deleteRoleByUuid(ruid: string): Promise<boolean> {
    const existing = await accessControlRepo.findRoleByUuid(ruid);
    if (!existing) throw new Error(`Role not found: ${ruid}`);
    return accessControlRepo.softDeleteRoleByUuid(ruid);
  },

  async getPermissionsByRoleUuid(roleUuid: string): Promise<AdmRoleAccessAc[]> {
    return accessControlRepo.findPermissionsByRoleUuid(roleUuid);
  },

  async getMyPermissions(roleId: string, roleName: string, roleCategory: string = "") {
    const permissions = await accessControlRepo.findPermissionsWithMenusByRoleUuid(roleId);
    const roleTypeLower = roleCategory.trim().toLowerCase();
    const isShipUser = roleTypeLower === "ship" || roleTypeLower === "vessel";
    const promotionEffective = await resolveEffectivePromotionPermissionsForRole(
      getDb(),
      roleId,
      isShipUser,
    );
    return {
      permissions,
      roleName,
      roleId,
      roleCategory,
      companyFormGrants: await readCompanyFormGrants(roleId),
      promotionSections: promotionEffective.sections,
      promotionChecklist: promotionEffective.checklist,
    };
  },

  async savePermissions(roleUuid: string, permissions: Array<{ menuId: string; canview: boolean; cancreate: boolean; canedit: boolean; candelete: boolean }>, auditUserUuid: string | null = null): Promise<AdmRoleAccessAc[]> {
    const role = await accessControlRepo.findRoleByUuid(roleUuid);
    if (!role) throw new Error(`Role not found: ${roleUuid}`);
    return accessControlRepo.upsertPermissions(roleUuid, permissions, auditUserUuid);
  },
};
