// Existing resources only. Used by server enforcement and operator reporting.
export const crewWriteFamilies = {
  documents: { menu: "CP Travel ID Documents", table: "crew_documents", key: "doc_uuid", attachment: "crew_documents_attachments" },
  visas: { menu: "CP Travel ID Documents", table: "crew_visas", key: "visa_uuid", attachment: "crew_visas_attachments" },
  education: { menu: "CP Training Certificates", table: "crew_education", key: "edu_uuid", attachment: "crew_education_attachments" },
  licenses: { menu: "CP Training Certificates", table: "crew_licenses", key: "lic_uuid", attachment: "crew_licenses_attachments" },
  training: { menu: "CP Training Certificates", table: "crew_training_courses", key: "train_uuid", attachment: "crew_training_attachments" },
  "sea-service": { menu: "CP Sea Service", table: "crew_sea_service", key: "sea_uuid", attachment: "crew_sea_service_attachments" },
  medicals: { menu: "CP Medical", table: "crew_pre_joining_medicals", key: "med_uuid", attachment: "crew_medical_attachments" },
  "doctor-visits": { menu: "CP Medical", table: "crew_doctor_visits", key: "visit_uuid", attachment: "crew_doctor_visits_attachments" },
  briefings: { menu: "Crew Database", table: "crew_briefings", key: "briefing_uuid", attachment: "crew_briefing_attachments" },
  debriefings: { menu: "Crew Database", table: "crew_debriefings", key: "debriefing_uuid", attachment: "crew_debriefing_attachments" },
  children: { menu: "Crew Database", table: "crew_children", key: "child_uuid" },
  assignments: { menu: "Crew Database", table: "crew_assignments", key: "assign_uuid" },
};

export const crewWriteMenus = ["Crew Database", "CP Dashboard", "CP Travel ID Documents",
  "CP Training Certificates", "CP Sea Service", "CP Medical", "Terminated"];

export const crewSingletons = {
  personal: "crew_personal_details", address: "crew_addresses",
  family: "crew_family_info", "next-of-kin": "crew_next_of_kin",
};

export function vesselClassified(roleType, masterType) {
  return [roleType, masterType].some(value => ["ship", "vessel"].includes(String(value ?? "").trim().toLowerCase()));
}

// These POSTs calculate/read/export only. They keep their existing read policy.
export function crewReadOnlyRequest(method, path) {
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return true;
  return method === "POST" && (
    path === "/dashboard/ranks-as-of" || path === "/transfer/validate" ||
    path === "/crew-export-details" ||
    path === "/import/validate" || /^\/crew-name-match\/(inspect|report)$/.test(path) ||
    /^\/attachment-converter\/(analyze|convert)$/.test(path));
}
