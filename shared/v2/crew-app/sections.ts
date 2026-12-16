/**
 * What a crew member may change from the mobile app. The app draws its forms from this, the
 * server checks submissions against it and the office page takes its labels from it, so a field
 * that is not listed here (rank, employee number, sea service, ...) cannot be changed by crew.
 * Field names are the column names of the crew tables.
 */

export type CrewListName = "countries" | "nationalities" | "documentTypes" | "licenses" | "courses";
export type CrewSubmissionAction = "create" | "update" | "delete";
export type CrewSubmissionStatus = "pending" | "approved" | "rejected" | "withdrawn";

export interface CrewFormField {
  name: string;
  label: string;
  /** Default "text". "list" offers the values of a master list. */
  type?: "text" | "multiline" | "number" | "email" | "phone" | "day" | "choice" | "list";
  required?: boolean;
  options?: string[];
  list?: CrewListName;
  /** Chosen when a record is added; it identifies the record, so it cannot be changed later. */
  createOnly?: boolean;
  /** For dates: "past" allows up to today, "future" from today. */
  range?: "past" | "future";
}

export interface CrewSectionDefinition {
  title: string;
  /** "single": one per crew member. "many": a list of records. */
  kind: "single" | "many";
  actions: CrewSubmissionAction[];
  fields: CrewFormField[];
  /** [start field, end field, message] */
  dayOrder?: [string, string, string];
  /** Files are added to the record on approval, so only for "many" sections. */
  allowFiles?: boolean;
}

const ISSUE_FIELDS: CrewFormField[] = [
  { name: "issuingAuthority", label: "Issuing Authority" },
  { name: "issuingCountryUuid", label: "Issuing Country", type: "list", list: "countries" },
  { name: "issued", label: "Issued On", type: "day", range: "past" },
  { name: "expiry", label: "Expiry Date", type: "day" },
];
const ISSUE_ORDER: CrewSectionDefinition["dayOrder"] = [
  "issued", "expiry", "The expiry date must be after the issue date.",
];
const GENDER: CrewFormField = { name: "gender", label: "Gender", type: "choice", options: ["Male", "Female"] };
const ALL_ACTIONS: CrewSubmissionAction[] = ["create", "update", "delete"];

