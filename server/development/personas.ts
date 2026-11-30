import type { Request, RequestHandler } from "express";
import { eq } from "drizzle-orm";
import { getDb } from "../v2/db";
import { masterUsers, masterVessels } from "../../shared/schema";
import { isAnonymousDevelopmentBypassEnabled } from "../config/authentication.mjs";
import { resolveRequestRole } from "../v2/auth/roleResolutionService";
import { MastersRepository } from "../v2/masters/repositories/mastersRepository";

async function trustedPersonaRole(user: typeof masterUsers.$inferSelect, db: ReturnType<typeof getDb>) {
  if (!user.userUuid || !["Office", "Ship"].includes(user.userType ?? "")) return null;
  // The actor type comes from master data, never from the unsigned token.
  // Use exactly the same active/unique role resolution as authenticated requests.
  const resolution = await resolveRequestRole({
    user: { id: user.id, userType: user.userType },
  } as Request, db);
  return resolution.ok ? resolution.role : null;
}

// No writes or new authentication mode: this directory is reachable only under
// the very same opt-in decision as the existing anonymous development bypass.
export async function listDevelopmentPersonas() {
  const db = getDb();
  const users = await db.select().from(masterUsers);
  const vessels = await db.select().from(masterVessels);
  const personas = [];
  for (const user of users as Array<typeof masterUsers.$inferSelect>) {
    const role = await trustedPersonaRole(user, db);
    if (!role) continue;
    // Exactly the production middleware's persisted master-user vessel lookup.
    // The picker must not invent a scope from a vessel clicked in the browser.
    const vesselUuids = new Set<string>(user.userType === "Ship"
      ? await new MastersRepository().findVesselUuidsByUserId(user.id) : []);
    const myVessels = user.userType === "Ship" ? vessels
      .filter((vessel: typeof masterVessels.$inferSelect) => vessel.vesselUuid && vesselUuids.has(vessel.vesselUuid))
      .map((vessel: typeof masterVessels.$inferSelect) => ({
        vesselId: vessel.vesselUuid!, vessel: vessel.vessel, imoNumber: vessel.imoNumber ?? "",
      })) : [];
    personas.push({
      masterUserId: user.id, userUuid: user.userUuid,
      name: user.fullname || [user.firstname, user.lastname].filter(Boolean).join(" "),
      firstname: user.firstname || "", lastname: user.lastname || "",
      designation: user.designation || "", role: role.roleName,
      roleId: role.roleId, userType: user.userType!,
      myVessels,
    });
  }
  return personas.sort((a: { role: string; name: string }, b: { role: string; name: string }) =>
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
  if (!user) return null;
  const role = await trustedPersonaRole(user, db);
  if (!role) return null;
  return {
    id: user.id, userUuid: user.userUuid, name: user.fullname || [user.firstname, user.lastname].filter(Boolean).join(" "),
    firstname: user.firstname, lastname: user.lastname, designation: user.designation,
    role: role.roleName, roleId: role.roleId, userType: user.userType, domain: "", vessels: [],
  };
}
