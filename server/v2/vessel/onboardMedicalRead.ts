import { and, eq, inArray, sql } from "drizzle-orm";
import { crewDoctorVisits, crewDoctorVisitsAttachments } from "../../../shared/v2/crew-pool/schema";

export const currentMedicalAssignment = (vesselUuid: string) => sql`a.vessel_uuid=${vesselUuid}
  AND a.is_current=true AND a.assignment_type='OnBoard'
  AND NOT coalesce(a.is_deleted,false) AND coalesce(a.sign_off_date,'')=''
  AND a.sign_on_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  AND a.sign_on_date <= to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC','YYYY-MM-DD')
  AND NOT coalesce(c.is_deleted,false)`;
export const medicalVisitInPeriod = sql`v.visit_date >= a.sign_on_date
  AND v.visit_date <= to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC','YYYY-MM-DD')
  AND v.visit_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  AND NOT coalesce(v.is_deleted,false)
  AND (v.recording_origin IS DISTINCT FROM 'onboard' OR
    (v.recorded_assignment_uuid=a.assign_uuid AND v.recorded_vessel_uuid=a.vessel_uuid))`;

/** Call only after the existing principal/subject boundary. Kept pure for SQL benchmarks. */
export async function readOnboardMedicalList(db: any, vesselUuid: string) {
  const crew = (await db.execute(sql`SELECT c.crew_uuid AS "crewUuid",c.first_name AS "firstName",
    c.family_name AS "familyName",a.assign_uuid AS "assignUuid",a.sign_on_date AS "signOnDate"
    FROM crew_members_v2 c JOIN crew_assignments a ON a.crew_uuid=c.crew_uuid
    WHERE ${currentMedicalAssignment(vesselUuid)}
      AND (SELECT count(*) FROM crew_assignments a2 WHERE a2.crew_uuid=c.crew_uuid AND a2.is_current
        AND a2.assignment_type='OnBoard' AND NOT coalesce(a2.is_deleted,false) AND coalesce(a2.sign_off_date,'')='')=1
    ORDER BY c.family_name,c.first_name`)).rows;
  const ids = crew.map((row: any) => row.crewUuid as string);
  const matching = ids.length ? (await db.execute(sql`SELECT v.visit_uuid FROM crew_doctor_visits v
    JOIN crew_assignments a ON a.crew_uuid=v.crew_uuid
    JOIN crew_members_v2 c ON c.crew_uuid=a.crew_uuid
    WHERE ${currentMedicalAssignment(vesselUuid)} AND ${medicalVisitInPeriod}
      AND c.crew_uuid IN (${sql.join(ids.map((id: string) => sql`${id}`), sql`,`)})`)).rows : [];
  const visitIds: string[] = matching.map((row: any) => row.visit_uuid);
  const visits = visitIds.length ? await db.select().from(crewDoctorVisits)
    .where(inArray(crewDoctorVisits.visitUuid, visitIds)) : [];
  const attachments = visitIds.length ? await db.select({
    attUuid: crewDoctorVisitsAttachments.attUuid, visitUuid: crewDoctorVisitsAttachments.visitUuid,
    fileName: crewDoctorVisitsAttachments.fileName, fileType: crewDoctorVisitsAttachments.fileType,
    fileSize: crewDoctorVisitsAttachments.fileSize,
  }).from(crewDoctorVisitsAttachments).where(and(inArray(crewDoctorVisitsAttachments.visitUuid, visitIds),
    eq(crewDoctorVisitsAttachments.isDeleted, false))) : [];
  return { crew, visits: visits.map((row: any) => ({
    ...row, editableOrigin: row.recordingOrigin === "onboard",
    attachments: attachments.filter((file: any) => file.visitUuid === row.visitUuid),
  })) };
}
