/**
 * Crew mobile app: everything one crew member may see about themselves.
 * Dates are "yyyy-MM-dd" or null. Master-data codes are already resolved to names.
 * "uuid" and "values" are what the edit forms need: the record and its saved field values.
 */
import type { CrewFieldValues, CrewSubmission } from "../crew-app/types";
import type { CrewSectionKey } from "../crew-app/sections";

export interface CrewMobileEditable {
  uuid: string;
  values: CrewFieldValues;
}

export type CrewMobileRecordStatus = "valid" | "expiring" | "expired" | "missing" | null;
export type CrewMobileHealthLevel = "ok" | "warn" | "bad" | "none";
export type CrewMobileHealthKey = "travelDocuments" | "visas" | "licenses" | "training" | "medical";

export interface CrewMobileHealthItem {
  key: CrewMobileHealthKey;
  level: CrewMobileHealthLevel;
  expired: number;
  expiring: number;
}

export interface CrewMobileCertificate extends CrewMobileEditable {
  name: string | null;
  abbr: string | null;
  requirement: string | null;
  number: string | null;
  issuingAuthority: string | null;
  issuingCountry: string | null;
  issued: string | null;
  expiry: string | null;
  status: CrewMobileRecordStatus;
}

export interface CrewMobileSeaService {
  vessel: string | null;
  vesselType: string | null;
  imoNumber: string | null;
  yearBuilt: string | null;
  deadweight: string | null;
  engine: string | null;
  ownerOperator: string | null;
  rank: string | null;
  from: string | null;
  to: string | null;
  months: number | null;
  signOffReason: string | null;
}

export interface CrewMobileAssignment {
  vessel: string | null;
  imoNumber: string | null;
  vesselType: string | null;
  flag: string | null;
  rank: string | null;
  status: string;
  joiningPort: string | null;
  joiningDate: string | null;
  contractMonths: number | null;
  plannedSignOff: string | null;
  relieving: { name: string; rank: string | null } | null;
}

export interface CrewMobileProfile {
  syncedAt: string;
  crew: {
    empNo: string;
    firstName: string | null;
    middleName: string | null;
    familyName: string | null;
    gender: string | null;
    dob: string | null;
    rank: string | null;
    nationality: string | null;
    vesselTypes: string[];
    recruitmentDate: string | null;
    nextAvailability: string | null;
  };
  /** Vessel the crew member is signed on to now; null when on leave. */
  onBoard: { vessel: string | null; signOnDate: string | null; reliefDue: string | null } | null;
  personal: {
    heightCm: string | null;
    weightKg: string | null;
    bmi: string | null;
    placeOfBirthCity: string | null;
    placeOfBirthCountry: string | null;
    nativeLanguage: string | null;
    foreignLanguages: string | null;
    englishProficiency: string | null;
    manningAgent: string | null;
  };
  address: {
    countryOfResidence: string | null;
    nearestAirport: string | null;
    addressLine1: string | null;
    addressLine2: string | null;
    landline: string | null;
    mobile: string | null;
    email: string | null;
  };
  family: {
    maritalStatus: string | null;
    dependentChildren: string | null;
    fatherName: string | null;
    motherName: string | null;
    spouseName: string | null;
    spouseDob: string | null;
    children: Array<CrewMobileEditable & { name: string; gender: string | null; dob: string | null }>;
    nextOfKin: {
      name: string;
      relationship: string | null;
      telephone: string | null;
      email: string | null;
      address: string | null;
    } | null;
  };
  travelDocuments: CrewMobileCertificate[];
  visas: Array<CrewMobileEditable & {
    country: string | null;
    visaType: string | null;
    serialNo: string | null;
    issued: string | null;
    expiry: string | null;
    status: CrewMobileRecordStatus;
  }>;
  education: Array<CrewMobileEditable & {
    qualification: string | null;
    subject: string | null;
    institution: string | null;
    completed: string | null;
  }>;
  licenses: CrewMobileCertificate[];
  trainingCourses: CrewMobileCertificate[];
  /** Years. */
  experience: { company: number; rank: number; tankers: number; oow: number };
  seaService: { company: CrewMobileSeaService[]; external: CrewMobileSeaService[] };
  medicals: Array<{
    vessel: string | null;
    examinationDate: string | null;
    bp: string | null;
    weight: string | null;
    medication: string | null;
    clinic: string | null;
    fitForDuty: string | null;
    expiry: string | null;
    status: CrewMobileRecordStatus;
  }>;
  doctorVisits: Array<{
    vessel: string | null;
    port: string | null;
    visitDate: string | null;
    doctorName: string | null;
    clinic: string | null;
    reason: string | null;
    diagnosis: string | null;
    treatment: string | null;
    followUpDate: string | null;
  }>;
  briefings: Array<{ vessel: string | null; rank: string | null; signOnDate: string | null }>;
  debriefings: Array<{
    vessel: string | null;
    rank: string | null;
    signOnDate: string | null;
    signOffDate: string | null;
    reason: string | null;
  }>;
  health: CrewMobileHealthItem[];
  /** Next confirmed joining; plans the office has not confirmed are never sent. */
  assignment: CrewMobileAssignment | null;
  /** Saved field values of the sections that exist once per crew member. */
  values: Partial<Record<CrewSectionKey, CrewFieldValues>>;
  /** Changes sent to the office: the waiting ones first, then the latest reviewed ones. */
  submissions: CrewSubmission[];
}
