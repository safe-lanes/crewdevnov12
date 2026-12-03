import { AsyncLocalStorage } from "node:async_hooks";
import type { RequestHandler } from "express";
import { getTableColumns, sql, type SQL } from "drizzle-orm";
import { crewPreJoiningMedicals, crewMedicalAttachments } from "../../../shared/v2/crew-pool/schema";
import { CLINICAL_MEDICAL_FIELDS, FITNESS_RESOURCE } from "../../../shared/crew-medical-permissions";
import { requestMedicalPermissions } from "./medicalPermissions";

type State = Awaited<ReturnType<typeof requestMedicalPermissions>>;
const scope = new AsyncLocalStorage<State>();
export const withMedicalReadState = <T>(state: State, fn: () => T): T => scope.run(state, fn);
export const currentMedicalAccess = () => scope.getStore();
export const medicalFitnessVisible = () => scope.getStore()?.fitness.view ?? true;
export const medicalClinicalVisible = () => scope.getStore()?.clinical.view ?? true;
export const medicalDoctorVisitsVisible = () => scope.getStore()?.doctorVisits.view ?? true;
export const operationalFitnessDenied = () => scope.getStore()?.denies.some(d =>
  d.resource === FITNESS_RESOURCE && d.action === "view") ?? false;
export const operationalFitnessVisible = () => !scope.getStore() ||
  (scope.getStore()!.operationalFitnessSource && !operationalFitnessDenied());
export const clinicalReadCondition = (): SQL => medicalClinicalVisible() ? sql`true` : sql`false`;
export const doctorVisitsReadCondition = (): SQL => medicalDoctorVisitsVisible() ? sql`true` : sql`false`;
export const anyMedicalReadCondition = (): SQL => medicalFitnessVisible() || medicalClinicalVisible() ? sql`true` : sql`false`;
export function medicalReadState() {
  return {
    fitness: medicalFitnessVisible() ? "Allowed" : "Restricted",
    clinical: medicalClinicalVisible() ? "Allowed" : "Restricted",
    doctorVisits: medicalDoctorVisitsVisible() ? "Allowed" : "Restricted",
  };
}

/** Correlation happens inside SQL, including for clinical-only readers. */
export function medicalAttachmentProjection() {
  if (!medicalClinicalVisible()) return sql`NULL`;
  const pairs = Object.entries(getTableColumns(crewMedicalAttachments)).flatMap(([key, column]) =>
    [sql`${key}::text`, sql.raw(`a."${column.name}"`)]);
  return sql`coalesce((SELECT jsonb_agg(jsonb_build_object(${sql.join(pairs, sql`, `)}))
    FROM crew_medical_attachments a WHERE a.med_uuid=${crewPreJoiningMedicals.medUuid}
    AND NOT coalesce(a.is_deleted,false)), '[]'::jsonb)`;
}

/** Projection is chosen before execution; denied columns never leave PostgreSQL. */
export function medicalReadColumns() {
  const columns = Object.fromEntries(Object.entries(getTableColumns(crewPreJoiningMedicals)).map(([key, column]) =>
    [key, (CLINICAL_MEDICAL_FIELDS.has(key) ? medicalClinicalVisible() : medicalFitnessVisible())
      ? column : sql`NULL`.as(column.name)]));
  // Clinical-only readers need an edit handle, not the Fitness-owned UUID.
  // The handle is not a stored Medical field and grants no authority.
  return { ...columns, clinicalRef: medicalClinicalVisible()
    ? sql`'clinical:' || md5('crew-medical-clinical:' || ${crewPreJoiningMedicals.medUuid})`
    : sql`NULL` };
}

export function legacyMedicalColumns<T extends Parameters<typeof getTableColumns>[0]>(table: T) {
  const columns = getTableColumns(table);
  return {
    ...columns,
    preJoiningMedicals: sql`crew_medical_legacy_projection(${(columns as any).preJoiningMedicals},
      ${medicalFitnessVisible()},${medicalClinicalVisible()})`,
    doctorVisits: medicalDoctorVisitsVisible() ? (columns as any).doctorVisits : sql`NULL`,
  };
}

export const medicalReadScope: RequestHandler = async (req, res, next) => {
  const path = req.path;
  // Reports and legacy aliases may use the same storage outside crew-pool.
  // Establish once per request rather than authorising candidate/crew rows.
  if (!path.startsWith("/api/")) return next();
  try {
    const state = await requestMedicalPermissions(req);
    res.set("Cache-Control", "private, no-store");
    res.set("X-Medical-Fitness", state.fitness.view ? "Allowed" : "Restricted");
    res.set("X-Medical-Clinical", state.clinical.view ? "Allowed" : "Restricted");
    res.set("X-Medical-Doctor-Visits", state.doctorVisits.view ? "Allowed" : "Restricted");
    scope.run(state, next);
  } catch (error) {
    console.error("[MedicalPermissions] Unable to establish the Medical read boundary", error);
    res.status(503).json({ error: "Medical access could not be verified." });
  }
};