const sections = {
  // View only in the app. Kept so that changes sent before that still show in the history.
  particulars: {
    title: "Particulars",
    kind: "single",
    actions: [],
    fields: [
      { name: "firstName", label: "First Name", required: true },
      { name: "middleName", label: "Middle Name" },
      { name: "familyName", label: "Family Name" },
      GENDER,
      { name: "dob", label: "Date of Birth", type: "day", range: "past" },
      { name: "nationalityUuid", label: "Nationality", type: "list", list: "nationalities" },
    ],
  },
  contact: {
    title: "Address & Contact",
    kind: "single",
    actions: ["update"],
    fields: [
      { name: "countryOfResidenceUuid", label: "Country of Residence", type: "list", list: "countries" },
      { name: "nearestAirport", label: "Nearest Airport" },
      { name: "addressLine1", label: "Address Line 1" },
      { name: "addressLine2", label: "Address Line 2" },
      { name: "contactLandline", label: "Landline", type: "phone" },
      { name: "mobile", label: "Mobile", type: "phone" },
      { name: "email", label: "Email", type: "email" },
    ],
  },
  family: {
    title: "Family",
    kind: "single",
    actions: ["update"],
    fields: [
      {
        name: "maritalStatus", label: "Marital Status", type: "choice",
        options: ["Single", "Married", "Divorced", "Widowed"],
      },
      { name: "numDependentChildren", label: "Dependent Children", type: "number" },
      { name: "fatherName", label: "Father's Name" },
      { name: "motherName", label: "Mother's Name" },
      { name: "spouseFirstName", label: "Spouse First Name" },
      { name: "spouseMiddleName", label: "Spouse Middle Name" },
      { name: "spouseFamilyName", label: "Spouse Family Name" },
      { name: "spouseDob", label: "Spouse Date of Birth", type: "day", range: "past" },
    ],
  },
  "next-of-kin": {
    title: "Next of Kin",
    kind: "single",
    actions: ["update"],
    fields: [
      { name: "firstName", label: "First Name", required: true },
      { name: "middleName", label: "Middle Name" },
      { name: "familyName", label: "Family Name" },
      { name: "relationship", label: "Relationship", required: true },
      { name: "telephone", label: "Telephone", type: "phone" },
      { name: "email", label: "Email", type: "email" },
      { name: "address", label: "Address", type: "multiline" },
    ],
  },
  availability: {
    title: "Next Availability",
    kind: "single",
    actions: ["update"],
    fields: [{ name: "nextAvailability", label: "Available From", type: "day", required: true, range: "future" }],
  },
  children: {
    title: "Children",
    kind: "many",
    actions: ALL_ACTIONS,
    fields: [
      { name: "firstName", label: "First Name", required: true },
      { name: "middleName", label: "Middle Name" },
      { name: "familyName", label: "Family Name" },
      GENDER,
      { name: "dob", label: "Date of Birth", type: "day", range: "past" },
    ],
  },
  documents: {
    title: "Travel & ID Documents",
    kind: "many",
    actions: ALL_ACTIONS,
    allowFiles: true,
    dayOrder: ISSUE_ORDER,
    fields: [
      { name: "documentId", label: "Document", type: "list", list: "documentTypes", required: true, createOnly: true },
      { name: "number", label: "Document Number", required: true },
      ...ISSUE_FIELDS,
    ],
  },
  visas: {
    title: "Visas",
    kind: "many",
    actions: ALL_ACTIONS,
    allowFiles: true,
    dayOrder: ISSUE_ORDER,
    fields: [
      { name: "country", label: "Issuing Country", required: true },
      { name: "visaType", label: "Visa Type", required: true },
      { name: "serialNo", label: "Serial No." },
      { name: "issued", label: "Issued On", type: "day", range: "past" },
      { name: "expiry", label: "Expiry Date", type: "day" },
    ],
  },
  education: {
    title: "Education",
    kind: "many",
    actions: ALL_ACTIONS,
    allowFiles: true,
    fields: [
      { name: "qualifications", label: "Qualification", required: true },
      { name: "subjectsField", label: "Subjects / Field" },
      { name: "institution", label: "Institution" },
      { name: "dateOfCompletion", label: "Date of Completion", type: "day", range: "past" },
    ],
  },
  licenses: {
    title: "License & DCE",
    kind: "many",
    actions: ALL_ACTIONS,
    allowFiles: true,
    dayOrder: ISSUE_ORDER,
    fields: [
      { name: "licenseId", label: "Certificate", type: "list", list: "licenses", required: true, createOnly: true },
      { name: "certificateNo", label: "Certificate No.", required: true },
      ...ISSUE_FIELDS,
    ],
  },
  training: {
    title: "Training Courses",
    kind: "many",
    actions: ALL_ACTIONS,
    allowFiles: true,
    dayOrder: ISSUE_ORDER,
    fields: [
      { name: "courseId", label: "Training Course", type: "list", list: "courses", required: true, createOnly: true },
      { name: "certificateNo", label: "Certificate No.", required: true },
      ...ISSUE_FIELDS,
    ],
  },
  // Saved medicals cannot be edited, as on the Crew Info form.
  medicals: {
    title: "Pre Joining Medical",
    kind: "many",
    actions: ["create"],
    allowFiles: true,
    dayOrder: ["examinationDate", "expiryDate", "The expiry date must be after the examination date."],
    fields: [
      { name: "examinationDate", label: "Examination Date", type: "day", required: true, range: "past" },
      { name: "expiryDate", label: "Expiry Date", type: "day", required: true },
      { name: "clinicHospital", label: "Clinic / Hospital", required: true },
      { name: "fitForDuty", label: "Fit for Duty", type: "choice", options: ["Fit", "Unfit"], required: true },
      { name: "bp", label: "Blood Pressure" },
      { name: "weight", label: "Weight (kg)", type: "number" },
      { name: "anyMedicationPrescribed", label: "Medication Prescribed" },
    ],
  },
} satisfies Record<string, CrewSectionDefinition>;

export type CrewSectionKey = keyof typeof sections;
export const CREW_SECTIONS: Record<CrewSectionKey, CrewSectionDefinition> = sections;

export function isCrewSection(value: string): value is CrewSectionKey {
  return Object.prototype.hasOwnProperty.call(CREW_SECTIONS, value);
}
