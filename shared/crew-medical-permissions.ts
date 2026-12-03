/** Stable, deny-only Medical resources. These are not menu grants. */
export const MEDICAL_ACTIONS = ["view", "create", "edit", "delete"] as const;
export type MedicalAction = typeof MEDICAL_ACTIONS[number];
export const MEDICAL_PARTS = [
  { key: "crew_database.medical.fitness", label: "Fitness & expiry" },
  { key: "crew_database.medical.clinical", label: "Clinical details" },
  { key: "crew_database.medical.doctor_visits", label: "F2 — Doctor visits" },
] as const;
export type MedicalResource = typeof MEDICAL_PARTS[number]["key"];
export type MedicalDenial = { resource: MedicalResource; action: MedicalAction };
export type MedicalRights = Record<MedicalAction, boolean>;
export const noMedicalRights = (): MedicalRights => ({ view: false, create: false, edit: false, delete: false });
export function effectiveMedicalRights(source: MedicalRights, denies: readonly MedicalDenial[], resource: MedicalResource): MedicalRights {
  return Object.fromEntries(MEDICAL_ACTIONS.map(action =>
    [action, source[action] && !denies.some(d => d.resource === resource && d.action === action)])) as MedicalRights;
}
export const FITNESS_RESOURCE = MEDICAL_PARTS[0].key;
export const CLINICAL_RESOURCE = MEDICAL_PARTS[1].key;
export const DOCTOR_VISITS_RESOURCE = MEDICAL_PARTS[2].key;

// Exact schema partition; converted once to SQL/camel case at each boundary.
export const FITNESS_COLUMNS = [
  "id", "med_uuid", "crew_uuid", "vessel_uuid", "vessel_name", "examination_date",
  "fit_for_duty", "expiry_date", "sort_order", "created_at", "updated_at",
  "created_by_uuid", "updated_by_uuid", "is_deleted", "is_sync",
] as const;
export const CLINICAL_MEDICAL_COLUMNS = [
  "attachment_ref", "bp", "weight", "any_medication_prescribed", "clinic_hospital",
] as const;
export const medicalCamel = (column: string) => column.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
export const FITNESS_FIELDS = new Set<string>(FITNESS_COLUMNS.map(medicalCamel));
export const CLINICAL_MEDICAL_FIELDS = new Set<string>(CLINICAL_MEDICAL_COLUMNS.map(medicalCamel));
