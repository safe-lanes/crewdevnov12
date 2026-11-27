import type { RequestHandler } from "express";
import { eq } from "drizzle-orm";
import { getDb } from "../v2/db";
import { masterUsers, masterVessels } from "../../shared/schema";
import { admRoleMasterAc } from "../../shared/v2/admin/schema";
import { isAnonymousDevelopmentBypassEnabled } from "../config/authentication.mjs";

// No writes or new authentication mode: this directory is reachable only under
// the very same opt-in decision as the existing anonymous development bypass.
export async function listDevelopmentPersonas() {
  const db = getDb();
  const users = await db.select().from(masterUsers);
  const roles = await db.select().from(admRoleMasterAc);
  const vessels = await db.select().from(masterVessels);
  return users.flatMap((user: typeof masterUsers.$inferSelect) => {
    const role = roles.find((row: typeof admRoleMasterAc.$inferSelect) =>
      row.assignedRole === user.role && row.isActive && !row.isDeleted);
    if (!role || !user.userUuid || !["Office", "Ship"].includes(user.userType ?? "")) return [];
    const vesselIds = new Set((user.vesselIds ?? "").split(",").map(id => Number(id.trim())));
    const myVessels = user.userType === "Ship" ? vessels
      .filter((vessel: typeof masterVessels.$inferSelect) => vesselIds.has(vessel.id) && vessel.vesselUuid)
      .map((vessel: typeof masterVessels.$inferSelect) => ({
        vesselId: vessel.vesselUuid!, vessel: vessel.vessel, imoNumber: vessel.imoNumber ?? "",
      })) : [];
    return [{
      masterUserId: user.id, userUuid: user.userUuid,
      name: user.fullname || [user.firstname, user.lastname].filter(Boolean).join(" "),
      firstname: user.firstname || "", lastname: user.lastname || "",
      designation: user.designation || "", role: role.assignedRole,
      roleId: role.ruid, userType: user.userType!,
      myVessels,
    }];
  }).sort((a: { role: string; name: string }, b: { role: string; name: string }) =>
    a.role.localeCompare(b.role) || a.name.localeCompare(b.name));
}

export const developmentPersonas: RequestHandler = async (_req, res, next) => {
  if (!isAnonymousDevelopmentBypassEnabled()) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  try {
    res.setHeader("Cache-Control", "no-store");
    res.json(await listDevelopmentPersonas());
  } catch (error) { next(error); }
};

export async function resolveDevelopmentPersona(id: unknown) {
  if (!isAnonymousDevelopmentBypassEnabled() || !Number.isInteger(id) || Number(id) <= 0) return null;
  // Query just the selected user's authoritative fields on every request:
  // localStorage name, role, designation and UUID are never server authority.
  const db = getDb();
  const [user] = await db.select().from(masterUsers).where(eq(masterUsers.id, Number(id)));
  if (!user?.userUuid) return null;
  const [role] = await db.select().from(admRoleMasterAc).where(eq(admRoleMasterAc.assignedRole, user.role ?? ""));
  if (!role?.isActive || role.isDeleted || !["Office", "Ship"].includes(user.userType ?? "")) return null;
  return {
    id: user.id, userUuid: user.userUuid, name: user.fullname || [user.firstname, user.lastname].filter(Boolean).join(" "),
    firstname: user.firstname, lastname: user.lastname, designation: user.designation,
    role: role.assignedRole, roleId: role.ruid, userType: user.userType, domain: "", vessels: [],
  };
}
