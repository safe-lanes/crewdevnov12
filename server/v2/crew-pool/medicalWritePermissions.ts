import type { Request } from "express";
import type { MedicalAction } from "../../../shared/crew-medical-permissions";
import { CLINICAL_MEDICAL_FIELDS, FITNESS_FIELDS, medicalCamel } from "../../../shared/crew-medical-permissions";
import { requestMedicalPermissions } from "./medicalPermissions";

/** Existing menu/category/ownership checks still run; this only narrows. */
export async function medicalWriteAllowed(
  req: Request, actions: MedicalAction[], groups: Array<"fitness" | "clinical" | "doctorVisits">,
) {
  const state = await requestMedicalPermissions(req);
  return groups.every(group => actions.every(action => state[group][action]));
}

export function medicalPayloadGroups(body: Record<string, unknown>, old?: Record<string, unknown>) {
  const groups = new Set<"fitness" | "clinical">();
  for (const [raw, value] of Object.entries(body ?? {})) {
    const key = medicalCamel(raw);
    if (["auditUserUuid", "crewUuid", "medUuid", "id"].includes(key)) continue;
    const previous = old?.[raw] ?? old?.[key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)];
    if (old && JSON.stringify(value ?? null) === JSON.stringify(previous ?? null)) continue;
    if (CLINICAL_MEDICAL_FIELDS.has(key) || key === "attachments") groups.add("clinical");
    else if (FITNESS_FIELDS.has(key)) groups.add("fitness");
    else throw Object.assign(new Error(`Unsupported Medical property: ${raw}`), { status: 400 });
  }
  return [...groups];
}
