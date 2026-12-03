import { sql } from "drizzle-orm";
import type { Request } from "express";
import {
  MEDICAL_PARTS, MEDICAL_ACTIONS, effectiveMedicalRights, noMedicalRights,
  type MedicalDenial, type MedicalRights,
} from "../../../shared/crew-medical-permissions";

export async function roleMedicalPermissions(db: any, roleId: string) {
  const grants = (await db.execute(sql`SELECT m.name,a.canview,a.cancreate,a.canedit,a.candelete
    FROM adm_roleaccess_ac a
    JOIN adm_menumaster_ac m ON m.muid=a.menu_id AND m.is_active AND NOT coalesce(m.is_deleted,false)
    JOIN adm_rolemaster_ac r ON r.ruid=a.role_id AND r.is_active AND NOT coalesce(r.is_deleted,false)
    WHERE a.role_id=${roleId} AND NOT coalesce(a.is_deleted,false)
    AND m.name IN ('CP Medical','Vessel','Vessel Database')`)).rows;
  const denies = (await db.execute(sql`SELECT resource_key AS resource, action
    FROM adm_crew_medical_overrides WHERE role_id=${roleId}
    ORDER BY resource_key,action`)).rows as MedicalDenial[];
  const single = (name: string) => {
    const rows = grants.filter((row: any) => row.name === name);
    return rows.length === 1 ? rows[0] : undefined;
  };
  const source = Object.fromEntries(MEDICAL_ACTIONS.map(action =>
    [action, single("CP Medical")?.[`can${action}`] === true])) as MedicalRights;
  return {
    source, denies,
    fitness: effectiveMedicalRights(source, denies, MEDICAL_PARTS[0].key),
    clinical: effectiveMedicalRights(source, denies, MEDICAL_PARTS[1].key),
    doctorVisits: effectiveMedicalRights(source, denies, MEDICAL_PARTS[2].key),
    operationalFitnessSource: single("Vessel")?.canview === true && single("Vessel Database")?.canview === true,
  };
}

export async function requestMedicalPermissions(req: Request, db?: any) {
  db ??= (await import("../db")).getDb();
  const { resolveRequestRole } = await import("../auth/roleResolutionService");
  const resolution = await resolveRequestRole(req, db);
  if (!resolution.ok) return {
    source: noMedicalRights(), fitness: noMedicalRights(), clinical: noMedicalRights(), doctorVisits: noMedicalRights(),
    denies: [] as MedicalDenial[], operationalFitnessSource: false,
  };
  return roleMedicalPermissions(db, resolution.role.roleId);
}
