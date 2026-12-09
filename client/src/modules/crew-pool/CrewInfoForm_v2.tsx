import React, {
  useState,
  useCallback,
  useMemo,
  useRef,
  useEffect,
  useLayoutEffect,
} from 'react';
import { createPortal } from 'react-dom';
import { X, Edit, Camera, Plus, Trash2, Paperclip, Save, ArrowLeft, ChevronDown, ChevronUp, ChevronRight, Pencil, FileText, Database } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RuleAwareDateInput } from '@/modules/recruitment/RuleAwareDateInput';
import { FormattedDateInput } from '@/components/ui/formatted-date-input';
import { formatDate } from '@/utils/format';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { format as formatDateFns } from 'date-fns';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Progress } from '@/components/ui/progress';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { toStorageCrew } from '@shared/crew-mapping';
import type { CrewDashboardSummary } from '@shared/schema';
import { getReportingDate, formatDateToISO, calculatePeriodMonths } from '@shared/dateUtils';
import { useCompanyRanks } from '@/hooks/useCompanyRanks';
import { seaServiceRankLabel, type SeaServiceRankMaster } from "./seaServicePresentation";
import { CrewCompanyFormsHistory } from './components/CrewCompanyFormsHistory';
import CrewInternalRecords from './components/CrewInternalRecords';
import { useRankNormalization } from '@/hooks/useRankNormalization';
import { DEFAULT_DROPDOWN_VESSEL_TYPES } from '@/utils/data/vesselTypes';
import { VesselSearchDialog, type VesselSearchResult } from '@/modules/recruitment/VesselSearchDialog';
import { MANNING_AGENTS_WITH_ACTIVE_CREW_KEY, useNationalitiesV2, useCountriesV2, useLanguagesV2, useVesselTypesV2, useVesselsV2, useAllVesselsV2, useManningAgentsV2, useCrewPoolsV2, withLegacyCrewPool } from '@/hooks/v2/useMasterDataV2';
import { LicenseSelectionDialog } from './LicenseSelectionDialog';
import { TrainingCourseSelectionDialog } from './TrainingCourseSelectionDialog';
import {
  useCompanyTrainingsV2,
  useCompanyTrainingRequirementsV2,
} from '@/modules/admin/hooks/useAdminV2';
import {
  D3_HYDRATION_COMMIT,
  createD3Session,
  createD3CreateRegistry,
  loadD3Handoff,
  d3CourseKey,
  d3TrainingName,
  d3RankId,
  missingD3Defaults,
  mergeD3LocalRows,
  d3RowsForSave,
  type D3Session,
} from './utils/d3MatrixDefaults';
import { validateMobileNumber, normalizeMobileInput, applyDialingCode, getDialingCode } from '../recruitment/countryDialingCodes';
import { TravelDocumentSelectionDialog } from './TravelDocumentSelectionDialog';
import { VisaSelectionDialog } from './VisaSelectionDialog';
import type { TrainingCourseTemplate } from '@/utils/data/trainingCourseTemplates';
import { usePermissions } from '@/contexts/PermissionsContext';
import { getDecryptedLocalStorageItem, getDecryptedSessionStorageItem, deepParseJson } from '@/lib/encryptionService';
import { getCrewUserId } from '@/lib/crewUser';
import type { LicenseTemplate } from '@/utils/data/licenseDceTemplates';
import type { TravelDocumentTemplate } from '@/utils/data/travelDocumentTemplates';
import type { VisaCountryTemplate } from '@/utils/data/visaCountryTemplates';
import { TimelineCard } from './components/TimelineCard';
import { FileAttachmentDialog, type FileAttachment } from '@/components/FileAttachmentDialog';
import { crewControlRights } from './crewControlRights';
import { generateCrewInfoPDF, type CrewInfoFormData } from '@/lib/generateCrewInfoPDF';
import BriefingLiveSubmissionHost from './components/BriefingLiveSubmissionHost';
import DebriefingLiveSubmissionHost, { debriefingCreationErrorMessage, isPersistedDebriefingUuid, openOrCreateDebriefing } from './components/DebriefingLiveSubmissionHost';
import { crewPoolApiV2 } from './api/crewPoolApiV2';
import { fetchCrewMedicalProjection, fetchMyMedicalPermissions, useMyMedicalPermissions } from './hooks/useMyMedicalPermissions';
import type { CrewMedicalProjection } from './hooks/useMyMedicalPermissions';
import {useMyBriefingPermissions} from "./hooks/useMyBriefingPermissions";
import { fetchMyPersonalPermissions, useMyPersonalPermissions } from "./hooks/useMyPersonalPermissions";
import { PERSONAL_CORE_FIELDS, PERSONAL_DETAIL_FIELDS, PERSONAL_LEGACY_FIELDS } from "@shared/crew-personal-permissions";
import { 
  useCreateCrewV2, 
  useUpdateCrewV2, 
  useCrewListV2, 
  useCrewFullProfileV2, 
  useCrewByIdV2,
  useSavePersonalDetailsV2,
  useSaveAddressV2,
  useSaveFamilyInfoV2,
  useSaveChildV2,
  useSaveNextOfKinV2,
  useDeleteChildV2,
  useSaveVesselTypesV2,
  useSaveDocumentV2,
  useSaveVisaV2,
  useSaveEducationV2,
  useSaveLicenseV2,
  useSaveTrainingCourseV2,
  useSaveSeaServiceV2,
  useSaveMedicalV2,
  useSaveDoctorVisitV2,
  useDeleteDocumentV2,
  useDeleteVisaV2,
  useDeleteEducationV2,
  useDeleteLicenseV2,
  useDeleteTrainingCourseV2,
  useDeleteSeaServiceV2,
  useDeleteMedicalV2,
  useDeleteDoctorVisitV2,
  useDeleteBriefingV2,
  useDeleteDebriefingV2,
  useAddDocumentAttachmentV2,
  useRemoveDocumentAttachmentV2,
  useAddVisaAttachmentV2,
  useRemoveVisaAttachmentV2,
  useAddEducationAttachmentV2,
  useRemoveEducationAttachmentV2,
  useAddLicenseAttachmentV2,
  useRemoveLicenseAttachmentV2,
  useAddTrainingAttachmentV2,
  useRemoveTrainingAttachmentV2,
  useAddSeaServiceAttachmentV2,
  useRemoveSeaServiceAttachmentV2,
  useAddMedicalAttachmentV2,
  useRemoveMedicalAttachmentV2,
  useAddDoctorVisitAttachmentV2,
  useRemoveDoctorVisitAttachmentV2,
  useTerminateEmploymentV2
} from './hooks/useCrewPoolV2';
import type { LegacySeaService, LegacyDoctorVisit, LegacyBriefing, LegacyDebriefing } from './mappers/v2ToLegacyMapper';
import { 
  mapLegacyCrewToV2,
  mapV2FullProfileToLegacy,
  mapLegacyPersonalDetailsToV2, 
  mapLegacyAddressToV2, 
  mapLegacyFamilyInfoToV2,
  mapLegacyDocumentToV2,
  mapLegacyVisaToV2,
  mapLegacyEducationToV2,
  mapLegacyLicenseToV2,
  mapLegacyTrainingCourseToV2,
  mapLegacySeaServiceToV2,
  matchVesselTypeToMaster,
  mapLegacyDoctorVisitToV2,
  mapV2PreJoiningMedicalToLegacy,
  mapV2DoctorVisitToLegacy,
  mapLegacyBriefingToV2,
  mapLegacyDebriefingToV2,
} from './mappers/v2ToLegacyMapper';

function withAuditUser<T>(data: T): T {
  const auditUserUuid = getCrewUserId();
  if (Array.isArray(data)) {
    return data.map(item => 
      typeof item === 'object' && item !== null 
        ? { ...item, auditUserUuid } 
        : item
    ) as T;
  }
  if (typeof data === 'object' && data !== null) {
    return { ...data, auditUserUuid };
  }
  return data;
}

const calculateBMI = (height: string, weight: string): string => {
  if (height === "Restricted" || weight === "Restricted") return "Restricted";
  const heightInM = parseFloat(height) / 100;
  const weightInKg = parseFloat(weight);
  if (heightInM > 0 && weightInKg > 0) {
    const bmi = weightInKg / (heightInM * heightInM);
    return bmi.toFixed(1);
  }
  return '';
};

const PERSONAL_FORM_PRIVATE_FIELDS = new Set([
  ...PERSONAL_CORE_FIELDS, ...PERSONAL_DETAIL_FIELDS, ...PERSONAL_LEGACY_FIELDS,
  "dob", "age", "height", "weight", "placeOfBirthCountry", "nativeLanguage",
  "countryOfResidenceUuid", "addressLine1", "addressLine2", "numDependentChildren",
  "relationship", "telephone", "address",
]);

function withoutPrivateCrewFields<T extends Record<string, any>>(value: T): T {
  const safe = { ...value };
  PERSONAL_FORM_PRIVATE_FIELDS.forEach(field => { delete safe[field]; });
  return safe;
}

const V2_QUERY_KEY = '/api/v2/crew-pool';

interface CrewMember {
  id: string;
  crewUuid?: string; // V2 uses crewUuid as primary identifier
  empNo: string;
  employeeId: string; // Added for crew ID display
  firstName: string;
  middleName: string;
  familyName: string;
  nationality: string;
  presentRank: string;
  dob: string;
  age: string;
  status: string;
  presentVessel: string;
}

interface CrewInfoFormProps {
  isOpen: boolean;
  onClose: () => void;
  crewMember: CrewMember | null;
  onCrewMemberChange?: (crewMember: CrewMember) => void;
  initialSection?: string | null;
  highlightDocUuid?: string | null;
  highlightVisaUuid?: string | null;
}

import {
  TERMINATION_INITIATED_BY,
  TERMINATION_REASONS,
  TERMINATION_CATEGORIES,
  TERMINATION_INITIATED_BY_LABELS,
  TERMINATION_CATEGORY_LABELS,
  type TerminationInitiatedBy as CanonicalTerminationInitiatedBy,
  type TerminationCategory as CanonicalTerminationCategory,
} from '@shared/v2/crew-pool/terminationConstants';

type TerminationInitiatedBy = '' | CanonicalTerminationInitiatedBy;
type TerminationCategory = '' | CanonicalTerminationCategory;

interface TerminationDraft {
  terminationDate: string;
  initiatedBy: TerminationInitiatedBy;
  reason: string;
  category: TerminationCategory;
  notForHire: boolean;
  comments: string;
}

interface TerminationPayload {
  terminationDate: string;
  initiatedBy: Exclude<TerminationInitiatedBy, ''>;
  reason: string;
  category: Exclude<TerminationCategory, ''>;
  notForHire: boolean;
  comments: string;
}

interface FormData {
  [D3_HYDRATION_COMMIT]?: object;

  // A1.1 General Particulars
  firstName: string;
  middleName: string;
  familyName: string;
  gender: string; // Male or Female
  nationality: string;
  presentRank: string;
  dateOfBirth: string;
  ageInYears: string;
  placeOfBirthCity: string;
  placeOfBirthCountry: string;
  heightCm: string;
  weightKg: string;
  bmi: string;
  nativeLanguage: string;
  foreignLanguages: string;
  englishProficiency: string;
  rankAppliedFor: string;
  vesselType: string[];
  manningAgent: string;
  crewPool: string;
  employeeId: string;
  recruitmentDate: string;
  nextAvailability: string;
  
  // A1.2 Address & Contact Info
  countryOfResidence: string;
  nearestAirport: string;
  residentialAddressLine1: string;
  residentialAddressLine2: string;
  contactLandline: string;
  mobile: string;
  email: string;
  
  // A1.3 Family and NOK
  maritalStatus: string;
  numberOfDependentChildren: string;
  fatherName: string;
  motherName: string;
  spouseFirstName: string;
  spouseMiddleName: string;
  spouseFamilyName: string;
  spouseDateOfBirth: string;
  children: ChildInfo[];
  nokFirstName: string;
  nokMiddleName: string;
  nokFamilyName: string;
  nokTelephone: string;
  nokEmail: string;
  nokAddress: string;
  nokRelationship: string;
  
  // A2.1 Travel and Identification Documents
  documents: DocumentInfo[];
  
  // A2.2 Visas
  visas: Visa[];
  
  // A3.1 Education
  education: Education[];
  
  // A3.2 License & DCE
  licenses: License[];
  
  // A3.3 Training Courses
  trainingCourses: TrainingCourse[];
  
  // A4.1 Sea Service
  currentCompanySeaService: SeaService[];
  externalSeaService: SeaService[];
  
  // F1. Pre Joining Medicals
  preJoiningMedicals: PreJoiningMedical[];
  
  // F2. Doctor Visits
  doctorVisits: DoctorVisit[];

  // G1. Briefing
  briefings: Briefing[];

  // G2. De briefing
  debriefings: Debriefing[];
}

interface ChildInfo {
  childUuid?: string;
  firstName: string;
  middleName: string;
  familyName: string;
  dateOfBirth: string;
  gender: string;
}

interface DocumentInfo {
  id: string;
  documentId: string;  // Template ID (e.g., DOC001) - empty for manual entries
  document: string;
  number: string;
  issued: string;
  expiry: string;
  issuingAuthority: string;
  attachments?: FileAttachment[];
}

interface Visa {
  id: string;
  visaUuid?: string;
  countryId: string;  // Template ID (e.g., USA, SCHENGEN) - empty for manual entries
  issuingCountry: string;
  serialNo: string;
  issued: string;
  expiry: string;
  visaType: string;
  attachments?: FileAttachment[];
}

interface Education {
  id: string;
  dateOfCompletion: string;
  schoolCollegeUniversity: string;
  subjectsField: string;
  qualifications: string;
  attachments?: FileAttachment[];
}

interface License {
  id: string;
  licenseId: string;  // Master 016 entry_id (e.g., LIC001) - empty for manual entries
  certificateDocument: string;
  abbr: string;
  requirement: string;
  certificateNo: string;
  issuingAuthority: string;
  issued: string;
  expiry: string;
  fromDatabase?: boolean;
  attachments?: FileAttachment[];
  archivedAt?: string;       // ISO date when COC was archived (superseded by upgrade)
  archivedReason?: string;   // Reason for archiving
}

interface TrainingCourse {
  id: string;
  trainUuid?: string;
  matrixDefault?: boolean;
  courseId?: string;
  companyId?: string;
  trainingCourse: string;
  abbr: string;
  requirement: string;
  certificateNo: string;
  issuingAuthority: string;
  issued: string;
  expiry: string;
  fromDatabase?: boolean;
  sortOrder?: number;
  attachments?: FileAttachment[];
}

interface SeaService {
  id: string;
  vesselName: string;
  vesselCode: string;
  vesselType: string;
  imoNumber?: string;
  yearBuilt?: string;
  deadweight: string;
  engineTypePower: string;
  ownerOperator: string;
  rank: string;
  from: string;
  to: string;
  periodMonths: string;
  experienceCategories?: string[]; // For Oil Chemical Tanker: ['oil', 'chemical'] by default, can be overridden
  attachments?: FileAttachment[];
}

interface PreJoiningMedical {
  id: string;
  medUuid?: string;
  clinicalRef?: string;
  isServerRecord?: boolean;
  attachmentRef?: string;
  vesselCode: string;
  vessel: string;
  dateOfMedical: string;
  bp: string; // Blood Pressure (mmHG)
  weight: string; // Weight (Kgs)
  anyMedicationPrescribed: string;
  clinicHospital?: string;
  fitnessForDuty: string;
  expiry: string;
  attachments?: FileAttachment[];
}

interface DoctorVisit {
  id: string;
  visitUuid?: string;
  vessel: string;
  port: string;
  date: string;
  complaint: string; // Complaint / Illness / Injury
  doctorComments: string;
  doctorName?: string;
  clinicHospital?: string;
  diagnosis?: string;
  treatment?: string;
  followUpDate?: string;
  recordingOrigin?: string | null;
  recordedByName?: string | null;
  recordedByDesignation?: string | null;
  recordedAt?: string | null;
  attachments?: FileAttachment[];
}

const SIGN_OFF_REASONS = ['Contract Completed', 'Terminated', 'Medical Reasons', 'Others'];

interface Briefing {
  id: string;
  briefingUuid?: string;
  vesselCode: string;
  vessel: string;
  joiningRank: string;
  dateSignOn: string;
  attachments?: FileAttachment[];
}

async function findBriefingSubmission(crewUuid: string, briefingUuid?: string): Promise<any | null> {
  if (!crewUuid || !briefingUuid) return null;
  const listResponse = await fetch(`/api/v2/briefings/submissions/crew/${crewUuid}`);
  if (!listResponse.ok) throw new Error("Could not check existing Briefings");
  const rows = await listResponse.json();
  const details = await Promise.all(
    (Array.isArray(rows) ? rows : []).map(async (row: any) => {
      const response = await fetch(`/api/v2/briefings/submissions/${row.briefing_submission_uuid}`);
      return response.ok ? response.json() : null;
    }),
  );
  const found = details.find((detail: any) => detail?.submission?.briefing_uuid === briefingUuid);
  return found?.submission || null;
}

function BriefingSubmissionAction({ crewUuid, briefing, onOpen }: { crewUuid: string; briefing: Briefing; onOpen: (uuid: string) => void }) {
  const { toast } = useToast();
  const { userType } = usePermissions();
  const [submission, setSubmission] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState(false);
  const isOfficeUser = userType?.trim().toLowerCase() === "office";
  const missing = [
    !briefing.briefingUuid ? "saved G1 row" : "",
    !briefing.vesselCode ? "vessel" : "",
    !briefing.joiningRank ? "joining rank" : "",
    !briefing.dateSignOn ? "sign-on date" : "",
  ].filter(Boolean);

  useEffect(() => {
    let active = true;
    setSubmission(null);
    if (!isOfficeUser || !crewUuid || !briefing.briefingUuid) {
      setResolving(false);
      return () => { active = false; };
    }
    setResolving(true);
    void findBriefingSubmission(crewUuid, briefing.briefingUuid)
      .then((found) => { if (active) setSubmission(found); })
      .catch(() => undefined)
      .finally(() => { if (active) setResolving(false); });
    return () => { active = false; };
  }, [crewUuid, briefing.briefingUuid, isOfficeUser]);

  const action = async () => {
    if (!isOfficeUser || missing.length || busy || resolving) return;
    if (submission?.briefing_submission_uuid) { onOpen(submission.briefing_submission_uuid); return; }
    setBusy(true);
    try {
      const response = await apiRequest("POST", "/api/v2/briefings/submissions", { briefingUuid: briefing.briefingUuid });
      const created = await response.json();
      if (created?.briefing_submission_uuid) onOpen(created.briefing_submission_uuid);
    } catch (error) {
      const existing = await findBriefingSubmission(crewUuid, briefing.briefingUuid).catch(() => null);
      if (existing?.briefing_submission_uuid) {
        setSubmission(existing);
        onOpen(existing.briefing_submission_uuid);
      } else {
        toast({
          title: "Briefing could not be created",
          description: error instanceof Error ? error.message : "Please try again.",
          variant: "destructive",
        });
      }
    } finally { setBusy(false); }
  };
  const label = !isOfficeUser
    ? "Office access is required"
    : missing.length
      ? `Missing ${missing.join(", ")}`
      : resolving
        ? "Checking Briefing link"
        : submission
          ? "Open briefing"
          : "Create briefing";
  return <TooltipProvider><Tooltip><TooltipTrigger asChild><span><Button type="button" variant="ghost" size="icon" disabled={!isOfficeUser || !!missing.length || busy || resolving} onClick={() => void action()} className={`h-6 w-6 ${submission ? "text-[#16569e] hover:text-[#0e417a]" : "text-gray-400 hover:text-[#16569e]"}`} aria-label={label} data-testid={`button-briefing-submission-${briefing.id}`}><FileText className="h-3 w-3" /></Button></span></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip></TooltipProvider>;
}

interface Debriefing {
  id: string;
  debriefingUuid?: string;
  vesselCode: string;
  vessel: string;
  rankServed: string;
  dateSignOn: string;
  dateSignedOff: string;
  reasonForSignOff: string;
  attachments?: FileAttachment[];
}

async function findDebriefingSubmission(crewUuid: string, debriefingUuid?: string): Promise<any | null> {
  if (!crewUuid || !isPersistedDebriefingUuid(debriefingUuid)) return null;
  const listResponse = await fetch(`/api/v2/debriefings/submissions/crew/${crewUuid}`);
  if (!listResponse.ok) throw new Error(await listResponse.text() || "Could not check existing Debriefings");
  const rows = await listResponse.json();
  const details = await Promise.all(
    (Array.isArray(rows) ? rows : []).map(async (row: any) => {
      const response = await fetch(`/api/v2/debriefings/submissions/${row.debriefing_submission_uuid}`);
      return response.ok ? response.json() : null;
    }),
  );
  const found = details.find((detail: any) => detail?.submission?.debriefing_uuid === debriefingUuid);
  return found?.submission || null;
}

function DebriefingSubmissionAction({ crewUuid, debriefing, onOpen }: { crewUuid: string; debriefing: Debriefing; onOpen: (uuid: string) => void }) {
  const { toast } = useToast();
  const { userType } = usePermissions();
  const [submission, setSubmission] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState(false);
  const isOfficeUser = userType?.trim().toLowerCase() === "office";
  const persisted = isPersistedDebriefingUuid(debriefing.debriefingUuid);

  useEffect(() => {
    let active = true;
    setSubmission(null);
    if (!isOfficeUser || !crewUuid || !persisted) {
      setResolving(false);
      return () => { active = false; };
    }
    setResolving(true);
    void findDebriefingSubmission(crewUuid, debriefing.debriefingUuid)
      .then((found) => { if (active) setSubmission(found); })
      .catch(() => undefined)
      .finally(() => { if (active) setResolving(false); });
    return () => { active = false; };
  }, [crewUuid, debriefing.debriefingUuid, isOfficeUser, persisted]);

  const action = async () => {
    if (!isOfficeUser || !persisted || busy || resolving) return;
    if (submission?.debriefing_submission_uuid) { onOpen(submission.debriefing_submission_uuid); return; }
    setBusy(true);
    try {
      const submissionUuid = await openOrCreateDebriefing(debriefing.debriefingUuid!);
      if (submissionUuid) onOpen(submissionUuid);
      else throw new Error("The server did not return a debriefing submission.");
    } catch (error) {
      const existing = await findDebriefingSubmission(crewUuid, debriefing.debriefingUuid).catch(() => null);
      if (existing?.debriefing_submission_uuid) {
        setSubmission(existing);
        onOpen(existing.debriefing_submission_uuid);
      } else {
        toast({
          title: "Debriefing could not be created",
          description: debriefingCreationErrorMessage(error),
          variant: "destructive",
        });
      }
    } finally { setBusy(false); }
  };
  const label = !isOfficeUser
    ? "Office access is required"
    : !persisted
      ? "Save this G2 row before creating a Debriefing"
      : resolving
        ? "Checking Debriefing link"
        : submission
          ? "Open debriefing"
          : "Create debriefing";
  return <TooltipProvider><Tooltip><TooltipTrigger asChild><span><Button type="button" variant="ghost" size="icon" disabled={!isOfficeUser || !persisted || busy || resolving} onClick={() => void action()} className={`h-6 w-6 ${submission ? "text-[#16569e] hover:text-[#0e417a]" : "text-gray-400 hover:text-[#16569e]"}`} aria-label={label} data-testid={`button-debriefing-submission-${debriefing.id}`}><FileText className="h-3 w-3" /></Button></span></TooltipTrigger><TooltipContent className="max-w-[220px] whitespace-normal">{label}</TooltipContent></Tooltip></TooltipProvider>;
}

const d3FirstCreates = createD3CreateRegistry();

type D3FirstCreateOperation = {
  session: D3Session;
  ticket: ReturnType<typeof d3FirstCreates.begin>;
};

export const CrewInfoForm_v2: React.FC<CrewInfoFormProps> = ({ isOpen, onClose, crewMember, onCrewMemberChange, initialSection, highlightDocUuid, highlightVisaUuid }) => {
  const { toast } = useToast();
  const [briefingSubmissionUuid, setBriefingSubmissionUuid] = useState<string | null>(null);
  const [debriefingSubmissionUuid, setDebriefingSubmissionUuid] = useState<string | null>(null);
  
  // Helper function to determine expiry date text color
  const getExpiryColorClass = (dateString: string): string => {
    if (!dateString) return 'text-[#4f5863]';
    
    const expiryDate = new Date(dateString);
    if (isNaN(expiryDate.getTime())) return 'text-[#4f5863]';
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const twoMonthsFromNow = new Date(today);
    twoMonthsFromNow.setMonth(twoMonthsFromNow.getMonth() + 2);
    
    if (expiryDate < today) {
      return 'text-red-600'; // Expired
    } else if (expiryDate <= twoMonthsFromNow) {
      return 'text-orange-500'; // Expiring within 2 months
    }
    return 'text-[#4f5863]'; // Valid (default color)
  };
  
  // Helper function to analyze expiry status for an array of items
  const analyzeExpiryStatus = (items: Array<{ expiry: string; [key: string]: any }>, nameField: string) => {
    // Return grey if no items exist
    if (!items || items.length === 0) {
      return { dotColor: 'bg-gray-400', issueCount: 0, issues: [] };
    }
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const twoMonthsFromNow = new Date(today);
    twoMonthsFromNow.setMonth(twoMonthsFromNow.getMonth() + 2);
    
    let hasExpired = false;
    let hasExpiring = false;
    let hasValidData = false;
    const issues: Array<{ name: string; expiry: string; status: 'expired' | 'expiring' }> = [];
    
    items.forEach(item => {
      if (!item.expiry) return;
      const expiryDate = new Date(item.expiry);
      if (isNaN(expiryDate.getTime())) return;
      
      hasValidData = true; // Found at least one item with valid expiry date
      
      if (expiryDate < today) {
        hasExpired = true;
        issues.push({ name: item[nameField] || 'Unknown', expiry: item.expiry, status: 'expired' });
      } else if (expiryDate <= twoMonthsFromNow) {
        hasExpiring = true;
        issues.push({ name: item[nameField] || 'Unknown', expiry: item.expiry, status: 'expiring' });
      }
    });
    
    // Return grey if no items have valid expiry dates
    if (!hasValidData) {
      return { dotColor: 'bg-gray-400', issueCount: 0, issues: [] };
    }
    
    const dotColor = hasExpired ? 'bg-red-500' : hasExpiring ? 'bg-orange-500' : 'bg-green-500';
    return { dotColor, issueCount: issues.length, issues };
  };

  const validateEmail = (value: string): string => {
    if (!value) return '';
    if (/\s/.test(value)) return 'Email must not contain spaces.';
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(value)) return 'Please enter a valid email address (e.g., user@domain.com).';
    return '';
  };

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  const validateIssuedDate = (dateStr: string): string => {
    if (!dateStr) return '';
    if (dateStr > todayStr) return 'Issued date cannot be in the future.';
    return '';
  };

  const validateExpiryDate = (expiryStr: string, issuedStr: string): string => {
    if (!expiryStr || !issuedStr) return '';
    if (expiryStr < issuedStr) return 'Expiry date must be on or after the issued date.';
    return '';
  };

  const validateDob = (dateStr: string): string => {
    if (!dateStr) return '';
    const dobDate = new Date(dateStr);
    const today = new Date();
    if (dobDate > today) return 'Date of birth cannot be a future date.';
    const minDob = new Date();
    minDob.setFullYear(minDob.getFullYear() - 18);
    if (dobDate > minDob) return 'Crew member must be at least 18 years old.';
    return '';
  };

  // State for issues popup dialog
  const [issuesDialogOpen, setIssuesDialogOpen] = useState(false);
  const [issuesDialogData, setIssuesDialogData] = useState<{
    category: string;
    issues: Array<{ name: string; expiry: string; status: 'expired' | 'expiring' }>;
  }>({ category: '', issues: [] });
  
  // V2: Get crew UUID from crewMember (V2 uses crewUuid as primary identifier)
  const crewUuid = crewMember?.crewUuid || crewMember?.id || null;

  const myMedicalPermissionsQuery = useMyMedicalPermissions(isOpen);
  const myBriefingPermissionsQuery=useMyBriefingPermissions(isOpen);
  const myPersonalPermissionsQuery = useMyPersonalPermissions(isOpen);
  const personalPermissions = myPersonalPermissionsQuery.data?.effective;
  const personalPermissionsReady = !!personalPermissions && !myPersonalPermissionsQuery.isFetching && !myPersonalPermissionsQuery.isError;
  const personalCanView = personalPermissionsReady && personalPermissions?.view === true;
  const personalCanCreate = personalPermissionsReady && personalPermissions?.create === true;
  const personalCanEdit = personalPermissionsReady && personalPermissions?.edit === true;
  const personalCanDelete = personalPermissionsReady && personalPermissions?.delete === true;
  const canWritePersonal = crewUuid ? personalCanEdit : personalCanCreate;
  const briefingPermissionsReady=!!myBriefingPermissionsQuery.data&&
    !myBriefingPermissionsQuery.isFetching&&!myBriefingPermissionsQuery.isError;
  const medicalProfileProjectionQuery = useQuery<CrewMedicalProjection>({
    queryKey: ["/api/v2/crew-pool/crew", crewUuid, "medical-projection"],
    queryFn: async () => {
      if (!crewUuid) throw new Error("Crew profile is not selected.");
      return fetchCrewMedicalProjection(crewUuid);
    },
    enabled: !!crewUuid && isOpen,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  const medicalPermissionsReady = !!myMedicalPermissionsQuery.data &&
    !myMedicalPermissionsQuery.isLoading && !myMedicalPermissionsQuery.isFetching && !myMedicalPermissionsQuery.isError;
  const medicalProfileReady = !crewUuid || (!!medicalProfileProjectionQuery.data &&
    !medicalProfileProjectionQuery.isLoading && !medicalProfileProjectionQuery.isFetching && !medicalProfileProjectionQuery.isError);
  const medicalDataReady = medicalPermissionsReady && medicalProfileReady;
  const medicalFitnessView = medicalDataReady &&
    myMedicalPermissionsQuery.data!.fitness.view &&
    (!crewUuid || medicalProfileProjectionQuery.data?.medicalAccess.fitness === "Allowed");
  const medicalClinicalView = medicalDataReady &&
    myMedicalPermissionsQuery.data!.clinical.view &&
    (!crewUuid || medicalProfileProjectionQuery.data?.medicalAccess.clinical === "Allowed");
  const medicalDoctorVisitsView = medicalDataReady &&
    myMedicalPermissionsQuery.data!.doctorVisits.view &&
    (!crewUuid || (
      !!medicalProfileProjectionQuery.data &&
      medicalProfileProjectionQuery.data?.medicalAccess.doctorVisits === "Allowed" &&
      Array.isArray(medicalProfileProjectionQuery.data.doctorVisits)
    ));
  
  // V2: Full profile query (replaces dashboard + detailed data)
  const {
    data: v2FullProfile,
    isLoading: isV2ProfileLoading,
    isFetching: isV2ProfileFetching,
    error: v2ProfileError,
  } = useCrewFullProfileV2(
    isOpen && crewUuid ? crewUuid : null
  );
  
  // V2: All crew members query for dropdown
  const { data: allCrewMembersRaw = [], isLoading: isCrewListLoading } = useCrewListV2();
  
  // V2: Map full profile data for legacy form compatibility
  const detailedCrewData = v2FullProfile || null;
  const personalProfileAllowed = (personalCanView && detailedCrewData?.personalAccess !== "Restricted") ||
    (!crewUuid && personalCanCreate);
  const privateValue = (value: string | null | undefined) => personalProfileAllowed ? (value || "") : "Restricted";
  const privateDateValue = (value: string) => value === "Restricted" ? "Restricted" : formatDate(value);
  const hasPersonalValue = (...values: Array<string | null | undefined>) =>
    values.some(value => !!value && value.trim() !== "");
  const isDetailedDataLoading = isV2ProfileLoading;
  
  // V2: Dashboard data from V2 API endpoint
  const {
    permissions: dashboardPermissions,
    canView: canViewDashboardMenu,
    isLoading: dashboardPermissionsLoading,
  } = usePermissions();
  const canFetchDashboard =
    !dashboardPermissionsLoading &&
    (dashboardPermissions.length === 0 || canViewDashboardMenu('CP Dashboard'));
  const [dashboardServerRestricted, setDashboardServerRestricted] = useState(false);

  useEffect(() => {
    setDashboardServerRestricted(false);
  }, [crewUuid, isOpen]);

  const { data: dashboardData, isLoading: isDashboardLoading, error: dashboardError, refetch: refetchDashboard } = useQuery<CrewDashboardSummary | null>({
    queryKey: ['/api/v2/crew-pool/crew', crewUuid, 'dashboard'],
    queryFn: async () => {
      const response = await fetch(`/api/v2/crew-pool/crew/${crewUuid}/dashboard`);
      if (response.status === 403 || response.headers.get('X-Crew-Dashboard') === 'Restricted') {
        setDashboardServerRestricted(true);
        return null;
      }
      if (!response.ok) {
        throw new Error('Failed to fetch dashboard summary');
      }
      setDashboardServerRestricted(false);
      return response.json();
    },
    enabled: !!crewUuid && isOpen && canFetchDashboard,
  });

  const invalidateCrewData = (id: string | null) => {
    if (!id) return;
    queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool', 'crew', id, 'full-profile'] });
    queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool/crew', id, 'dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool/crew', id, 'assignments'] });
  };

  const invalidateCrewDashboard = (id: string | null) => {
    if (!id) return;
    queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool/crew', id, 'dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool/crew', id, 'assignments'] });
  };

  const invalidateMedicalProjection = (id: string | null) => {
    if (!id) return;
    queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool/crew', id, 'medical-projection'] });
  };

  const markDeletingForCrew = (crewId: string) => {
    const ctx = deletingContextRef.current;
    if (ctx && ctx.crewId === crewId) {
      ctx.count++;
    } else {
      deletingContextRef.current = { crewId, count: 1 };
    }
  };

  const clearDeletingForCrew = () => {
    const ctx = deletingContextRef.current;
    if (ctx) {
      ctx.count--;
      if (ctx.count <= 0) {
        deletingContextRef.current = null;
      }
    }
  };

  // V2: Crew assignments — used to detect auto-generated (vessel-synced) E1 rows
  const { data: crewAssignmentsData, isLoading: assignmentHistoryLoading, error: assignmentHistoryError } = useQuery<any[]>({
    queryKey: ['/api/v2/crew-pool/crew', crewUuid, 'assignments'],
    queryFn: async () => {
      const response = await fetch(`/api/v2/crew-pool/crew/${crewUuid}/assignments`);
      if (!response.ok) throw new Error('Failed to fetch assignments');
      return response.json();
    },
    enabled: !!crewUuid && isOpen,
  });

  const { data: adminCompanyTrainings = [] } = useQuery<Array<{ id: number; companyId: string }>>({
    queryKey: ['/api/v2/admin/company-trainings'],
  });

  // Get company ranks from shared hook
  const { data: companyRanks, isLoading: ranksLoading, rankOptions, error: ranksError } = useCompanyRanks();
  const { data: seaServiceRankMasters = [] } = useQuery<SeaServiceRankMaster[]>({
    queryKey: ["/api/v2/admin/available-ranks"],
  });
  
  // Get rank normalization functions to convert positions to actual ranks
  const {
    normalizeRank,
    isLoading: rankNormalizationLoading,
  } = useRankNormalization();
  
  // Sort crew members by rank hierarchy using company ranks sort order
  // Uses normalizeRank to convert positions (e.g., "OS_1") to actual ranks (e.g., "OS")
  const allCrewMembers = useMemo(() => {
    if (allCrewMembersRaw.length === 0) return [];
    
    // Create rank order lookup from company ranks (already sorted by sortOrder from API)
    const rankOrderMap = new Map<string, number>();
    companyRanks.forEach((rank, index) => {
      rankOrderMap.set(rank.rank.toLowerCase(), index);
    });
    
    return [...allCrewMembersRaw].sort((a, b) => {
      // Normalize positions to actual ranks before sorting
      const normalizedRankA = normalizeRank(a.presentRank || '').toLowerCase();
      const normalizedRankB = normalizeRank(b.presentRank || '').toLowerCase();
      
      const orderA = rankOrderMap.get(normalizedRankA) ?? 9999;
      const orderB = rankOrderMap.get(normalizedRankB) ?? 9999;
      
      // Primary sort by rank order, secondary by name
      if (orderA !== orderB) return orderA - orderB;
      return `${a.firstName} ${a.familyName}`.localeCompare(`${b.firstName} ${b.familyName}`);
    });
  }, [allCrewMembersRaw, companyRanks, normalizeRank]);

  // Data mappings with proper nullish coalescing
  const statusData = dashboardData?.status;
  const isTerminatedStatus = (s: string | undefined | null): boolean =>
    s === 'Terminated' ||
    s === 'Terminated - NFR' ||
    s === 'Terminated Employment' ||
    s === 'Terminated Employment - NFR';
  const isCrewTerminated = isTerminatedStatus(statusData?.status);
  const experienceData = dashboardData?.experience;
  const shipTypesData = dashboardData?.shipTypes;
  const rankExperienceData = dashboardData?.rankExperience;
  const complianceData = dashboardData?.compliance;
  const careerProgressionData = dashboardData?.careerProgression;
  const serviceTimelineData = dashboardData?.serviceTimeline;
  const appraisalsData = dashboardData?.appraisals;
  
  const [uploadedPhoto, setUploadedPhoto] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<string>('A');
  const [editingSections, setEditingSections] = useState<{[key: string]: boolean}>({
    'B1': false,
    'B2': false,
    'B3': false
  });
  const [showCrewDropdown, setShowCrewDropdown] = useState(false);
  // Track newly created crew member ID for subsequent saves
  const [createdCrewId, setCreatedCrewId] = useState<string | null>(null);
  const createdCrewIdRef = useRef<string | null>(null);
  // Track when we're auto-creating a crew record before edit
  const [isCreatingCrew, setIsCreatingCrew] = useState(false);
  const isCreatingCrewRef = useRef(false);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 });
  const [isStatusEditOpen, setIsStatusEditOpen] = useState(false);
  const [isTerminateOpen, setIsTerminateOpen] = useState(false);
  const initialTerminationDraft = useMemo<TerminationDraft>(() => {
    const t = new Date();
    const yyyy = t.getFullYear();
    const mm = String(t.getMonth() + 1).padStart(2, '0');
    const dd = String(t.getDate()).padStart(2, '0');
    return {
      terminationDate: `${yyyy}-${mm}-${dd}`,
      initiatedBy: '',
      reason: '',
      category: '',
      notForHire: false,
      comments: '',
    };
  }, []);
  const [terminationDraft, setTerminationDraft] = useState<TerminationDraft>(initialTerminationDraft);
  // Block popup for On Board crew + double-click guard during the fresh status check
  const [onBoardBlockMsg, setOnBoardBlockMsg] = useState<string | null>(null);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);

  // Mandatory fresh check: never Inactive/Terminate a signed-on (On Board) crew.
  // Rule: allow any KNOWN status except "On Board". Block "On Board".
  // Fail-safe: if status is unknown (load failed / empty), block too.
  const ensureNotOnBoard = async (action: 'Inactive' | 'Terminated'): Promise<boolean> => {
    try {
      setIsCheckingStatus(true);
      const { data: fresh } = await refetchDashboard();
      const freshStatus = fresh?.status?.status;

      if (freshStatus && freshStatus !== 'On Board') {
        return true;
      }

      if (freshStatus === 'On Board') {
        setOnBoardBlockMsg(`Status cannot be changed to ${action} while the crew member is On Board. Please sign off the crew member first.`);
      } else {
        setOnBoardBlockMsg(`Unable to verify the crew member's current status. Please reopen the profile and try again.`);
      }
      return false;
    } catch {
      setOnBoardBlockMsg(`Unable to verify the crew member's current status. Please reopen the profile and try again.`);
      return false;
    } finally {
      setIsCheckingStatus(false);
    }
  };
  const [isNextAvailabilityEditOpen, setIsNextAvailabilityEditOpen] = useState(false);
  const [tempNextAvailability, setTempNextAvailability] = useState<string>('');
  const [isNextAvailabilityDraftValid, setIsNextAvailabilityDraftValid] = useState(false);
  const [isRecruitmentDateEditOpen, setIsRecruitmentDateEditOpen] = useState(false);
  const [tempRecruitmentDate, setTempRecruitmentDate] = useState<string>('');
  const [isLicenseDialogOpen, setIsLicenseDialogOpen] = useState(false);
  const [isTrainingDialogOpen, setIsTrainingDialogOpen] = useState(false);
  const [isTravelDocDialogOpen, setIsTravelDocDialogOpen] = useState(false);
  const [isVisaDialogOpen, setIsVisaDialogOpen] = useState(false);
  const [isVesselSearchDialogOpen, setIsVesselSearchDialogOpen] = useState(false);
  
  // File attachment dialog state
  const [attachmentDialog, setAttachmentDialog] = useState<{
    open: boolean;
    section: 'document' | 'visa' | 'education' | 'license' | 'training' | 'seaService' | 'currentSeaService' | 'externalSeaService' | 'preJoiningMedical' | 'doctorVisit' | 'briefing' | 'debriefing';
    itemId: string;
    itemName: string;
  }>({
    open: false,
    section: 'document',
    itemId: '',
    itemName: ''
  });
  const [expandedDoctorVisits, setExpandedDoctorVisits] = useState<Set<string>>(() => new Set());
  


  const [seaServiceDateErrors, setSeaServiceDateErrors] = useState<Record<string, string>>({});
  const [spouseValidationError, setSpouseValidationError] = useState('');
  const [spouseFirstNameError, setSpouseFirstNameError] = useState('');
  const [spouseFamilyNameError, setSpouseFamilyNameError] = useState('');
  const [spouseDobError, setSpouseDobError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [nokEmailError, setNokEmailError] = useState('');
  const [mobileError, setMobileError] = useState('');
  const [firstNameError, setFirstNameError] = useState('');
  const [recruitmentDateError, setRecruitmentDateError] = useState('');
  const [dobError, setDobError] = useState('');
  const [docDateErrors, setDocDateErrors] = useState<Record<string, { issued?: string; expiry?: string }>>({});
  const [visaDateErrors, setVisaDateErrors] = useState<Record<string, { issued?: string; expiry?: string }>>({});
  const [licDateErrors, setLicDateErrors] = useState<Record<string, { issued?: string; expiry?: string }>>({});
  const [trainDateErrors, setTrainDateErrors] = useState<Record<string, { issued?: string; expiry?: string }>>({});
  const [docRequiredErrors, setDocRequiredErrors] = useState<Record<string, string>>({});
  const [visaRequiredErrors, setVisaRequiredErrors] = useState<Record<string, { issuingCountry?: string; visaType?: string }>>({});
  const [eduRequiredErrors, setEduRequiredErrors] = useState<Record<string, string>>({});
  const [licRequiredErrors, setLicRequiredErrors] = useState<Record<string, string>>({});
  const [trainRequiredErrors, setTrainRequiredErrors] = useState<Record<string, string>>({});
  type TrainingSortColumn = 'courseId' | 'trainingCourse' | 'issued' | null;
  type TrainingSortDirection = 'asc' | 'desc';
  const [trainingSortColumn, setTrainingSortColumn] = useState<TrainingSortColumn>('trainingCourse');
  const [trainingSortDirection, setTrainingSortDirection] = useState<TrainingSortDirection>('asc');
  const [seaServiceRequiredErrors, setSeaServiceRequiredErrors] = useState<Record<string, Record<string, string>>>({});
  const [deletedChildUuids, setDeletedChildUuids] = useState<string[]>([]);
  
  const dropdownButtonRef = useRef<HTMLButtonElement>(null);

  const {
    canView,
    canEdit,
    canCreate,
    canDelete,
    permissions,
    roleName,
    userId,
    userType,
    manningAgent: userManningAgent,
    isLoading: permissionsLoading,
  } = usePermissions();
  const isManningAgentUser = roleName === 'Manning Agent' && !!userManningAgent;

  const submitter = useMemo<{ name: string; role: string; userId: string }>(() => {
    const extractStringValue = (val: any): string => {
      if (!val) return '';
      if (typeof val === 'string') return val;
      if (typeof val === 'object') {
        return val.name || val.userName || val.fullName || val.displayName || val.role || '';
      }
      return String(val);
    };

    let resolvedName = '';
    try {
      const rawProfile = getDecryptedLocalStorageItem('userProfile', true);
      const profile = deepParseJson(rawProfile);
      if (profile && typeof profile === 'object') {
        const first = profile.firstname || profile.firstName || '';
        const last = profile.lastname || profile.lastName || '';
        const composed = `${first} ${last}`.trim();
        if (composed) resolvedName = composed;
        else {
          const direct = profile.fullName || profile.fullname || profile.displayName || profile.name || profile.userName;
          if (direct) resolvedName = String(direct);
        }
      }
      if (!resolvedName) {
        const decryptedSession = getDecryptedSessionStorageItem('crewUserName', true);
        resolvedName = extractStringValue(decryptedSession);
      }
      if (!resolvedName) resolvedName = sessionStorage.getItem('crewUserName') || '';
      if (!resolvedName) {
        const decryptedLS = getDecryptedLocalStorageItem('userName', true);
        resolvedName = extractStringValue(decryptedLS);
      }
      if (!resolvedName) resolvedName = localStorage.getItem('userName') || '';
    } catch {
      resolvedName = sessionStorage.getItem('crewUserName') || localStorage.getItem('userName') || '';
    }

    let resolvedRole = roleName || '';
    try {
      if (!resolvedRole) {
        const decryptedRole = getDecryptedSessionStorageItem('crewUserRole', true);
        resolvedRole = extractStringValue(decryptedRole);
      }
      if (!resolvedRole) resolvedRole = sessionStorage.getItem('crewUserRole') || '';
      if (!resolvedRole) {
        const decryptedDesignation = getDecryptedSessionStorageItem('crewDesignation', true);
        resolvedRole = extractStringValue(decryptedDesignation);
      }
      if (!resolvedRole) resolvedRole = sessionStorage.getItem('crewDesignation') || '';
    } catch {
      resolvedRole = resolvedRole || sessionStorage.getItem('crewUserRole') || sessionStorage.getItem('crewDesignation') || '';
    }

    let resolvedUserId = userId || '';
    if (!resolvedUserId) resolvedUserId = getCrewUserId() || '';

    return { name: resolvedName, role: resolvedRole, userId: resolvedUserId };
  }, [isTerminateOpen, roleName, userId]);

  const submittedByName = submitter.name;
  const submittedByRoleResolved = submitter.role;

  useEffect(() => {
    if (isTerminateOpen && !submittedByName && !submittedByRoleResolved) {
      console.warn('[Terminate Employment] Submitted-by could not be resolved from any source', { submittedByName, submittedByRoleResolved, userId: submitter.userId });
    }
  }, [isTerminateOpen, submittedByName, submittedByRoleResolved, submitter.userId]);

  const sectionMenuMap: Record<string, string | null> = {
    A: 'CP Dashboard',
    B: null,
    C: 'CP Travel ID Documents',
    D: 'CP Training Certificates',
    E: 'CP Sea Service',
    F: 'CP Medical',
    G: null,
  };

  const canViewSection = useCallback((sectionId: string): boolean => {
    if(sectionId==="G")return briefingPermissionsReady&&
      myBriefingPermissionsQuery.data?.effective.view===true&&
      medicalProfileProjectionQuery.data?.briefingAccess!=="Restricted";
    if (sectionId === 'H') return ['office', 'sail admin'].includes(userType?.trim().toLowerCase() || '')
      && (canView('Internal Comments') || canView('Internal Actions'));
    if (sectionId === 'F') {
      if (permissionsLoading) return false;
      const cpMenuView = permissions.some(permission =>
        permission.menuName?.trim().toLowerCase() === 'cp medical' && permission.canview,
      );
      const medicalAction = myMedicalPermissionsQuery.data;
      return cpMenuView || (medicalPermissionsReady && (
        medicalFitnessView || medicalClinicalView ||
        !!medicalAction?.fitness.create || !!medicalAction?.clinical.create
      ));
    }
    const menuName = sectionMenuMap[sectionId];
    if (!menuName) return true;
    if (permissions.length === 0) return true;
    return canView(menuName);
  }, [briefingPermissionsReady,myBriefingPermissionsQuery.data,medicalProfileProjectionQuery.data,permissions, canView, userType, permissionsLoading, myMedicalPermissionsQuery.data,
    medicalPermissionsReady, medicalFitnessView, medicalClinicalView]);

  const vesselActor = ['ship', 'vessel'].includes(userType?.trim().toLowerCase() || '');
  const canMedicalAction = (group: 'fitness' | 'clinical' | 'doctorVisits', action: 'view' | 'create' | 'edit' | 'delete') =>
    medicalDataReady && !permissionsLoading && !vesselActor && !isCrewTerminated && !isD3Blocked() &&
    !!myMedicalPermissionsQuery.data?.[group][action];
  const markMedicalGroupDirty = (id: string, group: 'fitness' | 'clinical') => {
    const current = medicalDirtyGroupsRef.current[id] || { fitness: false, clinical: false };
    medicalDirtyGroupsRef.current[id] = { ...current, [group]: true };
  };
  const sectionWriteRight = (sectionId: string, action: 'create' | 'edit' | 'delete') => {
    if (permissionsLoading || vesselActor) return false;
    if(sectionId==="G"&&(!briefingPermissionsReady||!myBriefingPermissionsQuery.data?.effective[action]))return false;
    const menuName = sectionMenuMap[sectionId] || 'Crew Database';
    return ({ create: canCreate, edit: canEdit, delete: canDelete })[action](menuName);
  };
  const canEditSection = (sectionId: string) => sectionWriteRight(sectionId, 'edit');
  const canCreateSection = (sectionId: string) => sectionWriteRight(sectionId, 'create');
  const canDeleteSection = (sectionId: string) => sectionWriteRight(sectionId, 'delete');
  // Presentation only: retain the old attachment/read cell for vessel users.
  // The tree guard and attachment dialog independently cap every write action.
  const canManageSection = (sectionId: string) =>
    !sectionMenuMap[sectionId]
    || canEdit(sectionMenuMap[sectionId]!)
    || canCreateSection(sectionId) || canDeleteSection(sectionId);
  const sectionControls = (sectionId: string, node: React.ReactNode, records: any[] = []) =>
    crewControlRights(node, {
      create: canCreateSection(sectionId), edit: canEditSection(sectionId), delete: canDeleteSection(sectionId),
    }, new Map(records.map(row => [String(row.id), Boolean(
      row.docUuid || row.visaUuid || row.eduUuid || row.licUuid || row.trainUuid ||
      row.seaUuid || row.medUuid || row.visitUuid || row.briefingUuid || row.debriefingUuid || row.childUuid,
    )])), !getEffectiveCrewUuid() ? canCreateSection(sectionId) : canEditSection(sectionId));

  const terminatedPermission = permissions.find(permission =>
    permission.menuName?.trim().toLowerCase() === 'terminated'
  );
  const canReactivate = !permissionsLoading
    && !vesselActor
    && terminatedPermission?.canview === true
    && terminatedPermission?.canedit === true;

  const canEditCrewDatabase = !permissionsLoading && !vesselActor && canEdit('Crew Database');

  const canReadD3Defaults =
    !permissionsLoading && canViewSection('D');

  const canSaveD3Defaults =
    canReadD3Defaults &&
    canCreateSection('D') &&
    !isCrewTerminated;

  const d3MastersQuery = useCompanyTrainingsV2({
    enabled: isOpen && canReadD3Defaults,
  });

  const d3MatrixQuery = useCompanyTrainingRequirementsV2({
    enabled: isOpen && canReadD3Defaults,
  });

  const d3Masters = d3MastersQuery.data || [];
  const d3IdentityMasters = d3MastersQuery.data || adminCompanyTrainings;
  const d3Requirements = d3MatrixQuery.data || [];

  const allSections = [
    { id: 'A', title: 'Dashboard', number: 'A' },
    { id: 'B', title: 'Seafarers\' Particulars', number: 'B' },
    { id: 'C', title: 'Travel & ID Documents', number: 'C' },
    { id: 'D', title: 'Training & Certificates', number: 'D' },
    { id: 'E', title: 'Sea Service', number: 'E' },
    { id: 'F', title: 'Medical', number: 'F' },
    { id: 'G', title: 'Brief & Debrief', number: 'G' },
    { id: 'H', title: 'Internal Comments', number: 'H' }
  ];

  const sections = useMemo(() =>
    allSections.filter(s => canViewSection(s.id)),
    [permissions, userType, canViewSection]
  );

  // Refs for scroll detection
  const sectionARef = useRef<HTMLDivElement>(null);
  const sectionBRef = useRef<HTMLDivElement>(null);
  const sectionCRef = useRef<HTMLDivElement>(null);
  const sectionDRef = useRef<HTMLDivElement>(null);
  const sectionERef = useRef<HTMLDivElement>(null);
  const sectionFRef = useRef<HTMLDivElement>(null);
  const sectionGRef = useRef<HTMLDivElement>(null);
  const sectionHRef = useRef<HTMLDivElement>(null);
  const isBatchSavingRef = useRef(false);
  const deletingContextRef = useRef<{ crewId: string; count: number } | null>(null);
  const medicalDirtyGroupsRef = useRef<Record<string, { fitness: boolean; clinical: boolean }>>({});
  const doctorVisitDirtyRef = useRef<Set<string>>(new Set());
  const [isBatchSaving, setIsBatchSaving] = useState(false);

  type D3Resume = {
    session: D3Session;
    profile: NonNullable<typeof detailedCrewData> | null;
    token: object;
  };

  const d3SessionRef = useRef<D3Session | null>(null);
  const [d3Session, setD3Session] = useState<D3Session | null>(null);

  const firstCreateOwnerRef =
    useRef<D3FirstCreateOperation | null>(null);

  const createdCrewIdOwnerRef = useRef<D3Session | null>(null);

  const d3HandoffNeededRef = useRef(
    d3FirstCreates.pending().length > 0,
  );

  const [d3Resume, setD3Resume] = useState<D3Resume | null>(null);
  const [d3HandoffError, setD3HandoffError] = useState<string | null>(null);
  const [d3Retry, setD3Retry] = useState(0);
  const [, renderD3State] = useState(0);
  const [d3PendingDeleteCount, setD3PendingDeleteCount] = useState(0);

  const isD3Blocked = () => {
    const session = d3SessionRef.current;

    return (
      !isOpen ||
      !session?.open ||
      session.crewKey !== crewUuid ||
      d3HandoffNeededRef.current ||
      (
        d3FirstCreates.pending().length > 0 &&
        firstCreateOwnerRef.current?.session !== session
      )
    );
  };

  const armD3Handoff = () => {
    const session = d3SessionRef.current;
    if (session) session.open = false;

    if (
      !d3HandoffNeededRef.current &&
      d3FirstCreates.pending().length === 0
    ) {
      return;
    }

    d3HandoffNeededRef.current = true;
    createdCrewIdRef.current = null;
    createdCrewIdOwnerRef.current = null;
    setCreatedCrewId(null);
    setD3Resume(null);
    setD3HandoffError(null);
    setIsTrainingDialogOpen(false);
    setAttachmentDialog(previous => ({ ...previous, open: false }));
    setEditingSections({ B1: false, B2: false, B3: false });
    renderD3State(value => value + 1);
  };

  const handleD3Close = () => {
    armD3Handoff();
    onClose();
  };

  useLayoutEffect(() => {
    if (d3FirstCreates.pending().length > 0) {
      d3HandoffNeededRef.current = true;
    }

    const session = createD3Session(isOpen, crewUuid);

    d3SessionRef.current = session;
    setD3Session(session);
    setD3Resume(null);
    setD3HandoffError(null);
    setD3PendingDeleteCount(0);

    if (d3HandoffNeededRef.current) {
      createdCrewIdRef.current = null;
      createdCrewIdOwnerRef.current = null;
      setCreatedCrewId(null);
      setIsTrainingDialogOpen(false);
      setAttachmentDialog(previous => ({ ...previous, open: false }));
      setEditingSections({ B1: false, B2: false, B3: false });
    }

    return () => {
      session.open = false;
    };
  }, [isOpen, crewUuid]);

  // Refs for click-outside detection on B1/B2/B3
  const sectionB1Ref = useRef<HTMLDivElement>(null);
  const sectionB2Ref = useRef<HTMLDivElement>(null);
  const sectionB3Ref = useRef<HTMLDivElement>(null);

  // External API hooks for master data with 5-minute cache and 2 retry attempts
  const { data: externalVesselTypesData, isLoading: vesselTypesLoading } = useVesselTypesV2();
  // useAllVesselsV2 returns every vessel including inactive ones — required so that
  // historical sea service, medicals, briefings and de-briefings entries can reference
  // vessels that are no longer active. Other modules keep using useVesselsV2.
  const { data: externalVesselsData, isLoading: vesselsLoading } = useAllVesselsV2();
  // Active-only choices for F1, G1 and G2.
  // Keep the all-vessel source above unchanged for E1.
  const {
    data: activeVesselsData,
    isLoading: activeVesselsLoading,
    isError: activeVesselsError,
  } = useVesselsV2();
  const { data: externalNationalitiesData, isLoading: nationalitiesLoading } = useNationalitiesV2();
  const { data: externalCountriesData, isLoading: countriesLoading } = useCountriesV2();
  const { data: externalLanguagesData, isLoading: languagesLoading } = useLanguagesV2();

  // Process vessel types from V2 masters
  const vesselTypeMasterDataRaw = useMemo(() => {
    if (externalVesselTypesData && Array.isArray(externalVesselTypesData) && externalVesselTypesData.length > 0) {
      return externalVesselTypesData;
    }
    return [];
  }, [externalVesselTypesData]);
  
  // Filter to Level 2 and Level 3 types for dropdown (not Level 1 categories)
  // Sort alphabetically to match Recruitment form ordering
  // External API uses 'vesselType' field for name, 'vtuid' for ID
  const vesselTypeMasterData = useMemo(() => {
    if (vesselTypeMasterDataRaw.length > 0) {
      const hasLevelField = vesselTypeMasterDataRaw.some((vt: any) => vt.level !== undefined);
      const filteredTypes = hasLevelField 
        ? vesselTypeMasterDataRaw.filter((vt: any) => vt.level && vt.level >= 2)
        : vesselTypeMasterDataRaw;
      
      if (filteredTypes.length > 0) {
        return filteredTypes
          .map((vt: any) => vt.vesselType || vt.name)
          .filter(Boolean)
          .sort((a: string, b: string) => a.localeCompare(b));
      }
    }
    return DEFAULT_DROPDOWN_VESSEL_TYPES;
  }, [vesselTypeMasterDataRaw]);

  // Process vessels from external API for E1 Sea Service dropdown
  const vesselMasterData = useMemo(() => {
    if (externalVesselsData && Array.isArray(externalVesselsData) && externalVesselsData.length > 0) {
      return externalVesselsData;
    }
    return [];
  }, [externalVesselsData]);

  // Transform vessel master data for dropdown (name display, UUID storage, vessel type link)
  // Uses vesselUuid from local master_vessels table as the value key
  const vesselOptions = useMemo(() => {
    return vesselMasterData
      .filter((v: any) => (v.vessel || v.name) && (v.vesselUuid || v.uuid))
      .map((v: any) => ({
        code: v.vesselUuid || v.uuid,
        name: v.vessel || v.name,
        // Vessel particulars from master_vessels, used to auto-bind E1
        // Company sea service fields when a vessel is selected.
        vesselType: v.vesselType || null,
        deadWeight: v.deadWeight || null,
        vesselOwner: v.vesselOwner || null,
        engineTypePower: v.engineTypePower || null,
      }))
      .sort((a: any, b: any) => a.name.localeCompare(b.name));
  }, [vesselMasterData]);

  const activeVesselOptions = useMemo(() => {
    if (!Array.isArray(activeVesselsData)) {
      return [];
    }
    return activeVesselsData
      .filter(
        (v: any) => (v.vessel || v.name) && (v.vesselUuid || v.uuid)
      )
      .map((v: any) => ({
        code: v.vesselUuid || v.uuid,
        name: v.vessel || v.name,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [activeVesselsData]);

  const NATIONALITIES = useMemo(() => {
    if (externalNationalitiesData && Array.isArray(externalNationalitiesData) && externalNationalitiesData.length > 0) {
      return externalNationalitiesData.map((n: any) => n.nationality || n.name).filter(Boolean).sort();
    }
    return [];
  }, [externalNationalitiesData]);

  const languageMasterData = useMemo(() => {
    if (externalLanguagesData && Array.isArray(externalLanguagesData) && externalLanguagesData.length > 0) {
      return externalLanguagesData.map((l: any) => l.languageName || l.name).filter(Boolean).sort();
    }
    return [];
  }, [externalLanguagesData]);

  const countryMasterData = useMemo(() => {
    if (externalCountriesData && Array.isArray(externalCountriesData) && externalCountriesData.length > 0) {
      return externalCountriesData.map((c: any) => c.countryName || c.name).filter(Boolean).sort();
    }
    return [];
  }, [externalCountriesData]);

  // Fetch Manning Agents from V2 dedicated table
  const { data: manningAgentsData } = useManningAgentsV2();
  
  // Fetch Crew Pool from V2 dedicated table
  const { data: crewPoolData } = useCrewPoolsV2();
  
  // Extract manning agent names from master data
  const manningAgentOptions = useMemo(() => {
    const agents = manningAgentsData || [];
    return agents
      .filter((agent: any) => agent.name && agent.name.trim().length > 0)
      .map((agent: any) => ({
        id: agent.id,
        name: agent.name,
        country: agent.country || '',
        email: agent.email || ''
      }))
      .sort((a: any, b: any) => a.name.localeCompare(b.name));
  }, [manningAgentsData]);

  // Extract crew pool names from master data
  const crewPoolOptions = useMemo(() => {
    const pools = crewPoolData || [];
    return pools
      .filter((pool: any) => pool.name && pool.name.trim().length > 0)
      .map((pool: any) => ({
        id: pool.id,
        name: pool.name
      }))
      .sort((a: any, b: any) => a.name.localeCompare(b.name));
  }, [crewPoolData]);

  // Initialize form data with crew member data
  // Note: presentRank is normalized to convert positions (e.g., "OS_1") to actual ranks (e.g., "OS")
  const [formData, setFormData] = useState<FormData>({
    // A1.1 General Particulars
    firstName: crewMember?.firstName || '',
    middleName: crewMember?.middleName || '',
    familyName: crewMember?.familyName || '',
    gender: '',
    nationality: crewMember?.nationality || '',
    presentRank: normalizeRank(crewMember?.presentRank || '') || crewMember?.presentRank || '',
    dateOfBirth: crewMember?.dob || '',
    ageInYears: crewMember?.age || '',
    placeOfBirthCity: '',
    placeOfBirthCountry: '',
    heightCm: '',
    weightKg: '',
    bmi: '',
    nativeLanguage: '',
    foreignLanguages: '',
    englishProficiency: '',
    rankAppliedFor: '',
    vesselType: [],
    manningAgent: '',
    crewPool: '',
    employeeId: crewMember?.employeeId || '',
    recruitmentDate: '',
    nextAvailability: '',
    
    // A1.2 Address & Contact Info
    countryOfResidence: '',
    nearestAirport: '',
    residentialAddressLine1: '',
    residentialAddressLine2: '',
    contactLandline: '',
    mobile: '',
    email: '',
    
    // A1.3 Family and NOK
    maritalStatus: '',
    numberOfDependentChildren: '',
    fatherName: '',
    motherName: '',
    spouseFirstName: '',
    spouseMiddleName: '',
    spouseFamilyName: '',
    spouseDateOfBirth: '',
    children: [],
    nokFirstName: '',
    nokMiddleName: '',
    nokFamilyName: '',
    nokTelephone: '',
    nokEmail: '',
    nokAddress: '',
    nokRelationship: '',
    
    // A2.1 Travel and Identification Documents
    documents: [],
    
    // A2.2 Visas
    visas: [],
    
    // A3.1 Education
    education: [],
    
    // A3.2 License & DCE
    licenses: [],
    
    // A3.3 Training Courses
    trainingCourses: [],
    
    // A4.1 Sea Service - Current Company
    currentCompanySeaService: [],
    
    // A4.2 Sea Service - External
    externalSeaService: [],
    
    // F1. Pre Joining Medicals
    preJoiningMedicals: [],
    
    // F2. Doctor Visits
    doctorVisits: [],

    // G1. Briefing
    briefings: [],

    // G2. De briefing
    debriefings: []
  });
  const canWriteAddress = personalCanEdit || (personalCanCreate && !hasPersonalValue(
    formData.countryOfResidence, formData.nearestAirport, formData.residentialAddressLine1,
    formData.residentialAddressLine2, formData.contactLandline, formData.mobile, formData.email,
  ));
  const canWriteFamily = personalCanEdit || (personalCanCreate && !hasPersonalValue(
    formData.maritalStatus, formData.numberOfDependentChildren, formData.fatherName,
    formData.motherName, formData.spouseFirstName, formData.spouseMiddleName,
    formData.spouseFamilyName, formData.spouseDateOfBirth,
  ));
  const canWriteNok = personalCanEdit || (personalCanCreate && !hasPersonalValue(
    formData.nokFirstName, formData.nokMiddleName, formData.nokFamilyName,
    formData.nokTelephone, formData.nokEmail, formData.nokAddress, formData.nokRelationship,
  ));

  const runSeaServiceOverlapCheck = useCallback(() => {
    const allSeaRows = [
      ...(formData.currentCompanySeaService || []).filter((r: any) => !r.isVesselSynced),
      ...(formData.externalSeaService || []),
    ].filter((r: any) => !!(r.from || r.fromDate));

    const newErrors: Record<string, string> = {};
    for (let i = 0; i < allSeaRows.length; i++) {
      for (let j = i + 1; j < allSeaRows.length; j++) {
        const a = allSeaRows[i] as any;
        const b = allSeaRows[j] as any;
        const aFrom = a.from || a.fromDate || '';
        const aTo = (a.to && a.to !== '') ? a.to : ((a.toDate && a.toDate !== '') ? a.toDate : null);
        const bFrom = b.from || b.fromDate || '';
        const bTo = (b.to && b.to !== '') ? b.to : ((b.toDate && b.toDate !== '') ? b.toDate : null);
        if (!aFrom || !bFrom) continue;
        const noOverlap =
          (aTo !== null && aTo < bFrom) ||
          (bTo !== null && bTo < aFrom);
        if (!noOverlap) {
          const aKey = a.id || a.seaUuid || `sea-${aFrom}`;
          const bKey = b.id || b.seaUuid || `sea-${bFrom}`;
          newErrors[aKey] = 'Sea service dates overlap with another record.';
          newErrors[bKey] = 'Sea service dates overlap with another record.';
        }
      }
    }
    setSeaServiceDateErrors(newErrors);
    return newErrors;
  }, [formData.currentCompanySeaService, formData.externalSeaService]);

  // E1 Company's Vessel Type is locked to master_vessels (vesselCode is only ever
  // set by the Company vessel dropdown) — a blank value with a vessel already
  // selected means the vessel's master data doesn't resolve, not that nothing was
  // picked yet, so it gets a more actionable message.
  const getVesselTypeRequiredMessage = (service: any): string =>
    service.vesselCode
      ? "This vessel's Vessel Type isn't in the Vessel Type master. Ask an admin to fix master_vessels or add the type, then re-select the vessel."
      : 'Vessel type is required.';

  const validateSeaServiceFieldOnBlur = useCallback((serviceId: string, service: any) => {
    const fieldErrors: Record<string, string> = {};
    if (!(service.vesselName || '').trim()) fieldErrors.vesselName = 'Vessel name is required.';
    if (!(service.vesselType || '').trim()) fieldErrors.vesselType = getVesselTypeRequiredMessage(service);
    if (!(service.rank || '').trim()) fieldErrors.rank = 'Rank is required.';
    if (!(service.from || service.fromDate || '').trim()) fieldErrors.from = 'From date is required.';
    if (!(service.to || service.toDate || '').trim()) fieldErrors.to = 'To date is required.';
    setSeaServiceRequiredErrors(prev => {
      if (Object.keys(fieldErrors).length > 0) return { ...prev, [serviceId]: fieldErrors };
      const next = { ...prev };
      delete next[serviceId];
      return next;
    });
  }, []);

  const calculateSeaServicePeriod = (fromDate: string, toDate: string): string => {
    if (!fromDate || !toDate) return '';
    try {
      const from = new Date(fromDate);
      const to = new Date(toDate);
      if (isNaN(from.getTime()) || isNaN(to.getTime())) return '';
      const months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
      const days = to.getDate() - from.getDate();
      const totalMonths = months + (days / 30);
      return totalMonths >= 0 ? totalMonths.toFixed(1) : '';
    } catch {
      return '';
    }
  };

  useEffect(() => {
    const session = d3Session;

    if (
      !session?.open ||
      !isOpen ||
      session.crewKey !== crewUuid ||
      !d3HandoffNeededRef.current
    ) {
      return;
    }

    let disposed = false;

    const isCurrent = () =>
      !disposed &&
      session.open &&
      d3SessionRef.current === session;

    setD3HandoffError(null);
    setD3Resume(null);

    void (async () => {
      try {
        const result = await loadD3Handoff<
          NonNullable<typeof detailedCrewData>
        >(
          d3FirstCreates,
          session.crewKey,
          isCurrent,
          async selectedCrewUuid => {
            const queryKey = [
              V2_QUERY_KEY,
              'crew',
              selectedCrewUuid,
              'full-profile',
            ];

            await queryClient.cancelQueries({
              queryKey,
              exact: true,
            });

            if (!isCurrent()) {
              throw new Error('The selected crew changed.');
            }

            return queryClient.fetchQuery({
              queryKey,
              staleTime: 0,
              queryFn: async () =>
                mapV2FullProfileToLegacy(
                  await crewPoolApiV2.getCrewFullProfile(selectedCrewUuid),
                ),
            });
          },
        );

        if (!result || !isCurrent()) return;

        setD3Resume({
          session,
          profile: result.profile,
          token: {},
        });
      } catch (error) {
        if (!isCurrent()) return;

        setD3HandoffError(
          error instanceof Error
            ? error.message
            : 'Unable to load the selected crew profile.',
        );
      }
    })();

    return () => {
      disposed = true;
    };
  }, [d3Session, d3Retry]);

  useLayoutEffect(() => {
    if (
      !d3HandoffNeededRef.current ||
      !d3Resume ||
      !isOpen ||
      !d3Resume.session.open ||
      d3SessionRef.current !== d3Resume.session ||
      d3Resume.session.crewKey !== crewUuid ||
      formData[D3_HYDRATION_COMMIT] !== d3Resume.token
    ) {
      return;
    }

    d3HandoffNeededRef.current = false;
    setD3HandoffError(null);
    renderD3State(value => value + 1);
  }, [formData, d3Resume, isOpen, crewUuid]);

  // Update form data when detailed crew data loads from API
  // V2: Check both crewUuid and id for compatibility
  useEffect(() => {
    if (isBatchSavingRef.current) return;

    const session = d3SessionRef.current;
    if (
      !isOpen ||
      !session?.open ||
      session.crewKey !== crewUuid
    ) {
      return;
    }

    const resume = d3HandoffNeededRef.current ? d3Resume : null;

    if (
      d3HandoffNeededRef.current &&
      (!resume || resume.session !== session)
    ) {
      return;
    }

    const profileToApply = resume ? resume.profile : detailedCrewData;

    if (profileToApply && (crewMember?.crewUuid || crewMember?.id)) {
      const detailedCrewData = profileToApply;
      const currentCrewId = crewMember?.crewUuid || crewMember?.id || '';
      const ctx = deletingContextRef.current;
      const preserveLocalRows =
        !resume &&
        !!(ctx && ctx.crewId === currentCrewId && ctx.count > 0);
      if (preserveLocalRows) {
        clearDeletingForCrew();
      }
      setDeletedChildUuids([]);
      setFormData(prev => {
        if (d3SessionRef.current !== session || !session.open) {
          return prev;
        }

        const localOnlyDocs = preserveLocalRows ? prev.documents.filter((d: any) => !d.docUuid) : [];
        const localOnlyVisas = preserveLocalRows ? prev.visas.filter((v: any) => !v.visaUuid) : [];
        const localOnlyEdu = preserveLocalRows ? prev.education.filter((e: any) => !e.eduUuid) : [];
        const localOnlyLicenses = preserveLocalRows ? prev.licenses.filter((l: any) => !l.licUuid) : [];
        const localOnlyTraining = resume
          ? []
          : prev.trainingCourses.filter(course =>
              !course.trainUuid &&
              (
                course.matrixDefault
                  ? (
                      session.crewKey === currentCrewId &&
                      course.id.startsWith(session.prefix)
                    )
                  : preserveLocalRows
              ),
            );
        const localOnlyCurrentSS = preserveLocalRows ? prev.currentCompanySeaService.filter((s: any) => !s.seaUuid) : [];
        const localOnlyExternalSS = preserveLocalRows ? prev.externalSeaService.filter((s: any) => !s.seaUuid) : [];
        const localOnlyMedicals = preserveLocalRows
          ? prev.preJoiningMedicals.filter((m: any) => !m.isServerRecord && !m.medUuid && !m.clinicalRef)
          : [];
        const localOnlyDoctorVisits = preserveLocalRows ? prev.doctorVisits.filter((v: any) => !v.visitUuid) : [];
        const localOnlyBriefings = preserveLocalRows ? prev.briefings.filter((b: any) => !b.briefingUuid) : [];
        const localOnlyDebriefings = preserveLocalRows ? prev.debriefings.filter((d: any) => !d.debriefingUuid) : [];

        const withViewUrl = (items: any[], basePath: string) =>
          (items || []).map((it: any) => ({
            ...it,
            attachments: Array.isArray(it?.attachments)
              ? it.attachments.map((att: any) =>
                  att?.attUuid ? { ...att, viewUrl: `${basePath}/${att.attUuid}/raw` } : att
                )
              : it?.attachments,
          }));

        const travelIdRestricted = detailedCrewData.travelIdAccess === "Restricted" ||
          detailedCrewData.documents === "Restricted" ||
          detailedCrewData.visas === "Restricted";
        const serverDocs = travelIdRestricted
          ? []
          : Array.isArray(detailedCrewData.documents)
            ? detailedCrewData.documents
            : detailedCrewData.documents
              ? JSON.parse(detailedCrewData.documents)
              : [];
        const serverVisas = travelIdRestricted
          ? []
          : Array.isArray(detailedCrewData.visas)
            ? detailedCrewData.visas
            : detailedCrewData.visas
              ? JSON.parse(detailedCrewData.visas)
              : [];
        const trainingCertRestricted = detailedCrewData.trainingCertAccess === "Restricted" ||
          detailedCrewData.education === "Restricted" ||
          detailedCrewData.licenses === "Restricted" ||
          detailedCrewData.trainingCourses === "Restricted";
        const serverEdu = trainingCertRestricted
          ? []
          : Array.isArray(detailedCrewData.education) 
            ? detailedCrewData.education 
            : detailedCrewData.education 
              ? JSON.parse(detailedCrewData.education) 
              : [];
        const serverLicenses = trainingCertRestricted
          ? []
          : (Array.isArray(detailedCrewData.licenses) 
            ? detailedCrewData.licenses 
            : detailedCrewData.licenses 
              ? JSON.parse(detailedCrewData.licenses) 
              : []).map((l: any) => ({ ...l, fromDatabase: !!(l.licenseId && l.licenseId.trim()) }));
        const serverTraining = (() => {
          if (trainingCertRestricted) return [];
          const raw = (Array.isArray(detailedCrewData.trainingCourses) 
            ? detailedCrewData.trainingCourses 
            : detailedCrewData.trainingCourses 
              ? JSON.parse(detailedCrewData.trainingCourses) 
              : []).map((t: any) => ({ ...t, fromDatabase: !!(t.courseId && t.courseId.trim()) }));
          const orderMap = new Map<string, number>();
          adminCompanyTrainings.forEach((ct, idx) => orderMap.set(ct.companyId, idx));
          const UNMAPPED_DB_BASE = 500;
          const MANUAL_BASE = 1000;
          let unmappedIdx = 0;
          raw.forEach((t: any) => {
            const cid = (t.courseId || '').trim();
            if (cid && orderMap.has(cid)) {
              t.sortOrder = orderMap.get(cid);
            } else if (cid) {
              t.sortOrder = UNMAPPED_DB_BASE + unmappedIdx++;
            } else {
              t.sortOrder = MANUAL_BASE + (t.sortOrder ?? 0);
            }
          });
          raw.sort((a: any, b: any) => {
            const aOrder = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
            const bOrder = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
            return aOrder - bOrder;
          });
          return raw;
        })();
        const seaServiceRestricted = detailedCrewData.seaServiceAccess === "Restricted" ||
          detailedCrewData.seaService === "Restricted";
        const serverCurrentSS = (() => {
          if (seaServiceRestricted) return [];
          const services = Array.isArray(detailedCrewData.currentCompanySeaService) 
            ? detailedCrewData.currentCompanySeaService 
            : detailedCrewData.currentCompanySeaService 
              ? JSON.parse(detailedCrewData.currentCompanySeaService) 
              : [];
          return services.map((s: SeaService) => ({
            ...s,
            periodMonths: s.from && s.to ? calculateSeaServicePeriod(s.from, s.to) : s.periodMonths || ''
          }));
        })();
        const serverExternalSS = (() => {
          if (seaServiceRestricted) return [];
          const services = Array.isArray(detailedCrewData.externalSeaService) 
            ? detailedCrewData.externalSeaService 
            : detailedCrewData.externalSeaService 
              ? JSON.parse(detailedCrewData.externalSeaService) 
              : [];
          return services.map((s: SeaService) => ({
            ...s,
            periodMonths: s.from && s.to ? calculateSeaServicePeriod(s.from, s.to) : s.periodMonths || ''
          }));
        })();
        const serverMedicals = (() => {
          const projectedMedicals = medicalProfileProjectionQuery.data?.medicals;
          if (Array.isArray(projectedMedicals)) {
            return projectedMedicals.map((medical: any, index: number) => {
              const mapped = mapV2PreJoiningMedicalToLegacy(medical);
              const clinicalRef = typeof medical.clinicalRef === 'string' && medical.clinicalRef.startsWith('clinical:')
                ? medical.clinicalRef
                : undefined;
              const recordHandle = clinicalRef || medical.medUuid || mapped.medUuid || medical.id || `MED-${index + 1}`;
              return {
                ...mapped,
                id: recordHandle,
                medUuid: medical.medUuid || clinicalRef || mapped.medUuid,
                clinicalRef,
                isServerRecord: true,
                vesselCode: mapped.vesselCode || '',
                clinicHospital: medical.clinicHospital || '',
                attachmentRef: medical.attachmentRef || undefined,
                attachments: (mapped.attachments || []).map((attachment: any) =>
                  attachment?.attUuid
                    ? { ...attachment, viewUrl: `/api/v2/crew-pool/medical/attachments/${attachment.attUuid}/raw` }
                    : attachment
                ),
              };
            });
          }
          const medicals = Array.isArray(detailedCrewData.preJoiningMedicals) 
            ? detailedCrewData.preJoiningMedicals 
            : detailedCrewData.preJoiningMedicals 
              ? JSON.parse(detailedCrewData.preJoiningMedicals) 
              : [];
          return medicals.map((m: PreJoiningMedical, index: number) => ({
            ...m,
            id: m.id || `MED-${index + 1}`,
            isServerRecord: true,
            vesselCode: m.vesselCode || ''
          }));
        })();
        const serverDoctorVisits = (() => {
          const projectedVisits = medicalProfileProjectionQuery.data?.doctorVisits;
          if (Array.isArray(projectedVisits)) {
            return projectedVisits.map((visit: any, index: number) => ({
              ...mapV2DoctorVisitToLegacy(visit),
              id: visit.visitUuid || visit.id || `DRV-${index + 1}`,
            }));
          }
          const visits = Array.isArray(detailedCrewData.doctorVisits) 
            ? detailedCrewData.doctorVisits 
            : detailedCrewData.doctorVisits 
              ? JSON.parse(detailedCrewData.doctorVisits) 
              : [];
          return visits.map((v: DoctorVisit, index: number) => ({
            ...v,
            id: v.id || `DRV-${index + 1}`,
          }));
        })();
        const serverBriefings = (() => {
          const items = Array.isArray(detailedCrewData.briefings) 
            ? detailedCrewData.briefings 
            : detailedCrewData.briefings 
              ? JSON.parse(detailedCrewData.briefings) 
              : [];
          return items.map((b: Briefing, index: number) => ({
            ...b,
            id: b.id || `BRF-${index + 1}`,
            vesselCode: b.vesselCode || '',
            attachments: Array.isArray((b as any).attachments)
              ? (b as any).attachments.map((att: any) =>
                  att?.attUuid
                    ? { ...att, viewUrl: `/api/v2/crew-pool/briefing-attachments/${att.attUuid}/raw` }
                    : att
                )
              : (b as any).attachments,
          }));
        })();
        const serverDebriefings = (() => {
          const items = Array.isArray(detailedCrewData.debriefings) 
            ? detailedCrewData.debriefings 
            : detailedCrewData.debriefings 
              ? JSON.parse(detailedCrewData.debriefings) 
              : [];
          return items.map((d: Debriefing, index: number) => ({
            ...d,
            id: d.id || `DBF-${index + 1}`,
            vesselCode: d.vesselCode || '',
            attachments: Array.isArray((d as any).attachments)
              ? (d as any).attachments.map((att: any) =>
                  att?.attUuid
                    ? { ...att, viewUrl: `/api/v2/crew-pool/debriefing-attachments/${att.attUuid}/raw` }
                    : att
                )
              : (d as any).attachments,
          }));
        })();

        return {
          ...prev,
          [D3_HYDRATION_COMMIT]:
            resume?.token ?? prev[D3_HYDRATION_COMMIT],
          // A1.1 General Particulars
          firstName: detailedCrewData.firstName || '',
          middleName: detailedCrewData.middleName || '',
          familyName: detailedCrewData.familyName || '',
          gender: detailedCrewData.gender || '',
          nationality: detailedCrewData.nationality || '',
          presentRank: normalizeRank(detailedCrewData.presentRank || '') || detailedCrewData.presentRank || '',
          dateOfBirth: detailedCrewData.dob || detailedCrewData.dateOfBirth || '',
          ageInYears: detailedCrewData.age === "Restricted" || detailedCrewData.dob === "Restricted" ||
            detailedCrewData.dateOfBirth === "Restricted" ? "Restricted" :
            detailedCrewData.age || calculateAge(detailedCrewData.dob || detailedCrewData.dateOfBirth || ''),
          placeOfBirthCity: detailedCrewData.placeOfBirthCity || '',
          placeOfBirthCountry: detailedCrewData.placeOfBirthCountry || '',
          heightCm: detailedCrewData.height || detailedCrewData.heightCm || '',
          weightKg: detailedCrewData.weight || detailedCrewData.weightKg || '',
          bmi: detailedCrewData.bmi || calculateBMI(
            detailedCrewData.height || detailedCrewData.heightCm || '',
            detailedCrewData.weight || detailedCrewData.weightKg || ''
          ),
          nativeLanguage: detailedCrewData.nativeLanguage || '',
          foreignLanguages: detailedCrewData.foreignLanguages || '',
          englishProficiency: detailedCrewData.englishProficiency || '',
          rankAppliedFor: normalizeRank(detailedCrewData.rankAppliedFor || '') || detailedCrewData.rankAppliedFor || '',
          vesselType: Array.isArray(detailedCrewData.vesselTypes) 
            ? detailedCrewData.vesselTypes 
            : detailedCrewData.vesselTypes 
              ? [detailedCrewData.vesselTypes] 
              : [],
          manningAgent: detailedCrewData.manningAgent || '',
          crewPool: detailedCrewData.crewPool || '',
          employeeId: detailedCrewData.employeeId || '',
          recruitmentDate: detailedCrewData.recruitmentDate || '',
          nextAvailability: detailedCrewData.nextAvailability || '',
          
          // A1.2 Address & Contact Info
          countryOfResidence: detailedCrewData.countryOfResidence || '',
          nearestAirport: detailedCrewData.nearestAirport || '',
          residentialAddressLine1: detailedCrewData.residentialAddressLine1 || '',
          residentialAddressLine2: detailedCrewData.residentialAddressLine2 || '',
          contactLandline: detailedCrewData.contactLandline || '',
          mobile: detailedCrewData.mobile || '',
          email: detailedCrewData.email || '',
          
          // A1.3 Family and NOK
          maritalStatus: detailedCrewData.maritalStatus || '',
          numberOfDependentChildren: detailedCrewData.numberOfDependentChildren || '',
          fatherName: detailedCrewData.fatherName || '',
          motherName: detailedCrewData.motherName || '',
          spouseFirstName: detailedCrewData.spouseFirstName || '',
          spouseMiddleName: detailedCrewData.spouseMiddleName || '',
          spouseFamilyName: detailedCrewData.spouseFamilyName || '',
          spouseDateOfBirth: detailedCrewData.spouseDateOfBirth || '',
          children: detailedCrewData.children === "Restricted"
            ? []
            : Array.isArray(detailedCrewData.children)
            ? detailedCrewData.children 
            : detailedCrewData.children 
              ? JSON.parse(detailedCrewData.children) 
              : [],
          nokFirstName: detailedCrewData.nokFirstName || '',
          nokMiddleName: detailedCrewData.nokMiddleName || '',
          nokFamilyName: detailedCrewData.nokFamilyName || '',
          nokTelephone: detailedCrewData.nokTelephone || '',
          nokEmail: detailedCrewData.nokEmail || '',
          nokAddress: detailedCrewData.nokAddress || '',
          nokRelationship: detailedCrewData.nokRelationship || '',
          
          // Complex data arrays - merge server data with local-only rows during deletes
          documents: [...withViewUrl(serverDocs, '/api/v2/crew-pool/documents/attachments'), ...localOnlyDocs],
          visas: [...withViewUrl(serverVisas, '/api/v2/crew-pool/visas/attachments'), ...localOnlyVisas],
          education: [...withViewUrl(serverEdu, '/api/v2/crew-pool/education/attachments'), ...localOnlyEdu],
          licenses: [...withViewUrl(serverLicenses, '/api/v2/crew-pool/licenses/attachments'), ...localOnlyLicenses],
          trainingCourses: mergeD3LocalRows(
            withViewUrl(
              serverTraining,
              '/api/v2/crew-pool/training/attachments',
            ),
            localOnlyTraining,
            d3IdentityMasters,
            session.deletedUuids,
          ),
          currentCompanySeaService: [...withViewUrl(serverCurrentSS, '/api/v2/crew-pool/sea-service/attachments'), ...localOnlyCurrentSS],
          externalSeaService: [...withViewUrl(serverExternalSS, '/api/v2/crew-pool/sea-service/attachments'), ...localOnlyExternalSS],
          preJoiningMedicals: [...withViewUrl(serverMedicals, '/api/v2/crew-pool/medical/attachments'), ...localOnlyMedicals],
          doctorVisits: [...withViewUrl(serverDoctorVisits, '/api/v2/crew-pool/doctor-visits/attachments'), ...localOnlyDoctorVisits],
          briefings: [...serverBriefings, ...localOnlyBriefings],
          debriefings: [...serverDebriefings, ...localOnlyDebriefings],
        };
      });
      
      // Also load the uploaded photo from crew data (or reset if no photo)
      setUploadedPhoto(detailedCrewData.uploadedPhoto || null);
    }
  }, [
    detailedCrewData,
    medicalProfileProjectionQuery.data,
    crewMember?.crewUuid,
    crewMember?.id,
    adminCompanyTrainings,
    d3Resume,
  ]);

  // Mark E1 rows that were auto-generated via vessel sign-on as isVesselSynced
  useEffect(() => {
    if (!crewAssignmentsData || crewAssignmentsData.length === 0) return;

    // Build a set of "vesselUuid|signOnDate" keys from all on-board assignments
    const activeAssignments = new Map<string, string>();
    crewAssignmentsData.forEach((a: any) => {
      if (a.vesselUuid && a.signOnDate && !a.signOffDate) {
        activeAssignments.set(a.vesselUuid, String(a.signOnDate).slice(0, 10));
      }
    });

    setFormData(prev => {
      const updated = (prev.currentCompanySeaService || []).map((sea: any) => {
        if (!sea.seaUuid) return sea; // manual (unsaved) rows are never synced
        const vesselKey = sea.vesselCode || sea.vesselUuid || '';
        const signOn = activeAssignments.get(vesselKey);
        const rowFrom = String(sea.from || sea.fromDate || '').slice(0, 10);
        const rowOpen = !(sea.to || sea.toDate);
        const isSynced = !!signOn && rowOpen && !!rowFrom && rowFrom >= signOn;
        if (isSynced === !!(sea.isVesselSynced)) return sea;
        return { ...sea, isVesselSynced: isSynced };
      });
      if (updated.every((s: any, i: number) => s === prev.currentCompanySeaService[i])) return prev;
      return { ...prev, currentCompanySeaService: updated };
    });
  }, [crewAssignmentsData, detailedCrewData]);

  // Reset photo when crew member changes or form closes
  // V2: Check both crewUuid and id
  useEffect(() => {
    if (!isOpen || !(crewMember?.crewUuid || crewMember?.id)) {
      setUploadedPhoto(null);
    }
  }, [isOpen, crewMember?.crewUuid, crewMember?.id]);

  // Reset createdCrewId when:
  // 1. Dialog opens for a NEW crew member (crewMember is null/undefined at open)
  // 2. Dialog opens for a DIFFERENT crew member (crewMember?.id changes)
  // This ensures each session starts fresh
  useEffect(() => {
    if (isOpen) {
      // Dialog is opening - check if we need to reset for a fresh session
      if (!crewMember?.id) {
        createdCrewIdRef.current = null;
        setCreatedCrewId(null);
      }
    }
  }, [isOpen, crewMember?.id]);
  
  useEffect(() => {
    createdCrewIdRef.current = null;
    setCreatedCrewId(null);
  }, [crewMember?.id]);

  useEffect(() => {
    if (isManningAgentUser && userManningAgent && formData.manningAgent !== userManningAgent) {
      setFormData(prev => ({ ...prev, manningAgent: userManningAgent }));
    }
  }, [isManningAgentUser, userManningAgent, formData.manningAgent]);

  // Reset form data when opening for a NEW crew member (crewMember is null)
  // This ensures the form starts with empty values instead of stale data from previous selection
  useEffect(() => {
    if (isOpen && !crewMember) {
      const session = d3SessionRef.current;

      if (
        d3HandoffNeededRef.current &&
        (
          !d3Resume ||
          d3Resume.session !== session ||
          d3Resume.profile !== null
        )
      ) {
        return;
      }

      setFormData({
        [D3_HYDRATION_COMMIT]: d3Resume?.token,
        // A1.1 General Particulars
        firstName: '',
        middleName: '',
        familyName: '',
        gender: '',
        nationality: '',
        presentRank: '',
        dateOfBirth: '',
        ageInYears: '',
        placeOfBirthCity: '',
        placeOfBirthCountry: '',
        heightCm: '',
        weightKg: '',
        bmi: '',
        nativeLanguage: '',
        foreignLanguages: '',
        englishProficiency: '',
        rankAppliedFor: '',
        vesselType: [],
        manningAgent: '',
        crewPool: '',
        employeeId: '',
        recruitmentDate: '',
        nextAvailability: '',
        
        // A1.2 Address & Contact Info
        countryOfResidence: '',
        nearestAirport: '',
        residentialAddressLine1: '',
        residentialAddressLine2: '',
        contactLandline: '',
        mobile: '',
        email: '',
        
        // A1.3 Family and NOK
        maritalStatus: '',
        numberOfDependentChildren: '',
        fatherName: '',
        motherName: '',
        spouseFirstName: '',
        spouseMiddleName: '',
        spouseFamilyName: '',
        spouseDateOfBirth: '',
        children: [],
        nokFirstName: '',
        nokMiddleName: '',
        nokFamilyName: '',
        nokTelephone: '',
        nokEmail: '',
        nokAddress: '',
        nokRelationship: '',
        
        // A2.1 Travel and Identification Documents
        documents: [],
        
        // A2.2 Visas
        visas: [],
        
        // A3.1 Education
        education: [],
        
        // A3.2 License
        licenses: [],
        
        // A3.3 Training Courses
        trainingCourses: [],
        
        // A4.1 Sea Service
        currentCompanySeaService: [],
        externalSeaService: [],
        
        // F1. Pre-Joining Medical
        preJoiningMedicals: [],
        
        // F2. Doctor Visits
        doctorVisits: [],

        // G1. Briefing
        briefings: [],

        // G2. De briefing
        debriefings: [],
      });
      setUploadedPhoto(null);
    }
  }, [isOpen, crewMember, d3Resume]);

  const presentD3RankId = d3RankId(
    formData.presentRank,
    companyRanks,
    normalizeRank,
  );

  const d3DataReady =
    d3MastersQuery.isSuccess &&
    d3MatrixQuery.isSuccess &&
    !d3MastersQuery.isFetching &&
    !d3MatrixQuery.isFetching &&
    !ranksLoading &&
    !ranksError &&
    !rankNormalizationLoading &&
    !isV2ProfileLoading &&
    !isV2ProfileFetching &&
    !v2ProfileError &&
    !isD3Blocked() &&
    (
      !crewUuid ||
      (detailedCrewData?.crewUuid || detailedCrewData?.id) === crewUuid
    );

  useEffect(() => {
    const session = d3SessionRef.current;

    if (
      !isOpen ||
      !canReadD3Defaults ||
      !d3DataReady ||
      isBatchSaving ||
      !session?.open ||
      session.pendingDeletes.size
    ) {
      return;
    }

    setFormData(previous => {
      if (
        d3SessionRef.current !== session ||
        !session.open ||
        isD3Blocked() ||
        isBatchSavingRef.current ||
        session.pendingDeletes.size
      ) {
        return previous;
      }

      const rankId = d3RankId(
        previous.presentRank,
        companyRanks,
        normalizeRank,
      );

      if (rankId === null) return previous;

      const additions = missingD3Defaults(
        previous.trainingCourses,
        d3Masters,
        d3Requirements,
        rankId,
        session.suppressed,
        session.prefix,
      );

      return additions.length
        ? {
            ...previous,
            trainingCourses: [
              ...previous.trainingCourses,
              ...additions,
            ],
          }
        : previous;
    });
  }, [
    isOpen,
    crewUuid,
    canReadD3Defaults,
    d3DataReady,
    isBatchSaving,
    presentD3RankId,
    formData.presentRank,
    formData.trainingCourses,
    d3Masters,
    d3Requirements,
    d3PendingDeleteCount,
  ]);

  // Click-outside detection for B1/B2/B3: auto-save and close editing section
  useEffect(() => {
    const isInsidePortal = (el: Element | null): boolean => {
      while (el) {
        if (
          el.hasAttribute?.('data-radix-popper-content-wrapper') ||
          el.hasAttribute?.('data-radix-portal') ||
          el.getAttribute?.('role') === 'listbox' ||
          el.getAttribute?.('role') === 'dialog' ||
          el.classList?.contains('rdp') ||
          el.hasAttribute?.('data-radix-select-viewport') ||
          el.closest?.('[data-radix-popper-content-wrapper]') ||
          el.closest?.('[data-radix-portal]')
        ) {
          return true;
        }
        el = el.parentElement;
      }
      return false;
    };

    const handleClickOutside = async (e: MouseEvent) => {
      const target = e.target as Element;
      if (isInsidePortal(target)) return;

      const sectionRefs: Record<string, React.RefObject<HTMLDivElement>> = {
        'B1': sectionB1Ref,
        'B2': sectionB2Ref,
        'B3': sectionB3Ref,
      };

      for (const [sectionId, isEditing] of Object.entries(editingSections)) {
        if (!isEditing) continue;
        const ref = sectionRefs[sectionId];
        if (ref?.current && !ref.current.contains(target)) {
          let crewUuid = getEffectiveCrewUuid();
          if (!crewUuid && sectionId === 'B1') {
            const trimmedFirstName = (formData.firstName || '').trim();
            if (trimmedFirstName) {
              if ((formData.recruitmentDate || '').trim()) {
                crewUuid = await ensureCrewExists();
              } else {
                setRecruitmentDateError('Date of Recruitment is required.');
                toast({
                  title: "Validation Error",
                  description: "Set the Date of Recruitment to create the crew record.",
                  variant: "destructive",
                });
              }
            } else {
              const hasB1Data = !!(
                (formData.familyName || '').trim() ||
                (formData.middleName || '').trim() ||
                formData.presentRank ||
                formData.dateOfBirth ||
                formData.nationality ||
                formData.gender ||
                formData.heightCm ||
                formData.weightKg ||
                formData.bmi ||
                (formData.placeOfBirthCity || '').trim() ||
                (formData.placeOfBirthCountry || '').trim() ||
                (formData.nativeLanguage || '').trim() ||
                (formData.foreignLanguages || '').trim() ||
                (formData.englishProficiency || '').trim() ||
                (formData.manningAgent || '').trim() ||
                (formData.crewPool || '').trim() ||
                (Array.isArray(formData.vesselType) && formData.vesselType.length > 0)
              );
              if (hasB1Data) {
                setFirstNameError('First name is required.');
                continue;
              }
            }
          }
          if (crewUuid) {
            handleSectionAutoSave(sectionId, crewUuid);
          }
          setEditingSections(prev => ({ ...prev, [sectionId]: false }));
        }
      }
    };

    const hasEditingSection = Object.values(editingSections).some(Boolean);
    if (hasEditingSection) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [editingSections, formData]);


  // Helper function to calculate age from date of birth
  const calculateAge = (dateOfBirth: string) => {
    if (dateOfBirth === "Restricted") return "Restricted";
    if (!dateOfBirth) return '';
    
    const birthDate = new Date(dateOfBirth);
    const today = new Date();
    
    // Check if valid date
    if (isNaN(birthDate.getTime())) return '';
    
    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    
    // Adjust if birthday hasn't occurred this year yet
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    
    return age >= 0 ? age.toString() : '';
  };

  // Crew ID will be auto-assigned by the API during creation (no pre-fetching)

  // Update form data function with BMI and Age auto-calculation
  const updateFormData = (field: keyof FormData, value: string) => {
    setFormData(prev => {
      const updated = { ...prev, [field]: value };
      
      // Auto-calculate BMI when height or weight changes
      if (field === 'heightCm' || field === 'weightKg') {
        const height = field === 'heightCm' ? value : prev.heightCm;
        const weight = field === 'weightKg' ? value : prev.weightKg;
        updated.bmi = calculateBMI(height, weight);
      }
      
      // Auto-calculate age when date of birth changes
      if (field === 'dateOfBirth') {
        updated.ageInYears = calculateAge(value);
      }
      
      return updated;
    });
  };


  // Photo upload handler
  const handlePhotoUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        setUploadedPhoto(e.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const removePhoto = () => {
    setUploadedPhoto(null);
  };

  // Vessel type selection handler
  const handleVesselTypeSelection = (vesselType: string) => {
    const currentTypes = formData.vesselType || [];
    const updatedVesselTypes = currentTypes.includes(vesselType)
      ? currentTypes.filter(type => type !== vesselType)
      : [...currentTypes, vesselType];
    setFormData(prev => ({ ...prev, vesselType: updatedVesselTypes }));
  };

  const isVesselTypeSelected = (vesselType: string): boolean => {
    return (formData.vesselType || []).includes(vesselType);
  };

  // Language selection handler
  const handleLanguageSelection = (field: 'foreignLanguages', language: string) => {
    const currentLanguages = formData[field];
    const languageArray = currentLanguages ? currentLanguages.split(', ').filter(Boolean) : [];
    
    const updatedLanguages = languageArray.includes(language)
      ? languageArray.filter(lang => lang !== language)
      : [...languageArray, language];
    
    setFormData(prev => ({ ...prev, [field]: updatedLanguages.join(', ') }));
  };

  const isLanguageSelected = (field: 'foreignLanguages', language: string): boolean => {
    const currentLanguages = formData[field];
    return currentLanguages ? currentLanguages.split(', ').includes(language) : false;
  };

  // Child management functions
  const addChild = () => {
    const newChild: ChildInfo = {
      firstName: '',
      middleName: '',
      familyName: '',
      dateOfBirth: '',
      gender: ''
    };
    setFormData(prev => ({ ...prev, children: [...prev.children, newChild] }));
  };

  const updateChild = (index: number, field: keyof ChildInfo, value: string) => {
    setFormData(prev => ({
      ...prev,
      children: prev.children.map((child, i) => 
        i === index ? { ...child, [field]: value } : child
      )
    }));
  };

  const removeChild = (index: number) => {
    const childToRemove = formData.children[index];
    if (childToRemove?.childUuid) {
      setDeletedChildUuids(prev => [...prev, childToRemove.childUuid!]);
    }
    setFormData(prev => ({
      ...prev,
      children: prev.children.filter((_, i) => i !== index)
    }));
  };

  // Helper function to get next unique ID based on prefix
  const getNextId = (items: Array<{id?: string}>, prefix: string): string => {
    const existingNums = items
      .map(item => {
        if (!item.id) return 0;
        const match = item.id.match(new RegExp(`^${prefix}-(\\d+)$`));
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter(n => n > 0);
    const maxNum = existingNums.length > 0 ? Math.max(...existingNums) : 0;
    return `${prefix}-${maxNum + 1}`;
  };

  // Helper to get max ID number from items with a given prefix
  const getMaxIdNum = (items: Array<{id?: string}>, prefix: string): number => {
    const existingNums = items
      .map(item => {
        if (!item.id) return 0;
        const match = item.id.match(new RegExp(`^${prefix}-(\\d+)$`));
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter(n => n > 0);
    return existingNums.length > 0 ? Math.max(...existingNums) : 0;
  };

  // Document management
  const addDocument = () => {
    setFormData(prev => {
      const newDoc: DocumentInfo = {
        id: getNextId(prev.documents, 'DOC'),
        documentId: '',
        document: '',
        number: '',
        issued: '',
        expiry: '',
        issuingAuthority: ''
      };
      return { ...prev, documents: [...prev.documents, newDoc] };
    });
  };

  const updateDocument = (id: string, field: keyof DocumentInfo, value: string) => {
    setFormData(prev => ({
      ...prev,
      documents: prev.documents.map(doc => 
        doc.id === id ? { ...doc, [field]: value } : doc
      )
    }));
  };

  const removeDocument = (id: string) => {
    const doc = formData.documents.find(d => d.id === id);
    const docUuid = (doc as any)?.docUuid;
    const crewIdentifier = crewMember?.crewUuid || crewMember?.id;
    
    if (docUuid && crewIdentifier) {
      markDeletingForCrew(crewIdentifier);
      deleteDocumentMutationV2.mutate(
        { crewUuid: crewIdentifier, docUuid },
        {
          onSuccess: () => {
            setFormData(prev => ({
              ...prev,
              documents: prev.documents.filter(d => d.id !== id)
            }));
            invalidateCrewDashboard(crewIdentifier);
          },
          onError: (error) => {
            clearDeletingForCrew();
            console.error('Failed to delete document:', error);
            toast({ title: 'Failed to delete document', variant: 'destructive' });
          }
        }
      );
    } else {
      setFormData(prev => ({
        ...prev,
        documents: prev.documents.filter(d => d.id !== id)
      }));
    }
  };

  // Visa management
  const addVisa = () => {
    setFormData(prev => {
      const newVisa: Visa = {
        id: getNextId(prev.visas, 'VIS'),
        countryId: '',
        issuingCountry: '',
        serialNo: '',
        issued: '',
        expiry: '',
        visaType: ''
      };
      return { ...prev, visas: [...prev.visas, newVisa] };
    });
  };

  const updateVisa = (id: string, field: keyof Visa, value: string) => {
    setFormData(prev => ({
      ...prev,
      visas: prev.visas.map(visa => 
        visa.id === id ? { ...visa, [field]: value } : visa
      )
    }));
  };

  const removeVisa = (id: string) => {
    const visa = formData.visas.find(v => v.id === id);
    const visaUuid = (visa as any)?.visaUuid;
    const crewIdentifier = crewMember?.crewUuid || crewMember?.id;
    
    if (visaUuid && crewIdentifier) {
      markDeletingForCrew(crewIdentifier);
      deleteVisaMutationV2.mutate(
        { crewUuid: crewIdentifier, visaUuid },
        {
          onSuccess: () => {
            setFormData(prev => ({
              ...prev,
              visas: prev.visas.filter(v => v.id !== id)
            }));
            invalidateCrewDashboard(crewIdentifier);
          },
          onError: (error) => {
            clearDeletingForCrew();
            console.error('Failed to delete visa:', error);
            toast({ title: 'Failed to delete visa', variant: 'destructive' });
          }
        }
      );
    } else {
      setFormData(prev => ({
        ...prev,
        visas: prev.visas.filter(v => v.id !== id)
      }));
    }
  };

  // Education management
  const addEducation = () => {
    setFormData(prev => {
      const newEducation: Education = {
        id: getNextId(prev.education, 'EDU'),
        dateOfCompletion: '',
        schoolCollegeUniversity: '',
        subjectsField: '',
        qualifications: ''
      };
      return { ...prev, education: [...prev.education, newEducation] };
    });
  };

  const updateEducation = (id: string, field: keyof Education, value: string) => {
    setFormData(prev => ({
      ...prev,
      education: prev.education.map(edu => 
        edu.id === id ? { ...edu, [field]: value } : edu
      )
    }));
  };

  const removeEducation = (id: string) => {
    const edu = formData.education.find(e => e.id === id);
    const eduUuid = (edu as any)?.eduUuid;
    const crewIdentifier = crewMember?.crewUuid || crewMember?.id;
    
    if (eduUuid && crewIdentifier) {
      markDeletingForCrew(crewIdentifier);
      deleteEducationMutationV2.mutate(
        { crewUuid: crewIdentifier, eduUuid },
        {
          onSuccess: () => {
            setFormData(prev => ({
              ...prev,
              education: prev.education.filter(e => e.id !== id)
            }));
            invalidateCrewDashboard(crewIdentifier);
          },
          onError: (error) => {
            clearDeletingForCrew();
            console.error('Failed to delete education:', error);
            toast({ title: 'Failed to delete education', variant: 'destructive' });
          }
        }
      );
    } else {
      setFormData(prev => ({
        ...prev,
        education: prev.education.filter(e => e.id !== id)
      }));
    }
  };

  // License management
  const addLicense = () => {
    setFormData(prev => {
      const newLicense: License = {
        id: getNextId(prev.licenses, 'LIC'),
        licenseId: '',
        certificateDocument: '',
        abbr: '',
        requirement: '',
        certificateNo: '',
        issuingAuthority: '',
        issued: '',
        expiry: ''
      };
      return { ...prev, licenses: [...prev.licenses, newLicense] };
    });
  };

  // Add licenses from database selection
  // cocsToArchive: Array of license IDs (template IDs) to archive when upgrading COCs
  const addLicensesFromDatabase = (selectedTemplates: LicenseTemplate[], cocsToArchive?: string[]) => {
    if (!canCreateSection('D') || (cocsToArchive?.length && (!canEditSection('D') || !canDeleteSection('D')))) {
      toast({
        title: "Licence upgrade not permitted",
        description: "Adding requires Create. Replacing an existing licence also requires Edit and Delete on Training & Certificates.",
        variant: "destructive",
      });
      return;
    }
    setFormData(prev => {
      let existingLicenses = prev.licenses.filter(l => l.certificateDocument.trim() !== '');
      
      // If archiving COCs due to upgrade, mark them as archived
      if (cocsToArchive && cocsToArchive.length > 0) {
        const archiveSet = new Set(cocsToArchive);
        existingLicenses = existingLicenses.map(license => {
          if (archiveSet.has(license.licenseId)) {
            return {
              ...license,
              archivedAt: new Date().toISOString(),
              archivedReason: 'Superseded by higher-level COC upgrade',
            };
          }
          return license;
        });
      }
      
      const maxId = getMaxIdNum(prev.licenses, 'LIC');
      const newLicenses: License[] = selectedTemplates.map((template, index) => ({
        id: `LIC-${maxId + index + 1}`,
        licenseId: template.id,
        certificateDocument: template.name,
        abbr: template.abbr,
        requirement: template.requirement,
        certificateNo: '',
        issuingAuthority: '',
        issued: '',
        expiry: '',
        fromDatabase: true,
      }));
      return { 
        ...prev, 
        licenses: [...existingLicenses, ...newLicenses] 
      };
    });
    setIsLicenseDialogOpen(false);
  };

  // Add training courses from database selection
  const addTrainingCoursesFromDatabase = (selectedTemplates: TrainingCourseTemplate[]) => {
    if (isD3Blocked()) return;

    setFormData(prev => {
      if (isD3Blocked()) return prev;

      const existingCourses = prev.trainingCourses.filter(c => c.trainingCourse.trim() !== '');
      const maxId = getMaxIdNum(prev.trainingCourses, 'TRN');

      const existingKeys = new Set(
        existingCourses.map(course =>
          d3CourseKey(course, d3IdentityMasters),
        ),
      );

      const existingNames = new Set(
        existingCourses.map(course => d3TrainingName(course.trainingCourse)).filter(Boolean),
      );

      const missingTemplates = selectedTemplates.filter(template => {
        const key = d3CourseKey(template, d3IdentityMasters);
        const name = d3TrainingName(template.name);

        if (key && existingKeys.has(key)) return false;
        if (name && existingNames.has(name)) return false;
        if (key) existingKeys.add(key);
        if (name) existingNames.add(name);

        return true;
      });

      const newCourses: TrainingCourse[] = missingTemplates.map((template, index) => ({
        id: `TRN-${maxId + index + 1}`,
        courseId: template.companyId,
        companyId: template.companyId,
        trainingCourse: template.name,
        abbr: template.abbr,
        requirement: template.requirement,
        certificateNo: '',
        issuingAuthority: '',
        issued: '',
        expiry: '',
        fromDatabase: true,
        sortOrder: template.sortOrder,
      }));
      const allCourses = [...existingCourses, ...newCourses];
      const orderMap = new Map<string, number>();
      adminCompanyTrainings.forEach((ct, idx) => orderMap.set(ct.companyId, idx));
      allCourses.forEach(c => {
        if (c.courseId && orderMap.has(c.courseId)) {
          c.sortOrder = orderMap.get(c.courseId);
        }
      });
      allCourses.sort((a, b) => {
        const aOrder = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
        const bOrder = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
        return aOrder - bOrder;
      });
      return { 
        ...prev, 
        trainingCourses: allCourses 
      };
    });
    setIsTrainingDialogOpen(false);
  };

  // Add travel documents from database selection
  const addTravelDocsFromDatabase = (selectedTemplates: TravelDocumentTemplate[]) => {
    setFormData(prev => {
      const existingDocs = prev.documents.filter(d => d.document.trim() !== '');
      const maxId = getMaxIdNum(prev.documents, 'DOC');
      const newDocs: DocumentInfo[] = selectedTemplates.map((template, index) => ({
        id: `DOC-${maxId + index + 1}`,
        documentId: template.id,
        document: template.name,
        number: '',
        issued: '',
        expiry: '',
        issuingAuthority: ''
      }));
      return { 
        ...prev, 
        documents: [...existingDocs, ...newDocs] 
      };
    });
    setIsTravelDocDialogOpen(false);
  };

  // Add visas from database selection (country list)
  const addVisasFromDatabase = (selectedCountries: VisaCountryTemplate[]) => {
    setFormData(prev => {
      const existingVisas = prev.visas.filter(v => v.issuingCountry.trim() !== '');
      const maxId = getMaxIdNum(prev.visas, 'VIS');
      const newVisas: Visa[] = selectedCountries.map((country, index) => ({
        id: `VIS-${maxId + index + 1}`,
        countryId: country.id,
        issuingCountry: country.name,
        serialNo: '',
        issued: '',
        expiry: '',
        visaType: ''
      }));
      return { 
        ...prev, 
        visas: [...existingVisas, ...newVisas] 
      };
    });
    setIsVisaDialogOpen(false);
  };

  const updateLicense = (id: string, field: keyof License, value: string) => {
    setFormData(prev => ({
      ...prev,
      licenses: prev.licenses.map(license => 
        license.id === id ? { ...license, [field]: value } : license
      )
    }));
  };

  const removeLicense = (id: string) => {
    const license = formData.licenses.find(l => l.id === id);
    const licUuid = (license as any)?.licUuid;
    const crewIdentifier = crewMember?.crewUuid || crewMember?.id;
    
    if (licUuid && crewIdentifier) {
      markDeletingForCrew(crewIdentifier);
      deleteLicenseMutationV2.mutate(
        { crewUuid: crewIdentifier, licUuid },
        {
          onSuccess: () => {
            setFormData(prev => ({
              ...prev,
              licenses: prev.licenses.filter(l => l.id !== id)
            }));
            invalidateCrewDashboard(crewIdentifier);
          },
          onError: (error) => {
            clearDeletingForCrew();
            console.error('Failed to delete license:', error);
            toast({ title: 'Failed to delete license', variant: 'destructive' });
          }
        }
      );
    } else {
      setFormData(prev => ({
        ...prev,
        licenses: prev.licenses.filter(l => l.id !== id)
      }));
    }
  };

  // Training course management
  const addTrainingCourse = () => {
    if (isD3Blocked()) return;

    setFormData(prev => {
      if (isD3Blocked()) return prev;
      const newCourse: TrainingCourse = {
        id: getNextId(prev.trainingCourses, 'TRN'),
        trainingCourse: '',
        abbr: '',
        requirement: '',
        certificateNo: '',
        issuingAuthority: '',
        issued: '',
        expiry: ''
      };
      return { ...prev, trainingCourses: [...prev.trainingCourses, newCourse] };
    });
  };

  const updateTrainingCourse = (
    id: string,
    field: keyof TrainingCourse,
    value: string,
  ) => {
    if (isD3Blocked()) return;

    setFormData(previous => {
      if (isD3Blocked()) return previous;

      const row = previous.trainingCourses.find(course => course.id === id);

      if (
        row?.matrixDefault &&
        (!canSaveD3Defaults || isBatchSavingRef.current)
      ) {
        return previous;
      }

      return {
        ...previous,
        trainingCourses: previous.trainingCourses.map(course =>
          course.id === id ? { ...course, [field]: value } : course,
        ),
      };
    });
  };

  const removeTrainingCourse = (id: string) => {
    if (isD3Blocked() || isBatchSavingRef.current) return;

    const course = formData.trainingCourses.find(row => row.id === id);
    if (!course || (course.matrixDefault && !canSaveD3Defaults)) return;

    const session = d3SessionRef.current;
    if (!session?.open) return;

    const key = d3CourseKey(course, d3IdentityMasters);
    const crewIdentifier = getEffectiveCrewUuid();

    const removeLocally = () => {
      if (d3SessionRef.current !== session || !session.open) return;

      if (key) session.suppressed.add(key);
      if (course.trainUuid) session.deletedUuids.add(course.trainUuid);

      setFormData(previous =>
        d3SessionRef.current === session && session.open
          ? {
              ...previous,
              trainingCourses: previous.trainingCourses.filter(row =>
                row.id !== id &&
                (!course.trainUuid || row.trainUuid !== course.trainUuid),
              ),
            }
          : previous,
      );
    };

    if (!course.trainUuid) {
      removeLocally();
      return;
    }

    if (!crewIdentifier) {
      toast({
        title: 'Could not identify the crew member. Please reopen the form.',
        variant: 'destructive',
      });
      return;
    }

    const trainUuid = course.trainUuid;

    if (session.pendingDeletes.has(trainUuid)) return;

    session.pendingDeletes.add(trainUuid);
    setD3PendingDeleteCount(session.pendingDeletes.size);
    markDeletingForCrew(crewIdentifier);

    void (async () => {
      try {
        await deleteTrainingCourseMutationV2.mutateAsync({
          crewUuid: crewIdentifier,
          trainUuid,
        });

        removeLocally();
        invalidateCrewDashboard(crewIdentifier);
      } catch (error) {
        console.error('Failed to delete training course:', error);

        if (d3SessionRef.current === session && session.open) {
          clearDeletingForCrew();
          toast({
            title: 'Failed to delete training course',
            variant: 'destructive',
          });
        }
      } finally {
        session.pendingDeletes.delete(trainUuid);

        if (d3SessionRef.current === session && session.open) {
          setD3PendingDeleteCount(session.pendingDeletes.size);
        }
      }
    })();
  };

  const calculatePeriodMonths = (fromDate: string, toDate: string): string => {
    if (!fromDate || !toDate) return '';
    try {
      const from = new Date(fromDate);
      const to = new Date(toDate);
      if (isNaN(from.getTime()) || isNaN(to.getTime())) return '';
      const months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
      const days = to.getDate() - from.getDate();
      const totalMonths = months + (days / 30);
      return totalMonths >= 0 ? totalMonths.toFixed(1) : '';
    } catch {
      return '';
    }
  };

  // Sea service management - Current Company
  const addCurrentCompanySeaService = () => {
    setFormData(prev => {
      const newService: SeaService = {
        id: getNextId(prev.currentCompanySeaService, 'SEA-C'),
        vesselName: '',
        vesselCode: '',
        vesselType: '',
        deadweight: '',
        engineTypePower: '',
        ownerOperator: '',
        rank: '',
        from: '',
        to: '',
        periodMonths: ''
      };
      return { ...prev, currentCompanySeaService: [newService, ...prev.currentCompanySeaService] };
    });
  };

  const updateCurrentCompanySeaService = (id: string, field: keyof SeaService, value: string) => {
    setFormData(prev => ({
      ...prev,
      currentCompanySeaService: prev.currentCompanySeaService.map(service => {
        if (service.id !== id) return service;
        
        const updatedService = { ...service, [field]: value };
        
        // Auto-calculate period when from or to date changes
        if (field === 'from' || field === 'to') {
          const fromDate = field === 'from' ? value : service.from;
          const toDate = field === 'to' ? value : service.to;
          updatedService.periodMonths = calculatePeriodMonths(fromDate, toDate);
        }
        
        return updatedService;
      })
    }));
  };

  const removeCurrentCompanySeaService = (id: string) => {
    const service = formData.currentCompanySeaService.find(s => s.id === id);
    const seaUuid = (service as any)?.seaUuid;
    const crewIdentifier = crewMember?.crewUuid || crewMember?.id;
    
    if (seaUuid && crewIdentifier) {
      markDeletingForCrew(crewIdentifier);
      deleteSeaServiceMutationV2.mutate(
        { crewUuid: crewIdentifier, seaUuid },
        {
          onSuccess: () => {
            setFormData(prev => ({
              ...prev,
              currentCompanySeaService: prev.currentCompanySeaService.filter(s => s.id !== id)
            }));
            invalidateCrewDashboard(crewIdentifier);
          },
          onError: (error) => {
            clearDeletingForCrew();
            console.error('Failed to delete sea service:', error);
            toast({ title: 'Failed to delete sea service', variant: 'destructive' });
          }
        }
      );
    } else {
      setFormData(prev => ({
        ...prev,
        currentCompanySeaService: prev.currentCompanySeaService.filter(s => s.id !== id)
      }));
    }
  };

  // Sea service management - External
  const addExternalSeaService = () => {
    setFormData(prev => {
      const newService: SeaService = {
        id: getNextId(prev.externalSeaService, 'SEA-E'),
        vesselName: '',
        vesselCode: '',
        vesselType: '',
        imoNumber: '',
        yearBuilt: '',
        deadweight: '',
        engineTypePower: '',
        ownerOperator: '',
        rank: '',
        from: '',
        to: '',
        periodMonths: ''
      };
      return { ...prev, externalSeaService: [newService, ...prev.externalSeaService] };
    });
  };

  const addExternalSeaServiceFromVessel = (vessel: VesselSearchResult) => {
    setFormData(prev => {
      const matchedVesselType = matchVesselTypeToMaster(vessel.vesselType, vesselTypeMasterData);
      const newService: SeaService = {
        id: getNextId(prev.externalSeaService, 'SEA-E'),
        vesselName: vessel.name || '',
        vesselCode: '',
        vesselType: matchedVesselType,
        imoNumber: vessel.imo || '',
        yearBuilt: vessel.yearBuilt || '',
        deadweight: vessel.deadweightTonnage || '',
        engineTypePower: vessel.engineTypePower || '',
        ownerOperator: vessel.ownerName || vessel.managerName || '',
        rank: '',
        from: '',
        to: '',
        periodMonths: '',
        attachments: [],
      };
      return { ...prev, externalSeaService: [newService, ...prev.externalSeaService] };
    });
  };

  const updateExternalSeaService = (id: string, field: keyof SeaService, value: string) => {
    setFormData(prev => ({
      ...prev,
      externalSeaService: prev.externalSeaService.map(service => {
        if (service.id !== id) return service;
        
        const updatedService = { ...service, [field]: value };
        
        // Auto-calculate period when from or to date changes
        if (field === 'from' || field === 'to') {
          const fromDate = field === 'from' ? value : service.from;
          const toDate = field === 'to' ? value : service.to;
          updatedService.periodMonths = calculatePeriodMonths(fromDate, toDate);
        }
        
        return updatedService;
      })
    }));
  };

  const removeExternalSeaService = (id: string) => {
    const service = formData.externalSeaService.find(s => s.id === id);
    const seaUuid = (service as any)?.seaUuid;
    const crewIdentifier = crewMember?.crewUuid || crewMember?.id;
    
    if (seaUuid && crewIdentifier) {
      markDeletingForCrew(crewIdentifier);
      deleteSeaServiceMutationV2.mutate(
        { crewUuid: crewIdentifier, seaUuid },
        {
          onSuccess: () => {
            setFormData(prev => ({
              ...prev,
              externalSeaService: prev.externalSeaService.filter(s => s.id !== id)
            }));
            invalidateCrewDashboard(crewIdentifier);
          },
          onError: (error) => {
            clearDeletingForCrew();
            console.error('Failed to delete sea service:', error);
            toast({ title: 'Failed to delete sea service', variant: 'destructive' });
          }
        }
      );
    } else {
      setFormData(prev => ({
        ...prev,
        externalSeaService: prev.externalSeaService.filter(s => s.id !== id)
      }));
    }
  };

  // Pre-joining medical management
  const addPreJoiningMedical = () => {
    if (isBatchSavingRef.current) return;
    if (!canMedicalAction('fitness', 'create') && !canMedicalAction('clinical', 'create')) return;
    setFormData(prev => {
      const newMedical: PreJoiningMedical = {
        id: getNextId(prev.preJoiningMedicals, 'MED'),
        isServerRecord: false,
        vesselCode: '',
        vessel: '',
        dateOfMedical: '',
        bp: '', 
        weight: '',
        anyMedicationPrescribed: '',
        fitnessForDuty: '',
        expiry: ''
      };
      return { ...prev, preJoiningMedicals: [newMedical, ...prev.preJoiningMedicals] };
    });
  };

  const updatePreJoiningMedical = (id: string, field: keyof PreJoiningMedical, value: string) => {
    if (isBatchSavingRef.current) return;
    const fitnessFields = new Set<keyof PreJoiningMedical>([
      'vesselCode', 'vessel', 'dateOfMedical', 'fitnessForDuty', 'expiry',
    ]);
    const group = fitnessFields.has(field) ? 'fitness' : 'clinical';
    const row = formData.preJoiningMedicals.find(medical => medical.id === id);
    const action = row?.medUuid || row?.clinicalRef ? 'edit' : 'create';
    if (!canMedicalAction(group, action)) return;
    markMedicalGroupDirty(id, group);
    setFormData(prev => ({
      ...prev,
      preJoiningMedicals: prev.preJoiningMedicals.map(medical => 
        medical.id === id ? { ...medical, [field]: value } : medical
      )
    }));
  };

  const removePreJoiningMedical = (id: string) => {
    if (isBatchSavingRef.current) return;
    const medical = formData.preJoiningMedicals.find(m => m.id === id);
    if (medical?.medUuid || medical?.clinicalRef) {
      if (!canMedicalAction('fitness', 'delete') || !canMedicalAction('clinical', 'delete')) return;
    } else if (!canMedicalAction('fitness', 'create') && !canMedicalAction('clinical', 'create')) return;
    delete medicalDirtyGroupsRef.current[id];
    const medUuid = medical?.medUuid || medical?.clinicalRef;
    const crewIdentifier = crewMember?.crewUuid || crewMember?.id;
    
    if (medUuid && crewIdentifier) {
      markDeletingForCrew(crewIdentifier);
      deleteMedicalMutationV2.mutate(
        { crewUuid: crewIdentifier, medUuid },
        {
          onSuccess: () => {
            setFormData(prev => ({
              ...prev,
              preJoiningMedicals: prev.preJoiningMedicals.filter(m => m.id !== id)
            }));
            invalidateMedicalProjection(crewIdentifier);
            invalidateCrewDashboard(crewIdentifier);
          },
          onError: (error) => {
            clearDeletingForCrew();
            console.error('Failed to delete medical record:', error);
            toast({ title: 'Failed to delete medical record', variant: 'destructive' });
          }
        }
      );
    } else {
      setFormData(prev => ({
        ...prev,
        preJoiningMedicals: prev.preJoiningMedicals.filter(m => m.id !== id)
      }));
    }
  };

  // Doctor visit management
  const addDoctorVisit = () => {
    if (isBatchSavingRef.current) return;
    if (!canMedicalAction('doctorVisits', 'create')) return;
    setFormData(prev => {
      const newVisit: DoctorVisit = {
        id: getNextId(prev.doctorVisits, 'DRV'),
        vessel: '',
        port: '',
        date: '',
        complaint: '',
        doctorComments: ''
      };
      return { ...prev, doctorVisits: [newVisit, ...prev.doctorVisits] };
    });
  };

  const updateDoctorVisit = (id: string, field: keyof DoctorVisit, value: string) => {
    if (isBatchSavingRef.current) return;
    const visit = formData.doctorVisits.find(item => item.id === id);
    const action = visit?.visitUuid ? 'edit' : 'create';
    if (!canMedicalAction('doctorVisits', action)) return;
    doctorVisitDirtyRef.current.add(id);
    setFormData(prev => ({
      ...prev,
      doctorVisits: prev.doctorVisits.map(visit => 
        visit.id === id ? { ...visit, [field]: value } : visit
      )
    }));
  };

  const removeDoctorVisit = (id: string) => {
    if (isBatchSavingRef.current) return;
    const visit = formData.doctorVisits.find(v => v.id === id);
    if (visit?.visitUuid ? !canMedicalAction('doctorVisits', 'delete') : !canMedicalAction('doctorVisits', 'create')) return;
    doctorVisitDirtyRef.current.delete(id);
    const visitUuid = (visit as any)?.visitUuid;
    const crewIdentifier = crewMember?.crewUuid || crewMember?.id;
    
    if (visitUuid && crewIdentifier) {
      markDeletingForCrew(crewIdentifier);
      deleteDoctorVisitMutationV2.mutate(
        { crewUuid: crewIdentifier, visitUuid },
        {
          onSuccess: () => {
            setFormData(prev => ({
              ...prev,
              doctorVisits: prev.doctorVisits.filter(v => v.id !== id)
            }));
            invalidateMedicalProjection(crewIdentifier);
            invalidateCrewDashboard(crewIdentifier);
          },
          onError: (error) => {
            clearDeletingForCrew();
            console.error('Failed to delete doctor visit:', error);
            toast({ title: 'Failed to delete doctor visit', variant: 'destructive' });
          }
        }
      );
    } else {
      setFormData(prev => ({
        ...prev,
        doctorVisits: prev.doctorVisits.filter(v => v.id !== id)
      }));
    }
  };

  // G1. Briefing management
  const addBriefing = () => {
    setFormData(prev => {
      const newBriefing: Briefing = {
        id: getNextId(prev.briefings, 'BRF'),
        vesselCode: '',
        vessel: '',
        joiningRank: '',
        dateSignOn: '',
      };
      return { ...prev, briefings: [newBriefing, ...prev.briefings] };
    });
  };

  const updateBriefing = (id: string, field: keyof Briefing, value: string) => {
    setFormData(prev => ({
      ...prev,
      briefings: prev.briefings.map(briefing =>
        briefing.id === id ? { ...briefing, [field]: value } : briefing
      )
    }));
  };

  const removeBriefing = (id: string) => {
    const briefing = formData.briefings.find(b => b.id === id);
    const briefingUuid = (briefing as any)?.briefingUuid;
    const crewIdentifier = crewMember?.crewUuid || crewMember?.id;

    if (briefingUuid && crewIdentifier) {
      markDeletingForCrew(crewIdentifier);
      deleteBriefingMutationV2.mutate(
        { crewUuid: crewIdentifier, briefingUuid },
        {
          onSuccess: () => {
            setFormData(prev => ({
              ...prev,
              briefings: prev.briefings.filter(b => b.id !== id)
            }));
            invalidateCrewDashboard(crewIdentifier);
          },
          onError: (error) => {
            clearDeletingForCrew();
            console.error('Failed to delete briefing record:', error);
            toast({ title: 'Failed to delete briefing record', variant: 'destructive' });
          }
        }
      );
    } else {
      setFormData(prev => ({
        ...prev,
        briefings: prev.briefings.filter(b => b.id !== id)
      }));
    }
  };

  // G2. De briefing management
  const addDebriefing = () => {
    setFormData(prev => {
      const newDebriefing: Debriefing = {
        id: getNextId(prev.debriefings, 'DBF'),
        vesselCode: '',
        vessel: '',
        rankServed: '',
        dateSignOn: '',
        dateSignedOff: '',
        reasonForSignOff: '',
      };
      return { ...prev, debriefings: [newDebriefing, ...prev.debriefings] };
    });
  };

  const updateDebriefing = (id: string, field: keyof Debriefing, value: string) => {
    setFormData(prev => ({
      ...prev,
      debriefings: prev.debriefings.map(debriefing =>
        debriefing.id === id ? { ...debriefing, [field]: value } : debriefing
      )
    }));
  };

  const removeDebriefing = (id: string) => {
    const debriefing = formData.debriefings.find(d => d.id === id);
    const debriefingUuid = (debriefing as any)?.debriefingUuid;
    const crewIdentifier = crewMember?.crewUuid || crewMember?.id;

    if (debriefingUuid && crewIdentifier) {
      markDeletingForCrew(crewIdentifier);
      deleteDebriefingMutationV2.mutate(
        { crewUuid: crewIdentifier, debriefingUuid },
        {
          onSuccess: () => {
            setFormData(prev => ({
              ...prev,
              debriefings: prev.debriefings.filter(d => d.id !== id)
            }));
            invalidateCrewDashboard(crewIdentifier);
          },
          onError: (error) => {
            clearDeletingForCrew();
            console.error('Failed to delete debriefing record:', error);
            toast({ title: 'Failed to delete debriefing record', variant: 'destructive' });
          }
        }
      );
    } else {
      setFormData(prev => ({
        ...prev,
        debriefings: prev.debriefings.filter(d => d.id !== id)
      }));
    }
  };

  // File attachment management functions
  const openAttachmentDialog = (section: typeof attachmentDialog.section, itemId: string, itemName: string) => {
    setAttachmentDialog({
      open: true,
      section,
      itemId,
      itemName
    });
  };

  // Helper to get record UUID by section and local id
  const getRecordUuid = (section: typeof attachmentDialog.section, itemId: string): string | undefined => {
    switch (section) {
      case 'document':
        return (formData.documents.find(d => d.id === itemId) as any)?.docUuid;
      case 'visa':
        return (formData.visas.find(v => v.id === itemId) as any)?.visaUuid;
      case 'education':
        return (formData.education.find(e => e.id === itemId) as any)?.eduUuid;
      case 'license':
        return (formData.licenses.find(l => l.id === itemId) as any)?.licUuid;
      case 'training':
        return (formData.trainingCourses.find(t => t.id === itemId) as any)?.trainUuid;
      case 'currentSeaService':
        return (formData.currentCompanySeaService.find(s => s.id === itemId) as any)?.seaUuid;
      case 'externalSeaService':
        return (formData.externalSeaService.find(s => s.id === itemId) as any)?.seaUuid;
      case 'preJoiningMedical':
        return (formData.preJoiningMedicals.find(m => m.id === itemId) as any)?.medUuid;
      case 'doctorVisit':
        return (formData.doctorVisits.find(v => v.id === itemId) as any)?.visitUuid;
      case 'briefing':
        return (formData.briefings.find(b => b.id === itemId) as any)?.briefingUuid;
      case 'debriefing':
        return (formData.debriefings.find(d => d.id === itemId) as any)?.debriefingUuid;
      default:
        return undefined;
    }
  };

  const handleAttachmentClick = (section: typeof attachmentDialog.section, itemId: string, itemName: string) => {
    if (isD3Blocked() || isBatchSavingRef.current) return;
    if ((section === 'preJoiningMedical' || section === 'doctorVisit') &&
        !canMedicalAction(section === 'doctorVisit' ? 'doctorVisits' : 'clinical', 'view')) return;

    if (section === 'training') {
      const row = formData.trainingCourses.find(course => course.id === itemId);

      if (
        row?.matrixDefault &&
        (!canSaveD3Defaults || isBatchSavingRef.current)
      ) {
        return;
      }
    }

    const crewIdentifier = getEffectiveCrewUuid();
    
    if (!crewIdentifier) {
      toast({
        title: 'Save Required',
        description: 'Please save the crew member first before adding attachments.',
        variant: 'destructive'
      });
      return;
    }

    const recordUuid = getRecordUuid(section, itemId);
    
    if (recordUuid) {
      openAttachmentDialog(section, itemId, itemName);
      return;
    }

    toast({
      title: 'Save Required',
      description: 'Please save the record first before adding attachments.',
      variant: 'destructive'
    });
  };

  const getAttachmentsForItem = (): FileAttachment[] => {
    const { section, itemId } = attachmentDialog;
    
    switch (section) {
      case 'document':
        return formData.documents.find(d => d.id === itemId)?.attachments || [];
      case 'visa':
        return formData.visas.find(v => v.id === itemId)?.attachments || [];
      case 'education':
        return formData.education.find(e => e.id === itemId)?.attachments || [];
      case 'license':
        return formData.licenses.find(l => l.id === itemId)?.attachments || [];
      case 'training':
        return formData.trainingCourses.find(t => t.id === itemId)?.attachments || [];
      case 'currentSeaService':
        return formData.currentCompanySeaService.find(s => s.id === itemId)?.attachments || [];
      case 'externalSeaService':
        return formData.externalSeaService.find(s => s.id === itemId)?.attachments || [];
      case 'preJoiningMedical':
        return formData.preJoiningMedicals.find(m => m.id === itemId)?.attachments || [];
      case 'doctorVisit':
        return formData.doctorVisits.find(v => v.id === itemId)?.attachments || [];
      case 'briefing':
        return formData.briefings.find(b => b.id === itemId)?.attachments || [];
      case 'debriefing':
        return formData.debriefings.find(d => d.id === itemId)?.attachments || [];
      default:
        return [];
    }
  };

  const updateAttachments = (attachments: FileAttachment[]) => {
    if (isD3Blocked() || isBatchSavingRef.current) return;

    const { section, itemId } = attachmentDialog;
    if (section === 'preJoiningMedical' || section === 'doctorVisit') {
      const addsFiles = attachments.some(item => !item.attUuid || item.isNew);
      const deletesFiles = attachments.some(item => item.isDeleted && item.attUuid);
      const group = section === 'doctorVisit' ? 'doctorVisits' : 'clinical';
      if ((addsFiles && !canMedicalAction(group, 'create')) ||
          (deletesFiles && !canMedicalAction(group, 'delete'))) return;
      if (section === 'preJoiningMedical') markMedicalGroupDirty(itemId, 'clinical');
      else doctorVisitDirtyRef.current.add(itemId);
    }
    
    setFormData(prev => {
      if (isD3Blocked()) return prev;
      switch (section) {
        case 'document':
          return {
            ...prev,
            documents: prev.documents.map(d =>
              d.id === itemId ? { ...d, attachments } : d
            )
          };
        case 'visa':
          return {
            ...prev,
            visas: prev.visas.map(v =>
              v.id === itemId ? { ...v, attachments } : v
            )
          };
        case 'education':
          return {
            ...prev,
            education: prev.education.map(e =>
              e.id === itemId ? { ...e, attachments } : e
            )
          };
        case 'license':
          return {
            ...prev,
            licenses: prev.licenses.map(l =>
              l.id === itemId ? { ...l, attachments } : l
            )
          };
        case 'training':
          return {
            ...prev,
            trainingCourses: prev.trainingCourses.map(t =>
              t.id === itemId ? { ...t, attachments } : t
            )
          };
        case 'currentSeaService':
          return {
            ...prev,
            currentCompanySeaService: prev.currentCompanySeaService.map(s =>
              s.id === itemId ? { ...s, attachments } : s
            )
          };
        case 'externalSeaService':
          return {
            ...prev,
            externalSeaService: prev.externalSeaService.map(s =>
              s.id === itemId ? { ...s, attachments } : s
            )
          };
        case 'preJoiningMedical':
          return {
            ...prev,
            preJoiningMedicals: prev.preJoiningMedicals.map(m =>
              m.id === itemId ? { ...m, attachments } : m
            )
          };
        case 'doctorVisit':
          return {
            ...prev,
            doctorVisits: prev.doctorVisits.map(v =>
              v.id === itemId ? { ...v, attachments } : v
            )
          };
        case 'briefing':
          return {
            ...prev,
            briefings: prev.briefings.map(b =>
              b.id === itemId ? { ...b, attachments } : b
            )
          };
        case 'debriefing':
          return {
            ...prev,
            debriefings: prev.debriefings.map(d =>
              d.id === itemId ? { ...d, attachments } : d
            )
          };
        default:
          return prev;
      }
    });
  };

  // Photo Upload Component for Sidebar
  const renderSidebarPhotoUpload = () => {
    return (
      <div className="sticky top-0 bg-gray-50 p-3 border-b border-gray-200">
        <div className="relative">
          {/* Hidden file input for photo upload - always available */}
          <input
            id="sidebar-photo-upload"
            type="file"
            accept="image/*"
            onChange={handlePhotoUpload}
            className="hidden"
          />
          
          {uploadedPhoto ? (
            <div className="relative w-full aspect-[4/5] max-w-[120px] mx-auto rounded-lg overflow-hidden border-2 border-gray-300">
              <img 
                src={uploadedPhoto} 
                alt="Uploaded photo" 
                className="w-full h-full object-cover"
              />
              {canDeleteSection('B') && (
              <Button
                type="button"
                variant="destructive"
                size="icon"
                className="absolute top-1 right-1 h-6 w-6"
                onClick={removePhoto}
                data-testid="button-remove-photo"
              >
                <X className="h-3 w-3" />
              </Button>
              )}
            </div>
          ) : canCreateSection('B') ? (
            <label htmlFor="sidebar-photo-upload" className="cursor-pointer block">
              <div className="w-full aspect-[4/5] max-w-[120px] mx-auto bg-gray-100 rounded-lg flex items-center justify-center border-2 border-dashed border-gray-300 hover:border-blue-400 hover:bg-blue-50 transition-colors">
                <div className="text-center">
                  <Camera className="h-6 w-6 mx-auto mb-1 text-gray-400" />
                  <div className="text-xs text-gray-500 mb-1">Upload Photo</div>
                  <div className="text-xs text-blue-600 hover:text-blue-800">Choose file</div>
                </div>
              </div>
            </label>
          ) : (
            <div className="w-full aspect-[4/5] max-w-[120px] mx-auto bg-gray-100 rounded-lg flex items-center justify-center border-2 border-gray-300">
              <div className="text-center">
                <Camera className="h-6 w-6 mx-auto mb-1 text-gray-300" />
              </div>
            </div>
          )}
          
          {uploadedPhoto && canEditCrewDatabase && (
            <Button 
              type="button" 
              variant="outline" 
              size="sm" 
              className="w-full text-xs mt-2"
              onClick={() => document.getElementById('sidebar-photo-upload')?.click()}
              data-testid="button-change-photo"
            >
              Change Photo
            </Button>
          )}
        </div>
      </div>
    );
  };

  const renderStatusCard = () => (
<div className="bg-white p-4 rounded-lg border border-gray-200 flex-1" data-testid="card-status">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-medium" style={{ color: '#16569e' }}>Status</h3>
                {!isDashboardLoading && (isCrewTerminated ? canReactivate : canEditSection('A')) && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={() => {
                    if (isCrewTerminated && !canReactivate) return;
                    setIsStatusEditOpen(true);
                  }}
                  data-testid="button-edit-status"
                >
                  <Pencil className="h-3 w-3" />
                </Button>
                )}
              </div>
              <fieldset disabled={isCrewTerminated} className={"space-y-3 min-w-0 " + (isCrewTerminated ? "terminated-lock" : "")}>
                {isDashboardLoading ? (
                  <div className="space-y-3 animate-pulse">
                    <div className="h-10 bg-gray-200 rounded"></div>
                    <div className="space-y-2">
                      <div className="h-3 bg-gray-200 rounded w-16"></div>
                      <div className="h-5 bg-gray-200 rounded w-32"></div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <div className="h-3 bg-gray-200 rounded w-12 mb-1"></div>
                        <div className="h-4 bg-gray-200 rounded w-20"></div>
                      </div>
                      <div>
                        <div className="h-3 bg-gray-200 rounded w-16 mb-1"></div>
                        <div className="h-4 bg-gray-200 rounded w-20"></div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Status Badge with color coding: On Board=orange, On Leave=green, Inactive=gray, Terminated=red */}
                    <div 
                      className={`${
                        statusData?.status === 'On Board' ? 'bg-orange-500' : 
                        statusData?.status === 'On Leave' ? 'bg-green-500' : 
                        statusData?.status === 'Inactive' ? 'bg-gray-500' :
                        isTerminatedStatus(statusData?.status) ? 'bg-[#ef4444]' :
                        'bg-gray-400'
                      } text-white p-3 rounded text-center`} 
                      data-testid="status-badge"
                    >
                      <div className="text-sm font-medium">{statusData?.status || '—'}</div>
                    </div>
                    
                    <div className="space-y-2 text-sm">
                      {/* Vessel - only show when On Board */}
                      {statusData?.status === 'On Board' && (
                        <div>
                          <div className="text-gray-600 text-xs">Vessel</div>
                          <div className="font-medium text-lg" data-testid="text-vessel">
                            {statusData?.vessel || crewMember?.presentVessel || '—'}
                          </div>
                        </div>
                      )}
                      
                      {/* Next Availability - show for both On Leave and On Board (crew may take short leave and return) */}
                      {(statusData?.status === 'On Leave' || statusData?.status === 'On Board') && (
                        <div className="flex items-center justify-between">
                          <div className="flex-1">
                            <div className="text-gray-600 text-xs">Next Availability</div>
                            <div className="font-medium" data-testid="text-next-availability">
                              {statusData?.nextAvailability || formData.nextAvailability || '—'}
                            </div>
                          </div>
                          {canEditSection('A') && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-5 w-5 ml-2"
                            onClick={() => setIsNextAvailabilityEditOpen(true)}
                            data-testid="button-edit-next-availability"
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                          )}
                        </div>
                      )}
                      
                      {/* Vessel field (when On Leave - shows as dash since not on vessel) */}
                      {statusData?.status === 'On Leave' && (
                        <div>
                          <div className="text-gray-600 text-xs">Vessel</div>
                          <div className="font-medium text-lg" data-testid="text-vessel">
                            —
                          </div>
                        </div>
                      )}
                      
                      {/* Signed On and Relief Due - only show when On Board */}
                      {statusData?.status === 'On Board' && (
                        <div className="grid grid-cols-2 gap-4 mt-3">
                          <div>
                            <div className="text-gray-600 text-xs">Signed On</div>
                            <div className="font-medium" data-testid="text-joined">
                              {statusData?.joinedDate || '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-gray-600 text-xs">Relief Due</div>
                            <div className="font-medium" data-testid="text-sailing-due">
                              {statusData?.sailingDue || '—'}
                            </div>
                          </div>
                        </div>
                      )}
                      
                      <div className="mt-3">
                        <div className="text-gray-600 text-xs">Nearest Airport</div>
                        <div className="font-medium" data-testid="text-assignment">
                          {personalProfileAllowed ? formData.nearestAirport || '—' : 'Restricted'}
                        </div>
                      </div>
                      
                      <div className="mt-3">
                        <div className="text-gray-600 text-xs">Emergency Contact Name, Relation, Ph:</div>
                        <div className="text-red-600 text-sm font-medium" data-testid="text-emergency-contact">
                          {!personalProfileAllowed ? "Restricted" : formData.nokFirstName && formData.nokRelationship && formData.nokTelephone ?
                            `${formData.nokFirstName} ${formData.nokFamilyName || ''}, ${formData.nokRelationship}, ${formData.nokTelephone}`.trim() : 
                            statusData?.emergencyContact ? 
                              `${statusData.emergencyContact.name}, ${statusData.emergencyContact.relation}, ${statusData.emergencyContact.phone}` : 
                              '—'}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </fieldset>
            </div>
  );

  // Dashboard render function
  const renderDashboard = () => {
    if (dashboardError) {
      return <div className="text-center py-8 text-red-600">Error loading dashboard data</div>;
    }

    return (
      <div className="space-y-6">
        {/* 3-Column Grid Layout with 25/35/40 proportions (1fr:1.4fr:1.6fr = 25:35:40) */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.4fr_1.6fr] gap-6 items-stretch">

          {/* LEFT COLUMN - Status & Compliance */}
          <div className="flex flex-col gap-6 h-full">
            {/* Status Card */}
            {renderStatusCard()}

            {/* Training/Cert/Docs Card */}
            <fieldset disabled={isCrewTerminated} className={"bg-white p-4 rounded-lg border border-gray-200 flex-1 min-w-0 " + (isCrewTerminated ? "terminated-lock" : "")} data-testid="card-compliance-status">
              <h3 className="text-lg font-medium mb-4" style={{ color: '#16569e' }} data-testid="text-compliance-title">Training/ Cert/ Docs</h3>
              
              <div className="space-y-3" data-testid="compliance-items">
                {isDashboardLoading ? (
                  <div className="space-y-3 animate-pulse">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="flex items-center justify-between">
                        <div className="flex items-center space-x-3">
                          <div className="w-3 h-3 bg-gray-200 rounded-full"></div>
                          <div className="h-4 bg-gray-200 rounded w-24"></div>
                        </div>
                        <div className="h-3 bg-gray-200 rounded w-16"></div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <>
                    {/* Travel Docs - linked to C1 */}
                    {(() => {
                      const partCRestricted = !canViewSection('C') || detailedCrewData?.travelIdAccess === "Restricted";
                      if (partCRestricted) {
                        return (
                          <div className="flex items-center justify-between" data-testid="doc-travel-docs">
                            <span className="text-sm">Travel Docs:</span>
                            <span className="text-xs text-gray-500" data-testid="status-travel-docs">Restricted</span>
                          </div>
                        );
                      }
                      const analysis = analyzeExpiryStatus(formData.documents, 'document');
                      return (
                        <div className="flex items-center justify-between" data-testid="doc-travel-docs">
                          <div className="flex items-center space-x-3">
                            <div className={`w-3 h-3 ${analysis.dotColor} rounded-full`} data-testid="status-travel-docs"></div>
                            <span className="text-sm">Travel Docs:</span>
                          </div>
                          <div className="flex items-center">
                            {analysis.issueCount > 0 && (
                              <button
                                onClick={() => {
                                  setIssuesDialogData({ category: 'Travel Docs', issues: analysis.issues });
                                  setIssuesDialogOpen(true);
                                }}
                                className="text-xs text-gray-500 hover:text-blue-600 hover:underline cursor-pointer"
                                data-testid="details-travel-docs"
                              >
                                Issues: {analysis.issueCount}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    
                    {/* Visas - linked to C2 */}
                    {(() => {
                      const partCRestricted = !canViewSection('C') || detailedCrewData?.travelIdAccess === "Restricted";
                      if (partCRestricted) {
                        return (
                          <div className="flex items-center justify-between" data-testid="doc-visas">
                            <span className="text-sm">Visas:</span>
                            <span className="text-xs text-gray-500" data-testid="status-visas">Restricted</span>
                          </div>
                        );
                      }
                      const analysis = analyzeExpiryStatus(formData.visas, 'issuingCountry');
                      return (
                        <div className="flex items-center justify-between" data-testid="doc-visas">
                          <div className="flex items-center space-x-3">
                            <div className={`w-3 h-3 ${analysis.dotColor} rounded-full`} data-testid="status-visas"></div>
                            <span className="text-sm">Visas:</span>
                          </div>
                          <div className="flex items-center">
                            {analysis.issueCount > 0 && (
                              <button
                                onClick={() => {
                                  setIssuesDialogData({ category: 'Visas', issues: analysis.issues });
                                  setIssuesDialogOpen(true);
                                }}
                                className="text-xs text-gray-500 hover:text-blue-600 hover:underline cursor-pointer"
                                data-testid="details-visas"
                              >
                                Issues: {analysis.issueCount}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    
                    {/* License & DCE - linked to D2 */}
                    {(() => {
                      const analysis = analyzeExpiryStatus(formData.licenses, 'certificateDocument');
                      return (
                        <div className="flex items-center justify-between" data-testid="doc-license-dce">
                          <div className="flex items-center space-x-3">
                            <div className={`w-3 h-3 ${analysis.dotColor} rounded-full`} data-testid="status-license-dce"></div>
                            <span className="text-sm">License & DCE:</span>
                          </div>
                          <div className="flex items-center">
                            {analysis.issueCount > 0 && (
                              <button
                                onClick={() => {
                                  setIssuesDialogData({ category: 'License & DCE', issues: analysis.issues });
                                  setIssuesDialogOpen(true);
                                }}
                                className="text-xs text-gray-500 hover:text-blue-600 hover:underline cursor-pointer"
                                data-testid="details-license-dce"
                              >
                                Issues: {analysis.issueCount}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    
                    {/* Training - linked to D3 */}
                    {(() => {
                      const analysis = analyzeExpiryStatus(formData.trainingCourses, 'trainingCourse');
                      return (
                        <div className="flex items-center justify-between" data-testid="doc-training">
                          <div className="flex items-center space-x-3">
                            <div className={`w-3 h-3 ${analysis.dotColor} rounded-full`} data-testid="status-training"></div>
                            <span className="text-sm">Training:</span>
                          </div>
                          <div className="flex items-center">
                            {analysis.issueCount > 0 && (
                              <button
                                onClick={() => {
                                  setIssuesDialogData({ category: 'Training', issues: analysis.issues });
                                  setIssuesDialogOpen(true);
                                }}
                                className="text-xs text-gray-500 hover:text-blue-600 hover:underline cursor-pointer"
                                data-testid="details-training"
                              >
                                Issues: {analysis.issueCount}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    
                    {/* Medical - linked to F1 (shows expiry date) */}
                    {(() => {
                      if (!medicalDataReady) {
                        return <div className="flex items-center justify-between" data-testid="doc-medical">
                          <span className="text-sm">Medical:</span>
                          <span className="text-xs text-gray-500" data-testid="details-medical">
                            {myMedicalPermissionsQuery.isError || medicalProfileProjectionQuery.isError ? "Unavailable" : "Verifying"}
                          </span>
                        </div>;
                      }
                      if (!medicalFitnessView) {
                        return <div className="flex items-center justify-between" data-testid="doc-medical">
                          <span className="text-sm">Medical:</span>
                          <span className="text-xs text-gray-600" data-testid="details-medical">Restricted</span>
                        </div>;
                      }
                      let medicalExpiry: string | null = null;
                      let medicalStatus: 'expired' | 'expiring' | 'valid' | 'nodata' = 'nodata';
                      
                      if (formData.preJoiningMedicals && formData.preJoiningMedicals.length > 0) {
                        // Sort by expiry date descending (latest first)
                        const sortedMedicals = [...formData.preJoiningMedicals]
                          .filter(m => m.expiry)
                          .sort((a, b) => new Date(b.expiry).getTime() - new Date(a.expiry).getTime());
                        
                        // Find the first entry with a valid expiry date
                        for (const medical of sortedMedicals) {
                          const expiryDate = new Date(medical.expiry);
                          if (!isNaN(expiryDate.getTime())) {
                            medicalExpiry = medical.expiry;
                            const today = new Date();
                            today.setHours(0, 0, 0, 0);
                            const twoMonthsFromNow = new Date(today);
                            twoMonthsFromNow.setMonth(twoMonthsFromNow.getMonth() + 2);
                            
                            if (expiryDate < today) {
                              medicalStatus = 'expired';
                            } else if (expiryDate <= twoMonthsFromNow) {
                              medicalStatus = 'expiring';
                            } else {
                              medicalStatus = 'valid';
                            }
                            break; // Found valid date, stop iterating
                          }
                        }
                      }
                      
                      const dotColor = medicalStatus === 'nodata' ? 'bg-gray-400' : 
                                       medicalStatus === 'valid' ? 'bg-green-500' : 
                                       medicalStatus === 'expiring' ? 'bg-orange-500' : 'bg-red-500';
                      let displayDetails = '';
                      if (medicalExpiry && medicalStatus !== 'nodata') {
                        const expDate = new Date(medicalExpiry);
                        if (!isNaN(expDate.getTime())) {
                          displayDetails = `Exp: ${expDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' })}`;
                        }
                      }
                      
                      return (
                        <div className="flex items-center justify-between" data-testid="doc-medical">
                          <div className="flex items-center space-x-3">
                            <div className={`w-3 h-3 ${dotColor} rounded-full`} data-testid="status-medical"></div>
                            <span className="text-sm">Medical:</span>
                          </div>
                          <div className="flex items-center">
                            {displayDetails && (
                              <span className="text-xs text-gray-500" data-testid="details-medical">{displayDetails}</span>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>
            </fieldset>
            
            {/* Issues Popup Dialog */}
            <Dialog open={issuesDialogOpen} onOpenChange={setIssuesDialogOpen}>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle style={{ color: '#16569e' }}>
                    {issuesDialogData.category} - Expiry Issues
                  </DialogTitle>
                </DialogHeader>
                <div className="mt-4">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-gray-100">
                        <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Document</TableHead>
                        <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Expiry Date</TableHead>
                        <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {issuesDialogData.issues.map((issue, index) => (
                        <TableRow key={index} className="border-b border-gray-200">
                          <TableCell className="p-3 text-sm">{issue.name}</TableCell>
                          <TableCell className="p-3 text-sm">
                            {new Date(issue.expiry).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </TableCell>
                          <TableCell className="p-3">
                            <span className={`text-xs font-medium px-2 py-1 rounded ${
                              issue.status === 'expired' ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700'
                            }`}>
                              {issue.status === 'expired' ? 'Expired' : 'Expiring Soon'}
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </DialogContent>
            </Dialog>
          </div>

          {/* MIDDLE COLUMN - Experience, Rank, Ship Types */}
          <fieldset disabled={isCrewTerminated} className={"flex flex-col gap-6 h-full min-w-0 " + (isCrewTerminated ? "terminated-lock" : "")}>
            {/* Experience Metrics */}
            <div className="bg-white p-4 rounded-lg border border-gray-200 flex-1" data-testid="card-experience">
              <h3 className="text-lg font-medium mb-4" style={{ color: '#16569e' }}>Experience</h3>
              {isDashboardLoading ? (
                <div className="grid grid-cols-5 gap-4 animate-pulse">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="text-center">
                      <div className="h-3 bg-gray-200 rounded w-16 mx-auto mb-1"></div>
                      <div className="h-3 bg-gray-200 rounded w-10 mx-auto mb-1"></div>
                      <div className="h-7 bg-gray-200 rounded w-8 mx-auto"></div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-5 gap-4">
                  <div className="text-center flex flex-col items-center h-16 justify-between">
                    <div>
                      <div className="text-xs text-gray-500">Company</div>
                      <div className="text-xs text-gray-500">(Yrs)</div>
                    </div>
                    <div className="text-2xl font-medium text-black" data-testid="text-company-years">
                      {experienceData?.company ?? '—'}
                    </div>
                  </div>
                  <div className="text-center flex flex-col items-center h-16 justify-between">
                    <div>
                      <div className="text-xs text-gray-500">Rank</div>
                      <div className="text-xs text-gray-500">(Yrs)</div>
                    </div>
                    <div className="text-2xl font-medium text-black" data-testid="text-rank-years">
                      {experienceData?.rank ?? '—'}
                    </div>
                  </div>
                  <div className="text-center flex flex-col items-center h-16 justify-between">
                    <div>
                      <div className="text-xs text-gray-500">Tankers</div>
                      <div className="text-xs text-gray-500">(Yrs)</div>
                    </div>
                    <div className="text-2xl font-medium text-black" data-testid="text-tankers-years">
                      {experienceData?.tankers ?? '—'}
                    </div>
                  </div>
                  <div className="text-center flex flex-col items-center h-16 justify-between">
                    <div>
                      <div className="text-xs text-gray-500">OOW</div>
                      <div className="text-xs text-gray-500">(Yrs)</div>
                    </div>
                    <div className="text-2xl font-medium text-black" data-testid="text-ocw-years">
                      {experienceData?.ocw ?? '—'}
                    </div>
                  </div>
                  <div className="text-center flex flex-col items-center h-16 justify-between overflow-hidden">
                    <div>
                      <div className="text-xs text-gray-500">Endors</div>
                      <div className="text-xs text-gray-500">&nbsp;</div>
                    </div>
                    <div 
                      className="text-xs font-medium text-black w-full overflow-hidden text-ellipsis line-clamp-2" 
                      title={typeof experienceData?.endorsements === 'string' ? experienceData.endorsements : ''}
                      data-testid="text-endorsements-count"
                    >
                      {experienceData?.endorsements ?? '—'}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Rank Experience */}
            <div className="bg-white p-4 rounded-lg border border-gray-200 flex-1" data-testid="card-rank">
              <h3 className="text-lg font-medium mb-4" style={{ color: '#16569e' }}>Rank</h3>
              <div className="space-y-3">
                {isDashboardLoading ? (
                  <>
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="space-y-1 animate-pulse">
                        <div className="flex justify-between">
                          <div className="h-4 bg-gray-200 rounded w-24"></div>
                          <div className="h-4 bg-gray-200 rounded w-8"></div>
                        </div>
                        <div className="w-full bg-gray-200 rounded-full h-2">
                          <div className="bg-gray-300 h-2 rounded-full" style={{ width: `${60 - i * 15}%` }}></div>
                        </div>
                      </div>
                    ))}
                  </>
                ) : rankExperienceData?.items && rankExperienceData.items.length > 0 ? (
                  rankExperienceData.items.map((item: { type?: string; label: string; months: number; years: number }, index: number) => {
                    const percentage = rankExperienceData.totalMonths > 0 
                      ? (item.months / rankExperienceData.totalMonths) * 100 
                      : 0;
                    const rankSlug = (item.type || item.label || 'unknown').toLowerCase().replace(/[\s\/]+/g, '-');
                    
                    return (
                      <div key={index} className="space-y-1" data-testid={`rank-${rankSlug}`}>
                        <div className="flex justify-between text-sm">
                          <span className="text-gray-600">{item.label}</span>
                          <span className="font-medium" data-testid={`text-${rankSlug}-years`}>
                            {item.years}
                          </span>
                        </div>
                        <div className="w-full bg-gray-200 rounded-full h-2">
                          <div 
                            className="h-2 rounded-full transition-all duration-300" 
                            style={{ width: `${percentage}%`, backgroundColor: '#56baf3' }}
                          ></div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="text-center text-gray-500 py-4 text-sm">
                    No rank experience data available
                  </div>
                )}
              </div>
              {!isDashboardLoading && rankExperienceData?.items && rankExperienceData.items.length > 0 && (
                <div className="mt-3 flex justify-between text-xs text-gray-500">
                  <span>0</span>
                  <span>{Math.round(rankExperienceData.totalYears / 4)}</span>
                  <span>{Math.round(rankExperienceData.totalYears / 2)}</span>
                  <span>{rankExperienceData.totalYears}</span>
                </div>
              )}
            </div>

            {/* Ship Type Experience */}
            <div className="bg-white p-4 rounded-lg border border-gray-200 flex-1" data-testid="card-ship-types">
              <h3 className="text-lg font-medium mb-4" style={{ color: '#16569e' }}>Ship Type</h3>
              <div className="space-y-3">
                {isDashboardLoading ? (
                  <>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="space-y-1 animate-pulse">
                        <div className="flex justify-between">
                          <div className="h-4 bg-gray-200 rounded w-20"></div>
                          <div className="h-4 bg-gray-200 rounded w-8"></div>
                        </div>
                        <div className="w-full bg-gray-200 rounded-full h-2">
                          <div className="bg-gray-300 h-2 rounded-full" style={{ width: `${70 - i * 10}%` }}></div>
                        </div>
                      </div>
                    ))}
                  </>
                ) : shipTypesData?.items && shipTypesData.items.length > 0 ? (
                  shipTypesData.items.map((item: { type?: string; label: string; months: number; years: number }, index: number) => {
                    const percentage = shipTypesData.totalMonths > 0 
                      ? (item.months / shipTypesData.totalMonths) * 100 
                      : 0;
                    const typeSlug = (item.type || item.label || 'unknown').toLowerCase().replace(/[\s\/]+/g, '-');
                    
                    return (
                      <div key={index} className="space-y-1" data-testid={`ship-type-${typeSlug}`}>
                        <div className="flex justify-between text-sm">
                          <span className="text-gray-600">{item.label}</span>
                          <span className="font-medium" data-testid={`text-${typeSlug}-years`}>
                            {item.years}
                          </span>
                        </div>
                        <div className="w-full bg-gray-200 rounded-full h-2">
                          <div 
                            className="h-2 rounded-full transition-all duration-300" 
                            style={{ width: `${percentage}%`, backgroundColor: '#56baf3' }}
                          ></div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="text-center text-gray-500 py-4 text-sm">
                    No ship type experience data available
                  </div>
                )}
              </div>
              {!isDashboardLoading && shipTypesData?.items && shipTypesData.items.length > 0 && (
                <div className="mt-3 flex justify-between text-xs text-gray-500">
                  <span>0</span>
                  <span>{Math.round(shipTypesData.totalYears / 4)}</span>
                  <span>{Math.round(shipTypesData.totalYears / 2)}</span>
                  <span>{shipTypesData.totalYears}</span>
                </div>
              )}
            </div>
          </fieldset>

          {/* RIGHT COLUMN - Timeline, Appraisals, Promotion */}
          <fieldset disabled={isCrewTerminated} className={"flex flex-col gap-6 h-full min-w-0 " + (isCrewTerminated ? "terminated-lock" : "")}>
            {/* Timeline Card */}
            <div className="flex-1">
              <TimelineCard
                assignments={serviceTimelineData || []}
                isLoading={isDashboardLoading}
                onAppraisalClick={(_appraisalId: number) => {
                }}
                onHandoverClick={(_handoverId: number) => {
                }}
              />
            </div>

            {/* Appraisals */}
            <div className="bg-white p-4 rounded-lg border border-gray-200 flex-1" data-testid="card-appraisals">
              <h3 className="text-lg font-medium mb-4" style={{ color: '#16569e' }}>Appraisals</h3>
              <div className="text-gray-500 py-8">
                Coming Soon
              </div>
            </div>

            {/* Promotion */}
            <div className="bg-white p-4 rounded-lg border border-gray-200 flex-1" data-testid="card-promotion">
              <h3 className="text-lg font-medium mb-4" style={{ color: '#16569e' }} data-testid="text-promotion-title">Promotion</h3>
              <div className="text-gray-500 py-8">
                Coming Soon
              </div>
            </div>
          </fieldset>
        </div>
      </div>
    );
  };


  // B1 General Particulars render function
  const renderA11GeneralParticulars = () => {
    const isEditing = editingSections['B1'];
    const operationalEditing = isEditing && canEditCrewDatabase;
    const personalEditing = isEditing && canWritePersonal && personalProfileAllowed;
    
    return (
      <div ref={sectionB1Ref} className="mb-6 border border-[#EAEBEF] rounded-lg p-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>B1 General Particulars</h3>
          {(canEditCrewDatabase || personalCanEdit || (!crewUuid && personalCanCreate)) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => toggleEditSection('B1')}
            className="text-gray-500 hover:text-gray-700"
            data-testid="button-edit-b1"
          >
            <Edit className="h-4 w-4" />
          </Button>
          )}
        </div>
          
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Row 1: First Name | Middle Name | Family Name */}
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">First Name <span className="text-red-500">*</span></Label>
            {operationalEditing ? (
              <Input
                value={formData.firstName}
                onChange={(e) => { updateFormData('firstName', e.target.value); if (firstNameError) setFirstNameError(''); }}
                onBlur={() => { if (!(formData.firstName || '').trim()) setFirstNameError('First name is required.'); else setFirstNameError(''); }}
                className={`mt-1 ${firstNameError ? 'border-red-500' : ''}`}
                data-testid="input-first-name"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.firstName}</div>
            )}
            {firstNameError && <p className="text-xs text-red-500 mt-1" data-testid="text-firstname-error">{firstNameError}</p>}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Middle Name</Label>
            {operationalEditing ? (
              <Input
                value={formData.middleName}
                onChange={(e) => updateFormData('middleName', e.target.value)}
                className="mt-1"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.middleName}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Family Name</Label>
            {operationalEditing ? (
              <Input
                value={formData.familyName}
                onChange={(e) => updateFormData('familyName', e.target.value)}
                className="mt-1"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.familyName}</div>
            )}
          </div>
          
          {/* Row 2: Gender | Rank | Vessel Type */}
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Gender</Label>
            {personalEditing ? (
              <Select value={formData.gender} onValueChange={(value) => updateFormData('gender', value)}>
                <SelectTrigger className="mt-1" data-testid="select-gender-crew">
                  <SelectValue placeholder="Select gender" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Male">Male</SelectItem>
                  <SelectItem value="Female">Female</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <div className="mt-1 text-sm text-gray-900">{privateValue(formData.gender)}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Rank</Label>
            {operationalEditing ? (
              <Select value={formData.presentRank} onValueChange={(value) => updateFormData('presentRank', value)}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select rank" />
                </SelectTrigger>
                <SelectContent className="max-h-[200px]">
                  {ranksLoading ? (
                    <SelectItem value="loading" disabled>Loading ranks...</SelectItem>
                  ) : ranksError ? (
                    <SelectItem value="error" disabled>Failed to load ranks</SelectItem>
                  ) : rankOptions.length === 0 ? (
                    <SelectItem value="empty" disabled>No ranks available</SelectItem>
                  ) : (
                    rankOptions.map(option => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            ) : (
              <div className="mt-1 text-sm text-gray-900">{normalizeRank(formData.presentRank || '') || formData.presentRank}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Vessel Type</Label>
            {operationalEditing ? (
              <div className="mt-1">
                <div className="flex flex-wrap gap-2 mb-2">
                  {formData.vesselType.map((vesselType) => (
                    <span
                      key={vesselType}
                      className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-800"
                    >
                      {vesselType}
                      <button
                        type="button"
                        onClick={() => handleVesselTypeSelection(vesselType)}
                        className="ml-1 inline-flex items-center justify-center w-4 h-4 rounded-full text-blue-600 hover:bg-blue-200 hover:text-blue-900"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <Select onValueChange={(value) => handleVesselTypeSelection(value)}>
                  <SelectTrigger className="mt-1">
                    <SelectValue placeholder="Select vessel types" />
                  </SelectTrigger>
                  <SelectContent className="max-h-[200px]">
                    {vesselTypeMasterData.map((vesselType: string) => (
                      <SelectItem 
                        key={vesselType} 
                        value={vesselType}
                        className={isVesselTypeSelected(vesselType) ? 'bg-blue-50 text-blue-900' : ''}
                      >
                        <div className="flex items-center">
                          {isVesselTypeSelected(vesselType) && <span className="mr-2 text-blue-600">✓</span>}
                          {vesselType}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="mt-1 text-sm text-gray-900">
                {formData.vesselType.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {formData.vesselType.map((vesselType) => (
                      <span
                        key={vesselType}
                        className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-800"
                      >
                        {vesselType}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-gray-500">No vessel types selected</span>
                )}
              </div>
            )}
          </div>
          
          {/* Row 3: Nationality | Date of birth | Age( Years ) */}
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Nationality</Label>
            {operationalEditing ? (
              <Select value={formData.nationality} onValueChange={(value) => updateFormData('nationality', value)}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select nationality" />
                </SelectTrigger>
                <SelectContent className="max-h-[200px]">
                  {NATIONALITIES.map(nationality => (
                    <SelectItem key={nationality} value={nationality}>{nationality}</SelectItem>
                  ))}
                </SelectContent>
                </Select>
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.nationality}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Date of birth</Label>
            {isEditing && canWritePersonal && personalProfileAllowed ? (
              <RuleAwareDateInput
                value={formData.dateOfBirth}
                onChange={(e) => { updateFormData('dateOfBirth', e.target.value); if (dobError) setDobError(''); }}
                onBlur={() => { const err = validateDob(formData.dateOfBirth); setDobError(err); }}
                max={(() => { const d = new Date(); d.setFullYear(d.getFullYear() - 18); return d.toISOString().split('T')[0]; })()}
                className={`mt-1 ${dobError ? 'border-red-500' : ''}`}
                data-testid="input-date-of-birth"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{personalProfileAllowed ? privateDateValue(formData.dateOfBirth) : "Restricted"}</div>
            )}
            {dobError && <p className="text-xs text-red-500 mt-1" data-testid="text-dob-error">{dobError}</p>}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Age( Years )</Label>
            {isEditing && canWritePersonal && personalProfileAllowed ? (
              <Input
                value={formData.ageInYears}
                onChange={(e) => updateFormData('ageInYears', e.target.value)}
                className="mt-1 bg-gray-50"
                placeholder="Auto-calculated from DOB"
                readOnly
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{privateValue(formData.ageInYears)}</div>
            )}
          </div>
          
          {/* Row 4: Place of birth( City ) | Place of birth( Country ) | Height( Cm ) */}
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Place of birth( City )</Label>
            {isEditing && canWritePersonal && personalProfileAllowed ? (
              <Input
                value={formData.placeOfBirthCity}
                onChange={(e) => updateFormData('placeOfBirthCity', e.target.value)}
                className="mt-1"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{privateValue(formData.placeOfBirthCity)}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Place of birth( Country )</Label>
            {isEditing && canWritePersonal && personalProfileAllowed ? (
              <Select value={formData.placeOfBirthCountry} onValueChange={(value) => updateFormData('placeOfBirthCountry', value)}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select country" />
                </SelectTrigger>
                <SelectContent className="max-h-[200px]">
                  {countryMasterData.map(country => (
                    <SelectItem key={country} value={country}>{country}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="mt-1 text-sm text-gray-900">{privateValue(formData.placeOfBirthCountry)}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Height( Cm )</Label>
            {isEditing && canWritePersonal && personalProfileAllowed ? (
              <Input
                type="number"
                value={formData.heightCm}
                onChange={(e) => updateFormData('heightCm', e.target.value)}
                className="mt-1"
                min="100"
                max="250"
                placeholder="e.g. 175"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{privateValue(formData.heightCm)}</div>
            )}
          </div>
          
          {/* Row 5: Weight( kg ) | BMI (Auto Generated) | Native Language */}
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Weight( kg )</Label>
            {isEditing && canWritePersonal && personalProfileAllowed ? (
              <Input
                type="number"
                value={formData.weightKg}
                onChange={(e) => updateFormData('weightKg', e.target.value)}
                className="mt-1"
                min="40"
                max="200"
                placeholder="e.g. 75"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{privateValue(formData.weightKg)}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">BMI (Auto Generated)</Label>
            {isEditing && canWritePersonal && personalProfileAllowed ? (
              <Input
                value={formData.bmi}
                className="mt-1 bg-gray-50"
                placeholder="Auto-calculated from Height & Weight"
                readOnly
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{privateValue(formData.bmi)}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Native Language</Label>
            {isEditing && canWritePersonal && personalProfileAllowed ? (
              <Select value={formData.nativeLanguage} onValueChange={(value) => updateFormData('nativeLanguage', value)}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select native language" />
                </SelectTrigger>
                <SelectContent className="max-h-[200px]">
                  {languageMasterData.map(language => (
                    <SelectItem key={language} value={language}>{language}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="mt-1 text-sm text-gray-900">{privateValue(formData.nativeLanguage)}</div>
            )}
          </div>
          
          {/* Row 6: Foreign Languages | English Proficiency | Manning Agent */}
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Foreign Languages</Label>
            {isEditing && canWritePersonal && personalProfileAllowed ? (
              <div className="relative">
                <Select 
                  value="" 
                  onValueChange={(value) => {
                    handleLanguageSelection('foreignLanguages', value);
                  }}
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue>
                      {formData.foreignLanguages ? (
                        <div className="text-left">
                          <span className="text-sm">{formData.foreignLanguages}</span>
                          <div className="text-xs text-gray-500 mt-0.5">Click to add/remove languages</div>
                        </div>
                      ) : (
                        <span className="text-gray-500">Select foreign languages (multi-select)</span>
                      )}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent className="max-h-[200px]" onCloseAutoFocus={(e) => e.preventDefault()}>
                    {languageMasterData.map(language => {
                      const isSelected = isLanguageSelected('foreignLanguages', language);
                      return (
                        <SelectItem 
                          key={language} 
                          value={language} 
                          className={`cursor-pointer hover:bg-gray-50 ${isSelected ? "bg-blue-50" : ""}`}
                          onSelect={(e) => {
                            e.preventDefault();
                          }}
                        >
                          <div className="flex items-center gap-2 w-full">
                            <span className={`w-4 h-4 border rounded flex items-center justify-center text-xs ${
                              isSelected ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-300'
                            }`}>
                              {isSelected && '✓'}
                            </span>
                            <span>{language}</span>
                          </div>
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                {formData.foreignLanguages && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {formData.foreignLanguages.split(', ').map((lang, index) => (
                      <span key={index} className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-800 text-xs rounded">
                        {lang}
                        <button
                          type="button"
                          onClick={() => handleLanguageSelection('foreignLanguages', lang)}
                          className="hover:text-blue-600"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-1 text-sm text-gray-900">{privateValue(formData.foreignLanguages)}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">English Proficiency</Label>
            {isEditing && canWritePersonal && personalProfileAllowed ? (
              <Select value={formData.englishProficiency} onValueChange={(value) => updateFormData('englishProficiency', value)}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select proficiency" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="None">None</SelectItem>
                  <SelectItem value="Basic">Basic</SelectItem>
                  <SelectItem value="Intermediate">Intermediate</SelectItem>
                  <SelectItem value="Fluent">Fluent</SelectItem>
                  <SelectItem value="Native">Native</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <div className="mt-1 text-sm text-gray-900">{privateValue(formData.englishProficiency)}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Manning Agent</Label>
            {operationalEditing ? (
              <Select value={formData.manningAgent} onValueChange={(value) => updateFormData('manningAgent', value)} disabled={isManningAgentUser}>
                <SelectTrigger className="mt-1" data-testid="select-manning-agent-crew" disabled={isManningAgentUser}>
                  <SelectValue placeholder="Select manning agent" />
                </SelectTrigger>
                <SelectContent className="max-h-[200px]">
                  {manningAgentOptions.map((agent: any) => (
                      <SelectItem key={agent.id} value={agent.name} data-testid={`manning-agent-crew-option-${agent.id}`}>
                        {agent.name}
                      </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.manningAgent}</div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // B2 Address & Contact Info render function
  const renderA12AddressContact = () => {
    const isEditing = editingSections['B2'];
    if (!personalProfileAllowed) return (
      <div ref={sectionB2Ref} className="mb-6 border border-[#EAEBEF] rounded-lg p-4">
        <h3 className="mb-4 text-base font-medium" style={{ color: '#16569e' }}>B2 Address &amp; Contact Info</h3>
        <div className="text-sm text-gray-900" data-testid="personal-address-restricted">Restricted</div>
      </div>
    );
    
    return (
      <div ref={sectionB2Ref} className="mb-6 border border-[#EAEBEF] rounded-lg p-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>B2 Address & Contact Info</h3>
          {canWriteAddress && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => toggleEditSection('B2')}
            className="text-gray-500 hover:text-gray-700"
            data-testid="button-edit-b2"
          >
            <Edit className="h-4 w-4" />
          </Button>
          )}
        </div>
          
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Country of Residence</Label>
            {isEditing && canWriteAddress ? (
              <Select value={formData.countryOfResidence} onValueChange={(value) => { setFormData(prev => ({ ...prev, countryOfResidence: value, mobile: applyDialingCode(value, prev.mobile) })); if (mobileError) setMobileError(''); }}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select country of residence" />
                </SelectTrigger>
                <SelectContent className="max-h-[200px]">
                  {countryMasterData.map(country => (
                    <SelectItem key={country} value={country}>{country}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.countryOfResidence}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Nearest Airport</Label>
            {isEditing && canWriteAddress ? (
              <Input
                value={formData.nearestAirport}
                onChange={(e) => updateFormData('nearestAirport', e.target.value)}
                className="mt-1"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.nearestAirport}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Residential Address Line 1</Label>
            {isEditing && canWriteAddress ? (
              <Input
                value={formData.residentialAddressLine1}
                onChange={(e) => updateFormData('residentialAddressLine1', e.target.value)}
                className="mt-1"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.residentialAddressLine1}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Residential Address Line 2</Label>
            {isEditing && canWriteAddress ? (
              <Input
                value={formData.residentialAddressLine2}
                onChange={(e) => updateFormData('residentialAddressLine2', e.target.value)}
                className="mt-1"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.residentialAddressLine2}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Contact ( Landline )</Label>
            {isEditing && canWriteAddress ? (
              <Input
                value={formData.contactLandline}
                onChange={(e) => updateFormData('contactLandline', e.target.value)}
                className="mt-1"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.contactLandline}</div>
            )}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Mobile</Label>
            {isEditing && canWriteAddress ? (
              <Input
                value={formData.mobile}
                onChange={(e) => { const normalized = normalizeMobileInput(formData.countryOfResidence, e.target.value); updateFormData('mobile', normalized); if (mobileError) setMobileError(''); }}
                onBlur={() => { const trimmed = (formData.mobile || '').trim(); if (trimmed) { const err = validateMobileNumber(formData.countryOfResidence, trimmed); setMobileError(err || ''); } else { setMobileError(''); } }}
                className={`mt-1 ${mobileError ? 'border-red-500' : ''}`}
                data-testid="input-mobile"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.mobile}</div>
            )}
            {mobileError && <p className="text-xs text-red-500 mt-1" data-testid="text-mobile-error">{mobileError}</p>}
          </div>
          
          <div>
            <Label className="text-xs text-gray-500 tracking-wide">Email</Label>
            {isEditing && canWriteAddress ? (
              <Input
                type="email"
                value={formData.email}
                onChange={(e) => { updateFormData('email', e.target.value); if (emailError) setEmailError(''); }}
                onBlur={() => { setEmailError(validateEmail(formData.email || '')); }}
                className={`mt-1 ${emailError ? 'border-red-500' : ''}`}
                data-testid="input-email"
              />
            ) : (
              <div className="mt-1 text-sm text-gray-900">{formData.email}</div>
            )}
            {emailError && <p className="text-xs text-red-500 mt-1" data-testid="text-email-error">{emailError}</p>}
          </div>
        </div>
      </div>
    );
  };

  // B3 Family and NOK render function
  const renderA13FamilyNOK = () => {
    const isEditing = editingSections['B3'];
    const familyEditing = isEditing && canWriteFamily;
    const nokEditing = isEditing && canWriteNok;
    if (!personalProfileAllowed) return (
      <div ref={sectionB3Ref} className="mb-6 border border-[#EAEBEF] rounded-lg p-4">
        <h3 className="mb-4 text-base font-medium" style={{ color: '#16569e' }}>B3 Family and NOK</h3>
        <div className="text-sm text-gray-900" data-testid="personal-family-restricted">Restricted</div>
      </div>
    );
    
    return (
      <div ref={sectionB3Ref} className="mb-6 border border-[#EAEBEF] rounded-lg p-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>B3 Family and NOK</h3>
          {(canWriteFamily || personalCanCreate || personalCanDelete) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => toggleEditSection('B3')}
            className="text-gray-500 hover:text-gray-700"
            data-testid="button-edit-b3"
          >
            <Edit className="h-4 w-4" />
          </Button>
          )}
        </div>
          
        <div className="space-y-6">
          {/* Basic Family Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">Marital Status</Label>
              {familyEditing ? (
                <Select value={formData.maritalStatus} onValueChange={(value) => updateFormData('maritalStatus', value)}>
                  <SelectTrigger className="mt-1">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Single">Single</SelectItem>
                    <SelectItem value="Married">Married</SelectItem>
                    <SelectItem value="Divorced">Divorced</SelectItem>
                    <SelectItem value="Widowed">Widowed</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.maritalStatus}</div>
              )}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">No. of Dependant Children</Label>
              {familyEditing ? (
                <Input
                  value={formData.numberOfDependentChildren}
                  onChange={(e) => updateFormData('numberOfDependentChildren', e.target.value)}
                  className="mt-1"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.numberOfDependentChildren}</div>
              )}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">Father's Name</Label>
              {familyEditing ? (
                <Input
                  value={formData.fatherName}
                  onChange={(e) => updateFormData('fatherName', e.target.value)}
                  className="mt-1"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.fatherName}</div>
              )}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">Mother's Name</Label>
              {familyEditing ? (
                <Input
                  value={formData.motherName}
                  onChange={(e) => updateFormData('motherName', e.target.value)}
                  className="mt-1"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.motherName}</div>
              )}
            </div>
          </div>

          {/* Spouse Information */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">Spouse First Name {formData.maritalStatus === 'Married' && <span className="text-red-500">*</span>}</Label>
              {familyEditing ? (
                <Input
                  value={formData.spouseFirstName}
                  onChange={(e) => { updateFormData('spouseFirstName', e.target.value); if (spouseFirstNameError) setSpouseFirstNameError(''); if (spouseValidationError) setSpouseValidationError(''); }}
                  onBlur={() => { if (formData.maritalStatus === 'Married' && !(formData.spouseFirstName || '').trim()) setSpouseFirstNameError('Spouse first name is required.'); else setSpouseFirstNameError(''); }}
                  className={`mt-1 ${spouseFirstNameError ? 'border-red-500' : ''}`}
                  data-testid="input-spouse-first-name"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.spouseFirstName}</div>
              )}
              {spouseFirstNameError && <p className="text-xs text-red-500 mt-1" data-testid="text-spouse-firstname-error">{spouseFirstNameError}</p>}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">Spouse Middle Name</Label>
              {familyEditing ? (
                <Input
                  value={formData.spouseMiddleName}
                  onChange={(e) => updateFormData('spouseMiddleName', e.target.value)}
                  className="mt-1"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.spouseMiddleName}</div>
              )}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">Spouse Family Name {formData.maritalStatus === 'Married' && <span className="text-red-500">*</span>}</Label>
              {familyEditing ? (
                <Input
                  value={formData.spouseFamilyName}
                  onChange={(e) => { updateFormData('spouseFamilyName', e.target.value); if (spouseFamilyNameError) setSpouseFamilyNameError(''); if (spouseValidationError) setSpouseValidationError(''); }}
                  onBlur={() => { if (formData.maritalStatus === 'Married' && !(formData.spouseFamilyName || '').trim()) setSpouseFamilyNameError('Spouse family name is required.'); else setSpouseFamilyNameError(''); }}
                  className={`mt-1 ${spouseFamilyNameError ? 'border-red-500' : ''}`}
                  data-testid="input-spouse-family-name"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.spouseFamilyName}</div>
              )}
              {spouseFamilyNameError && <p className="text-xs text-red-500 mt-1" data-testid="text-spouse-familyname-error">{spouseFamilyNameError}</p>}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">Spouse Date of Birth</Label>
              {familyEditing ? (
                <FormattedDateInput
                  value={formData.spouseDateOfBirth}
                  onChange={(e) => { updateFormData('spouseDateOfBirth', e.target.value); if (spouseDobError) setSpouseDobError(''); if (spouseValidationError) setSpouseValidationError(''); }}
                  onBlur={() => { if (formData.spouseDateOfBirth && formData.spouseDateOfBirth > todayStr) { setSpouseDobError('Spouse date of birth cannot be a future date.'); } else { setSpouseDobError(''); } }}
                  className={`mt-1 ${spouseDobError ? 'border-red-500' : ''}`}
                  max={todayStr}
                  data-testid="input-spouse-dob"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{privateDateValue(formData.spouseDateOfBirth)}</div>
              )}
              {spouseDobError && <p className="text-xs text-red-500 mt-1" data-testid="text-spouse-dob-error">{spouseDobError}</p>}
            </div>
          </div>

          {/* Children Information */}
          <div>
            <div className="flex justify-between items-center mb-4">
              <Label className="text-xs text-gray-500 tracking-wide">Children Information</Label>
              {isEditing && personalCanCreate && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addChild}
                  className="flex items-center gap-2"
                >
                  <Plus className="h-4 w-4" />
                  Add Child
                </Button>
              )}
            </div>
            
            <div className="border rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px]">
                  <thead className="bg-gray-100">
                    <tr>
                      <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">S.No</th>
                      <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">First Name</th>
                      <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Middle Name</th>
                      <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Family Name</th>
                      <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Date of Birth</th>
                      <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Gender</th>
                        {isEditing && personalCanDelete && <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {formData.children.map((child, index) => (
                      <tr key={index} className="border-t">
                        <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">{index + 1}.</td>
                        <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                          {isEditing && (child.childUuid ? personalCanEdit : personalCanCreate) ? (
                            <Input
                              value={child.firstName}
                              onChange={(e) => updateChild(index, 'firstName', e.target.value)}
                              className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                            />
                          ) : (
                            child.firstName
                          )}
                        </td>
                        <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                          {isEditing && (child.childUuid ? personalCanEdit : personalCanCreate) ? (
                            <Input
                              value={child.middleName}
                              onChange={(e) => updateChild(index, 'middleName', e.target.value)}
                              className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                            />
                          ) : (
                            child.middleName
                          )}
                        </td>
                        <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                          {isEditing && (child.childUuid ? personalCanEdit : personalCanCreate) ? (
                            <Input
                              value={child.familyName}
                              onChange={(e) => updateChild(index, 'familyName', e.target.value)}
                              className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                            />
                          ) : (
                            child.familyName
                          )}
                        </td>
                        <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                          {isEditing && (child.childUuid ? personalCanEdit : personalCanCreate) ? (
                            <FormattedDateInput
                              value={child.dateOfBirth}
                              onChange={(e) => updateChild(index, 'dateOfBirth', e.target.value)}
                              max={todayStr}
                              className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                            />
                          ) : (
                            privateDateValue(child.dateOfBirth)
                          )}
                        </td>
                        <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                          {isEditing && (child.childUuid ? personalCanEdit : personalCanCreate) ? (
                            <Select value={child.gender} onValueChange={(value) => updateChild(index, 'gender', value)}>
                              <SelectTrigger className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6">
                                <SelectValue placeholder="Select" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Male">Male</SelectItem>
                                <SelectItem value="Female">Female</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            child.gender
                          )}
                        </td>
                        {isEditing && personalCanDelete && (
                          <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                            <div className="flex gap-2 justify-center">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => removeChild(index)}
                                className="h-6 w-6 text-gray-400 hover:text-red-600"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* NOK Information */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">NOK: First Name</Label>
              {nokEditing ? (
                <Input
                  value={formData.nokFirstName}
                  onChange={(e) => updateFormData('nokFirstName', e.target.value)}
                  className="mt-1"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.nokFirstName}</div>
              )}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">NOK: Middle Name</Label>
              {nokEditing ? (
                <Input
                  value={formData.nokMiddleName}
                  onChange={(e) => updateFormData('nokMiddleName', e.target.value)}
                  className="mt-1"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.nokMiddleName}</div>
              )}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">NOK: Family Name</Label>
              {nokEditing ? (
                <Input
                  value={formData.nokFamilyName}
                  onChange={(e) => updateFormData('nokFamilyName', e.target.value)}
                  className="mt-1"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.nokFamilyName}</div>
              )}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">NOK: Relationship</Label>
              {nokEditing ? (
                <Input
                  value={formData.nokRelationship}
                  onChange={(e) => updateFormData('nokRelationship', e.target.value)}
                  className="mt-1"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.nokRelationship}</div>
              )}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">NOK: Telephone</Label>
              {nokEditing ? (
                <Input
                  value={formData.nokTelephone}
                  onChange={(e) => updateFormData('nokTelephone', e.target.value)}
                  className="mt-1"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.nokTelephone}</div>
              )}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">NOK: Email</Label>
              {nokEditing ? (
                <Input
                  type="email"
                  value={formData.nokEmail}
                  onChange={(e) => { updateFormData('nokEmail', e.target.value); if (nokEmailError) setNokEmailError(''); }}
                  onBlur={() => { setNokEmailError(validateEmail(formData.nokEmail || '')); }}
                  className={`mt-1 ${nokEmailError ? 'border-red-500' : ''}`}
                  data-testid="input-nok-email"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.nokEmail}</div>
              )}
              {nokEmailError && <p className="text-xs text-red-500 mt-1" data-testid="text-nokemail-error">{nokEmailError}</p>}
            </div>
            
            <div>
              <Label className="text-xs text-gray-500 tracking-wide">NOK: Address</Label>
              {nokEditing ? (
                <Input
                  value={formData.nokAddress}
                  onChange={(e) => updateFormData('nokAddress', e.target.value)}
                  className="mt-1"
                />
              ) : (
                <div className="mt-1 text-sm text-gray-900">{formData.nokAddress}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  // C1 Travel and Identification Documents render function
  const renderA21TravelDocs = () => {
    return (
      <div className="mb-6 border border-[#EAEBEF] rounded-lg p-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>C1 Travel and Identification Docs</h3>
          {canCreateSection('C') && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsTravelDocDialogOpen(true)}
              className="text-gray-600 border-gray-300 hover:bg-gray-50"
              data-testid="button-add-travel-doc-from-db"
            >
              <Plus className="h-4 w-4 mr-2" />
              ADD FROM DATABASE
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={addDocument}
              className="text-gray-600 border-gray-300 hover:bg-gray-50"
              data-testid="button-add-travel-doc"
            >
              <Plus className="h-4 w-4 mr-2" />
              ADD
            </Button>
          </div>
          )}
        </div>
        
        <Table className="w-full">
          <TableHeader>
            <TableRow className="bg-gray-100">
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Document <span className="text-red-500">*</span></TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Number</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Issued</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Expiry</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Issuing Authority</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3 w-24">{canManageSection('C') ? 'Actions' : 'Attachments'}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {formData.documents.map((doc) => (
              <TableRow key={doc.id} data-doc-uuid={(doc as any).docUuid || undefined} className="border-b border-gray-200">
                <TableCell className="p-3">
                  {doc.documentId ? (
                    <span className="text-[#4f5863] text-[13px]">{doc.document}</span>
                  ) : (
                    <Input
                      value={doc.document}
                      onChange={(e) => { updateDocument(doc.id, 'document', e.target.value); if (docRequiredErrors[doc.id]) setDocRequiredErrors(prev => { const n = {...prev}; delete n[doc.id]; return n; }); }}
                      onBlur={() => { if (!(doc.document || '').trim()) setDocRequiredErrors(prev => ({...prev, [doc.id]: 'Document name is required.'})); else setDocRequiredErrors(prev => { const n = {...prev}; delete n[doc.id]; return n; }); }}
                      className={`text-[#4f5863] text-[13px] border ${docRequiredErrors[doc.id] ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                    />
                  )}
                  {docRequiredErrors[doc.id] && <p className="text-xs text-red-500 mt-1">{docRequiredErrors[doc.id]}</p>}
                </TableCell>
                <TableCell className="p-3">
                  <Input
                    value={doc.number}
                    onChange={(e) => updateDocument(doc.id, 'number', e.target.value)}
                    className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                  />
                </TableCell>
                <TableCell className="p-3">
                  <RuleAwareDateInput
                    value={doc.issued}
                    onChange={(e) => { updateDocument(doc.id, 'issued', e.target.value); if (docDateErrors[doc.id]?.issued) setDocDateErrors(prev => { const n = {...prev}; if (n[doc.id]) { delete n[doc.id].issued; if (!n[doc.id].expiry) delete n[doc.id]; } return n; }); }}
                    onBlur={() => { const err = validateIssuedDate(doc.issued); if (err) setDocDateErrors(prev => ({...prev, [doc.id]: {...(prev[doc.id] || {}), issued: err}})); else setDocDateErrors(prev => { const n = {...prev}; if (n[doc.id]) { delete n[doc.id].issued; if (!n[doc.id].expiry) delete n[doc.id]; } return n; }); }}
                    max={todayStr}
                    className={`text-[#4f5863] text-[13px] border ${docDateErrors[doc.id]?.issued ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                  />
                  {docDateErrors[doc.id]?.issued && <p className="text-xs text-red-500 mt-1">{docDateErrors[doc.id].issued}</p>}
                </TableCell>
                <TableCell className="p-3">
                  <RuleAwareDateInput
                    value={doc.expiry}
                    onChange={(e) => { updateDocument(doc.id, 'expiry', e.target.value); if (docDateErrors[doc.id]?.expiry) setDocDateErrors(prev => { const n = {...prev}; if (n[doc.id]) { delete n[doc.id].expiry; if (!n[doc.id].issued) delete n[doc.id]; } return n; }); }}
                    onBlur={() => { const err = validateExpiryDate(doc.expiry, doc.issued); if (err) setDocDateErrors(prev => ({...prev, [doc.id]: {...(prev[doc.id] || {}), expiry: err}})); else setDocDateErrors(prev => { const n = {...prev}; if (n[doc.id]) { delete n[doc.id].expiry; if (!n[doc.id].issued) delete n[doc.id]; } return n; }); }}
                    min={doc.issued || undefined}
                    className={`${getExpiryColorClass(doc.expiry)} text-[13px] border ${docDateErrors[doc.id]?.expiry ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                  />
                  {docDateErrors[doc.id]?.expiry && <p className="text-xs text-red-500 mt-1">{docDateErrors[doc.id].expiry}</p>}
                </TableCell>
                <TableCell className="p-3">
                  <Input
                    value={doc.issuingAuthority}
                    onChange={(e) => updateDocument(doc.id, 'issuingAuthority', e.target.value)}
                    className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                  />
                </TableCell>
                <TableCell className="p-3">
                  <div className="flex gap-1">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-6 w-6 text-gray-400 hover:text-blue-600 relative"
                      onClick={() => handleAttachmentClick('document', doc.id, doc.document || 'Document')}
                      data-testid={`button-attach-document-${doc.id}`}
                      aria-label={`Open attachments for ${doc.document || 'document'}`}
                    >
                      <Paperclip className="h-3 w-3" />
                      {(doc.attachments?.length || 0) > 0 && (
                        <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[9px] rounded-full h-3.5 w-3.5 flex items-center justify-center">
                          {doc.attachments?.length}
                        </span>
                      )}
                    </Button>
                    {canDeleteSection('C') && <Button
                      variant="ghost" 
                      size="icon" 
                      className="h-6 w-6 text-gray-400 hover:text-red-600"
                      onClick={() => removeDocument(doc.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  };

  // C2 Visas render function
  const renderA22Visas = () => {
    return (
      <div className="mb-6 border border-[#EAEBEF] rounded-lg p-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>C2 Visas</h3>
          {canCreateSection('C') && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsVisaDialogOpen(true)}
              className="text-gray-600 border-gray-300 hover:bg-gray-50"
              data-testid="button-add-visa-from-db"
            >
              <Plus className="h-4 w-4 mr-2" />
              ADD FROM DATABASE
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={addVisa}
              className="text-gray-600 border-gray-300 hover:bg-gray-50"
              data-testid="button-add-visa"
            >
              <Plus className="h-4 w-4 mr-2" />
              ADD
            </Button>
          </div>
          )}
        </div>
        
        <Table className="w-full">
          <TableHeader>
            <TableRow className="bg-gray-100">
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Issuing Country <span className="text-red-500">*</span></TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">S.No.( If Applicable )</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Issued</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Expiry</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Visa Type <span className="text-red-500">*</span></TableHead>
              {canManageSection('C') && <TableHead className="text-[#4f5863] text-[13px] font-medium p-3 w-24">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {formData.visas.map((visa) => (
              <TableRow key={visa.id} data-visa-uuid={(visa as any).visaUuid || undefined} className="border-b border-gray-200">
                <TableCell className="p-3">
                  {visa.countryId ? (
                    <span className="text-[#4f5863] text-[13px]">{visa.issuingCountry}</span>
                  ) : (
                    <Input
                      value={visa.issuingCountry}
                      onChange={(e) => { updateVisa(visa.id, 'issuingCountry', e.target.value); if (visaRequiredErrors[visa.id]?.issuingCountry) setVisaRequiredErrors(prev => { const n = {...prev}; if (n[visa.id]) { delete n[visa.id].issuingCountry; if (!n[visa.id].visaType) delete n[visa.id]; } return n; }); }}
                      onBlur={() => { if (!(visa.issuingCountry || '').trim()) setVisaRequiredErrors(prev => ({...prev, [visa.id]: {...(prev[visa.id] || {}), issuingCountry: 'Issuing country is required.'}})); else setVisaRequiredErrors(prev => { const n = {...prev}; if (n[visa.id]) { delete n[visa.id].issuingCountry; if (!n[visa.id].visaType) delete n[visa.id]; } return n; }); }}
                      className={`text-[#4f5863] text-[13px] border ${visaRequiredErrors[visa.id]?.issuingCountry ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                    />
                  )}
                  {visaRequiredErrors[visa.id]?.issuingCountry && <p className="text-xs text-red-500 mt-1">{visaRequiredErrors[visa.id].issuingCountry}</p>}
                </TableCell>
                <TableCell className="p-3">
                  <Input
                    value={visa.serialNo}
                    onChange={(e) => updateVisa(visa.id, 'serialNo', e.target.value)}
                    className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                  />
                </TableCell>
                <TableCell className="p-3">
                  <RuleAwareDateInput
                    value={visa.issued}
                    onChange={(e) => { updateVisa(visa.id, 'issued', e.target.value); if (visaDateErrors[visa.id]?.issued) setVisaDateErrors(prev => { const n = {...prev}; if (n[visa.id]) { delete n[visa.id].issued; if (!n[visa.id].expiry) delete n[visa.id]; } return n; }); }}
                    onBlur={() => { const err = validateIssuedDate(visa.issued); if (err) setVisaDateErrors(prev => ({...prev, [visa.id]: {...(prev[visa.id] || {}), issued: err}})); else setVisaDateErrors(prev => { const n = {...prev}; if (n[visa.id]) { delete n[visa.id].issued; if (!n[visa.id].expiry) delete n[visa.id]; } return n; }); }}
                    max={todayStr}
                    className={`text-[#4f5863] text-[13px] border ${visaDateErrors[visa.id]?.issued ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                  />
                  {visaDateErrors[visa.id]?.issued && <p className="text-xs text-red-500 mt-1">{visaDateErrors[visa.id].issued}</p>}
                </TableCell>
                <TableCell className="p-3">
                  <RuleAwareDateInput
                    value={visa.expiry}
                    onChange={(e) => { updateVisa(visa.id, 'expiry', e.target.value); if (visaDateErrors[visa.id]?.expiry) setVisaDateErrors(prev => { const n = {...prev}; if (n[visa.id]) { delete n[visa.id].expiry; if (!n[visa.id].issued) delete n[visa.id]; } return n; }); }}
                    onBlur={() => { const err = validateExpiryDate(visa.expiry, visa.issued); if (err) setVisaDateErrors(prev => ({...prev, [visa.id]: {...(prev[visa.id] || {}), expiry: err}})); else setVisaDateErrors(prev => { const n = {...prev}; if (n[visa.id]) { delete n[visa.id].expiry; if (!n[visa.id].issued) delete n[visa.id]; } return n; }); }}
                    min={visa.issued || undefined}
                    className={`${getExpiryColorClass(visa.expiry)} text-[13px] border ${visaDateErrors[visa.id]?.expiry ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                  />
                  {visaDateErrors[visa.id]?.expiry && <p className="text-xs text-red-500 mt-1">{visaDateErrors[visa.id].expiry}</p>}
                </TableCell>
                <TableCell className="p-3">
                  <Input
                    value={visa.visaType}
                    onChange={(e) => { updateVisa(visa.id, 'visaType', e.target.value); if (visaRequiredErrors[visa.id]?.visaType) setVisaRequiredErrors(prev => { const n = {...prev}; if (n[visa.id]) { delete n[visa.id].visaType; if (!n[visa.id].issuingCountry) delete n[visa.id]; } return n; }); }}
                    onBlur={() => { if (!(visa.visaType || '').trim()) setVisaRequiredErrors(prev => ({...prev, [visa.id]: {...(prev[visa.id] || {}), visaType: 'Visa type is required.'}})); else setVisaRequiredErrors(prev => { const n = {...prev}; if (n[visa.id]) { delete n[visa.id].visaType; if (!n[visa.id].issuingCountry) delete n[visa.id]; } return n; }); }}
                    className={`text-[#4f5863] text-[13px] border ${visaRequiredErrors[visa.id]?.visaType ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                  />
                  {visaRequiredErrors[visa.id]?.visaType && <p className="text-xs text-red-500 mt-1">{visaRequiredErrors[visa.id].visaType}</p>}
                </TableCell>
                {canManageSection('C') && (
                <TableCell className="p-3">
                  <div className="flex gap-1">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-6 w-6 text-gray-400 hover:text-blue-600 relative"
                      onClick={() => handleAttachmentClick('visa', visa.id, visa.issuingCountry || 'Visa')}
                      data-testid={`button-attach-visa-${visa.id}`}
                    >
                      <Paperclip className="h-3 w-3" />
                      {(visa.attachments?.length || 0) > 0 && (
                        <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[9px] rounded-full h-3.5 w-3.5 flex items-center justify-center">
                          {visa.attachments?.length}
                        </span>
                      )}
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-6 w-6 text-gray-400 hover:text-red-600"
                      onClick={() => removeVisa(visa.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  };

  // D1 Education render function
  const renderA31Education = () => {
    return (
      <div className="mb-6 border border-[#EAEBEF] rounded-lg p-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>D1 Education</h3>
          {canCreateSection('D') && (
          <Button
            variant="outline"
            size="sm"
            onClick={addEducation}
            className="text-gray-600 border-gray-300 hover:bg-gray-50"
            data-testid="button-add-education"
          >
            <Plus className="h-4 w-4 mr-2" />
            ADD
          </Button>
          )}
        </div>
        
        <Table className="w-full">
          <TableHeader>
            <TableRow className="bg-gray-100">
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Qualifications <span className="text-red-500">*</span></TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Subjects/Field</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">School/College/University</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Date of Completion</TableHead>
              {canManageSection('D') && <TableHead className="text-[#4f5863] text-[13px] font-medium p-3 w-24">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {formData.education.map((edu) => (
              <TableRow key={edu.id} className="border-b border-gray-200">
                <TableCell className="p-3">
                  <Input
                    value={edu.qualifications}
                    onChange={(e) => { updateEducation(edu.id, 'qualifications', e.target.value); if (eduRequiredErrors[edu.id]) setEduRequiredErrors(prev => { const n = {...prev}; delete n[edu.id]; return n; }); }}
                    onBlur={() => { if (!(edu.qualifications || '').trim()) setEduRequiredErrors(prev => ({...prev, [edu.id]: 'Qualifications is required.'})); else setEduRequiredErrors(prev => { const n = {...prev}; delete n[edu.id]; return n; }); }}
                    className={`text-[#4f5863] text-[13px] border ${eduRequiredErrors[edu.id] ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                  />
                  {eduRequiredErrors[edu.id] && <p className="text-xs text-red-500 mt-1">{eduRequiredErrors[edu.id]}</p>}
                </TableCell>
                <TableCell className="p-3">
                  <Input
                    value={edu.subjectsField}
                    onChange={(e) => updateEducation(edu.id, 'subjectsField', e.target.value)}
                    className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                  />
                </TableCell>
                <TableCell className="p-3">
                  <Input
                    value={edu.schoolCollegeUniversity}
                    onChange={(e) => updateEducation(edu.id, 'schoolCollegeUniversity', e.target.value)}
                    className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                  />
                </TableCell>
                <TableCell className="p-3">
                  <FormattedDateInput
                    value={edu.dateOfCompletion}
                    onChange={(e) => updateEducation(edu.id, 'dateOfCompletion', e.target.value)}
                    className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                  />
                </TableCell>
                {canManageSection('D') && (
                <TableCell className="p-3">
                  <div className="flex gap-1">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-6 w-6 text-gray-400 hover:text-blue-600 relative"
                      onClick={() => handleAttachmentClick('education', edu.id, edu.qualifications || 'Education')}
                      data-testid={`button-attach-education-${edu.id}`}
                    >
                      <Paperclip className="h-3 w-3" />
                      {(edu.attachments?.length || 0) > 0 && (
                        <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[9px] rounded-full h-3.5 w-3.5 flex items-center justify-center">
                          {edu.attachments?.length}
                        </span>
                      )}
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-6 w-6 text-gray-400 hover:text-red-600"
                      onClick={() => removeEducation(edu.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  };

  // D2 License & DCE render function
  const renderA32LicenseDCE = () => {
    return (
      <div className="mb-6 border border-[#EAEBEF] rounded-lg p-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>D2 License & DCE</h3>
          {canCreateSection('D') && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsLicenseDialogOpen(true)}
              className="text-gray-600 border-gray-300 hover:bg-gray-50 text-xs"
              data-testid="button-add-license-from-database"
            >
              + ADD FROM DATABASE
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={addLicense}
              className="text-gray-600 border-gray-300 hover:bg-gray-50"
              data-testid="button-add-license"
            >
              <Plus className="h-4 w-4 mr-2" />
              ADD
            </Button>
          </div>
          )}
        </div>
        
        <Table className="w-full">
          <TableHeader>
            <TableRow className="bg-gray-100">
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3 w-20">ID</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Certificate/Document <span className="text-red-500">*</span></TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Abbr</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Requirement</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Certificate No</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Issuing Authority</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Issued</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Expiry</TableHead>
              {canManageSection('D') && <TableHead className="text-[#4f5863] text-[13px] font-medium p-3 w-24">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {formData.licenses.map((license) => (
              <TableRow 
                key={license.id} 
                className={`border-b border-gray-200 ${license.archivedAt ? 'bg-gray-50 opacity-60' : ''}`}
              >
                <TableCell className="p-3">
                  <div className="flex items-center gap-1">
                    <span className="text-[#4f5863] text-[13px] font-mono">
                      {license.licenseId || '-'}
                    </span>
                    {license.archivedAt && (
                      <span className="text-[9px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded font-medium">
                        ARCHIVED
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="p-3">
                  {license.fromDatabase ? (
                    <span className="text-[#4f5863] text-[13px]">{license.certificateDocument}</span>
                  ) : (
                    <Input
                      value={license.certificateDocument}
                      onChange={(e) => { updateLicense(license.id, 'certificateDocument', e.target.value); if (licRequiredErrors[license.id]) setLicRequiredErrors(prev => { const n = {...prev}; delete n[license.id]; return n; }); }}
                      onBlur={() => { if (!(license.certificateDocument || '').trim()) setLicRequiredErrors(prev => ({...prev, [license.id]: 'Certificate/Document is required.'})); else setLicRequiredErrors(prev => { const n = {...prev}; delete n[license.id]; return n; }); }}
                      className={`text-[#4f5863] text-[13px] border ${licRequiredErrors[license.id] ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                      disabled={!!license.archivedAt}
                    />
                  )}
                  {licRequiredErrors[license.id] && <p className="text-xs text-red-500 mt-1">{licRequiredErrors[license.id]}</p>}
                </TableCell>
                <TableCell className="p-3">
                  {license.fromDatabase ? (
                    <span className="text-[#4f5863] text-[13px]">{license.abbr}</span>
                  ) : (
                    <Input
                      value={license.abbr}
                      onChange={(e) => updateLicense(license.id, 'abbr', e.target.value)}
                      className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                    />
                  )}
                </TableCell>
                <TableCell className="p-3">
                  {license.fromDatabase ? (
                    <span className="text-[#4f5863] text-[13px]">{license.requirement}</span>
                  ) : (
                    <Input
                      value={license.requirement}
                      onChange={(e) => updateLicense(license.id, 'requirement', e.target.value)}
                      className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                    />
                  )}
                </TableCell>
                <TableCell className="p-3">
                  <Input
                    value={license.certificateNo}
                    onChange={(e) => updateLicense(license.id, 'certificateNo', e.target.value)}
                    className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                  />
                </TableCell>
                <TableCell className="p-3">
                  <Select 
                    value={license.issuingAuthority} 
                    onValueChange={(value) => updateLicense(license.id, 'issuingAuthority', value)}
                  >
                    <SelectTrigger className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto">
                      <SelectValue placeholder="Select country" />
                    </SelectTrigger>
                    <SelectContent className="max-h-[200px]">
                      {license.issuingAuthority && !countryMasterData.includes(license.issuingAuthority) && (
                        <SelectItem key={license.issuingAuthority} value={license.issuingAuthority}>{license.issuingAuthority}</SelectItem>
                      )}
                      {countryMasterData.map(country => (
                        <SelectItem key={country} value={country}>{country}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell className="p-3">
                  <RuleAwareDateInput
                    value={license.issued}
                    onChange={(e) => { updateLicense(license.id, 'issued', e.target.value); if (licDateErrors[license.id]?.issued) setLicDateErrors(prev => { const n = {...prev}; if (n[license.id]) { delete n[license.id].issued; if (!n[license.id].expiry) delete n[license.id]; } return n; }); }}
                    onBlur={() => { const err = validateIssuedDate(license.issued); if (err) setLicDateErrors(prev => ({...prev, [license.id]: {...(prev[license.id] || {}), issued: err}})); else setLicDateErrors(prev => { const n = {...prev}; if (n[license.id]) { delete n[license.id].issued; if (!n[license.id].expiry) delete n[license.id]; } return n; }); }}
                    max={todayStr}
                    className={`text-[#4f5863] text-[13px] border ${licDateErrors[license.id]?.issued ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                  />
                  {licDateErrors[license.id]?.issued && <p className="text-xs text-red-500 mt-1">{licDateErrors[license.id].issued}</p>}
                </TableCell>
                <TableCell className="p-3">
                  <RuleAwareDateInput
                    value={license.expiry}
                    onChange={(e) => { updateLicense(license.id, 'expiry', e.target.value); if (licDateErrors[license.id]?.expiry) setLicDateErrors(prev => { const n = {...prev}; if (n[license.id]) { delete n[license.id].expiry; if (!n[license.id].issued) delete n[license.id]; } return n; }); }}
                    onBlur={() => { const err = validateExpiryDate(license.expiry, license.issued); if (err) setLicDateErrors(prev => ({...prev, [license.id]: {...(prev[license.id] || {}), expiry: err}})); else setLicDateErrors(prev => { const n = {...prev}; if (n[license.id]) { delete n[license.id].expiry; if (!n[license.id].issued) delete n[license.id]; } return n; }); }}
                    min={license.issued || undefined}
                    className={`${getExpiryColorClass(license.expiry)} text-[13px] border ${licDateErrors[license.id]?.expiry ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                  />
                  {licDateErrors[license.id]?.expiry && <p className="text-xs text-red-500 mt-1">{licDateErrors[license.id].expiry}</p>}
                </TableCell>
                {canManageSection('D') && (
                <TableCell className="p-3">
                  <div className="flex gap-1">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-6 w-6 text-gray-400 hover:text-blue-600 relative"
                      onClick={() => handleAttachmentClick('license', license.id, license.certificateDocument || 'License')}
                      data-testid={`button-attach-license-${license.id}`}
                    >
                      <Paperclip className="h-3 w-3" />
                      {(license.attachments?.length || 0) > 0 && (
                        <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[9px] rounded-full h-3.5 w-3.5 flex items-center justify-center">
                          {license.attachments?.length}
                        </span>
                      )}
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-6 w-6 text-gray-400 hover:text-red-600"
                      onClick={() => removeLicense(license.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  };

  // D3 Training Courses render function
  const handleTrainingSort = (column: TrainingSortColumn) => {
    if (trainingSortColumn === column) {
      setTrainingSortDirection(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setTrainingSortColumn(column);
      setTrainingSortDirection('asc');
    }
  };

  const sortedTrainingCourses = useMemo(() => {
    if (!trainingSortColumn) return formData.trainingCourses;
    return [...formData.trainingCourses].sort((a, b) => {
      const av = a[trainingSortColumn] || '', bv = b[trainingSortColumn] || '';
      if (!av && !bv) return 0;
      if (!av) return 1;
      if (!bv) return -1;
      const cmp = trainingSortColumn === 'courseId'
        ? av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' })
        : av.localeCompare(bv);
      return trainingSortDirection === 'asc' ? cmp : -cmp;
    });
  }, [formData.trainingCourses, trainingSortColumn, trainingSortDirection]);

  const TrainingSortIndicator = ({ column }: { column: TrainingSortColumn }) => {
    if (trainingSortColumn !== column) {
      return <span className="ml-1 opacity-0 group-hover:opacity-30"><ChevronUp className="h-3 w-3" /></span>;
    }
    return <span className="ml-1">{trainingSortDirection === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}</span>;
  };

  const renderA33TrainingCourse = () => {
    return (
      <div id="crew-training-courses" className="mb-6 border border-[#EAEBEF] rounded-lg p-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>D3 Training Course</h3>
          {canCreateSection('D') && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsTrainingDialogOpen(true)}
              className="text-gray-600 border-gray-300 hover:bg-gray-50 text-xs"
              data-testid="button-add-training-from-database"
            >
              + ADD FROM DATABASE
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={addTrainingCourse}
              className="text-gray-600 border-gray-300 hover:bg-gray-50"
              data-testid="button-add-training-course"
            >
              <Plus className="h-4 w-4 mr-2" />
              ADD
            </Button>
          </div>
          )}
        </div>
        
        {canReadD3Defaults && (
          d3MastersQuery.isError ||
          d3MatrixQuery.isError ||
          ranksError ||
          v2ProfileError
        ) && (
          <p role="alert" className="mb-3 text-sm text-red-600">
            Training defaults could not be loaded. Existing courses have not been changed.
          </p>
        )}

        {canReadD3Defaults &&
          d3DataReady &&
          formData.presentRank.trim() &&
          presentD3RankId === null && (
            <p role="alert" className="mb-3 text-sm text-red-600">
              Present Rank could not be matched uniquely to the Training Matrix.
            </p>
          )}

        {canSaveD3Defaults &&
          formData.trainingCourses.some(
            course => course.matrixDefault && !course.trainUuid,
          ) && (
            <p role="status" className="mb-3 text-sm text-amber-700">
              Automatically added courses marked “Not saved” need Save.
              Courses that appear after a Save need another Save.
            </p>
          )}

        <Table className="w-full">
          <TableHeader>
            <TableRow className="bg-gray-100">
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3 cursor-pointer group" onClick={() => handleTrainingSort('courseId')} data-testid="header-sort-crew-training-id">
                <div className="flex items-center">Company ID<TrainingSortIndicator column="courseId" /></div>
              </TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3 cursor-pointer group" onClick={() => handleTrainingSort('trainingCourse')} data-testid="header-sort-crew-training-course">
                <div className="flex items-center">Training Course <span className="text-red-500">*</span><TrainingSortIndicator column="trainingCourse" /></div>
              </TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Abbr</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Requirement</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Certificate No</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Issuing Authority</TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3 cursor-pointer group" onClick={() => handleTrainingSort('issued')} data-testid="header-sort-crew-training-issued">
                <div className="flex items-center">Issued<TrainingSortIndicator column="issued" /></div>
              </TableHead>
              <TableHead className="text-[#4f5863] text-[13px] font-medium p-3">Expiry</TableHead>
              {canManageSection('D') && <TableHead className="text-[#4f5863] text-[13px] font-medium p-3 w-24">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedTrainingCourses.map((course) => (
              <TableRow key={course.id} className="border-b border-gray-200">
                <TableCell className="p-3">
                  <div className="text-[#4f5863] text-[13px] font-mono">{course.courseId || '-'}</div>
                </TableCell>
                <TableCell className="p-3">
                  {course.fromDatabase ? (
                    <span className="text-[#4f5863] text-[13px]">{course.trainingCourse}</span>
                  ) : (
                    <Input
                      value={course.trainingCourse}
                      onChange={(e) => { updateTrainingCourse(course.id, 'trainingCourse', e.target.value); if (trainRequiredErrors[course.id]) setTrainRequiredErrors(prev => { const n = {...prev}; delete n[course.id]; return n; }); }}
                      onBlur={() => { if (!(course.trainingCourse || '').trim()) setTrainRequiredErrors(prev => ({...prev, [course.id]: 'Training course is required.'})); else setTrainRequiredErrors(prev => { const n = {...prev}; delete n[course.id]; return n; }); }}
                      className={`text-[#4f5863] text-[13px] border ${trainRequiredErrors[course.id] ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                    />
                  )}
                    {course.matrixDefault && !course.trainUuid && (
                      <span className="block text-xs text-amber-700 mt-1">
                        Not saved
                      </span>
                    )}
                    {trainRequiredErrors[course.id] && <p className="text-xs text-red-500 mt-1">{trainRequiredErrors[course.id]}</p>}
                </TableCell>
                <TableCell className="p-3">
                  {course.fromDatabase ? (
                    <span className="text-[#4f5863] text-[13px]">{course.abbr}</span>
                  ) : (
                    <Input
                      value={course.abbr}
                      onChange={(e) => updateTrainingCourse(course.id, 'abbr', e.target.value)}
                      className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                    />
                  )}
                </TableCell>
                <TableCell className="p-3">
                  {course.fromDatabase ? (
                    <span className="text-[#4f5863] text-[13px]">{course.requirement}</span>
                  ) : (
                    <Input
                      value={course.requirement}
                      onChange={(e) => updateTrainingCourse(course.id, 'requirement', e.target.value)}
                      className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                    />
                  )}
                </TableCell>
                <TableCell className="p-3">
                  <Input
                    value={course.certificateNo}
                      readOnly={Boolean(
                        course.matrixDefault &&
                        (!canSaveD3Defaults || isBatchSaving)
                      )}
                    onChange={(e) => updateTrainingCourse(course.id, 'certificateNo', e.target.value)}
                    className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                  />
                </TableCell>
                <TableCell className="p-3">
                  <Input
                    value={course.issuingAuthority}
                      readOnly={Boolean(
                        course.matrixDefault &&
                        (!canSaveD3Defaults || isBatchSaving)
                      )}
                    onChange={(e) => updateTrainingCourse(course.id, 'issuingAuthority', e.target.value)}
                    className="text-[#4f5863] text-[13px] border border-[#EAEBEF] shadow-none p-0 h-auto"
                  />
                </TableCell>
                <TableCell className="p-3">
                  <RuleAwareDateInput
                    value={course.issued}
                      disabled={Boolean(
                        course.matrixDefault &&
                        (!canSaveD3Defaults || isBatchSaving)
                      )}
                    onChange={(e) => { updateTrainingCourse(course.id, 'issued', e.target.value); if (trainDateErrors[course.id]?.issued) setTrainDateErrors(prev => { const n = {...prev}; if (n[course.id]) { delete n[course.id].issued; if (!n[course.id].expiry) delete n[course.id]; } return n; }); }}
                    onBlur={() => { const err = validateIssuedDate(course.issued); if (err) setTrainDateErrors(prev => ({...prev, [course.id]: {...(prev[course.id] || {}), issued: err}})); else setTrainDateErrors(prev => { const n = {...prev}; if (n[course.id]) { delete n[course.id].issued; if (!n[course.id].expiry) delete n[course.id]; } return n; }); }}
                    max={todayStr}
                    className={`text-[#4f5863] text-[13px] border ${trainDateErrors[course.id]?.issued ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                  />
                  {trainDateErrors[course.id]?.issued && <p className="text-xs text-red-500 mt-1">{trainDateErrors[course.id].issued}</p>}
                </TableCell>
                <TableCell className="p-3">
                  <RuleAwareDateInput
                    value={course.expiry}
                      disabled={Boolean(
                        course.matrixDefault &&
                        (!canSaveD3Defaults || isBatchSaving)
                      )}
                    onChange={(e) => { updateTrainingCourse(course.id, 'expiry', e.target.value); if (trainDateErrors[course.id]?.expiry) setTrainDateErrors(prev => { const n = {...prev}; if (n[course.id]) { delete n[course.id].expiry; if (!n[course.id].issued) delete n[course.id]; } return n; }); }}
                    onBlur={() => { const err = validateExpiryDate(course.expiry, course.issued); if (err) setTrainDateErrors(prev => ({...prev, [course.id]: {...(prev[course.id] || {}), expiry: err}})); else setTrainDateErrors(prev => { const n = {...prev}; if (n[course.id]) { delete n[course.id].expiry; if (!n[course.id].issued) delete n[course.id]; } return n; }); }}
                    min={course.issued || undefined}
                    className={`${getExpiryColorClass(course.expiry)} text-[13px] border ${trainDateErrors[course.id]?.expiry ? 'border-red-500' : 'border-[#EAEBEF]'} shadow-none p-0 h-auto`}
                  />
                  {trainDateErrors[course.id]?.expiry && <p className="text-xs text-red-500 mt-1">{trainDateErrors[course.id].expiry}</p>}
                </TableCell>
                {canManageSection('D') && (
                <TableCell className="p-3">
                  <div className="flex gap-1">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-6 w-6 text-gray-400 hover:text-blue-600 relative"
                      onClick={() => handleAttachmentClick('training', course.id, course.trainingCourse || 'Training')}
                      disabled={Boolean(
                        course.matrixDefault &&
                        (!canSaveD3Defaults || isBatchSaving)
                      )}
                      data-testid={`button-attach-training-${course.id}`}
                    >
                      <Paperclip className="h-3 w-3" />
                      {(course.attachments?.length || 0) > 0 && (
                        <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[9px] rounded-full h-3.5 w-3.5 flex items-center justify-center">
                          {course.attachments?.length}
                        </span>
                      )}
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-6 w-6 text-gray-400 hover:text-red-600"
                      onClick={() => removeTrainingCourse(course.id)}
                      disabled={
                        isBatchSaving ||
                        Boolean(course.matrixDefault && !canSaveD3Defaults) ||
                        Boolean(
                          course.trainUuid &&
                          d3SessionRef.current?.pendingDeletes.has(course.trainUuid)
                        )
                      }
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  };

  // E1: Current Company Sea Service render function
  const renderE1CurrentCompanySeaService = () => {
    return (
      <div className="mb-6">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>E1. Details of Sea Service (Company)</h3>
          {canCreateSection('E') && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addCurrentCompanySeaService}
            className="flex items-center gap-2"
            data-testid="button-add-current-service"
          >
            <Plus className="h-4 w-4" />
            ADD
          </Button>
          )}
        </div>
        
        <div className="border rounded-lg overflow-hidden">
          <div className="w-full min-w-0 overflow-hidden [&_th]:px-1.5 [&_th]:text-[10px] [&_th]:leading-tight [&_td]:px-1.5 [&_td]:text-[11px] [&_input]:text-[11px]">
            <table className="w-full table-fixed">
              <colgroup>
                <col className="w-[9%]" />
                <col className="w-[9%]" />
                <col className="w-[8%]" />
                <col className="w-[9%]" />
                <col className="w-[9%]" />
                <col className="w-[8%]" />
                <col className="w-[12.5%]" />
                <col className="w-[12.5%]" />
                <col className="w-[5.5%]" />
                <col className="w-[5.5%]" />
                <col className="w-[7%]" />
                {canEditSection('E') && <col className="w-[5%]" />}
              </colgroup>
              <thead className="bg-gray-100">
                <tr>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Vessel Name <span className="text-red-500">*</span></th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Vessel Type <span className="text-red-500">*</span></th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Deadweight</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Engine Type/ Power</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Owner / operator</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Rank <span className="text-red-500">*</span></th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">From <span className="text-red-500">*</span></th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">To <span className="text-red-500">*</span></th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Period(M)</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Experience</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Reason of Sign Off</th>
                  {canManageSection('E') && <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left w-24">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {formData.currentCompanySeaService.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="p-8 text-center text-gray-500">
                      No current company sea service records added yet. Click "ADD" to get started.
                    </td>
                  </tr>
                ) : (
                  [...formData.currentCompanySeaService]
                    .sort((a, b) => {
                      // Sort by latest dates first (To date, then From date)
                      const aDate = a.to || a.from || '';
                      const bDate = b.to || b.from || '';
                      return bDate.localeCompare(aDate);
                    })
                    .map((service) => {
                      const isVesselSynced = !!(service as any).isVesselSynced;
                      return (
                    <tr key={service.id} className={`border-t${isVesselSynced ? ' bg-blue-50/30' : ''}`}>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        {isVesselSynced ? (
                          <div className="flex items-center gap-1">
                            <span className="text-[13px] text-[#4f5863]">{service.vesselName || '—'}</span>
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3 text-blue-500 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M19.38 20A11.6 11.6 0 0 0 21 14l-9-4-9 4c0 2.9.94 5.34 2.61 7.76"/><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6"/><path d="M12 10v4"/><path d="M12 2v3"/></svg>
                                </TooltipTrigger>
                                <TooltipContent><p>Auto-synced from Vessel tab</p></TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </div>
                        ) : (
                          <Select
                            value={service.vesselCode}
                            onValueChange={(value) => {
                              const selectedVessel = vesselOptions.find(v => v.code === value);
                              const matchedVesselType = selectedVessel?.vesselType
                                ? matchVesselTypeToMaster(selectedVessel.vesselType, vesselTypeMasterData)
                                : '';
                              updateCurrentCompanySeaService(service.id, 'vesselCode', value);
                              updateCurrentCompanySeaService(service.id, 'vesselName', selectedVessel?.name || '');
                              // Vessel Type/Deadweight/Engine Type/Owner-Operator are locked to
                              // master_vessels — always overwrite (including to blank) so a vessel
                              // with incomplete master data doesn't leave the previous vessel's
                              // values behind.
                              updateCurrentCompanySeaService(service.id, 'vesselType', matchedVesselType);
                              updateCurrentCompanySeaService(service.id, 'deadweight', selectedVessel?.deadWeight || '');
                              updateCurrentCompanySeaService(service.id, 'engineTypePower', selectedVessel?.engineTypePower || '');
                              updateCurrentCompanySeaService(service.id, 'ownerOperator', selectedVessel?.vesselOwner || '');
                              if (seaServiceRequiredErrors[service.id]?.vesselName && selectedVessel?.name) setSeaServiceRequiredErrors(prev => { const n = { ...prev }; if (n[service.id]) { const { vesselName: _, ...rest } = n[service.id]; n[service.id] = rest; } return n; });
                              setTimeout(() => validateSeaServiceFieldOnBlur(service.id, { ...service, vesselCode: value, vesselName: selectedVessel?.name || '', vesselType: matchedVesselType || service.vesselType }), 0);
                            }}
                          >
                            <SelectTrigger className={`border ${seaServiceRequiredErrors[service.id]?.vesselName ? 'border-red-500' : 'border-[#EAEBEF]'} bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6`}>
                              <SelectValue placeholder="Select vessel">
                                {service.vesselName || "Select vessel"}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {vesselsLoading ? (
                                <SelectItem value="loading" disabled>Loading vessels...</SelectItem>
                              ) : vesselOptions.length === 0 ? (
                                <SelectItem value="empty" disabled>No vessels available</SelectItem>
                              ) : (
                                vesselOptions.map((vessel) => (
                                  <SelectItem key={vessel.code} value={vessel.code}>
                                    {vessel.name}
                                  </SelectItem>
                                ))
                              )}
                            </SelectContent>
                          </Select>
                        )}
                        {seaServiceRequiredErrors[service.id]?.vesselName && <p className="text-xs text-red-500 mt-1">{seaServiceRequiredErrors[service.id].vesselName}</p>}
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        {isVesselSynced ? (
                          <span className="text-[13px] text-[#4f5863]">{service.vesselType || '—'}</span>
                        ) : (
                          <Input
                            value={service.vesselType}
                            disabled
                            className={`border ${seaServiceRequiredErrors[service.id]?.vesselType ? 'border-red-500' : 'border-[#EAEBEF]'} bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6 disabled:opacity-100 disabled:cursor-not-allowed`}
                            placeholder="Select a vessel"
                          />
                        )}
                        {seaServiceRequiredErrors[service.id]?.vesselType && <p className="text-xs text-red-500 mt-1">{seaServiceRequiredErrors[service.id].vesselType}</p>}
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Input
                          value={service.deadweight}
                          disabled
                          className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6 disabled:opacity-100 disabled:cursor-not-allowed"
                          placeholder="—"
                        />
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Input
                          value={service.engineTypePower}
                          disabled
                          className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6 disabled:opacity-100 disabled:cursor-not-allowed"
                          placeholder="—"
                        />
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Input
                          value={service.ownerOperator}
                          disabled
                          className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6 disabled:opacity-100 disabled:cursor-not-allowed"
                          placeholder="—"
                        />
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        {isVesselSynced ? (
                          <span className="text-[13px] text-[#4f5863]">{seaServiceRankLabel(service.rank || "", seaServiceRankMasters)}</span>
                        ) : (
                          <Select
                            value={seaServiceRankMasters.some(r => r.arUuid === service.rank) ? service.rank : normalizeRank(service.rank || '') || service.rank}
                            onValueChange={(value) => { updateCurrentCompanySeaService(service.id, 'rank', value); if (seaServiceRequiredErrors[service.id]?.rank) setSeaServiceRequiredErrors(prev => { const n = { ...prev }; if (n[service.id]) { const { rank: _, ...rest } = n[service.id]; n[service.id] = rest; } return n; }); setTimeout(() => validateSeaServiceFieldOnBlur(service.id, { ...service, rank: value }), 0); }}
                          >
                            <SelectTrigger className={`border ${seaServiceRequiredErrors[service.id]?.rank ? 'border-red-500' : 'border-[#EAEBEF]'} bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6`}>
                              <SelectValue placeholder="Select rank" />
                            </SelectTrigger>
                            <SelectContent>
                              {seaServiceRankMasters.some(r => r.arUuid === service.rank) && <SelectItem value={service.rank}>
                                {seaServiceRankLabel(service.rank, seaServiceRankMasters)}
                              </SelectItem>}
                              {ranksLoading ? (
                                <SelectItem value="loading" disabled>Loading ranks...</SelectItem>
                              ) : ranksError ? (
                                <SelectItem value="error" disabled>Failed to load ranks</SelectItem>
                              ) : rankOptions.length === 0 ? (
                                <SelectItem value="empty" disabled>No ranks available</SelectItem>
                              ) : (
                                rankOptions.map((option) => (
                                  <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                  </SelectItem>
                                ))
                              )}
                            </SelectContent>
                          </Select>
                        )}
                        {seaServiceRequiredErrors[service.id]?.rank && <p className="text-xs text-red-500 mt-1">{seaServiceRequiredErrors[service.id].rank}</p>}
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        {isVesselSynced ? (
                          <span className="text-[13px] text-[#4f5863]">{service.from ? formatDate(service.from) : '—'}</span>
                        ) : (
                          <FormattedDateInput
                            value={service.from}
                            onChange={(e) => { updateCurrentCompanySeaService(service.id, 'from', e.target.value); if (seaServiceRequiredErrors[service.id]?.from && e.target.value) setSeaServiceRequiredErrors(prev => { const n = { ...prev }; if (n[service.id]) { const { from: _, ...rest } = n[service.id]; n[service.id] = rest; } return n; }); }}
                            onBlur={(e) => { runSeaServiceOverlapCheck(); validateSeaServiceFieldOnBlur(service.id, { ...service, from: e.target.value }); }}
                            className={`border ${seaServiceRequiredErrors[service.id]?.from ? 'border-red-500' : 'border-[#EAEBEF]'} bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6`}
                          />
                        )}
                        {seaServiceRequiredErrors[service.id]?.from && <p className="text-xs text-red-500 mt-1">{seaServiceRequiredErrors[service.id].from}</p>}
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        {(() => {
                          const isManualRow = !(service as any).seaUuid;
                          const isActiveContract = !isManualRow && isVesselSynced && (!service.to || service.to === '' || (service as any).isActive === true);
                          
                          // Use shared date utility for consistent date across frontend and backend
                          const todayDate = formatDateToISO(getReportingDate());
                          
                          if (isActiveContract) {
                            // Active contract: show today's date in blue with tooltip (read-only)
                            return (
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div 
                                      className="border-0 bg-transparent p-0 text-[13px] font-normal h-6 cursor-default" 
                                      style={{ color: '#3b82f6' }}
                                      data-testid={`date-to-active-${service.id}`}
                                    >
                                      On board
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p>Current contract is open; no sign-off date has been recorded.</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            );
                          } else {
                            // Completed contract: show normal 'to' date
                            return (
                              <FormattedDateInput
                                value={service.to}
                                onChange={(e) => { updateCurrentCompanySeaService(service.id, 'to', e.target.value); if (seaServiceRequiredErrors[service.id]?.to && e.target.value) setSeaServiceRequiredErrors(prev => { const n = { ...prev }; if (n[service.id]) { const { to: _, ...rest } = n[service.id]; n[service.id] = rest; } return n; }); }}
                                onBlur={(e) => { runSeaServiceOverlapCheck(); validateSeaServiceFieldOnBlur(service.id, { ...service, to: e.target.value }); }}
                                className={`border ${(seaServiceRequiredErrors[service.id]?.to || seaServiceDateErrors[service.id || (service as any).seaUuid]) ? 'border-red-500' : 'border-[#EAEBEF]'} bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6`}
                                data-testid={`input-date-to-${service.id}`}
                              />
                            );
                          }
                        })()}
                        {seaServiceRequiredErrors[service.id]?.to && <p className="text-xs text-red-500 mt-1">{seaServiceRequiredErrors[service.id].to}</p>}
                        {!seaServiceRequiredErrors[service.id]?.to && seaServiceDateErrors[service.id || (service as any).seaUuid] && <p className="text-xs text-red-500 mt-1" data-testid={`text-e1-to-error-${service.id}`}>{seaServiceDateErrors[service.id || (service as any).seaUuid]}</p>}
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        {(() => {
                          const isManualRow2 = !(service as any).seaUuid;
                          const isActiveContract = !isManualRow2 && isVesselSynced && (!service.to || service.to === '' || (service as any).isActive === true);
                          
                          let displayPeriod = service.periodMonths;
                          
                          if (isActiveContract && service.from) {
                            // Calculate dynamic period for active contracts using shared date utility
                            const from = new Date(service.from);
                            const to = getReportingDate();
                            if (!isNaN(from.getTime()) && to >= from) {
                              const timeDiff = to.getTime() - from.getTime();
                              const totalDays = timeDiff / (1000 * 60 * 60 * 24);
                              const months = Math.max(0, totalDays / 30.44);
                              displayPeriod = months.toFixed(1);
                            }
                          }
                          
                          return (
                            <Input
                              value={displayPeriod}
                              readOnly
                              className={`border-0 bg-gray-50 p-0 focus-visible:ring-0 text-[13px] font-normal h-6 cursor-not-allowed ${isActiveContract ? 'text-blue-600' : 'text-[#4f5863]'}`}
                              title={isActiveContract ? "Auto-calculated based on sign-on date to today" : "Auto-calculated based on From & To dates"}
                              data-testid={`input-period-months-${service.id}`}
                            />
                          );
                        })()}
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        {service.vesselType === 'Oil Chemical Tanker' ? (
                          <div className="flex flex-col gap-1">
                            <label className="flex items-center gap-1 text-[11px]">
                              <Checkbox
                                checked={(service.experienceCategories || ['oil', 'chemical']).includes('oil')}
                                onCheckedChange={(checked) => {
                                  const current = service.experienceCategories || ['oil', 'chemical'];
                                  let newCategories: string[];
                                  if (checked) {
                                    newCategories = [...current, 'oil'].filter((v, i, a) => a.indexOf(v) === i);
                                  } else {
                                    if (current.filter(c => c !== 'oil').length === 0) return;
                                    newCategories = current.filter(c => c !== 'oil');
                                  }
                                  setFormData(prev => ({
                                    ...prev,
                                    currentCompanySeaService: prev.currentCompanySeaService.map(s =>
                                      s.id === service.id ? { ...s, experienceCategories: newCategories } : s
                                    )
                                  }));
                                }}
                                className="h-3 w-3"
                              />
                              <span>Oil</span>
                            </label>
                            <label className="flex items-center gap-1 text-[11px]">
                              <Checkbox
                                checked={(service.experienceCategories || ['oil', 'chemical']).includes('chemical')}
                                onCheckedChange={(checked) => {
                                  const current = service.experienceCategories || ['oil', 'chemical'];
                                  let newCategories: string[];
                                  if (checked) {
                                    newCategories = [...current, 'chemical'].filter((v, i, a) => a.indexOf(v) === i);
                                  } else {
                                    if (current.filter(c => c !== 'chemical').length === 0) return;
                                    newCategories = current.filter(c => c !== 'chemical');
                                  }
                                  setFormData(prev => ({
                                    ...prev,
                                    currentCompanySeaService: prev.currentCompanySeaService.map(s =>
                                      s.id === service.id ? { ...s, experienceCategories: newCategories } : s
                                    )
                                  }));
                                }}
                                className="h-3 w-3"
                              />
                              <span>Chemical</span>
                            </label>
                          </div>
                        ) : (
                          <span className="text-gray-400 text-[11px]">—</span>
                        )}
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4" data-testid={`text-sign-off-reason-${service.id}`}>
                        {(service as any).signOffReason || <span className="text-gray-400">—</span>}
                      </td>
                      {canManageSection('E') && (
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <div className="flex gap-1">
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-6 w-6 text-gray-400 hover:text-blue-600 relative"
                            onClick={() => handleAttachmentClick('currentSeaService', service.id, service.vesselName || 'Sea Service')}
                            data-testid={`button-attach-current-service-${service.id}`}
                          >
                            <Paperclip className="h-3 w-3" />
                            {(service.attachments?.length || 0) > 0 && (
                              <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[9px] rounded-full h-3.5 w-3.5 flex items-center justify-center">
                                {service.attachments?.length}
                              </span>
                            )}
                          </Button>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className={`h-6 w-6 ${isVesselSynced ? 'text-gray-300 cursor-not-allowed' : 'text-gray-400 hover:text-red-600'}`}
                            onClick={() => removeCurrentCompanySeaService(service.id)}
                            disabled={isVesselSynced}
                            data-testid={`button-delete-current-service-${service.id}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </td>
                      )}
                    </tr>
                      );
                    })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  // E2: External Sea Service render function
  const renderE2ExternalSeaService = () => {
    return (
      <div className="mb-6">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>E2. Details of Sea Service (External)</h3>
          {canCreateSection('E') && (
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsVesselSearchDialogOpen(true)}
              className="text-[#16569e] border-[#16569e] hover:bg-blue-50"
              data-testid="button-add-external-service-from-database"
            >
              <Database className="h-4 w-4 mr-2" />
              ADD FROM DATABASE
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addExternalSeaService}
              className="flex items-center gap-2"
              data-testid="button-add-external-service"
            >
              <Plus className="h-4 w-4" />
              ADD
            </Button>
          </div>
          )}
        </div>
        
        <div className="border rounded-lg overflow-hidden">
          <div className="w-full min-w-0 overflow-hidden [&_th]:px-1 [&_th]:text-[10px] [&_th]:leading-tight [&_td]:px-1 [&_td]:text-[11px] [&_input]:text-[11px]">
            <table className="w-full table-fixed">
              <colgroup>
                <col className="w-[9%]" />
                <col className="w-[7%]" />
                <col className="w-[8%]" />
                <col className="w-[5.5%]" />
                <col className="w-[7%]" />
                <col className="w-[8%]" />
                <col className="w-[8%]" />
                <col className="w-[6%]" />
                <col className="w-[11.5%]" />
                <col className="w-[11.5%]" />
                <col className="w-[5%]" />
                <col className="w-[5%]" />
                {canEditSection('E') && <col className="w-[7.5%]" />}
              </colgroup>
              <thead className="bg-gray-100">
                <tr>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Vessel Name <span className="text-red-500">*</span></th>
                   <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">IMO Number</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Vessel Type <span className="text-red-500">*</span></th>
                   <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Year Built</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Deadweight</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Engine Type/ Power</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Owner / operator</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Rank <span className="text-red-500">*</span></th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">From <span className="text-red-500">*</span></th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">To <span className="text-red-500">*</span></th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Period(M)</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Experience</th>
                  {canManageSection('E') && <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left w-24">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {formData.externalSeaService.length === 0 ? (
                  <tr>
                    <td colSpan={canEditSection('E') ? 13 : 12} className="p-8 text-center text-gray-500">
                      No external sea service records added yet. Click "ADD" to get started.
                    </td>
                  </tr>
                ) : (
                  [...formData.externalSeaService]
                    .sort((a, b) => {
                      // Sort by latest dates first (To date, then From date)
                      const aDate = a.to || a.from || '';
                      const bDate = b.to || b.from || '';
                      return bDate.localeCompare(aDate);
                    })
                    .map((service) => (
                    <tr key={service.id} className="border-t">
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Input
                          value={service.vesselName}
                          onChange={(e) => { updateExternalSeaService(service.id, 'vesselName', e.target.value); if (seaServiceRequiredErrors[service.id]?.vesselName && e.target.value.trim()) setSeaServiceRequiredErrors(prev => { const n = { ...prev }; if (n[service.id]) { const { vesselName: _, ...rest } = n[service.id]; n[service.id] = rest; } return n; }); }}
                          onBlur={() => validateSeaServiceFieldOnBlur(service.id, service)}
                          className={`border ${seaServiceRequiredErrors[service.id]?.vesselName ? 'border-red-500' : 'border-[#EAEBEF]'} bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6`}
                          placeholder="Enter vessel name"
                        />
                        {seaServiceRequiredErrors[service.id]?.vesselName && <p className="text-xs text-red-500 mt-1">{seaServiceRequiredErrors[service.id].vesselName}</p>}
                      </td>
                       <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                         <Input
                           value={service.imoNumber || ''}
                           onChange={(e) => updateExternalSeaService(service.id, 'imoNumber', e.target.value)}
                           className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                           placeholder="Enter IMO number"
                           maxLength={10}
                         />
                       </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Select
                          value={service.vesselType}
                          onValueChange={(value) => { updateExternalSeaService(service.id, 'vesselType', value); if (seaServiceRequiredErrors[service.id]?.vesselType) setSeaServiceRequiredErrors(prev => { const n = { ...prev }; if (n[service.id]) { const { vesselType: _, ...rest } = n[service.id]; n[service.id] = rest; } return n; }); setTimeout(() => validateSeaServiceFieldOnBlur(service.id, { ...service, vesselType: value }), 0); }}
                        >
                          <SelectTrigger className={`border ${seaServiceRequiredErrors[service.id]?.vesselType ? 'border-red-500' : 'border-[#EAEBEF]'} bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6`}>
                            <SelectValue placeholder="Select vessel type" />
                          </SelectTrigger>
                          <SelectContent>
                            {vesselTypeMasterData.map((vesselType) => (
                              <SelectItem key={vesselType} value={vesselType}>
                                {vesselType}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {seaServiceRequiredErrors[service.id]?.vesselType && <p className="text-xs text-red-500 mt-1">{seaServiceRequiredErrors[service.id].vesselType}</p>}
                      </td>
                       <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                         <Input
                           value={service.yearBuilt || ''}
                           onChange={(e) => updateExternalSeaService(service.id, 'yearBuilt', e.target.value)}
                           className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                           placeholder="Enter year"
                           maxLength={4}
                         />
                       </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Input
                          value={service.deadweight}
                          onChange={(e) => updateExternalSeaService(service.id, 'deadweight', e.target.value)}
                          className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                          placeholder="Enter deadweight"
                        />
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Input
                          value={service.engineTypePower}
                          onChange={(e) => updateExternalSeaService(service.id, 'engineTypePower', e.target.value)}
                          className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                          placeholder="Enter engine type/power"
                        />
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Input
                          value={service.ownerOperator}
                          onChange={(e) => updateExternalSeaService(service.id, 'ownerOperator', e.target.value)}
                          className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                          placeholder="Enter owner/operator"
                        />
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Select
                          value={normalizeRank(service.rank || '') || service.rank}
                          onValueChange={(value) => { updateExternalSeaService(service.id, 'rank', value); if (seaServiceRequiredErrors[service.id]?.rank) setSeaServiceRequiredErrors(prev => { const n = { ...prev }; if (n[service.id]) { const { rank: _, ...rest } = n[service.id]; n[service.id] = rest; } return n; }); setTimeout(() => validateSeaServiceFieldOnBlur(service.id, { ...service, rank: value }), 0); }}
                        >
                          <SelectTrigger className={`border ${seaServiceRequiredErrors[service.id]?.rank ? 'border-red-500' : 'border-[#EAEBEF]'} bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6`}>
                            <SelectValue placeholder="Select rank" />
                          </SelectTrigger>
                          <SelectContent>
                            {ranksLoading ? (
                              <SelectItem value="loading" disabled>Loading ranks...</SelectItem>
                            ) : ranksError ? (
                              <SelectItem value="error" disabled>Failed to load ranks</SelectItem>
                            ) : rankOptions.length === 0 ? (
                              <SelectItem value="empty" disabled>No ranks available</SelectItem>
                            ) : (
                              rankOptions.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                  {option.label}
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                        {seaServiceRequiredErrors[service.id]?.rank && <p className="text-xs text-red-500 mt-1">{seaServiceRequiredErrors[service.id].rank}</p>}
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <FormattedDateInput
                          value={service.from}
                          onChange={(e) => { updateExternalSeaService(service.id, 'from', e.target.value); if (seaServiceRequiredErrors[service.id]?.from && e.target.value) setSeaServiceRequiredErrors(prev => { const n = { ...prev }; if (n[service.id]) { const { from: _, ...rest } = n[service.id]; n[service.id] = rest; } return n; }); }}
                          onBlur={(e) => { runSeaServiceOverlapCheck(); validateSeaServiceFieldOnBlur(service.id, { ...service, from: e.target.value }); }}
                          className={`border ${seaServiceRequiredErrors[service.id]?.from ? 'border-red-500' : 'border-[#EAEBEF]'} bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6`}
                        />
                        {seaServiceRequiredErrors[service.id]?.from && <p className="text-xs text-red-500 mt-1">{seaServiceRequiredErrors[service.id].from}</p>}
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <FormattedDateInput
                          value={service.to}
                          onChange={(e) => { updateExternalSeaService(service.id, 'to', e.target.value); if (seaServiceRequiredErrors[service.id]?.to && e.target.value) setSeaServiceRequiredErrors(prev => { const n = { ...prev }; if (n[service.id]) { const { to: _, ...rest } = n[service.id]; n[service.id] = rest; } return n; }); }}
                          onBlur={(e) => { runSeaServiceOverlapCheck(); validateSeaServiceFieldOnBlur(service.id, { ...service, to: e.target.value }); }}
                          className={`border ${(seaServiceRequiredErrors[service.id]?.to || seaServiceDateErrors[service.id]) ? 'border-red-500' : 'border-[#EAEBEF]'} bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6`}
                        />
                        {seaServiceRequiredErrors[service.id]?.to && <p className="text-xs text-red-500 mt-1">{seaServiceRequiredErrors[service.id].to}</p>}
                        {!seaServiceRequiredErrors[service.id]?.to && seaServiceDateErrors[service.id] && <p className="text-xs text-red-500 mt-1" data-testid={`text-e2-to-error-${service.id}`}>{seaServiceDateErrors[service.id]}</p>}
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Input
                          value={service.periodMonths}
                          readOnly
                          className="border-0 bg-gray-50 p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6 cursor-not-allowed"
                          title="Auto-calculated based on From & To dates"
                        />
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        {service.vesselType === 'Oil Chemical Tanker' ? (
                          <div className="flex flex-col gap-1">
                            <label className="flex items-center gap-1 text-[11px]">
                              <Checkbox
                                checked={(service.experienceCategories || ['oil', 'chemical']).includes('oil')}
                                onCheckedChange={(checked) => {
                                  const current = service.experienceCategories || ['oil', 'chemical'];
                                  let newCategories: string[];
                                  if (checked) {
                                    newCategories = [...current, 'oil'].filter((v, i, a) => a.indexOf(v) === i);
                                  } else {
                                    if (current.filter(c => c !== 'oil').length === 0) return;
                                    newCategories = current.filter(c => c !== 'oil');
                                  }
                                  setFormData(prev => ({
                                    ...prev,
                                    externalSeaService: prev.externalSeaService.map(s =>
                                      s.id === service.id ? { ...s, experienceCategories: newCategories } : s
                                    )
                                  }));
                                }}
                                className="h-3 w-3"
                              />
                              <span>Oil</span>
                            </label>
                            <label className="flex items-center gap-1 text-[11px]">
                              <Checkbox
                                checked={(service.experienceCategories || ['oil', 'chemical']).includes('chemical')}
                                onCheckedChange={(checked) => {
                                  const current = service.experienceCategories || ['oil', 'chemical'];
                                  let newCategories: string[];
                                  if (checked) {
                                    newCategories = [...current, 'chemical'].filter((v, i, a) => a.indexOf(v) === i);
                                  } else {
                                    if (current.filter(c => c !== 'chemical').length === 0) return;
                                    newCategories = current.filter(c => c !== 'chemical');
                                  }
                                  setFormData(prev => ({
                                    ...prev,
                                    externalSeaService: prev.externalSeaService.map(s =>
                                      s.id === service.id ? { ...s, experienceCategories: newCategories } : s
                                    )
                                  }));
                                }}
                                className="h-3 w-3"
                              />
                              <span>Chemical</span>
                            </label>
                          </div>
                        ) : (
                          <span className="text-gray-400 text-[11px]">—</span>
                        )}
                      </td>
                      {canManageSection('E') && (
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <div className="flex gap-1">
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-6 w-6 text-gray-400 hover:text-blue-600 relative"
                            onClick={() => handleAttachmentClick('externalSeaService', service.id, service.vesselName || 'Sea Service')}
                            data-testid={`button-attach-external-service-${service.id}`}
                          >
                            <Paperclip className="h-3 w-3" />
                            {(service.attachments?.length || 0) > 0 && (
                              <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[9px] rounded-full h-3.5 w-3.5 flex items-center justify-center">
                                {service.attachments?.length}
                              </span>
                            )}
                          </Button>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-6 w-6 text-gray-400 hover:text-red-600"
                            onClick={() => removeExternalSeaService(service.id)}
                            data-testid={`button-delete-external-service-${service.id}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  // F1: Pre Joining Medicals render function
  const renderF1PreJoiningMedicals = () => {
    const fitnessCreate = canMedicalAction('fitness', 'create') && !isBatchSaving;
    const clinicalCreate = canMedicalAction('clinical', 'create') && !isBatchSaving;
    const fitnessEdit = canMedicalAction('fitness', 'edit') && !isBatchSaving;
    const clinicalEdit = canMedicalAction('clinical', 'edit') && !isBatchSaving;
    const canDeleteF1 = canMedicalAction('fitness', 'delete') && canMedicalAction('clinical', 'delete') && !isBatchSaving;
    const hasFitnessColumns = medicalFitnessView || fitnessCreate;
    const hasClinicalColumns = medicalClinicalView || clinicalCreate;
    const visibleRows = formData.preJoiningMedicals.filter(medical => {
      const isLocalDraft = medical.isServerRecord !== true && !medical.medUuid && !medical.clinicalRef;
      return (medicalFitnessView || (fitnessCreate && isLocalDraft)) ||
        (medicalClinicalView || (clinicalCreate && isLocalDraft));
    });
    const hasAnyMedicalView = medicalFitnessView || medicalClinicalView;
    const showMedicalTable = hasAnyMedicalView || visibleRows.length > 0;
    const colspan = (hasFitnessColumns ? 4 : 0) + (hasClinicalColumns ? 5 : 0) + 1;
    return (
      <div className="mb-6">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>F1. Pre Joining Medicals</h3>
          {(fitnessCreate || clinicalCreate) && (
            <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addPreJoiningMedical}
            className="flex items-center gap-2"
            data-testid="button-add-medical"
            >
              <Plus className="h-4 w-4" />
              ADD
            </Button>
          )}
        </div>
        {myMedicalPermissionsQuery.isError || medicalProfileProjectionQuery.isError ? (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert">
            Medical access could not be verified. Medical values are hidden; retry by reopening the profile.
          </p>
        ) : !medicalDataReady ? (
          <div className="space-y-2" role="status" aria-label="Verifying Medical access">
            <div className="h-4 w-36 animate-pulse rounded bg-gray-100" />
            <div className="h-10 animate-pulse rounded bg-gray-100" />
          </div>
        ) : (
        <>
        {!medicalFitnessView && <p className="mb-2 rounded bg-gray-50 px-3 py-2 text-sm text-gray-600" data-testid="fitness-restricted">Fitness &amp; expiry: Restricted</p>}
        {!medicalClinicalView && <p className="mb-2 rounded bg-gray-50 px-3 py-2 text-sm text-gray-600" data-testid="clinical-restricted-f1">Clinical details: Restricted</p>}
        {showMedicalTable && (
        <div className="border rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead className="bg-gray-100">
                <tr>
                  {hasFitnessColumns && <th colSpan={4} className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Fitness &amp; expiry</th>}
                  {hasClinicalColumns && <th colSpan={5} className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Clinical details</th>}
                  <th className="w-24 px-2 py-2 text-left text-xs font-normal text-gray-600">Actions</th>
                </tr>
                <tr>
                  {hasFitnessColumns && <>
                    <th className="px-2 py-2 text-left text-xs font-normal text-gray-600 sm:px-4">Vessel</th>
                    <th className="px-2 py-2 text-left text-xs font-normal text-gray-600 sm:px-4">Date of Medical</th>
                    <th className="px-2 py-2 text-left text-xs font-normal text-gray-600 sm:px-4">Fitness for Sea Service</th>
                    <th className="px-2 py-2 text-left text-xs font-normal text-gray-600 sm:px-4">Expiry</th>
                  </>}
                  {hasClinicalColumns && <>
                    <th className="px-2 py-2 text-left text-xs font-normal text-gray-600 sm:px-4">BP (mmHG)</th>
                    <th className="px-2 py-2 text-left text-xs font-normal text-gray-600 sm:px-4">Weight (Kgs)</th>
                    <th className="px-2 py-2 text-left text-xs font-normal text-gray-600 sm:px-4">Medication prescribed</th>
                    <th className="px-2 py-2 text-left text-xs font-normal text-gray-600 sm:px-4">Clinic / hospital</th>
                    <th className="px-2 py-2 text-left text-xs font-normal text-gray-600 sm:px-4">Files</th>
                  </>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={colspan} className="p-8 text-center text-gray-500">
                      No medical records available.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map(medical => {
                    const persisted = !!(medical.medUuid || medical.clinicalRef);
                    const isLocalDraft = medical.isServerRecord !== true && !persisted;
                    const fitnessEditable = persisted ? fitnessEdit : (isLocalDraft && fitnessCreate);
                    const clinicalEditable = persisted ? clinicalEdit : (isLocalDraft && clinicalCreate);
                    const canRemoveRow = persisted ? canDeleteF1 : (isLocalDraft && (fitnessCreate || clinicalCreate));
                    const showFitness = hasFitnessColumns;
                    const showClinical = hasClinicalColumns;
                    const allowFitnessValues = medicalFitnessView || (fitnessCreate && isLocalDraft);
                    const allowClinicalValues = medicalClinicalView || (clinicalCreate && isLocalDraft);
                    return <tr key={medical.id} className="border-t">
                      {showFitness && <>
                        <td className="px-2 py-2 text-[#4f5863] sm:px-4">
                          {allowFitnessValues ? <Select
                            value={medical.vesselCode || ''}
                            disabled={!fitnessEditable}
                            onValueChange={value => {
                              if (activeVesselsLoading || activeVesselsError) return;
                              const vessel = activeVesselOptions.find(item => item.code === value);
                              if (!vessel) return;
                              updatePreJoiningMedical(medical.id, 'vesselCode', value);
                              updatePreJoiningMedical(medical.id, 'vessel', vessel.name);
                            }}
                          >
                            <SelectTrigger className="h-6 border border-[#EAEBEF] bg-transparent p-0 text-[13px] text-[#4f5863] focus-visible:ring-0">
                              <SelectValue placeholder="Select vessel">{medical.vessel || "Select vessel"}</SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {activeVesselsLoading ? <SelectItem value="loading" disabled>Loading vessels...</SelectItem> :
                                activeVesselsError ? <SelectItem value="error" disabled>Unable to load vessels</SelectItem> :
                                  activeVesselOptions.length === 0 ? <SelectItem value="empty" disabled>No vessels available</SelectItem> :
                                    activeVesselOptions.map(vessel => <SelectItem key={vessel.code} value={vessel.code}>{vessel.name}</SelectItem>)}
                            </SelectContent>
                          </Select> : <span className="sr-only">Restricted</span>}
                        </td>
                        <td className="px-2 py-2 sm:px-4">{!allowFitnessValues ? <span className="sr-only">Restricted</span> : medicalFitnessView
                          ? <FormattedDateInput disabled={!fitnessEditable} value={medical.dateOfMedical} onChange={event => updatePreJoiningMedical(medical.id, 'dateOfMedical', event.target.value)} className="h-6 border border-[#EAEBEF] bg-transparent p-0 text-[13px] text-[#4f5863] focus-visible:ring-0" />
                          : <FormattedDateInput disabled={!fitnessEditable} value={medical.dateOfMedical} onChange={event => updatePreJoiningMedical(medical.id, 'dateOfMedical', event.target.value)} />}</td>
                        <td className="px-2 py-2 sm:px-4">
                          {!allowFitnessValues ? <span className="sr-only">Restricted</span> : medicalFitnessView ? <Select value={medical.fitnessForDuty || ''} disabled={!fitnessEditable} onValueChange={value => updatePreJoiningMedical(medical.id, 'fitnessForDuty', value)}>
                            <SelectTrigger className="h-6 border border-[#EAEBEF] bg-transparent p-0 text-[13px] text-[#4f5863] focus-visible:ring-0"><SelectValue placeholder="Select" /></SelectTrigger>
                            <SelectContent><SelectItem value="Fit">Fit</SelectItem><SelectItem value="Unfit">Unfit</SelectItem></SelectContent>
                          </Select> : <Input disabled={!fitnessEditable} value={medical.fitnessForDuty} onChange={event => updatePreJoiningMedical(medical.id, 'fitnessForDuty', event.target.value)} /> }
                        </td>
                        <td className="px-2 py-2 sm:px-4">{!allowFitnessValues ? <span className="sr-only">Restricted</span> : medicalFitnessView
                          ? <FormattedDateInput disabled={!fitnessEditable} value={medical.expiry} onChange={event => updatePreJoiningMedical(medical.id, 'expiry', event.target.value)} className={`h-6 border border-[#EAEBEF] bg-transparent p-0 text-[13px] focus-visible:ring-0 ${getExpiryColorClass(medical.expiry)}`} />
                          : <FormattedDateInput disabled={!fitnessEditable} value={medical.expiry} onChange={event => updatePreJoiningMedical(medical.id, 'expiry', event.target.value)} />}</td>
                      </>}
                      {showClinical && <>
                        <td className="px-2 py-2 sm:px-4">{allowClinicalValues && <Input disabled={!clinicalEditable} value={medical.bp} onChange={event => updatePreJoiningMedical(medical.id, 'bp', event.target.value)} />}</td>
                        <td className="px-2 py-2 sm:px-4">{allowClinicalValues && <Input disabled={!clinicalEditable} value={medical.weight} onChange={event => updatePreJoiningMedical(medical.id, 'weight', event.target.value)} />}</td>
                        <td className="px-2 py-2 sm:px-4">{allowClinicalValues && <Input disabled={!clinicalEditable} value={medical.anyMedicationPrescribed} placeholder="Enter medication" onChange={event => updatePreJoiningMedical(medical.id, 'anyMedicationPrescribed', event.target.value)} />}</td>
                        <td className="px-2 py-2 sm:px-4">{allowClinicalValues && <Input disabled={!clinicalEditable} value={medical.clinicHospital || ''} onChange={event => updatePreJoiningMedical(medical.id, 'clinicHospital', event.target.value)} />}</td>
                        <td className="px-2 py-2 sm:px-4">
                          {medicalClinicalView && <Button type="button" variant="ghost" size="icon" disabled={isBatchSaving}
                            className="relative h-6 w-6 text-gray-500" onClick={() => handleAttachmentClick('preJoiningMedical', medical.id, medical.vessel || 'Medical')}
                            aria-label={`Clinical attachments for medical ${medical.id}`} data-testid={`button-attach-medical-${medical.id}`}>
                            <Paperclip className="h-3 w-3" />
                            {(medical.attachments?.length || 0) > 0 && <span className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-blue-500 text-[9px] text-white">{medical.attachments?.length}</span>}
                          </Button>}
                        </td>
                      </>}
                      <td className="px-2 py-2 sm:px-4">
                        {canRemoveRow && <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-gray-500 hover:text-red-600"
                          onClick={() => removePreJoiningMedical(medical.id)} aria-label={`Delete medical record`} data-testid={`button-delete-medical-${medical.id}`}><Trash2 className="h-3 w-3" /></Button>}
                      </td>
                    </tr>;
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
        )}
        </>
        )}
      </div>
    );
  };

  // F2: Doctor Visits render function
  const formatDoctorVisitTime = (value?: string | null) => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    const parts = new Intl.DateTimeFormat("en-GB", {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
      hourCycle: "h23", timeZoneName: "short",
    }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value || "";
    return `${get("day")}-${get("month")}-${get("year")} ${get("hour")}:${get("minute")} ${get("timeZoneName")}`;
  };
  const renderF2DoctorVisits = () => {
    const clinicalCreate = canMedicalAction('doctorVisits', 'create') && !isBatchSaving;
    const visibleVisits = medicalDoctorVisitsView ? formData.doctorVisits : [];
    return (
      <div className="mb-6">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>F2. Doctor Visits</h3>
          {clinicalCreate && medicalDoctorVisitsView && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addDoctorVisit}
            className="flex items-center gap-2"
            data-testid="button-add-visit"
          >
            <Plus className="h-4 w-4" />
            ADD
          </Button>
          )}
        </div>
        {myMedicalPermissionsQuery.isError || medicalProfileProjectionQuery.isError ? (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert">
            Medical access could not be verified. Doctor visit details are hidden.
          </p>
        ) : !medicalDataReady ? (
          <div className="space-y-2" role="status" aria-label="Verifying Doctor Visit access">
            <div className="h-4 w-36 animate-pulse rounded bg-gray-100" />
            <div className="h-10 animate-pulse rounded bg-gray-100" />
          </div>
        ) : !medicalDoctorVisitsView ? (
          <p className="mb-2 rounded bg-gray-50 px-3 py-2 text-sm text-gray-600" data-testid="doctor-visits-restricted">Doctor visits: Restricted</p>
        ) : (
        <>
        <div className="border border-gray-200 rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left">
              <thead className="bg-gray-100 text-[10px] font-semibold uppercase tracking-[0.1em]">
                <tr>
                  <th className="px-2 py-2 text-left text-gray-600 sm:px-3">Vessel</th>
                  <th className="px-2 py-2 text-left text-gray-600 sm:px-3">Port</th>
                  <th className="px-2 py-2 text-left text-gray-600 sm:px-3">Date</th>
                  <th className="px-2 py-2 text-left text-gray-600 sm:px-3">Complaint / Illness / Injury</th>
                  <th className="px-2 py-2 text-left text-gray-600 sm:px-3">Doctor comments</th>
                  <th className="px-2 py-2 text-left text-gray-600 sm:px-3">Recorded by</th>
                  <th className="w-[92px] px-2 py-2 text-left text-gray-600 sm:px-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleVisits.length === 0 && medicalDoctorVisitsView ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-sm text-gray-500">
                      No doctor visits recorded.
                    </td>
                  </tr>
                ) : (
                  visibleVisits.map((visit) => {
                    const expanded = expandedDoctorVisits.has(visit.id);
                    const visitEditable = visit.visitUuid
                      ? canMedicalAction('doctorVisits', 'edit') && !isBatchSaving
                      : clinicalCreate;
                    return <React.Fragment key={visit.id}>
                      <tr className="border-t border-gray-200 align-middle">
                        <td className="px-2 py-1.5 sm:px-3">
                          <div className="flex items-center gap-1.5">
                            <button type="button" className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-[#16569e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#52baf3]" aria-label={`${expanded ? 'Hide' : 'Show'} clinical details for ${visit.vessel || 'visit'}`} aria-expanded={expanded} aria-controls={`doctor-visit-details-${visit.id}`} data-testid={`button-doctor-visit-details-${visit.id}`} onClick={() => setExpandedDoctorVisits(current => { const next = new Set(current); expanded ? next.delete(visit.id) : next.add(visit.id); return next; })}>
                              {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                            </button>
                             <Input disabled={!visitEditable} value={visit.vessel} onChange={(e) => updateDoctorVisit(visit.id, 'vessel', e.target.value)} className="h-6 border border-[#EAEBEF] bg-transparent p-0 text-[13px] font-normal text-[#4f5863] focus-visible:ring-0" placeholder="Enter vessel" />
                          </div>
                        </td>
                        <td className="px-2 py-1.5 sm:px-3"><Input disabled={!visitEditable} value={visit.port} onChange={(e) => updateDoctorVisit(visit.id, 'port', e.target.value)} className="h-6 border border-[#EAEBEF] bg-transparent p-0 text-[13px] font-normal text-[#4f5863] focus-visible:ring-0" placeholder="Enter port" /></td>
                        <td className="px-2 py-1.5 sm:px-3"><FormattedDateInput disabled={!visitEditable} value={visit.date} onChange={(e) => updateDoctorVisit(visit.id, 'date', e.target.value)} className="h-6 border border-[#EAEBEF] bg-transparent p-0 text-[13px] font-normal text-[#4f5863] focus-visible:ring-0" /></td>
                        <td className="px-2 py-1.5 sm:px-3"><Input disabled={!visitEditable} value={visit.complaint} onChange={(e) => updateDoctorVisit(visit.id, 'complaint', e.target.value)} className="h-6 border border-[#EAEBEF] bg-transparent p-0 text-[13px] font-normal text-[#4f5863] focus-visible:ring-0" placeholder="Enter complaint/illness/injury" /></td>
                        <td className="px-2 py-1.5 sm:px-3"><Input disabled={!visitEditable} value={visit.doctorComments} onChange={(e) => updateDoctorVisit(visit.id, 'doctorComments', e.target.value)} className="h-6 border border-[#EAEBEF] bg-transparent p-0 text-[13px] font-normal text-[#4f5863] focus-visible:ring-0" placeholder="Enter doctor comments" /></td>
                        <td className="px-2 py-1.5 text-[11px] text-[#4f5863] sm:px-3">
                          <span data-testid={`doctor-visit-origin-${visit.id}`}>
                            {visit.recordingOrigin?.trim().toLowerCase() === 'onboard' && visit.recordedByName
                              ? `Recorded on board by ${visit.recordedByName}${visit.recordedByDesignation ? `, ${visit.recordedByDesignation}` : ''}`
                              : visit.recordingOrigin?.trim().toLowerCase() === 'office'
                                ? `Recorded in office${visit.recordedByName ? ` by ${visit.recordedByName}${visit.recordedByDesignation ? `, ${visit.recordedByDesignation}` : ''}` : ' · recorder unverified'}`
                                : visit.visitUuid ? 'Legacy record · origin unverified' : 'Not yet recorded'}
                          </span>
                          {visit.recordedAt && <span className="mt-1 block text-[10px] text-gray-500">{formatDoctorVisitTime(visit.recordedAt)}</span>}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 sm:px-3">
                          <div className="flex items-center gap-0.5">
                            {visitEditable && <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-gray-500 hover:text-[#16569e]" aria-label={`Edit visit for ${visit.vessel || 'crew member'}`} title="Edit visit — focus first field" data-testid={`button-edit-visit-${visit.id}`} onClick={(event) => { const firstInput = event.currentTarget.closest('tr')?.querySelector<HTMLInputElement>('input'); firstInput?.focus(); firstInput?.select(); }}><Edit className="h-3.5 w-3.5" /></Button>}
                            {medicalDoctorVisitsView && <Button type="button" variant="ghost" size="icon" disabled={isBatchSaving} className="relative h-7 w-7 text-gray-500 hover:text-[#16569e]" aria-label={`Clinical attachments for doctor visit`} title="Clinical attachments" data-testid={`button-attach-visit-${visit.id}`} onClick={() => handleAttachmentClick('doctorVisit', visit.id, visit.vessel || 'Doctor Visit')}>
                              <Paperclip className="h-3.5 w-3.5" />
                              <span className="absolute -right-0.5 -top-0.5 min-w-[14px] rounded-full bg-[#e9f1f8] px-0.5 text-center text-[9px] leading-[14px] text-[#16569e]">{visit.attachments?.length || 0}</span>
                            </Button>}
                            {canMedicalAction('doctorVisits', 'delete') && !isBatchSaving && <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-[#9c5149] hover:text-[#813f38]" aria-label={`Delete visit for ${visit.vessel || 'crew member'}`} title="Delete visit" data-testid={`button-delete-visit-${visit.id}`} onClick={() => removeDoctorVisit(visit.id)}><Trash2 className="h-3.5 w-3.5" /></Button>}
                          </div>
                        </td>
                      </tr>
                      {expanded && <tr className="border-t border-gray-100 bg-[#f8fafb]" data-testid={`row-doctor-visit-details-${visit.id}`}>
                        <td id={`doctor-visit-details-${visit.id}`} colSpan={7} className="px-4 py-2.5">
                          <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                            <label className="text-[9px] font-semibold uppercase tracking-[0.1em] text-gray-600">Doctor name<Input disabled={!visitEditable} value={visit.doctorName || ''} onChange={(e) => updateDoctorVisit(visit.id, 'doctorName', e.target.value)} className="mt-1 h-7 text-xs font-normal normal-case tracking-normal" /></label>
                            <label className="text-[9px] font-semibold uppercase tracking-[0.1em] text-gray-600">Clinic / hospital<Input disabled={!visitEditable} value={visit.clinicHospital || ''} onChange={(e) => updateDoctorVisit(visit.id, 'clinicHospital', e.target.value)} className="mt-1 h-7 text-xs font-normal normal-case tracking-normal" /></label>
                            <label className="text-[9px] font-semibold uppercase tracking-[0.1em] text-gray-600">Diagnosis<Input disabled={!visitEditable} value={visit.diagnosis || ''} onChange={(e) => updateDoctorVisit(visit.id, 'diagnosis', e.target.value)} className="mt-1 h-7 text-xs font-normal normal-case tracking-normal" /></label>
                            <label className="text-[9px] font-semibold uppercase tracking-[0.1em] text-gray-600">Treatment<Input disabled={!visitEditable} value={visit.treatment || ''} onChange={(e) => updateDoctorVisit(visit.id, 'treatment', e.target.value)} className="mt-1 h-7 text-xs font-normal normal-case tracking-normal" /></label>
                            <label className="text-[9px] font-semibold uppercase tracking-[0.1em] text-gray-600">Follow-up date<FormattedDateInput disabled={!visitEditable} value={visit.followUpDate || ''} onChange={(e) => updateDoctorVisit(visit.id, 'followUpDate', e.target.value)} className="mt-1 h-7 text-xs font-normal normal-case tracking-normal" /></label>
                          </div>
                        </td>
                      </tr>}
                    </React.Fragment>;
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
        </>
        )}
      </div>
    );
  };

  // Part G — Briefing & De briefing
  const renderG1Briefing = () => {
    return (
      <div className="mb-6">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>G1. Briefing</h3>
          {canCreateSection('G') && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addBriefing}
              className="flex items-center gap-2"
              data-testid="button-add-briefing"
            >
              <Plus className="h-4 w-4" />
              ADD
            </Button>
          )}
        </div>

        <div className="border rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px]">
              <thead className="bg-gray-100">
                <tr>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Vessel</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Joining Rank</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Date Sign on</th>
                  {canManageSection('G') && <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left w-24">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {formData.briefings.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-8 text-center text-gray-500">
                      No briefing records added yet. Click "ADD" to get started.
                    </td>
                  </tr>
                ) : (
                  formData.briefings.map((briefing) => (
                    <tr key={briefing.id} className="border-t">
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Select
                          value={briefing.vesselCode || ''}
                          onValueChange={(value) => {
                            if (activeVesselsLoading || activeVesselsError) return;
                            const selectedVessel =
                              activeVesselOptions.find(v => v.code === value);
                            if (!selectedVessel) return;
                            updateBriefing(briefing.id, 'vesselCode', value);
                            updateBriefing(
                              briefing.id,
                              'vessel',
                              selectedVessel.name
                            );
                          }}
                        >
                          <SelectTrigger className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6" data-testid={`select-briefing-vessel-${briefing.id}`}>
                            <SelectValue placeholder="Select vessel">
                              {briefing.vessel || "Select vessel"}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {activeVesselsLoading ? (
                              <SelectItem value="loading" disabled>
                                Loading vessels...
                              </SelectItem>
                            ) : activeVesselsError ? (
                              <SelectItem value="error" disabled>
                                Unable to load vessels
                              </SelectItem>
                            ) : activeVesselOptions.length === 0 ? (
                              <SelectItem value="empty" disabled>
                                No vessels available
                              </SelectItem>
                            ) : (
                              activeVesselOptions.map((vessel) => (
                                <SelectItem
                                  key={vessel.code}
                                  value={vessel.code}
                                >
                                  {vessel.name}
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Select
                          value={briefing.joiningRank || ''}
                          onValueChange={(value) => updateBriefing(briefing.id, 'joiningRank', value)}
                        >
                          <SelectTrigger className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6" data-testid={`select-briefing-rank-${briefing.id}`}>
                            <SelectValue placeholder="Select rank" />
                          </SelectTrigger>
                          <SelectContent>
                            {ranksLoading ? (
                              <SelectItem value="loading" disabled>Loading ranks...</SelectItem>
                            ) : rankOptions.length === 0 ? (
                              <SelectItem value="empty" disabled>No ranks available</SelectItem>
                            ) : (
                              rankOptions.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                  {option.label}
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <FormattedDateInput
                          value={briefing.dateSignOn}
                          onChange={(e) => updateBriefing(briefing.id, 'dateSignOn', e.target.value)}
                          className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                          data-testid={`input-briefing-date-${briefing.id}`}
                        />
                      </td>
                      {canManageSection('G') && (
                        <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                          <div className="flex gap-1">
                            <BriefingSubmissionAction crewUuid={crewMember?.crewUuid || crewMember?.id || ''} briefing={briefing} onOpen={setBriefingSubmissionUuid} />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-gray-400 hover:text-blue-600 relative"
                              onClick={() => handleAttachmentClick('briefing', briefing.id, briefing.vessel || 'Briefing')}
                              data-testid={`button-attach-briefing-${briefing.id}`}
                            >
                              <Paperclip className="h-3 w-3" />
                              {(briefing.attachments?.length || 0) > 0 && (
                                <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[9px] rounded-full h-3.5 w-3.5 flex items-center justify-center">
                                  {briefing.attachments?.length}
                                </span>
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-gray-400 hover:text-red-600"
                              onClick={() => removeBriefing(briefing.id)}
                              data-testid={`button-delete-briefing-${briefing.id}`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  const renderG2DeBriefing = () => {
    return (
      <div className="mb-6">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-medium" style={{ color: '#16569e' }}>G2. De briefing</h3>
          {canCreateSection('G') && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addDebriefing}
              className="flex items-center gap-2"
              data-testid="button-add-debriefing"
            >
              <Plus className="h-4 w-4" />
              ADD
            </Button>
          )}
        </div>

        <div className="border rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px]">
              <thead className="bg-gray-100">
                <tr>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Vessel</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Rank Served</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Date Sign on</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Date Signed off</th>
                  <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left">Reason for Sign off</th>
                  {canManageSection('G') && <th className="text-gray-600 text-xs font-normal py-2 px-2 sm:px-4 text-left w-24">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {formData.debriefings.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-gray-500">
                      No de briefing records added yet. Click "ADD" to get started.
                    </td>
                  </tr>
                ) : (
                  formData.debriefings.map((debriefing) => (
                    <tr key={debriefing.id} className="border-t">
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Select
                          value={debriefing.vesselCode || ''}
                          onValueChange={(value) => {
                            if (activeVesselsLoading || activeVesselsError) return;
                            const selectedVessel =
                              activeVesselOptions.find(v => v.code === value);
                            if (!selectedVessel) return;
                            updateDebriefing(debriefing.id, 'vesselCode', value);
                            updateDebriefing(
                              debriefing.id,
                              'vessel',
                              selectedVessel.name
                            );
                          }}
                        >
                          <SelectTrigger className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6" data-testid={`select-debriefing-vessel-${debriefing.id}`}>
                            <SelectValue placeholder="Select vessel">
                              {debriefing.vessel || "Select vessel"}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {activeVesselsLoading ? (
                              <SelectItem value="loading" disabled>
                                Loading vessels...
                              </SelectItem>
                            ) : activeVesselsError ? (
                              <SelectItem value="error" disabled>
                                Unable to load vessels
                              </SelectItem>
                            ) : activeVesselOptions.length === 0 ? (
                              <SelectItem value="empty" disabled>
                                No vessels available
                              </SelectItem>
                            ) : (
                              activeVesselOptions.map((vessel) => (
                                <SelectItem
                                  key={vessel.code}
                                  value={vessel.code}
                                >
                                  {vessel.name}
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Select
                          value={debriefing.rankServed || ''}
                          onValueChange={(value) => updateDebriefing(debriefing.id, 'rankServed', value)}
                        >
                          <SelectTrigger className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6" data-testid={`select-debriefing-rank-${debriefing.id}`}>
                            <SelectValue placeholder="Select rank" />
                          </SelectTrigger>
                          <SelectContent>
                            {ranksLoading ? (
                              <SelectItem value="loading" disabled>Loading ranks...</SelectItem>
                            ) : rankOptions.length === 0 ? (
                              <SelectItem value="empty" disabled>No ranks available</SelectItem>
                            ) : (
                              rankOptions.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                  {option.label}
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <FormattedDateInput
                          value={debriefing.dateSignOn}
                          onChange={(e) => updateDebriefing(debriefing.id, 'dateSignOn', e.target.value)}
                          className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                          data-testid={`input-debriefing-signon-${debriefing.id}`}
                        />
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <FormattedDateInput
                          value={debriefing.dateSignedOff}
                          onChange={(e) => updateDebriefing(debriefing.id, 'dateSignedOff', e.target.value)}
                          className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6"
                          data-testid={`input-debriefing-signedoff-${debriefing.id}`}
                        />
                      </td>
                      <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                        <Select
                          value={debriefing.reasonForSignOff || ''}
                          onValueChange={(value) => updateDebriefing(debriefing.id, 'reasonForSignOff', value)}
                        >
                          <SelectTrigger className="border border-[#EAEBEF] bg-transparent p-0 focus-visible:ring-0 text-[#4f5863] text-[13px] font-normal h-6" data-testid={`select-debriefing-reason-${debriefing.id}`}>
                            <SelectValue placeholder="Select reason" />
                          </SelectTrigger>
                          <SelectContent>
                            {SIGN_OFF_REASONS.map((reason) => (
                              <SelectItem key={reason} value={reason}>
                                {reason}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </td>
                      {canManageSection('G') && (
                        <td className="text-[#4f5863] text-[13px] font-normal py-2 px-2 sm:px-4">
                          <div className="flex gap-1">
                            <DebriefingSubmissionAction crewUuid={crewMember?.crewUuid || crewMember?.id || ''} debriefing={debriefing} onOpen={setDebriefingSubmissionUuid} />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-gray-400 hover:text-blue-600 relative"
                              onClick={() => handleAttachmentClick('debriefing', debriefing.id, debriefing.vessel || 'De briefing')}
                              data-testid={`button-attach-debriefing-${debriefing.id}`}
                            >
                              <Paperclip className="h-3 w-3" />
                              {(debriefing.attachments?.length || 0) > 0 && (
                                <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[9px] rounded-full h-3.5 w-3.5 flex items-center justify-center">
                                  {debriefing.attachments?.length}
                                </span>
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-gray-400 hover:text-red-600"
                              onClick={() => removeDebriefing(debriefing.id)}
                              data-testid={`button-delete-debriefing-${debriefing.id}`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  // Save Draft functionality
  const handleSaveDraft = () => {
    if (isCrewTerminated || isD3Blocked()) return;
    if (isBatchSavingRef.current) return;

    if (d3SessionRef.current?.pendingDeletes.size) {
      toast({
        title: 'Please wait',
        description: 'Finish deleting training courses before saving.',
      });
      return;
    }

    const defaultsPendingAtSave =
      canSaveD3Defaults &&
      Boolean(formData.presentRank.trim()) &&
      !d3DataReady;

    const saveTrainingCourses = d3RowsForSave(
      formData.trainingCourses,
      canSaveD3Defaults,
    );

    let hasErrors = false;

    // B1: First Name
    const trimmedFirstName = (formData.firstName || '').trim();
    if (!trimmedFirstName) {
      setFirstNameError('First name is required.');
      hasErrors = true;
    } else {
      setFirstNameError('');
    }

    // B header: Date of Recruitment (required, mirrors First Name)
    if (canEditSection('B') && !(formData.recruitmentDate || '').trim()) {
      setRecruitmentDateError('Date of Recruitment is required.');
      hasErrors = true;
    } else {
      setRecruitmentDateError('');
    }

    // B1: DOB
    if (formData.dateOfBirth) {
      const dErr = validateDob(formData.dateOfBirth);
      if (dErr) { setDobError(dErr); hasErrors = true; } else { setDobError(''); }
    } else { setDobError(''); }

    // B2: Mobile
    const trimmedMobile = (formData.mobile || '').trim();
    if (trimmedMobile && formData.countryOfResidence) {
      const mobileErr = validateMobileNumber(formData.countryOfResidence, trimmedMobile);
      if (mobileErr) { setMobileError(mobileErr); hasErrors = true; } else { setMobileError(''); }
    } else { setMobileError(''); }

    // B2: Email
    const trimmedEmail = (formData.email || '').trim();
    if (trimmedEmail) {
      const emailErr = validateEmail(trimmedEmail);
      if (emailErr) { setEmailError(emailErr); hasErrors = true; } else { setEmailError(''); }
    } else { setEmailError(''); }

    // B3: NOK Email
    const trimmedNokEmail = (formData.nokEmail || '').trim();
    if (trimmedNokEmail) {
      const nokErr = validateEmail(trimmedNokEmail);
      if (nokErr) { setNokEmailError(nokErr); hasErrors = true; } else { setNokEmailError(''); }
    } else { setNokEmailError(''); }

    // B3: Spouse validation
    if (formData.maritalStatus === 'Married') {
      if (!(formData.spouseFirstName || '').trim()) { setSpouseFirstNameError('Spouse first name is required.'); hasErrors = true; } else { setSpouseFirstNameError(''); }
      if (!(formData.spouseFamilyName || '').trim()) { setSpouseFamilyNameError('Spouse family name is required.'); hasErrors = true; } else { setSpouseFamilyNameError(''); }
      if (formData.spouseDateOfBirth && formData.spouseDateOfBirth > todayStr) { setSpouseDobError('Spouse date of birth cannot be a future date.'); hasErrors = true; }
      else { setSpouseDobError(''); }
    } else {
      setSpouseFirstNameError(''); setSpouseFamilyNameError(''); setSpouseDobError('');
    }
    setSpouseValidationError('');

    // Row blank detection helpers
    const hasAttachments = (atts: any) => Array.isArray(atts) && atts.filter((a: any) => !a.isDeleted).length > 0;
    const isDocBlank = (doc: typeof formData.documents[0]) => !(doc.document || '').trim() && !(doc.number || '').trim() && !(doc.issued || '').trim() && !(doc.expiry || '').trim() && !(doc.issuingAuthority || '').trim() && !hasAttachments(doc.attachments);
    const isVisaBlank = (visa: typeof formData.visas[0]) => !(visa.issuingCountry || '').trim() && !(visa.serialNo || '').trim() && !(visa.issued || '').trim() && !(visa.expiry || '').trim() && !(visa.visaType || '').trim() && !hasAttachments(visa.attachments);
    const isEduBlank = (edu: typeof formData.education[0]) => !(edu.qualifications || '').trim() && !(edu.subjectsField || '').trim() && !(edu.schoolCollegeUniversity || '').trim() && !(edu.dateOfCompletion || '').trim() && !hasAttachments(edu.attachments);
    const isLicBlank = (lic: typeof formData.licenses[0]) => !(lic.certificateDocument || '').trim() && !(lic.abbr || '').trim() && !(lic.requirement || '').trim() && !(lic.certificateNo || '').trim() && !(lic.issuingAuthority || '').trim() && !(lic.issued || '').trim() && !(lic.expiry || '').trim() && !hasAttachments(lic.attachments);
    const isTrainBlank = (t: typeof formData.trainingCourses[0]) => !(t.trainingCourse || '').trim() && !(t.abbr || '').trim() && !(t.requirement || '').trim() && !(t.certificateNo || '').trim() && !(t.issuingAuthority || '').trim() && !(t.issued || '').trim() && !(t.expiry || '').trim() && !hasAttachments(t.attachments);
    const isSeaServiceBlank = (sea: any) => !(sea.vesselName || '').trim() && !(sea.vesselType || '').trim() && !(sea.imoNumber || '').trim() && !(sea.yearBuilt || '').trim() && !(sea.rank || '').trim() && !(sea.from || sea.fromDate || '').trim() && !(sea.to || sea.toDate || '').trim() && !(sea.ownerOperator || '').trim() && !(sea.deadweight || '').trim() && !(sea.engineTypePower || '').trim();
    const isMedicalBlank = (med: any) => !(med.vessel || '').trim() && !(med.vesselCode || '').trim() && !(med.dateOfMedical || '').trim() && !(med.bp || '').trim() && !(med.weight || '').trim() && !(med.fitnessForDuty || '').trim() && !(med.expiry || '').trim() && !(med.anyMedicationPrescribed || '').trim() && !(med.clinicHospital || '').trim() && !hasAttachments(med.attachments);
    const isDoctorVisitBlank = (dv: any) => !(dv.vessel || '').trim() && !(dv.port || '').trim() && !(dv.date || '').trim() && !(dv.complaint || '').trim() && !(dv.doctorComments || '').trim() && !(dv.doctorName || '').trim() && !(dv.clinicHospital || '').trim() && !(dv.diagnosis || '').trim() && !(dv.treatment || '').trim() && !(dv.followUpDate || '').trim() && !hasAttachments(dv.attachments);

    // C1: Document required + date validation
    const newDocReqErrors: Record<string, string> = {};
    const newDocDateErrors: Record<string, { issued?: string; expiry?: string }> = {};
    formData.documents.forEach((doc) => {
      if (!isDocBlank(doc)) {
        if (!(doc.document || '').trim()) { newDocReqErrors[doc.id] = 'Document name is required.'; hasErrors = true; }
        const ie = validateIssuedDate(doc.issued); if (ie) { newDocDateErrors[doc.id] = {...(newDocDateErrors[doc.id] || {}), issued: ie}; hasErrors = true; }
        const ee = validateExpiryDate(doc.expiry, doc.issued); if (ee) { newDocDateErrors[doc.id] = {...(newDocDateErrors[doc.id] || {}), expiry: ee}; hasErrors = true; }
      }
    });
    setDocRequiredErrors(newDocReqErrors);
    setDocDateErrors(newDocDateErrors);

    // C2: Visa required + date validation
    const newVisaReqErrors: Record<string, { issuingCountry?: string; visaType?: string }> = {};
    const newVisaDateErrors: Record<string, { issued?: string; expiry?: string }> = {};
    formData.visas.forEach((visa) => {
      if (!isVisaBlank(visa)) {
        const vReq: { issuingCountry?: string; visaType?: string } = {};
        if (!(visa.issuingCountry || '').trim()) { vReq.issuingCountry = 'Issuing country is required.'; hasErrors = true; }
        if (!(visa.visaType || '').trim()) { vReq.visaType = 'Visa type is required.'; hasErrors = true; }
        if (vReq.issuingCountry || vReq.visaType) newVisaReqErrors[visa.id] = vReq;
        const ie = validateIssuedDate(visa.issued); if (ie) { newVisaDateErrors[visa.id] = {...(newVisaDateErrors[visa.id] || {}), issued: ie}; hasErrors = true; }
        const ee = validateExpiryDate(visa.expiry, visa.issued); if (ee) { newVisaDateErrors[visa.id] = {...(newVisaDateErrors[visa.id] || {}), expiry: ee}; hasErrors = true; }
      }
    });
    setVisaRequiredErrors(newVisaReqErrors);
    setVisaDateErrors(newVisaDateErrors);

    // D1: Education required
    const newEduReqErrors: Record<string, string> = {};
    formData.education.forEach((edu) => {
      if (!isEduBlank(edu) && !(edu.qualifications || '').trim()) { newEduReqErrors[edu.id] = 'Qualifications is required.'; hasErrors = true; }
    });
    setEduRequiredErrors(newEduReqErrors);

    // D2: License required + date validation
    const newLicReqErrors: Record<string, string> = {};
    const newLicDateErrors: Record<string, { issued?: string; expiry?: string }> = {};
    formData.licenses.forEach((lic) => {
      if (!isLicBlank(lic)) {
        if (!(lic.certificateDocument || '').trim()) { newLicReqErrors[lic.id] = 'Certificate/Document is required.'; hasErrors = true; }
        const ie = validateIssuedDate(lic.issued); if (ie) { newLicDateErrors[lic.id] = {...(newLicDateErrors[lic.id] || {}), issued: ie}; hasErrors = true; }
        const ee = validateExpiryDate(lic.expiry, lic.issued); if (ee) { newLicDateErrors[lic.id] = {...(newLicDateErrors[lic.id] || {}), expiry: ee}; hasErrors = true; }
      }
    });
    setLicRequiredErrors(newLicReqErrors);
    setLicDateErrors(newLicDateErrors);

    // D3: Training required + date validation
    const newTrainReqErrors: Record<string, string> = {};
    const newTrainDateErrors: Record<string, { issued?: string; expiry?: string }> = {};
    saveTrainingCourses.forEach((t) => {
      if (!isTrainBlank(t)) {
        if (!(t.trainingCourse || '').trim()) { newTrainReqErrors[t.id] = 'Training course is required.'; hasErrors = true; }
        const ie = validateIssuedDate(t.issued); if (ie) { newTrainDateErrors[t.id] = {...(newTrainDateErrors[t.id] || {}), issued: ie}; hasErrors = true; }
        const ee = validateExpiryDate(t.expiry, t.issued); if (ee) { newTrainDateErrors[t.id] = {...(newTrainDateErrors[t.id] || {}), expiry: ee}; hasErrors = true; }
      }
    });
    setTrainRequiredErrors(newTrainReqErrors);
    setTrainDateErrors(newTrainDateErrors);

    // E1/E2: Sea service date + mandatory field validation (all non-synced rows)
    const newSeaErrors: Record<string, string> = {};
    const newSeaReqErrors: Record<string, Record<string, string>> = {};
    (formData.currentCompanySeaService || []).forEach((sea: any, i: number) => {
      const isVesselSynced = !!sea.isVesselSynced;
      if (!isVesselSynced) {
        const from = sea.from || sea.fromDate || '';
        const to = sea.to || sea.toDate || '';
        if (from && to && to < from) {
          newSeaErrors[sea.id || sea.seaUuid || `e1-${from}`] = '"To" date cannot be earlier than "From" date.';
          hasErrors = true;
        }
        const fieldErrors: Record<string, string> = {};
        if (!(sea.vesselName || '').trim()) fieldErrors.vesselName = 'Vessel name is required.';
        if (!(sea.vesselType || '').trim()) fieldErrors.vesselType = getVesselTypeRequiredMessage(sea);
        if (!(sea.rank || '').trim()) fieldErrors.rank = 'Rank is required.';
        if (!from) fieldErrors.from = 'From date is required.';
        if (!to) fieldErrors.to = 'To date is required.';
        if (Object.keys(fieldErrors).length > 0) { newSeaReqErrors[sea.id || `e1-${i}`] = fieldErrors; hasErrors = true; }
      }
    });
    (formData.externalSeaService || []).forEach((sea: any, i: number) => {
      const from = sea.from || sea.fromDate || '';
      const to = sea.to || sea.toDate || '';
      if (from && to && to < from) {
        newSeaErrors[sea.id || sea.seaUuid || `e2-${from}`] = '"To" date cannot be earlier than "From" date.';
        hasErrors = true;
      }
      const fieldErrors: Record<string, string> = {};
      if (!(sea.vesselName || '').trim()) fieldErrors.vesselName = 'Vessel name is required.';
      if (!(sea.vesselType || '').trim()) fieldErrors.vesselType = 'Vessel type is required.';
      if (!(sea.rank || '').trim()) fieldErrors.rank = 'Rank is required.';
      if (!from) fieldErrors.from = 'From date is required.';
      if (!to) fieldErrors.to = 'To date is required.';
      if (Object.keys(fieldErrors).length > 0) { newSeaReqErrors[sea.id || `e2-${i}`] = fieldErrors; hasErrors = true; }
    });
    setSeaServiceRequiredErrors(newSeaReqErrors);

    // Cross-section period overlap validation — merge with to<from errors
    const overlapErrors = runSeaServiceOverlapCheck();
    const mergedSeaErrors = { ...newSeaErrors };
    Object.entries(overlapErrors).forEach(([key, msg]) => {
      if (mergedSeaErrors[key]) {
        mergedSeaErrors[key] = `${mergedSeaErrors[key]} ${msg}`;
      } else {
        mergedSeaErrors[key] = msg;
      }
    });
    setSeaServiceDateErrors(mergedSeaErrors);
    if (Object.keys(mergedSeaErrors).length > 0) hasErrors = true;

    // If any errors, scroll to first error and show toast
    if (hasErrors) {
      toast({
        title: "Validation Error",
        description: "Please fix the highlighted errors before saving.",
        variant: "destructive",
      });
      setTimeout(() => {
        const firstError = document.querySelector('p.text-red-500, input.border-red-500, [class*="border-red-500"]');
        if (firstError) {
          firstError.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 100);
      return;
    }

    // Remove fully blank rows before saving — filter all 9 array sections
    const nonEmptyDocuments = formData.documents.filter(doc => doc.docUuid || !isDocBlank(doc));
    const nonEmptyVisas = formData.visas.filter(visa => visa.visaUuid || !isVisaBlank(visa));
    const nonEmptyEducation = formData.education.filter(edu => (edu as any).eduUuid || !isEduBlank(edu));
    const nonEmptyLicenses = formData.licenses.filter(lic => (lic as any).licUuid || !isLicBlank(lic));
    const nonEmptyTraining = saveTrainingCourses.filter(
      course => course.trainUuid || !isTrainBlank(course),
    );
    const nonEmptyCurrentSea = formData.currentCompanySeaService.filter((sea: any) => sea.seaUuid || sea.isVesselSynced || !isSeaServiceBlank(sea));
    const nonEmptyExternalSea = formData.externalSeaService.filter((sea: any) => sea.seaUuid || !isSeaServiceBlank(sea));
    const nonEmptyMedicals = formData.preJoiningMedicals.filter((med: any) => med.medUuid || !isMedicalBlank(med));
    const nonEmptyDoctorVisits = formData.doctorVisits.filter((dv: any) => dv.visitUuid || !isDoctorVisitBlank(dv));
    const nonEmptyBriefings = formData.briefings.filter((b: any) => {
      if (b.briefingUuid) return true;
      const hasAttachments = (b.attachments || []).some((att: any) => !att.isDeleted);
      return (b.vesselCode || b.vessel || b.joiningRank || b.dateSignOn || hasAttachments);
    });
    const nonEmptyDebriefings = formData.debriefings.filter((d: any) => {
      if (d.debriefingUuid) return true;
      const hasAttachments = (d.attachments || []).some((att: any) => !att.isDeleted);
      return (d.vesselCode || d.vessel || d.rankServed || d.dateSignOn || d.dateSignedOff || d.reasonForSignOff || hasAttachments);
    });

    const cleanedFormData = {
      ...formData,
      documents: nonEmptyDocuments,
      visas: nonEmptyVisas,
      education: nonEmptyEducation,
      licenses: nonEmptyLicenses,
      trainingCourses: nonEmptyTraining,
      currentCompanySeaService: nonEmptyCurrentSea,
      externalSeaService: nonEmptyExternalSea,
      preJoiningMedicals: nonEmptyMedicals,
      doctorVisits: nonEmptyDoctorVisits,
      briefings: nonEmptyBriefings,
      debriefings: nonEmptyDebriefings,
    };
    setFormData({
      ...cleanedFormData,
      trainingCourses: formData.trainingCourses.filter(
        course => course.trainUuid || !isTrainBlank(course),
      ),
    });

    // Include the uploaded photo in the data to be saved — use cleaned data
    const dataWithPhoto = { ...cleanedFormData, uploadedPhoto: uploadedPhoto || null };
    
    // V2: Use crewUuid as primary identifier for updates
    // Also check createdCrewId — after first save of a new crew, crewMember is still null
    // but createdCrewId holds the UUID of the just-created record
    const crewIdentifier = getEffectiveCrewUuid();
    if (crewIdentifier) {
      isBatchSavingRef.current = true;
      setIsBatchSaving(true);
      (async () => {
        const batchErrors: string[] = [];
        const uuidUpdates: { section: string; localId: string; uuid: string; replaceLocalId?: boolean }[] = [];
        try {

          const nonBatchOps: (() => Promise<any>)[] = [];
          nonBatchOps.push(async () => {
            if (!canEditSection('B')) {
              if (uploadedPhoto !== (v2FullProfile?.uploadedPhoto || null))
                await crewPoolApiV2.updateCrew(crewIdentifier, { uploadedPhoto: uploadedPhoto || null });
              return;
            }
            const v2Crew = withAuditUser(mapLegacyCrewToV2(dataWithPhoto));
            if (!personalCanEdit || !personalProfileAllowed) {
              delete v2Crew.dob;
              delete v2Crew.gender;
            }
            delete v2Crew.nextAvailability;
            delete v2Crew.isActive;
            delete v2Crew.status;
            await crewPoolApiV2.updateCrew(crewIdentifier, v2Crew);
          });
          const personalDetailsData = {
            height: formData.heightCm,
            weight: formData.weightKg,
            bmi: formData.bmi,
            dob: formData.dateOfBirth,
            ageInYears: formData.ageInYears,
            placeOfBirthCity: formData.placeOfBirthCity,
            placeOfBirthCountry: formData.placeOfBirthCountry,
            nativeLanguage: formData.nativeLanguage,
            foreignLanguages: formData.foreignLanguages,
            englishProficiency: formData.englishProficiency,
            manningAgent: formData.manningAgent,
            crewPool: formData.crewPool,
          };
          nonBatchOps.push(async () => {
            const v2Personal = withAuditUser(mapLegacyPersonalDetailsToV2(
              personalCanEdit && personalProfileAllowed ? personalDetailsData : {
                manningAgent:formData.manningAgent,crewPool:formData.crewPool,nextAvailability:formData.nextAvailability,
              }));
            if(!canEditCrewDatabase&&!personalCanEdit)return;
            await crewPoolApiV2.savePersonalDetails(crewIdentifier, v2Personal);
          });
          const addressData = {
            countryOfResidence: formData.countryOfResidence,
            nearestAirport: formData.nearestAirport,
            residentialAddressLine1: formData.residentialAddressLine1,
            residentialAddressLine2: formData.residentialAddressLine2,
            contactLandline: formData.contactLandline,
            mobile: formData.mobile,
            email: formData.email,
          };
          nonBatchOps.push(async () => {
            if (!canWriteAddress || !personalProfileAllowed) return;
            const v2Address = withAuditUser(mapLegacyAddressToV2(addressData));
            await crewPoolApiV2.saveAddress(crewIdentifier, v2Address);
          });
          const familyInfoData = {
            maritalStatus: formData.maritalStatus,
            numberOfDependentChildren: formData.numberOfDependentChildren,
            fatherName: formData.fatherName,
            motherName: formData.motherName,
            spouseFirstName: formData.spouseFirstName,
            spouseMiddleName: formData.spouseMiddleName,
            spouseFamilyName: formData.spouseFamilyName,
            spouseDateOfBirth: formData.spouseDateOfBirth,
          };
          nonBatchOps.push(async () => {
            if (!canWriteFamily || !personalProfileAllowed) return;
            const v2Family = withAuditUser(mapLegacyFamilyInfoToV2(familyInfoData));
            await crewPoolApiV2.saveFamilyInfo(crewIdentifier, v2Family);
          });

          const nonBatchResults = await Promise.allSettled(nonBatchOps.map(op => op()));
          nonBatchResults.forEach((result, idx) => {
            if (result.status === 'rejected') {
              const errMsg = result.reason?.message || String(result.reason);
              console.error(`V2 Error in non-batch op ${idx + 1}:`, result.reason);
              batchErrors.push(`Non-batch: ${errMsg}`);
            }
          });

          const miscOps: (() => Promise<any>)[] = [];
          if (personalCanDelete && deletedChildUuids.length > 0) {
            for (const childUuid of deletedChildUuids) {
              miscOps.push(async () => {
                try { await crewPoolApiV2.deleteChild(crewIdentifier, childUuid); } catch (e) { /* ignore */ }
              });
            }
            setDeletedChildUuids([]);
          }
          // Keep only rows with at least one filled field (drops ALL blank rows from save + UI).
          const nonBlankChildren = personalProfileAllowed ? (formData.children ?? []).filter((c: any) =>
            (c.firstName ?? '').trim() || (c.middleName ?? '').trim() ||
            (c.familyName ?? '').trim() || (c.dateOfBirth ?? '').trim() ||
            (c.gender ?? '').trim()
          ) : [];
          // Already-saved blank rows (blank but have a childUuid) -> delete from DB so they don't return on reload.
          const blankSavedChildUuids = (formData.children ?? [])
            .filter((c: any) => c.childUuid && !deletedChildUuids.includes(c.childUuid) &&
              !(c.firstName ?? '').trim() && !(c.middleName ?? '').trim() &&
              !(c.familyName ?? '').trim() && !(c.dateOfBirth ?? '').trim() && !(c.gender ?? '').trim())
            .map((c: any) => c.childUuid as string);
          for (const childUuid of personalCanDelete ? blankSavedChildUuids : []) {
            miscOps.push(async () => {
              try { await crewPoolApiV2.deleteChild(crewIdentifier, childUuid); } catch (e) { /* ignore */ }
            });
          }
          // Reflect removal of all blank rows in live state (no refresh; also cleans the PDF source).
          if (nonBlankChildren.length !== (formData.children?.length ?? 0)) {
            setFormData(prev => ({ ...prev, children: nonBlankChildren }));
          }
          if (nonBlankChildren.length > 0) {
            nonBlankChildren.forEach((child: any, index: number) => {
              const childData = {
                firstName: child.firstName,
                middleName: child.middleName,
                familyName: child.familyName,
                dob: child.dateOfBirth,
                gender: child.gender,
                sortOrder: index,
              };
              miscOps.push(async () => {
                if (child.childUuid) {
                  if (!personalCanEdit || !personalProfileAllowed) return;
                  await crewPoolApiV2.updateChild(crewIdentifier, child.childUuid, childData);
                } else {
                  if (!personalCanCreate || !personalProfileAllowed) return;
                  const created = await crewPoolApiV2.createChild(crewIdentifier, childData);
                  if (created?.childUuid) {
                    setFormData(prev => ({
                      ...prev,
                      children: prev.children.map((c, i) =>
                        i === index ? { ...c, childUuid: created.childUuid } : c
                      )
                    }));
                  }
                }
              });
            });
          }

          const nokData = {
            firstName: formData.nokFirstName,
            middleName: formData.nokMiddleName,
            familyName: formData.nokFamilyName,
            relationship: formData.nokRelationship,
            telephone: formData.nokTelephone,
            email: formData.nokEmail,
            address: formData.nokAddress,
          };
          miscOps.push(async () => {
            if (!canWriteNok || !personalProfileAllowed) return;
            await crewPoolApiV2.saveNextOfKin(crewIdentifier, nokData);
          });

          if (formData.vesselType && Array.isArray(formData.vesselType)) {
            miscOps.push(async () => {
              if (!canEditSection('B') && !canCreateSection('B') && !canDeleteSection('B')) return;
              await crewPoolApiV2.saveVesselTypesApplied(crewIdentifier, formData.vesselType);
            });
          }

          if (miscOps.length > 0) {
            const miscResults = await Promise.allSettled(miscOps.map(op => op()));
            miscResults.forEach((result, idx) => {
              if (result.status === 'rejected') {
                console.error(`V2 Error in misc op ${idx + 1}:`, result.reason);
              }
            });
          }

          const processBatch = async (batchName: string, operations: (() => Promise<any>)[]) => {
            if (operations.length === 0) return;
            const subBatchSize = 3;
            for (let i = 0; i < operations.length; i += subBatchSize) {
              const subBatch = operations.slice(i, i + subBatchSize);
              const results = await Promise.allSettled(subBatch.map(op => op()));
              results.forEach((result, idx) => {
                if (result.status === 'rejected') {
                  const errMsg = result.reason?.message || String(result.reason);
                  console.error(`V2 Error in batch ${batchName}, item ${i + idx + 1}:`, result.reason);
                  batchErrors.push(`${batchName}: ${errMsg}`);
                }
              });
            }
          };

          const batch1Operations: (() => Promise<any>)[] = [];
          const batch2Operations: (() => Promise<any>)[] = [];
          const batch3Operations: (() => Promise<any>)[] = [];
          const batch4Operations: (() => Promise<any>)[] = [];

          if (cleanedFormData.documents && cleanedFormData.documents.length > 0) {
            cleanedFormData.documents.forEach((doc: any, index: number) => {
              const docAttachments = doc.attachments || [];
              const capturedNewAttachments = [...docAttachments.filter((att: any) => !att.attUuid || att.isNew)];
              const capturedDeletedAttachments = [...docAttachments.filter((att: any) => att.isDeleted && att.attUuid)];

              const docData = {
                docUuid: doc.docUuid,
                documentId: doc.documentId || '',
                documentName: doc.document || doc.documentId || '',
                number: doc.number || '',
                issued: doc.issued || '',
                expiry: doc.expiry || '',
                issuingAuthority: doc.issuingAuthority || '',
                issuingCountryUuid: doc.issuingCountry || '',
                sortOrder: index,
              };

              const capturedLocalId = doc.id;
              batch1Operations.push(async () => {
                const v2Data = withAuditUser(mapLegacyDocumentToV2(docData));
                let savedDoc: any;
                if (doc.docUuid) {
                  savedDoc = canEditSection('C')
                    ? await crewPoolApiV2.updateDocument(crewIdentifier, doc.docUuid, v2Data) : doc;
                } else {
                  if (!canCreateSection('C')) return;
                  savedDoc = await crewPoolApiV2.createDocument(crewIdentifier, v2Data);
                }
                const savedDocUuid = savedDoc?.docUuid || savedDoc?.doc_uuid || doc.docUuid;
                if (savedDocUuid && !doc.docUuid) {
                  uuidUpdates.push({ section: 'documents', localId: capturedLocalId, uuid: savedDocUuid });
                }

                for (const att of capturedDeletedAttachments) {
                  await crewPoolApiV2.removeDocumentAttachment(crewIdentifier, savedDocUuid, att.attUuid);
                }
                for (const att of capturedNewAttachments) {
                  await crewPoolApiV2.addDocumentAttachment(crewIdentifier, savedDocUuid, { fileName: att.name, fileUrl: att.data, fileSize: String(att.size || 0), mimeType: att.type });
                }
                return savedDoc;
              });
            });
          }

          if (cleanedFormData.visas && cleanedFormData.visas.length > 0) {
            cleanedFormData.visas.forEach((visa: any, index: number) => {
              const visaAttachments = visa.attachments || [];
              const capturedNewAttachments = [...visaAttachments.filter((att: any) => !att.attUuid || att.isNew)];
              const capturedDeletedAttachments = [...visaAttachments.filter((att: any) => att.isDeleted && att.attUuid)];

              const visaData = {
                visaUuid: visa.visaUuid,
                countryId: visa.countryId || '',
                country: visa.issuingCountry || visa.country || '',
                serialNo: visa.serialNo ?? visa.serialNumber ?? '',
                issued: visa.issued || '',
                expiry: visa.expiry || '',
                visaType: visa.visaType || '',
                sortOrder: index,
              };

              const capturedVisaLocalId = visa.id;
              batch1Operations.push(async () => {
                const v2Data = withAuditUser(mapLegacyVisaToV2(visaData));
                let savedVisa: any;
                if (visa.visaUuid) {
                  savedVisa = canEditSection('C')
                    ? await crewPoolApiV2.updateVisa(crewIdentifier, visa.visaUuid, v2Data) : visa;
                } else {
                  if (!canCreateSection('C')) return;
                  savedVisa = await crewPoolApiV2.createVisa(crewIdentifier, v2Data);
                }
                const savedVisaUuid = savedVisa?.visaUuid || savedVisa?.visa_uuid || visa.visaUuid;
                if (savedVisaUuid && !visa.visaUuid) {
                  uuidUpdates.push({ section: 'visas', localId: capturedVisaLocalId, uuid: savedVisaUuid });
                }

                for (const att of capturedDeletedAttachments) {
                  await crewPoolApiV2.removeVisaAttachment(crewIdentifier, savedVisaUuid, att.attUuid);
                }
                for (const att of capturedNewAttachments) {
                  await crewPoolApiV2.addVisaAttachment(crewIdentifier, savedVisaUuid, { fileName: att.name, fileUrl: att.data, fileSize: String(att.size || 0), mimeType: att.type });
                }
                return savedVisa;
              });
            });
          }

          if (cleanedFormData.education && cleanedFormData.education.length > 0) {
            cleanedFormData.education.forEach((edu: any, index: number) => {
              const eduAttachments = edu.attachments || [];
              const capturedNewAttachments = [...eduAttachments.filter((att: any) => !att.attUuid || att.isNew)].map((att: any) => ({
                attUuid: att.attUuid,
                isNew: att.isNew || !att.attUuid,
                fileName: att.name || att.fileName || '',
                fileData: att.data || att.fileData || '',
                fileSize: String(att.size || att.fileSize || 0),
                fileType: att.type || att.fileType || '',
              }));
              const capturedDeletedAttachments = [...eduAttachments.filter((att: any) => att.isDeleted && att.attUuid)];

              const eduData = {
                id: edu.id,
                eduUuid: edu.eduUuid,
                dateOfCompletion: edu.dateOfCompletion || '',
                schoolCollegeUniversity: edu.schoolCollegeUniversity || '',
                subjectsField: edu.subjectsField || '',
                qualifications: edu.qualifications || '',
                sortOrder: index,
              };

              const capturedEduLocalId = edu.id;
              batch2Operations.push(async () => {
                if (edu.eduUuid) {
                  for (const att of capturedDeletedAttachments) {
                    await crewPoolApiV2.removeEducationAttachment(crewIdentifier, edu.eduUuid, att.attUuid);
                  }
                }

                const v2Data = withAuditUser(mapLegacyEducationToV2(eduData));
                let savedEdu: any;
                let entityUuid: string;
                if (edu.eduUuid) {
                  savedEdu = canEditSection('D')
                    ? await crewPoolApiV2.updateEducation(crewIdentifier, edu.eduUuid, v2Data) : edu;
                  entityUuid = edu.eduUuid;
                } else {
                  if (!canCreateSection('D')) return;
                  savedEdu = await crewPoolApiV2.createEducation(crewIdentifier, v2Data);
                  entityUuid = savedEdu?.eduUuid || savedEdu?.edu_uuid;
                }
                if (entityUuid && !edu.eduUuid) {
                  uuidUpdates.push({ section: 'education', localId: capturedEduLocalId, uuid: entityUuid });
                }

                const newAtts = capturedNewAttachments.filter(att => !att.attUuid || att.isNew);
                for (const att of newAtts) {
                  if (att.fileName && (att.fileData)) {
                    await crewPoolApiV2.addEducationAttachment(crewIdentifier, entityUuid, {
                      fileName: att.fileName,
                      fileUrl: att.fileData,
                      fileSize: att.fileSize,
                      mimeType: att.fileType,
                    });
                  }
                }
                return savedEdu;
              });
            });
          }

          if (cleanedFormData.licenses && cleanedFormData.licenses.length > 0) {
            cleanedFormData.licenses.forEach((lic: any, index: number) => {
              const licAttachments = lic.attachments || [];
              const capturedNewAttachments = [...licAttachments.filter((att: any) => !att.attUuid || att.isNew)].map((att: any) => ({
                attUuid: att.attUuid,
                isNew: att.isNew || !att.attUuid,
                fileName: att.name || att.fileName || '',
                fileData: att.data || att.fileData || '',
                fileSize: String(att.size || att.fileSize || 0),
                fileType: att.type || att.fileType || '',
              }));
              const capturedDeletedAttachments = [...licAttachments.filter((att: any) => att.isDeleted && att.attUuid)];

              const licData = {
                id: lic.id,
                licUuid: lic.licUuid,
                licenseId: lic.licenseId || '',
                certificateDocument: lic.certificateDocument || '',
                abbr: lic.abbr || '',
                requirement: lic.requirement || '',
                certificateNo: lic.certificateNo || '',
                issuingAuthority: lic.issuingAuthority || '',
                issuingCountry: lic.issuingCountry || '',
                issued: lic.issued || '',
                expiry: lic.expiry || '',
                archivedAt: lic.archivedAt || '',
                sortOrder: index,
              };

              const capturedLicLocalId = lic.id;
              batch2Operations.push(async () => {
                if (lic.licUuid) {
                  for (const att of capturedDeletedAttachments) {
                    await crewPoolApiV2.removeLicenseAttachment(crewIdentifier, lic.licUuid, att.attUuid);
                  }
                }

                const v2Data = withAuditUser(mapLegacyLicenseToV2(licData));
                let savedLic: any;
                let entityUuid: string;
                if (lic.licUuid) {
                  savedLic = canEditSection('D')
                    ? await crewPoolApiV2.updateLicense(crewIdentifier, lic.licUuid, v2Data) : lic;
                  entityUuid = lic.licUuid;
                } else {
                  if (!canCreateSection('D')) return;
                  savedLic = await crewPoolApiV2.createLicense(crewIdentifier, v2Data);
                  entityUuid = savedLic?.licUuid || savedLic?.lic_uuid;
                }
                if (entityUuid && !lic.licUuid) {
                  uuidUpdates.push({ section: 'licenses', localId: capturedLicLocalId, uuid: entityUuid });
                }

                const newAtts = capturedNewAttachments.filter(att => !att.attUuid || att.isNew);
                for (const att of newAtts) {
                  if (att.fileName && (att.fileData)) {
                    await crewPoolApiV2.addLicenseAttachment(crewIdentifier, entityUuid, {
                      fileName: att.fileName,
                      fileUrl: att.fileData,
                      fileSize: att.fileSize,
                      mimeType: att.fileType,
                    });
                  }
                }
                return savedLic;
              });
            });
          }

          if (cleanedFormData.trainingCourses && cleanedFormData.trainingCourses.length > 0) {
            const trainOrderMap = new Map<string, number>();
            adminCompanyTrainings.forEach((ct, idx) => trainOrderMap.set(ct.companyId, idx));
            cleanedFormData.trainingCourses.forEach((train: any, index: number) => {
              const trainAttachments = train.attachments || [];
              const capturedNewAttachments = [...trainAttachments.filter((att: any) => !att.attUuid || att.isNew)].map((att: any) => ({
                attUuid: att.attUuid,
                isNew: att.isNew || !att.attUuid,
                fileName: att.name || att.fileName || '',
                fileData: att.data || att.fileData || '',
                fileSize: String(att.size || att.fileSize || 0),
                fileType: att.type || att.fileType || '',
              }));
              const capturedDeletedAttachments = [...trainAttachments.filter((att: any) => att.isDeleted && att.attUuid)];

              const trainData = {
                id: train.id,
                trainUuid: train.trainUuid,
                courseId: train.courseId || '',
                trainingCourse: train.trainingCourse || '',
                abbr: train.abbr || '',
                requirement: train.requirement || '',
                certificateNo: train.certificateNo || '',
                issuingAuthority: train.issuingAuthority || '',
                issuingCountry: train.issuingCountry || '',
                issued: train.issued || '',
                expiry: train.expiry || '',
                sortOrder: (() => {
                  const cid = (train.courseId || '').trim();
                  if (cid && trainOrderMap.has(cid)) return trainOrderMap.get(cid)!;
                  if (cid) return 500 + index;
                  return 1000 + index;
                })(),
              };

              const capturedTrainLocalId = train.id;
              batch3Operations.push(async () => {
                if (train.trainUuid) {
                  for (const att of capturedDeletedAttachments) {
                    await crewPoolApiV2.removeTrainingAttachment(crewIdentifier, train.trainUuid, att.attUuid);
                  }
                }

                const v2Data = withAuditUser(mapLegacyTrainingCourseToV2(trainData));
                let savedTrain: any;
                let entityUuid: string;
                if (train.trainUuid) {
                  savedTrain = canEditSection('D')
                    ? await crewPoolApiV2.updateTrainingCourse(crewIdentifier, train.trainUuid, v2Data) : train;
                  entityUuid = train.trainUuid;
                } else {
                  if (!canCreateSection('D')) return;
                  savedTrain = await crewPoolApiV2.createTrainingCourse(crewIdentifier, v2Data);
                  entityUuid = savedTrain?.trainUuid || savedTrain?.train_uuid;
                }
                if (entityUuid && !train.trainUuid) {
                  uuidUpdates.push({ section: 'trainingCourses', localId: capturedTrainLocalId, uuid: entityUuid });
                }

                const newAtts = capturedNewAttachments.filter(att => !att.attUuid || att.isNew);
                for (const att of newAtts) {
                  if (att.fileName && (att.fileData)) {
                    await crewPoolApiV2.addTrainingAttachment(crewIdentifier, entityUuid, {
                      fileName: att.fileName,
                      fileUrl: att.fileData,
                      fileSize: att.fileSize,
                      mimeType: att.fileType,
                    });
                  }
                }
                return savedTrain;
              });
            });
          }

          if (cleanedFormData.currentCompanySeaService && cleanedFormData.currentCompanySeaService.length > 0) {
            cleanedFormData.currentCompanySeaService.forEach((sea: any, index: number) => {
              const seaAttachments = sea.attachments || [];
              const capturedNewAttachments = [...seaAttachments.filter((att: any) => !att.attUuid || att.isNew)].map((att: any) => ({
                attUuid: att.attUuid,
                isNew: att.isNew || !att.attUuid,
                fileName: att.name || att.fileName || '',
                fileData: att.data || att.fileData || '',
                fileSize: String(att.size || att.fileSize || 0),
                fileType: att.type || att.fileType || '',
              }));
              const capturedDeletedAttachments = [...seaAttachments.filter((att: any) => att.isDeleted && att.attUuid)];

              const isSeaSynced = !!sea.isVesselSynced && !!sea.seaUuid;
              const seaData: LegacySeaService = {
                seaUuid: sea.seaUuid,
                isCompanyService: true,
                vesselName: sea.vesselName || '',
                vesselCode: sea.vesselCode || '',
                vesselType: sea.vesselType || '',
                rank: normalizeRank(sea.rank || '') || sea.rank || '',
                from: sea.from || sea.fromDate || '',
                to: sea.to || sea.toDate || '',
                fromDate: sea.from || sea.fromDate || '',
                toDate: sea.to || sea.toDate || '',
                deadweight: sea.deadweight || '',
                engineTypePower: sea.engineTypePower || '',
                ownerOperator: sea.ownerOperator || '',
                periodMonths: sea.periodMonths || '',
                experienceCategories: sea.experienceCategories || [],
                sortOrder: index,
                ...(isSeaSynced ? { _skipLockedFields: true } : {}),
              } as LegacySeaService;

              const capturedCompanySeaLocalId = sea.id;
              batch3Operations.push(async () => {
                if (sea.seaUuid) {
                  for (const att of capturedDeletedAttachments) {
                    await crewPoolApiV2.removeSeaServiceAttachment(crewIdentifier, sea.seaUuid, att.attUuid);
                  }
                }

                const rawV2Data = mapLegacySeaServiceToV2(seaData);
                if ((seaData as any)._skipLockedFields) {
                  delete rawV2Data.vesselName;
                  delete rawV2Data.vesselUuid;
                  delete rawV2Data.vesselTypeUuid;
                  delete rawV2Data.rank;
                  delete rawV2Data.fromDate;
                  delete rawV2Data.toDate;
                }
                const v2Data = withAuditUser(rawV2Data);
                let savedSea: any;
                let entityUuid: string;
                if (sea.seaUuid) {
                  savedSea = canEditSection('E')
                    ? await crewPoolApiV2.updateSeaService(crewIdentifier, sea.seaUuid, v2Data) : sea;
                  entityUuid = sea.seaUuid;
                } else {
                  if (!canCreateSection('E')) return;
                  savedSea = await crewPoolApiV2.createSeaService(crewIdentifier, v2Data);
                  entityUuid = savedSea?.seaUuid || savedSea?.sea_uuid;
                }
                if (entityUuid && !sea.seaUuid) {
                  uuidUpdates.push({ section: 'currentCompanySeaService', localId: capturedCompanySeaLocalId, uuid: entityUuid });
                }

                const newAtts = capturedNewAttachments.filter(att => !att.attUuid || att.isNew);
                for (const att of newAtts) {
                  if (att.fileName && (att.fileData)) {
                    await crewPoolApiV2.addSeaServiceAttachment(crewIdentifier, entityUuid, {
                      fileName: att.fileName,
                      fileUrl: att.fileData,
                      fileSize: att.fileSize,
                      mimeType: att.fileType,
                    });
                  }
                }
                return savedSea;
              });
            });
          }

          if (cleanedFormData.externalSeaService && cleanedFormData.externalSeaService.length > 0) {
            cleanedFormData.externalSeaService.forEach((sea: any, index: number) => {
              const seaAttachments = sea.attachments || [];
              const capturedNewAttachments = [...seaAttachments.filter((att: any) => !att.attUuid || att.isNew)].map((att: any) => ({
                attUuid: att.attUuid,
                isNew: att.isNew || !att.attUuid,
                fileName: att.name || att.fileName || '',
                fileData: att.data || att.fileData || '',
                fileSize: String(att.size || att.fileSize || 0),
                fileType: att.type || att.fileType || '',
              }));
              const capturedDeletedAttachments = [...seaAttachments.filter((att: any) => att.isDeleted && att.attUuid)];

              const seaData: LegacySeaService = {
                seaUuid: sea.seaUuid,
                isCompanyService: false,
                vesselName: sea.vesselName || '',
                vesselCode: sea.vesselCode || '',
                vesselType: sea.vesselType || '',
                 imoNumber: sea.imoNumber || '',
                 yearBuilt: sea.yearBuilt || '',
                deadweight: sea.deadweight || '',
                engineTypePower: sea.engineTypePower || '',
                ownerOperator: sea.ownerOperator || '',
                rank: normalizeRank(sea.rank || '') || sea.rank || '',
                from: sea.from || sea.fromDate || '',
                to: sea.to || sea.toDate || '',
                fromDate: sea.from || sea.fromDate || '',
                toDate: sea.to || sea.toDate || '',
                periodMonths: sea.periodMonths || '',
                experienceCategories: sea.experienceCategories || [],
                sortOrder: index,
              };

              const capturedExtSeaLocalId = sea.id;
              batch3Operations.push(async () => {
                if (sea.seaUuid) {
                  for (const att of capturedDeletedAttachments) {
                    await crewPoolApiV2.removeSeaServiceAttachment(crewIdentifier, sea.seaUuid, att.attUuid);
                  }
                }

                const v2Data = withAuditUser(mapLegacySeaServiceToV2(seaData));
                let savedSea: any;
                let entityUuid: string;
                if (sea.seaUuid) {
                  savedSea = canEditSection('E')
                    ? await crewPoolApiV2.updateSeaService(crewIdentifier, sea.seaUuid, v2Data) : sea;
                  entityUuid = sea.seaUuid;
                } else {
                  if (!canCreateSection('E')) return;
                  savedSea = await crewPoolApiV2.createSeaService(crewIdentifier, v2Data);
                  entityUuid = savedSea?.seaUuid || savedSea?.sea_uuid;
                }
                if (entityUuid && !sea.seaUuid) {
                  uuidUpdates.push({ section: 'externalSeaService', localId: capturedExtSeaLocalId, uuid: entityUuid });
                }

                const newAtts = capturedNewAttachments.filter(att => !att.attUuid || att.isNew);
                for (const att of newAtts) {
                  if (att.fileName && (att.fileData)) {
                    await crewPoolApiV2.addSeaServiceAttachment(crewIdentifier, entityUuid, {
                      fileName: att.fileName,
                      fileUrl: att.fileData,
                      fileSize: att.fileSize,
                      mimeType: att.fileType,
                    });
                  }
                }
                return savedSea;
              });
            });
          }

          const nonEmptyMedicals = (cleanedFormData.preJoiningMedicals || []).filter((med: any) => {
            if (med.medUuid || med.clinicalRef) return true;
            const hasAttachments = (med.attachments || []).some((att: any) => !att.isDeleted);
            return (med.vesselCode || med.vessel || med.dateOfMedical || med.bp || med.weight ||
              med.anyMedicationPrescribed || med.clinicHospital || med.fitnessForDuty || med.expiry || hasAttachments);
          });
          if (medicalDataReady) {
            nonEmptyMedicals.forEach((med: any, index: number) => {
              const dirty = medicalDirtyGroupsRef.current[med.id];
              if (!dirty) return;
              const persisted = !!(med.medUuid || med.clinicalRef);
              const fitnessChanged = dirty.fitness && canMedicalAction("fitness", persisted ? "edit" : "create");
              const clinicalChanged = dirty.clinical && canMedicalAction("clinical", persisted ? "edit" : "create");
              if (!fitnessChanged && !clinicalChanged) return;

              const entityHandle = med.medUuid || med.clinicalRef;
              const clinicalAttachments = clinicalChanged ? (med.attachments || []) : [];
              const capturedNewAttachments = clinicalAttachments
                .filter((att: any) => (!att.attUuid || att.isNew) && canMedicalAction("clinical", "create"))
                .map((att: any) => ({
                  attUuid: att.attUuid,
                  isNew: att.isNew || !att.attUuid,
                  fileName: att.name || att.fileName || "",
                  fileData: att.data || att.fileData || "",
                  fileSize: String(att.size || att.fileSize || 0),
                  fileType: att.type || att.fileType || "",
                }));
              const capturedDeletedAttachments = clinicalAttachments
                .filter((att: any) => att.isDeleted && att.attUuid && canMedicalAction("clinical", "delete"));

              const medicalPatch: Record<string, unknown> = {};
              if (fitnessChanged) {
                medicalPatch.vesselUuid = med.vesselCode;
                medicalPatch.vesselName = med.vessel || "";
                medicalPatch.examinationDate = med.dateOfMedical || "";
                medicalPatch.fitForDuty = med.fitnessForDuty || "";
                medicalPatch.expiryDate = med.expiry || "";
                medicalPatch.sortOrder = index;
              }
              if (clinicalChanged) {
                medicalPatch.bp = med.bp || "";
                medicalPatch.weight = med.weight || "";
                medicalPatch.anyMedicationPrescribed = med.anyMedicationPrescribed || "";
                medicalPatch.clinicHospital = med.clinicHospital || "";
                if (med.attachmentRef) medicalPatch.attachmentRef = med.attachmentRef;
              }
              const capturedMedLocalId = med.id;
              batch4Operations.push(async () => {
                let savedMed: any = med;
                let entityUuid = entityHandle as string | undefined;
                if (entityUuid) {
                  for (const attachment of capturedDeletedAttachments) {
                    await crewPoolApiV2.removeMedicalAttachment(crewIdentifier, entityUuid, attachment.attUuid);
                  }
                  savedMed = await crewPoolApiV2.updateMedical(
                    crewIdentifier,
                    entityUuid,
                    withAuditUser({ medUuid: entityUuid, ...medicalPatch }),
                  );
                } else {
                  savedMed = await crewPoolApiV2.createMedical(crewIdentifier, withAuditUser(medicalPatch));
                  entityUuid = savedMed?.medUuid || savedMed?.med_uuid || savedMed?.clinicalRef;
                }
                if (entityUuid && !entityHandle) {
                  uuidUpdates.push({
                    section: "preJoiningMedicals",
                    localId: capturedMedLocalId,
                    uuid: entityUuid,
                    replaceLocalId: entityUuid.startsWith("clinical:"),
                  });
                }
                if (entityUuid) {
                  for (const attachment of capturedNewAttachments) {
                    if (!attachment.fileName || !attachment.fileData) continue;
                    await crewPoolApiV2.addMedicalAttachment(crewIdentifier, entityUuid, {
                      fileName: attachment.fileName,
                      fileUrl: attachment.fileData,
                      fileSize: attachment.fileSize,
                      mimeType: attachment.fileType,
                    });
                  }
                }
                return savedMed;
              });
            });
          }

          const nonEmptyVisits = (cleanedFormData.doctorVisits || []).filter((visit: any) => {
            if (visit.visitUuid) return true;
            const hasAttachments = (visit.attachments || []).some((att: any) => !att.isDeleted);
            return (visit.vessel || visit.port || visit.date || visit.complaint || visit.doctorComments || visit.doctorName || visit.clinicHospital || visit.diagnosis || visit.treatment || visit.followUpDate || hasAttachments);
          }).filter((visit: any) => {
            if (!medicalDataReady || !doctorVisitDirtyRef.current.has(visit.id)) return false;
            return canMedicalAction("doctorVisits", visit.visitUuid ? "edit" : "create");
          });
          if (nonEmptyVisits.length > 0) {
            nonEmptyVisits.forEach((visit: any, index: number) => {
              const visitAttachments = visit.attachments || [];
              const capturedNewAttachments = [...visitAttachments.filter((att: any) =>
                (!att.attUuid || att.isNew) && canMedicalAction('doctorVisits', 'create')
              )].map((att: any) => ({
                attUuid: att.attUuid,
                isNew: att.isNew || !att.attUuid,
                fileName: att.name || att.fileName || '',
                fileData: att.data || att.fileData || '',
                fileSize: String(att.size || att.fileSize || 0),
                fileType: att.type || att.fileType || '',
              }));
              const capturedDeletedAttachments = [...visitAttachments.filter((att: any) =>
                att.isDeleted && att.attUuid && canMedicalAction('doctorVisits', 'delete')
              )];

              const visitData: LegacyDoctorVisit = {
                visitUuid: visit.visitUuid,
                vessel: visit.vessel || '',
                port: visit.port || '',
                date: visit.date || '',
                visitDate: visit.date || '',
                doctorName: visit.doctorName || '',
                clinicHospital: visit.clinicHospital || '',
                complaint: visit.complaint || '',
                doctorComments: visit.doctorComments || '',
                diagnosis: visit.diagnosis || '',
                treatment: visit.treatment || '',
                followUpDate: visit.followUpDate || '',
                sortOrder: index,
              };

              const capturedVisitLocalId = visit.id;
              batch4Operations.push(async () => {
                if (visit.visitUuid) {
                  for (const att of capturedDeletedAttachments) {
                    await crewPoolApiV2.removeDoctorVisitAttachment(crewIdentifier, visit.visitUuid, att.attUuid);
                  }
                }

                const v2Data = withAuditUser(mapLegacyDoctorVisitToV2(visitData));
                let savedVisit: any;
                let entityUuid: string;
                if (visit.visitUuid) {
                  savedVisit = await crewPoolApiV2.updateDoctorVisit(crewIdentifier, visit.visitUuid, v2Data);
                  entityUuid = visit.visitUuid;
                } else {
                  savedVisit = await crewPoolApiV2.createDoctorVisit(crewIdentifier, v2Data);
                  entityUuid = savedVisit?.visitUuid || savedVisit?.visit_uuid;
                }
                if (entityUuid && !visit.visitUuid) {
                  uuidUpdates.push({ section: 'doctorVisits', localId: capturedVisitLocalId, uuid: entityUuid });
                }

                const newAtts = capturedNewAttachments.filter(att =>
                  (!att.attUuid || att.isNew) && canMedicalAction('doctorVisits', 'create')
                );
                for (const att of newAtts) {
                  if (att.fileName && (att.fileData)) {
                    await crewPoolApiV2.addDoctorVisitAttachment(crewIdentifier, entityUuid, {
                      fileName: att.fileName,
                      fileUrl: att.fileData,
                      fileSize: att.fileSize,
                      mimeType: att.fileType,
                    });
                  }
                }
                return savedVisit;
              });
            });
          }

          const nonEmptyBriefings = (cleanedFormData.briefings || []).filter((b: any) => {
            if (b.briefingUuid) return true;
            const hasAttachments = (b.attachments || []).some((att: any) => !att.isDeleted);
            return (b.vesselCode || b.vessel || b.joiningRank || b.dateSignOn || hasAttachments);
          });
          if (nonEmptyBriefings.length > 0) {
            nonEmptyBriefings.forEach((briefing: any, index: number) => {
              const briefingAttachments = briefing.attachments || [];
              const capturedNewAttachments = [...briefingAttachments.filter((att: any) => !att.attUuid || att.isNew)].map((att: any) => ({
                attUuid: att.attUuid,
                isNew: att.isNew || !att.attUuid,
                fileName: att.name || att.fileName || '',
                fileData: att.data || att.fileData || '',
                fileSize: String(att.size || att.fileSize || 0),
                fileType: att.type || att.fileType || '',
              }));
              const capturedDeletedAttachments = [...briefingAttachments.filter((att: any) => att.isDeleted && att.attUuid)];

              const briefingData: LegacyBriefing = {
                briefingUuid: briefing.briefingUuid,
                vesselCode: briefing.vesselCode || '',
                vesselName: briefing.vessel || '',
                vessel: briefing.vessel || '',
                joiningRank: briefing.joiningRank || '',
                dateSignOn: briefing.dateSignOn || '',
                sortOrder: index,
              };

              const capturedBriefingLocalId = briefing.id;
              batch4Operations.push(async () => {
                if (briefing.briefingUuid) {
                  for (const att of capturedDeletedAttachments) {
                    await crewPoolApiV2.removeBriefingAttachment(crewIdentifier, briefing.briefingUuid, att.attUuid);
                  }
                }

                const v2Data = withAuditUser(mapLegacyBriefingToV2(briefingData));
                let savedBriefing: any;
                let entityUuid: string;
                if (briefing.briefingUuid) {
                  savedBriefing = canEditSection('G')
                    ? await crewPoolApiV2.updateBriefing(crewIdentifier, briefing.briefingUuid, v2Data) : briefing;
                  entityUuid = briefing.briefingUuid;
                } else {
                  if (!canCreateSection('G')) return;
                  savedBriefing = await crewPoolApiV2.createBriefing(crewIdentifier, v2Data);
                  entityUuid = savedBriefing?.briefingUuid || savedBriefing?.briefing_uuid;
                }
                if (entityUuid && !briefing.briefingUuid) {
                  uuidUpdates.push({ section: 'briefings', localId: capturedBriefingLocalId, uuid: entityUuid });
                }

                const newAtts = capturedNewAttachments.filter(att => !att.attUuid || att.isNew);
                for (const att of newAtts) {
                  if (att.fileName && (att.fileData)) {
                    await crewPoolApiV2.addBriefingAttachment(crewIdentifier, entityUuid, {
                      fileName: att.fileName,
                      fileUrl: att.fileData,
                      fileSize: att.fileSize,
                      mimeType: att.fileType,
                    });
                  }
                }
                return savedBriefing;
              });
            });
          }

          const nonEmptyDebriefings = (cleanedFormData.debriefings || []).filter((d: any) => {
            if (d.debriefingUuid) return true;
            const hasAttachments = (d.attachments || []).some((att: any) => !att.isDeleted);
            return (d.vesselCode || d.vessel || d.rankServed || d.dateSignOn || d.dateSignedOff || d.reasonForSignOff || hasAttachments);
          });
          if (nonEmptyDebriefings.length > 0) {
            nonEmptyDebriefings.forEach((debriefing: any, index: number) => {
              const debriefingAttachments = debriefing.attachments || [];
              const capturedNewAttachments = [...debriefingAttachments.filter((att: any) => !att.attUuid || att.isNew)].map((att: any) => ({
                attUuid: att.attUuid,
                isNew: att.isNew || !att.attUuid,
                fileName: att.name || att.fileName || '',
                fileData: att.data || att.fileData || '',
                fileSize: String(att.size || att.fileSize || 0),
                fileType: att.type || att.fileType || '',
              }));
              const capturedDeletedAttachments = [...debriefingAttachments.filter((att: any) => att.isDeleted && att.attUuid)];

              const debriefingData: LegacyDebriefing = {
                debriefingUuid: debriefing.debriefingUuid,
                vesselCode: debriefing.vesselCode || '',
                vesselName: debriefing.vessel || '',
                vessel: debriefing.vessel || '',
                rankServed: debriefing.rankServed || '',
                dateSignOn: debriefing.dateSignOn || '',
                dateSignedOff: debriefing.dateSignedOff || '',
                reasonForSignOff: debriefing.reasonForSignOff || '',
                sortOrder: index,
              };

              const capturedDebriefingLocalId = debriefing.id;
              batch4Operations.push(async () => {
                if (debriefing.debriefingUuid) {
                  for (const att of capturedDeletedAttachments) {
                    await crewPoolApiV2.removeDebriefingAttachment(crewIdentifier, debriefing.debriefingUuid, att.attUuid);
                  }
                }

                const v2Data = withAuditUser(mapLegacyDebriefingToV2(debriefingData));
                let savedDebriefing: any;
                let entityUuid: string;
                if (debriefing.debriefingUuid) {
                  savedDebriefing = canEditSection('G')
                    ? await crewPoolApiV2.updateDebriefing(crewIdentifier, debriefing.debriefingUuid, v2Data) : debriefing;
                  entityUuid = debriefing.debriefingUuid;
                } else {
                  if (!canCreateSection('G')) return;
                  savedDebriefing = await crewPoolApiV2.createDebriefing(crewIdentifier, v2Data);
                  entityUuid = savedDebriefing?.debriefingUuid || savedDebriefing?.debriefing_uuid;
                }
                if (entityUuid && !debriefing.debriefingUuid) {
                  uuidUpdates.push({ section: 'debriefings', localId: capturedDebriefingLocalId, uuid: entityUuid });
                }

                const newAtts = capturedNewAttachments.filter(att => !att.attUuid || att.isNew);
                for (const att of newAtts) {
                  if (att.fileName && (att.fileData)) {
                    await crewPoolApiV2.addDebriefingAttachment(crewIdentifier, entityUuid, {
                      fileName: att.fileName,
                      fileUrl: att.fileData,
                      fileSize: att.fileSize,
                      mimeType: att.fileType,
                    });
                  }
                }
                return savedDebriefing;
              });
            });
          }

          await processBatch('Batch 1: Documents + Visas', batch1Operations);
          await processBatch('Batch 2: Education + Licenses', batch2Operations);
          await processBatch('Batch 3: Training + Sea Service', batch3Operations);
          await processBatch('Batch 4: Medicals + Doctor Visits + Briefings + De-briefings', batch4Operations);

          if (uuidUpdates.length > 0) {
            const uuidKeyMap: Record<string, string> = {
              documents: 'docUuid',
              visas: 'visaUuid',
              education: 'eduUuid',
              licenses: 'licUuid',
              trainingCourses: 'trainUuid',
              currentCompanySeaService: 'seaUuid',
              externalSeaService: 'seaUuid',
              preJoiningMedicals: 'medUuid',
              doctorVisits: 'visitUuid',
              briefings: 'briefingUuid',
              debriefings: 'debriefingUuid',
            };
            setFormData(prev => {
              const updated = { ...prev };
              for (const { section, localId, uuid, replaceLocalId } of uuidUpdates) {
                const uuidField = uuidKeyMap[section];
                if (uuidField && Array.isArray((updated as any)[section])) {
                  (updated as any)[section] = (updated as any)[section].map((item: any) =>
                    item.id === localId ? {
                      ...item,
                      [uuidField]: uuid,
                      ...(section === 'preJoiningMedicals' && uuid.startsWith('clinical:')
                        ? { clinicalRef: uuid, medUuid: uuid }
                        : {}),
                      ...(replaceLocalId ? { id: uuid } : {}),
                    } : item
                  );
                }
              }
              return updated;
            });
          }

          if (batchErrors.length > 0) {
            console.error('V2: Batch execution completed with errors:', batchErrors);
            toast({
              title: "Partially Saved",
              description: `Some records failed to save: ${batchErrors.length} error(s). Please review and try again.`,
              variant: "destructive",
              duration: 6000,
            });
          } else {
            medicalDirtyGroupsRef.current = {};
            doctorVisitDirtyRef.current.clear();
            toast({
              title: "Saved",
              description: defaultsPendingAtSave
                ? "Current rows saved. Any training defaults loaded afterward are not saved; click Save again to include them."
                : "Crew member updated successfully.",
              duration: 3000,
            });
          }

          queryClient.invalidateQueries({ queryKey: [V2_QUERY_KEY, 'crew'] });
          invalidateCrewData(crewIdentifier);
          invalidateMedicalProjection(crewIdentifier);
          await queryClient.refetchQueries({ queryKey: [V2_QUERY_KEY, 'crew', crewIdentifier, 'full-profile'] });
          await queryClient.refetchQueries({ queryKey: ['/api/v2/crew-pool/crew', crewIdentifier, 'medical-projection'] });
        } catch (error) {
          console.error('V2: Error during batch execution:', error);
          toast({
            title: "Save Error",
            description: "Some records failed to save. Please try again.",
            variant: "destructive",
            duration: 5000,
          });
        } finally {
          isBatchSavingRef.current = false;
          setIsBatchSaving(false);
        }
      })();
    } else {
      // Create new crew member - generate ID based on current date
      const newId = new Date().toISOString().slice(0, 10); // YYYY-MM-DD format
      const formDataWithId = { ...dataWithPhoto, id: newId };
      createCrewMutation.mutate(personalCanCreate ? formDataWithId : withoutPrivateCrewFields(formDataWithId), defaultsPendingAtSave);
    }
  };

  // Export to PDF functionality
  const handleExport = async () => {
    try {
      const crewName = `${formData.firstName || 'Unknown'} ${formData.familyName || 'Crew'}`;
      
      const pdfFormData: CrewInfoFormData = {
        firstName: formData.firstName,
        middleName: formData.middleName,
        familyName: formData.familyName,
        gender: formData.gender,
        nationality: formData.nationality,
        presentRank: formData.presentRank,
        dateOfBirth: formData.dateOfBirth,
        ageInYears: formData.ageInYears,
        placeOfBirthCity: formData.placeOfBirthCity,
        placeOfBirthCountry: formData.placeOfBirthCountry,
        heightCm: formData.heightCm,
        weightKg: formData.weightKg,
        bmi: formData.bmi,
        nativeLanguage: formData.nativeLanguage,
        foreignLanguages: formData.foreignLanguages,
        englishProficiency: formData.englishProficiency,
        rankAppliedFor: formData.rankAppliedFor,
        vesselType: formData.vesselType,
        manningAgent: formData.manningAgent,
        crewPool: formData.crewPool,
        employeeId: formData.employeeId,
        recruitmentDate: formData.recruitmentDate,
        nextAvailability: formData.nextAvailability,
        countryOfResidence: formData.countryOfResidence,
        nearestAirport: formData.nearestAirport,
        residentialAddressLine1: formData.residentialAddressLine1,
        residentialAddressLine2: formData.residentialAddressLine2,
        contactLandline: formData.contactLandline,
        mobile: formData.mobile,
        email: formData.email,
        maritalStatus: formData.maritalStatus,
        numberOfDependentChildren: formData.numberOfDependentChildren,
        fatherName: formData.fatherName,
        motherName: formData.motherName,
        spouseFirstName: formData.spouseFirstName,
        spouseMiddleName: formData.spouseMiddleName,
        spouseFamilyName: formData.spouseFamilyName,
        spouseDateOfBirth: formData.spouseDateOfBirth,
        children: (formData.children ?? []).filter((c: any) =>
          (c.firstName ?? '').trim() ||
          (c.middleName ?? '').trim() ||
          (c.familyName ?? '').trim() ||
          (c.dateOfBirth ?? '').trim() ||
          (c.gender ?? '').trim()
        ),
        nokFirstName: formData.nokFirstName,
        nokMiddleName: formData.nokMiddleName,
        nokFamilyName: formData.nokFamilyName,
        nokTelephone: formData.nokTelephone,
        nokEmail: formData.nokEmail,
        nokAddress: formData.nokAddress,
        nokRelationship: formData.nokRelationship,
        documents: formData.documents.map(d => ({
          id: d.id,
          documentId: d.documentId,
          document: d.document,
          number: d.number,
          issued: d.issued,
          expiry: d.expiry,
          issuingAuthority: d.issuingAuthority,
        })),
        visas: formData.visas.map(v => ({
          id: v.id,
          countryId: v.countryId,
          issuingCountry: v.issuingCountry,
          serialNo: v.serialNo,
          issued: v.issued,
          expiry: v.expiry,
          visaType: v.visaType,
        })),
        education: formData.education.map(e => ({
          id: e.id,
          dateOfCompletion: e.dateOfCompletion,
          schoolCollegeUniversity: e.schoolCollegeUniversity,
          subjectsField: e.subjectsField,
          qualifications: e.qualifications,
        })),
        licenses: formData.licenses.map(l => ({
          id: l.id,
          licenseId: l.licenseId,
          certificateDocument: l.certificateDocument,
          abbr: l.abbr,
          requirement: l.requirement,
          certificateNo: l.certificateNo,
          issuingAuthority: l.issuingAuthority,
          issued: l.issued,
          expiry: l.expiry,
          archivedAt: l.archivedAt,
          archivedReason: l.archivedReason,
        })),
        trainingCourses: formData.trainingCourses.map(t => ({
          id: t.id,
          courseId: t.courseId,
          companyId: t.companyId,
          trainingCourse: t.trainingCourse,
          abbr: t.abbr,
          requirement: t.requirement,
          certificateNo: t.certificateNo,
          issuingAuthority: t.issuingAuthority,
          issued: t.issued,
          expiry: t.expiry,
        })),
        currentCompanySeaService: formData.currentCompanySeaService.map(s => ({
          id: s.id,
          vesselName: s.vesselName,
          vesselCode: s.vesselCode,
          vesselType: s.vesselType,
          deadweight: s.deadweight,
          engineTypePower: s.engineTypePower,
          ownerOperator: s.ownerOperator,
          rank: s.rank,
          from: s.from,
          to: s.to,
          periodMonths: s.periodMonths,
          experienceCategories: s.experienceCategories,
          signOffReason: (s as any).signOffReason,
        })),
        externalSeaService: formData.externalSeaService.map(s => ({
          id: s.id,
          vesselName: s.vesselName,
          vesselCode: s.vesselCode,
          vesselType: s.vesselType,
          imoNumber: s.imoNumber,
          yearBuilt: s.yearBuilt,
          deadweight: s.deadweight,
          engineTypePower: s.engineTypePower,
          ownerOperator: s.ownerOperator,
          rank: s.rank,
          from: s.from,
          to: s.to,
          periodMonths: s.periodMonths,
          experienceCategories: s.experienceCategories,
        })),
        preJoiningMedicals: formData.preJoiningMedicals.map(m => ({
          id: m.id,
          vesselCode: m.vesselCode,
          vessel: m.vessel,
          dateOfMedical: m.dateOfMedical,
          bp: m.bp,
          weight: m.weight,
          anyMedicationPrescribed: m.anyMedicationPrescribed,
          fitnessForDuty: m.fitnessForDuty,
          expiry: m.expiry,
        })),
        doctorVisits: formData.doctorVisits.map(v => ({
          id: v.id,
          vessel: v.vessel,
          port: v.port,
          date: v.date,
          complaint: v.complaint,
          doctorComments: v.doctorComments,
        })),
      };

      const exportCrewUuid = getEffectiveCrewUuid();
      if (!exportCrewUuid) {
        throw new Error("Save this crew profile before exporting the medical section.");
      }
      const freshPersonalPermissions = await fetchMyPersonalPermissions();
      const freshPersonalAllowed = freshPersonalPermissions.effective.view === true &&
        v2FullProfile?.personalAccess !== "Restricted";
      pdfFormData.personalAccess = freshPersonalAllowed ? "Allowed" : "Restricted";
      if (!freshPersonalAllowed) {
        pdfFormData.gender = "Restricted";
        pdfFormData.dateOfBirth = "Restricted";
        pdfFormData.ageInYears = "Restricted";
        pdfFormData.placeOfBirthCity = "Restricted";
        pdfFormData.placeOfBirthCountry = "Restricted";
        pdfFormData.heightCm = "Restricted";
        pdfFormData.weightKg = "Restricted";
        pdfFormData.bmi = "Restricted";
        pdfFormData.nativeLanguage = "Restricted";
        pdfFormData.foreignLanguages = "Restricted";
        pdfFormData.englishProficiency = "Restricted";
        pdfFormData.countryOfResidence = "Restricted";
        pdfFormData.nearestAirport = "Restricted";
        pdfFormData.residentialAddressLine1 = "Restricted";
        pdfFormData.residentialAddressLine2 = "Restricted";
        pdfFormData.contactLandline = "Restricted";
        pdfFormData.mobile = "Restricted";
        pdfFormData.email = "Restricted";
        pdfFormData.maritalStatus = "Restricted";
        pdfFormData.numberOfDependentChildren = "Restricted";
        pdfFormData.fatherName = "Restricted";
        pdfFormData.motherName = "Restricted";
        pdfFormData.spouseFirstName = "Restricted";
        pdfFormData.spouseMiddleName = "Restricted";
        pdfFormData.spouseFamilyName = "Restricted";
        pdfFormData.spouseDateOfBirth = "Restricted";
        pdfFormData.children = [];
        pdfFormData.nokFirstName = "Restricted";
        pdfFormData.nokMiddleName = "Restricted";
        pdfFormData.nokFamilyName = "Restricted";
        pdfFormData.nokTelephone = "Restricted";
        pdfFormData.nokEmail = "Restricted";
        pdfFormData.nokAddress = "Restricted";
        pdfFormData.nokRelationship = "Restricted";
      }
      const freshMedicalPermissions = await fetchMyMedicalPermissions();
      const freshProfile = await fetchCrewMedicalProjection(exportCrewUuid);
      const freshTravelIdAllowed = canViewSection('C') && freshProfile.travelIdAccess !== "Restricted";
      pdfFormData.travelIdAccess = freshTravelIdAllowed ? "Allowed" : "Restricted";
      if (!freshTravelIdAllowed) {
        pdfFormData.documents = [];
        pdfFormData.visas = [];
      }
      const freshTrainingCertAllowed = canViewSection('D') && freshProfile.trainingCertAccess !== "Restricted";
      pdfFormData.trainingCertAccess = freshTrainingCertAllowed ? "Allowed" : "Restricted";
      if (!freshTrainingCertAllowed) {
        pdfFormData.education = [];
        pdfFormData.licenses = [];
        pdfFormData.trainingCourses = [];
      }
      const freshSeaServiceAllowed = canViewSection('E') && freshProfile.seaServiceAccess !== "Restricted";
      pdfFormData.seaServiceAccess = freshSeaServiceAllowed ? "Allowed" : "Restricted";
      if (!freshSeaServiceAllowed) {
        pdfFormData.currentCompanySeaService = [];
        pdfFormData.externalSeaService = [];
      }
      const freshFitnessAllowed = freshMedicalPermissions.fitness.view &&
        freshProfile.medicalAccess.fitness === "Allowed";
      const freshDoctorVisits = Array.isArray(freshProfile.doctorVisits)
        ? freshProfile.doctorVisits
        : [];
      const freshClinicalAllowed = freshMedicalPermissions.clinical.view &&
        freshProfile.medicalAccess.clinical === "Allowed";
      const freshDoctorVisitsAllowed = freshMedicalPermissions.doctorVisits.view &&
        freshProfile.medicalAccess.doctorVisits === "Allowed" &&
        Array.isArray(freshProfile.doctorVisits);
      pdfFormData.medicalAccess = {
        fitness: freshFitnessAllowed ? "Allowed" : "Restricted",
        clinical: freshClinicalAllowed ? "Allowed" : "Restricted",
        doctorVisits: freshDoctorVisitsAllowed ? "Allowed" : "Restricted",
      };
      pdfFormData.preJoiningMedicals = freshProfile.medicals.map((medical: any, index: number) => ({
        id: String(index + 1),
        vesselCode: freshFitnessAllowed ? medical.vesselUuid || "" : "",
        vessel: freshFitnessAllowed ? medical.vesselName || "" : "",
        dateOfMedical: freshFitnessAllowed ? medical.examinationDate || "" : "",
        fitnessForDuty: freshFitnessAllowed ? medical.fitForDuty || "" : "",
        expiry: freshFitnessAllowed ? medical.expiryDate || "" : "",
        bp: freshClinicalAllowed ? medical.bp || "" : "",
        weight: freshClinicalAllowed ? medical.weight || "" : "",
        anyMedicationPrescribed: freshClinicalAllowed ? medical.anyMedicationPrescribed || "" : "",
        clinicHospital: freshClinicalAllowed ? medical.clinicHospital || "" : "",
      }));
      pdfFormData.doctorVisits = freshDoctorVisitsAllowed
        ? freshDoctorVisits.map((visit: any, index: number) => ({
            id: String(index + 1),
            vessel: visit.vesselName || visit.vessel || "",
            port: visit.port || "",
            date: visit.visitDate || visit.date || "",
            complaint: visit.complaint || "",
            doctorComments: visit.doctorComments || "",
          }))
        : [];

      const nokInfoStr = !freshPersonalAllowed
        ? "Restricted"
        : formData.nokFirstName
        ? `${formData.nokFirstName} ${formData.nokFamilyName || ''}, ${formData.nokRelationship || ''}, ${formData.nokTelephone || ''}`.trim()
        : null;
      
      const freshDashboardAllowed = canViewSection('A') && !dashboardServerRestricted && !!dashboardData;
      pdfFormData.dashboardAccess = freshDashboardAllowed ? "Allowed" : "Restricted";

      const dashboardInfo = freshDashboardAllowed && dashboardData ? {
        status: statusData ? {
          status: statusData.status || '',
          vessel: statusData.vessel || null,
          joinedDate: statusData.joinedDate || null,
          sailingDue: statusData.sailingDue || null,
          nextAvailability: statusData.nextAvailability || null,
          nearestAirport: freshPersonalAllowed ? formData.nearestAirport || null : "Restricted",
          nokInfo: nokInfoStr,
        } : undefined,
        experience: experienceData ? {
          company: experienceData.company || 0,
          rank: experienceData.rank || 0,
          tankers: experienceData.tankers || 0,
          ocw: experienceData.ocw || 0,
          endorsements: experienceData.endorsements || 0,
        } : undefined,
      } : undefined;

      await generateCrewInfoPDF(pdfFormData, crewName, dashboardInfo, uploadedPhoto);
      
      toast({
        title: "Export Successful",
        description: `Crew information exported as PDF for ${crewName}`,
      });
    } catch (error) {
      console.error('Failed to export PDF:', error);
      toast({
        title: "Export Failed",
        description: "Failed to generate PDF. Please try again.",
        variant: "destructive",
      });
    }
  };

  // Auto-save functionality — saves the specific section's data to the backend
  const handleSectionAutoSave = async (sectionId: string, crewUuidOverride?: string) => {
    if (isCrewTerminated || isD3Blocked()) return;
    if (isBatchSavingRef.current) return;
    if (sectionId === "B2" && (!canWriteAddress || !personalProfileAllowed)) return;
    if (sectionId === "B3" && (!personalProfileAllowed ||
      !(canWriteFamily || canWriteNok || personalCanCreate || personalCanDelete))) return;
    const crewUuid = crewUuidOverride || getEffectiveCrewUuid();
    if (!crewUuid) return;

    if (sectionId === 'B1') {
      const operationalData = {
        firstName: formData.firstName,
        middleName: formData.middleName,
        familyName: formData.familyName,
        presentRank: formData.presentRank,
        nationality: formData.nationality,
        rankAppliedFor: formData.rankAppliedFor,
        vesselType: formData.vesselType,
        manningAgent: formData.manningAgent,
        crewPool: formData.crewPool,
        employeeId: formData.employeeId,
        empNo: (formData as any).empNo,
        recruitmentDate: formData.recruitmentDate,
        nextAvailability: formData.nextAvailability,
        uploadedPhoto: uploadedPhoto || null,
      };
      if (canEditCrewDatabase) updateCrewMutation.mutate({ id: crewUuid, data: operationalData });
      if (canWritePersonal && personalProfileAllowed) {
        const personalDetailsData = {
          height: formData.heightCm,
          weight: formData.weightKg,
          bmi: formData.bmi,
          dob: formData.dateOfBirth,
          gender: formData.gender,
          ageInYears: formData.ageInYears,
          placeOfBirthCity: formData.placeOfBirthCity,
          placeOfBirthCountry: formData.placeOfBirthCountry,
          nativeLanguage: formData.nativeLanguage,
          foreignLanguages: formData.foreignLanguages,
          englishProficiency: formData.englishProficiency,
        };
        savePersonalDetailsMutationV2.mutate({ crewUuid, data: personalDetailsData });
      } else if(canEditCrewDatabase) {
        savePersonalDetailsMutationV2.mutate({crewUuid,data:{
          manningAgent:formData.manningAgent,crewPool:formData.crewPool,nextAvailability:formData.nextAvailability,
        }});
      }
      if (canEditCrewDatabase && formData.vesselType && Array.isArray(formData.vesselType) && formData.vesselType.length > 0) {
        saveVesselTypesMutationV2.mutate({ crewUuid, vesselTypeUuids: formData.vesselType });
      }
    } else if (sectionId === 'B2') {
      const addressData = {
        countryOfResidence: formData.countryOfResidence,
        nearestAirport: formData.nearestAirport,
        residentialAddressLine1: formData.residentialAddressLine1,
        residentialAddressLine2: formData.residentialAddressLine2,
        contactLandline: formData.contactLandline,
        mobile: formData.mobile,
        email: formData.email,
      };
      saveAddressMutationV2.mutate({ crewUuid, data: addressData });
    } else if (sectionId === 'B3') {
      let b3HasErrors = false;
      const familyInfoData = {
        maritalStatus: formData.maritalStatus,
        numberOfDependentChildren: formData.numberOfDependentChildren,
        fatherName: formData.fatherName,
        motherName: formData.motherName,
        spouseFirstName: formData.spouseFirstName,
        spouseMiddleName: formData.spouseMiddleName,
        spouseFamilyName: formData.spouseFamilyName,
        spouseDateOfBirth: formData.spouseDateOfBirth,
      };
      try {
        if (canWriteFamily) await crewPoolApiV2.saveFamilyInfo(crewUuid, mapLegacyFamilyInfoToV2(familyInfoData));
      } catch (e) {
        console.error('[V2] Failed to save family info:', e);
        b3HasErrors = true;
      }
      const nokData = {
        firstName: formData.nokFirstName,
        middleName: formData.nokMiddleName,
        familyName: formData.nokFamilyName,
        relationship: formData.nokRelationship,
        telephone: formData.nokTelephone,
        email: formData.nokEmail,
        address: formData.nokAddress,
      };
      if (canWriteNok && (nokData.firstName || nokData.familyName || nokData.telephone || nokData.email)) {
        try {
          await crewPoolApiV2.saveNextOfKin(crewUuid, nokData);
        } catch (e) {
          console.error('[V2] Failed to save next of kin:', e);
          b3HasErrors = true;
        }
      }
      if (deletedChildUuids.length > 0) {
        const successfulDeletes: string[] = [];
        for (const childUuid of deletedChildUuids) {
          try {
            await crewPoolApiV2.deleteChild(crewUuid, childUuid);
            successfulDeletes.push(childUuid);
          } catch (e) {
            console.error(`[V2] Failed to delete child ${childUuid}:`, e);
            b3HasErrors = true;
          }
        }
        setDeletedChildUuids(prev => prev.filter(id => !successfulDeletes.includes(id)));
      }
      // Keep only rows with at least one filled field (drops ALL blank rows from save + UI).
      const nonBlankChildren = (formData.children ?? []).filter((c: any) =>
        (c.firstName ?? '').trim() || (c.middleName ?? '').trim() ||
        (c.familyName ?? '').trim() || (c.dateOfBirth ?? '').trim() ||
        (c.gender ?? '').trim()
      );
      // Already-saved blank rows (blank but have a childUuid) -> delete from DB so they don't return on reload.
      const blankSavedChildUuids = (formData.children ?? [])
        .filter((c: any) => c.childUuid && !deletedChildUuids.includes(c.childUuid) &&
          !(c.firstName ?? '').trim() && !(c.middleName ?? '').trim() &&
          !(c.familyName ?? '').trim() && !(c.dateOfBirth ?? '').trim() && !(c.gender ?? '').trim())
        .map((c: any) => c.childUuid as string);
      for (const childUuid of personalCanDelete ? blankSavedChildUuids : []) {
        try {
          await crewPoolApiV2.deleteChild(crewUuid, childUuid);
        } catch (e) {
          console.error(`[V2] Failed to delete blank child ${childUuid}:`, e);
          b3HasErrors = true;
        }
      }
      // Reflect removal of all blank rows in live state (no refresh; also cleans the PDF source).
      if (nonBlankChildren.length !== (formData.children?.length ?? 0)) {
        setFormData(prev => ({ ...prev, children: nonBlankChildren }));
      }
      if (nonBlankChildren.length > 0) {
        for (let index = 0; index < nonBlankChildren.length; index++) {
          const child = nonBlankChildren[index] as any;
          const childData = {
            firstName: child.firstName, middleName: child.middleName,
            familyName: child.familyName, dob: child.dateOfBirth,
            gender: child.gender, sortOrder: index,
          };
          try {
            if (child.childUuid) {
              if (!personalCanEdit) continue;
              await crewPoolApiV2.updateChild(crewUuid, child.childUuid, childData);
            } else {
              if (!personalCanCreate) continue;
              const created = await crewPoolApiV2.createChild(crewUuid, childData);
              if (created?.childUuid) {
                setFormData(prev => ({
                  ...prev,
                  children: prev.children.map((c, i) =>
                    i === index ? { ...c, childUuid: created.childUuid } : c
                  )
                }));
              }
            }
          } catch (e) {
            console.error(`[V2] Failed to save child ${child.firstName}:`, e);
            b3HasErrors = true;
          }
        }
      }
      invalidateCrewData(crewUuid);
      if (b3HasErrors) {
        toast({
          title: "Partial save",
          description: "Some items in Section B3 could not be saved. Please try again.",
          variant: "destructive",
          duration: 3000,
        });
        return;
      }
    }

    toast({
      title: "Auto-saved",
      description: `Section ${sectionId} has been saved.`,
      duration: 1500,
    });
  };

  // Crew member selection handler
  const handleCrewMemberSelection = (selectedCrewMember: CrewMember) => {
    const nextCrewUuid =
      selectedCrewMember.crewUuid || selectedCrewMember.id || null;

    if (nextCrewUuid === crewUuid) {
      setShowCrewDropdown(false);
      return;
    }

    armD3Handoff();

    // Update form data with selected crew member's basic information
    // presentRank is normalized to convert positions to actual ranks
    setFormData(prev => ({
      ...prev,
      firstName: selectedCrewMember.firstName || '',
      middleName: selectedCrewMember.middleName || '',
      familyName: selectedCrewMember.familyName || '',
      nationality: selectedCrewMember.nationality || '',
      presentRank: normalizeRank(selectedCrewMember.presentRank || '') || selectedCrewMember.presentRank || '',
      dateOfBirth: selectedCrewMember.dob || '',
      ageInYears: selectedCrewMember.age || '',
      employeeId: selectedCrewMember.employeeId || '',
    }));

    // Close dropdown
    setShowCrewDropdown(false);

    // Reset photo
    setUploadedPhoto(null);

    // Call parent handler if provided
    if (onCrewMemberChange) {
      onCrewMemberChange(selectedCrewMember);
    }

    toast({
      title: "Crew Member Changed",
      description: `Switched to ${selectedCrewMember.firstName} ${selectedCrewMember.familyName}`,
      duration: 2000,
    });
  };

  // Get effective crew UUID (either from existing crew or newly created)
  const getEffectiveCrewUuid = (): string | null => {
    if (isD3Blocked()) return null;

    const selectedUuid = crewMember?.crewUuid || crewMember?.id;
    if (selectedUuid) return selectedUuid;

    const owner = createdCrewIdOwnerRef.current;
    if (owner && owner !== d3SessionRef.current) return null;

    return createdCrewId || createdCrewIdRef.current || null;
  };

  // Ensure crew record exists before allowing section edits
  // This implements the "save-before-edit" pattern for new crew records
  const ensureCrewExists = async (recruitmentDateOverride?: string): Promise<string | null> => {
    if (isD3Blocked() || firstCreateOwnerRef.current) return null;

    const existingUuid = getEffectiveCrewUuid();
    if (existingUuid) {
      return existingUuid;
    }

    if (isCreatingCrewRef.current) {
      return null;
    }

    isCreatingCrewRef.current = true;
    setIsCreatingCrew(true);
    try {
      // Create crew record with current form data using V2 mapping pipeline
      const legacyCrewData = {
        firstName: formData.firstName || '',
        familyName: formData.familyName || '',
        middleName: formData.middleName || '',
        gender: formData.gender || '',
        nationality: formData.nationality || '',
        presentRank: formData.presentRank || '',
        dateOfBirth: formData.dateOfBirth || '',
        uploadedPhoto: uploadedPhoto || undefined,
        recruitmentDate: recruitmentDateOverride || formData.recruitmentDate || undefined,
      };
      
      // Use the same V2 mapping pipeline as the createCrewMutationV2 hook
      const mappedCrewData = mapLegacyCrewToV2(legacyCrewData);
      const v2Data = personalCanCreate ? mappedCrewData : withoutPrivateCrewFields(mappedCrewData);
      
      const result = await crewPoolApiV2.createCrew(v2Data);
      const newCrewUuid = result?.crewUuid;
      
      if (newCrewUuid) {
        createdCrewIdOwnerRef.current = d3SessionRef.current;
        createdCrewIdRef.current = newCrewUuid;
        setCreatedCrewId(newCrewUuid);
        
        await queryClient.cancelQueries({ queryKey: ['/api/v2/crew-pool', 'crew', 'list'] });
        invalidateCrewData(newCrewUuid);
        
        // Chain save of child tables with the new crewUuid (same as Save button path)
        // This ensures B1/address/family data is persisted immediately
        const personalDetailsData = {
          height: formData.heightCm,
          weight: formData.weightKg,
          bmi: formData.bmi,
          dob: formData.dateOfBirth,
          ageInYears: formData.ageInYears,
          placeOfBirthCity: formData.placeOfBirthCity,
          placeOfBirthCountry: formData.placeOfBirthCountry,
          nativeLanguage: formData.nativeLanguage,
          foreignLanguages: formData.foreignLanguages,
          englishProficiency: formData.englishProficiency,
          manningAgent: formData.manningAgent,
          crewPool: formData.crewPool,
        };
        crewPoolApiV2.savePersonalDetails(newCrewUuid, mapLegacyPersonalDetailsToV2(personalCanCreate?personalDetailsData:{
          manningAgent:formData.manningAgent,crewPool:formData.crewPool,nextAvailability:formData.nextAvailability,
        })).catch(
          (err) => console.error('[V2] Personal Details auto-save error:', err)
        );
        
        const addressData = {
          countryOfResidence: formData.countryOfResidence,
          nearestAirport: formData.nearestAirport,
          residentialAddressLine1: formData.residentialAddressLine1,
          residentialAddressLine2: formData.residentialAddressLine2,
          contactLandline: formData.contactLandline,
          mobile: formData.mobile,
          email: formData.email,
        };
        if (personalCanCreate) crewPoolApiV2.saveAddress(newCrewUuid, mapLegacyAddressToV2(addressData)).catch(
          (err) => console.error('[V2] Address auto-save error:', err)
        );
        
        const familyInfoData = {
          maritalStatus: formData.maritalStatus,
          numberOfDependentChildren: formData.numberOfDependentChildren,
          fatherName: formData.fatherName,
          motherName: formData.motherName,
          spouseFirstName: formData.spouseFirstName,
          spouseMiddleName: formData.spouseMiddleName,
          spouseFamilyName: formData.spouseFamilyName,
          spouseDateOfBirth: formData.spouseDateOfBirth,
        };
        if (personalCanCreate) crewPoolApiV2.saveFamilyInfo(newCrewUuid, mapLegacyFamilyInfoToV2(familyInfoData)).catch(
          (err) => console.error('[V2] Family Info auto-save error:', err)
        );

        if (Array.isArray(formData.vesselType) && formData.vesselType.length > 0) {
          crewPoolApiV2.saveVesselTypesApplied(newCrewUuid, formData.vesselType).catch(
            (err) => console.error('[V2] Vessel Types auto-save error:', err)
          );
        }
        
        await queryClient.refetchQueries({ queryKey: ['/api/v2/crew-pool', 'crew', 'list'] });

        if (onCrewMemberChange && result) {
          onCrewMemberChange(result);
        }
        
        toast({
          title: "Record Created",
          description: "Crew record saved. You can now edit sections.",
          duration: 2000,
        });
        
        return newCrewUuid;
      }
      
      throw new Error('No crewUuid returned from create');
    } catch (error: any) {
      console.error('[V2] Failed to auto-create crew:', error);
      toast({
        title: "Error",
        description: `Failed to create crew record: ${error.message}`,
        variant: "destructive",
        duration: 5000,
      });
      return null;
    } finally {
      isCreatingCrewRef.current = false;
      setIsCreatingCrew(false);
    }
  };

  // Toggle edit section with auto-save and ensure crew exists (B2/B3 only)
  const toggleEditSection = async (sectionId: 'B1' | 'B2' | 'B3') => {
    if (isCrewTerminated) return;
    if (sectionId === "B1" && !canEditCrewDatabase && !personalCanEdit && !( !crewUuid && personalCanCreate)) return;
    if (sectionId === "B2" && !canWriteAddress) return;
    if (sectionId === "B3" && !(canWriteFamily || canWriteNok || personalCanCreate || personalCanDelete)) return;
    const isCurrentlyEditing = editingSections[sectionId];
    
    // For B2 and B3, validate mandatory fields before allowing edit on new crew
    if (!isCurrentlyEditing && sectionId !== 'B1') {
      if (!(formData.firstName || '').trim()) {
        toast({
          title: "Missing Required Field",
          description: "Please fill in 'First Name' in Section B1 (General Particulars) before editing this section.",
          variant: "destructive",
        });
        return;
      }
      if (!getEffectiveCrewUuid() && !(formData.recruitmentDate || '').trim()) {
        setRecruitmentDateError('Date of Recruitment is required.');
        toast({
          title: "Validation Error",
          description: "Set the Date of Recruitment to create the crew record.",
          variant: "destructive",
        });
        return;
      }
      const crewUuidResult = await ensureCrewExists();
      if (!crewUuidResult) {
        return;
      }
    }
    
    // If another section is being edited, auto-save it before switching
    const currentlyEditing = Object.keys(editingSections).find(key => editingSections[key]);
    if (currentlyEditing && currentlyEditing !== sectionId && editingSections[currentlyEditing]) {
      handleSectionAutoSave(currentlyEditing);
      setEditingSections(prev => ({ ...prev, [currentlyEditing]: false }));
    }
    
    setEditingSections(prev => ({
      ...prev,
      [sectionId]: !prev[sectionId]
    }));
  };

  const queryClient = useQueryClient();

  // V2 Create crew member mutation
  const createCrewMutationV2 = useCreateCrewV2();
  
  // V2 Update crew member mutation  
  const updateCrewMutationV2 = useUpdateCrewV2();
  const terminateEmploymentMutationV2 = useTerminateEmploymentV2();
  
  // V2 Section save mutations
  const savePersonalDetailsMutationV2 = useSavePersonalDetailsV2();
  const saveAddressMutationV2 = useSaveAddressV2();
  const saveFamilyInfoMutationV2 = useSaveFamilyInfoV2();
  const saveChildMutationV2 = useSaveChildV2();
  const saveNextOfKinMutationV2 = useSaveNextOfKinV2();
  const deleteChildMutationV2 = useDeleteChildV2();
  const saveVesselTypesMutationV2 = useSaveVesselTypesV2();
  const saveDocumentMutationV2 = useSaveDocumentV2();
  const saveVisaMutationV2 = useSaveVisaV2();
  const saveEducationMutationV2 = useSaveEducationV2();
  const saveLicenseMutationV2 = useSaveLicenseV2();
  const saveTrainingCourseMutationV2 = useSaveTrainingCourseV2();
  const saveSeaServiceMutationV2 = useSaveSeaServiceV2();
  const saveMedicalMutationV2 = useSaveMedicalV2();
  const saveDoctorVisitMutationV2 = useSaveDoctorVisitV2();
  const deleteDocumentMutationV2 = useDeleteDocumentV2();
  const deleteVisaMutationV2 = useDeleteVisaV2();
  const deleteEducationMutationV2 = useDeleteEducationV2();
  const deleteLicenseMutationV2 = useDeleteLicenseV2();
  const deleteTrainingCourseMutationV2 = useDeleteTrainingCourseV2();
  const deleteSeaServiceMutationV2 = useDeleteSeaServiceV2();
  const deleteMedicalMutationV2 = useDeleteMedicalV2();
  const deleteDoctorVisitMutationV2 = useDeleteDoctorVisitV2();
  const deleteBriefingMutationV2 = useDeleteBriefingV2();
  const deleteDebriefingMutationV2 = useDeleteDebriefingV2();
  const addDocumentAttachmentV2 = useAddDocumentAttachmentV2();
  const removeDocumentAttachmentV2 = useRemoveDocumentAttachmentV2();
  const addVisaAttachmentV2 = useAddVisaAttachmentV2();
  const removeVisaAttachmentV2 = useRemoveVisaAttachmentV2();
  const addEducationAttachmentV2 = useAddEducationAttachmentV2();
  const removeEducationAttachmentV2 = useRemoveEducationAttachmentV2();
  const addLicenseAttachmentV2 = useAddLicenseAttachmentV2();
  const removeLicenseAttachmentV2 = useRemoveLicenseAttachmentV2();
  const addTrainingAttachmentV2 = useAddTrainingAttachmentV2();
  const removeTrainingAttachmentV2 = useRemoveTrainingAttachmentV2();
  const addSeaServiceAttachmentV2 = useAddSeaServiceAttachmentV2();
  const removeSeaServiceAttachmentV2 = useRemoveSeaServiceAttachmentV2();
  const addMedicalAttachmentV2 = useAddMedicalAttachmentV2();
  const removeMedicalAttachmentV2 = useRemoveMedicalAttachmentV2();
  const addDoctorVisitAttachmentV2 = useAddDoctorVisitAttachmentV2();
  const removeDoctorVisitAttachmentV2 = useRemoveDoctorVisitAttachmentV2();
  
  // Wrapper for create mutation with UI feedback
  // After parent record is created, chain saves for personal details, address, and family
  const createCrewMutation = {
    mutate: (data: any, defaultsPendingAtSave = false) => {
      if (isD3Blocked() || isBatchSavingRef.current) return;

      const session = d3SessionRef.current;
      if (!session?.open) return;

      const isCurrentSession = () =>
        d3SessionRef.current === session && session.open;

      const pendingDefaults = d3RowsForSave<TrainingCourse>(
        data.trainingCourses || [],
        canSaveD3Defaults,
      ).filter(course => course.matrixDefault && !course.trainUuid);

      const operation: D3FirstCreateOperation | null =
        pendingDefaults.length
          ? { session, ticket: d3FirstCreates.begin() }
          : null;

      if (operation) {
        firstCreateOwnerRef.current = operation;
        isBatchSavingRef.current = true;
        setIsBatchSaving(true);
      }

      void (async () => {
        let parentCreated = false;
        let createdUuid: string | null = null;

        try {
          const responseData: any =
            await createCrewMutationV2.mutateAsync(data);

          parentCreated = true;

          const crewUuid = responseData?.crewUuid;
          createdUuid = crewUuid || null;

          const generatedEmpNo =
            responseData?.empNo || responseData?.employeeId;
          
          if (generatedEmpNo && isCurrentSession()) {
            setFormData(previous =>
              isCurrentSession()
                ? { ...previous, employeeId: generatedEmpNo }
                : previous,
            );
          }
          
          if (crewUuid) {
            if (isCurrentSession()) {
              createdCrewIdOwnerRef.current = session;
              createdCrewIdRef.current = crewUuid;
              setCreatedCrewId(crewUuid);
            }
            // NOTE: We intentionally do NOT call onCrewMemberChange here.
            // Calling it would update the `crewMember` prop from null to the new record,
            // which triggers the form-data load effect and overwrites the user's in-progress
            // edits with the (incomplete) freshly-created record from the API.
            // The `createdCrewId` state is sufficient — subsequent saves use:
            //   existingUuid = crewMember?.crewUuid || crewMember?.id || createdCrewId
            
            // Chain save of child tables with the new crewUuid
            // Personal Details (B1 fields)
            const personalDetailsData = {
              height: data.heightCm || formData.heightCm,
              weight: data.weightKg || formData.weightKg,
              bmi: data.bmi || formData.bmi,
              dob: data.dateOfBirth || formData.dateOfBirth,
              ageInYears: data.ageInYears || formData.ageInYears,
              placeOfBirthCity: data.placeOfBirthCity || formData.placeOfBirthCity,
              placeOfBirthCountry: data.placeOfBirthCountry || formData.placeOfBirthCountry,
              nativeLanguage: data.nativeLanguage || formData.nativeLanguage,
              foreignLanguages: data.foreignLanguages || formData.foreignLanguages,
              englishProficiency: data.englishProficiency || formData.englishProficiency,
              manningAgent: data.manningAgent || formData.manningAgent,
              crewPool: data.crewPool || formData.crewPool,
            };
            savePersonalDetailsMutationV2.mutate({ crewUuid, data: personalDetailsData }, {
              onError: (err) => console.error('[V2] Personal Details chain save error:', err),
              onSuccess: () => {},
            });
            
            // Address (A1.2 fields)
            const addressData = {
              countryOfResidence: data.countryOfResidence || formData.countryOfResidence,
              nearestAirport: data.nearestAirport || formData.nearestAirport,
              residentialAddressLine1: data.residentialAddressLine1 || formData.residentialAddressLine1,
              residentialAddressLine2: data.residentialAddressLine2 || formData.residentialAddressLine2,
              contactLandline: data.contactLandline || formData.contactLandline,
              mobile: data.mobile || formData.mobile,
              email: data.email || formData.email,
            };
            saveAddressMutationV2.mutate({ crewUuid, data: addressData }, {
              onError: (err) => console.error('[V2] Address chain save error:', err),
              onSuccess: () => {},
            });
            
            // Family Info (A1.3 fields)
            const familyInfoData = {
              maritalStatus: data.maritalStatus || formData.maritalStatus,
              numberOfDependentChildren: data.numberOfDependentChildren || formData.numberOfDependentChildren,
              fatherName: data.fatherName || formData.fatherName,
              motherName: data.motherName || formData.motherName,
              spouseFirstName: data.spouseFirstName || formData.spouseFirstName,
              spouseMiddleName: data.spouseMiddleName || formData.spouseMiddleName,
              spouseFamilyName: data.spouseFamilyName || formData.spouseFamilyName,
              spouseDateOfBirth: data.spouseDateOfBirth || formData.spouseDateOfBirth,
            };
            saveFamilyInfoMutationV2.mutate({ crewUuid, data: familyInfoData }, {
              onError: (err) => console.error('[V2] Family Info chain save error:', err),
              onSuccess: () => {},
            });

            const vesselTypes = data.vesselType || formData.vesselType;
            if (Array.isArray(vesselTypes) && vesselTypes.length > 0) {
              saveVesselTypesMutationV2.mutate({ crewUuid, vesselTypeUuids: vesselTypes }, {
                onError: (err) => console.error('[V2] Vessel Types chain save error:', err),
                onSuccess: () => {},
              });
            }
          }
          let failedDefaults = 0;

          for (const row of pendingDefaults) {
            try {
              if (!crewUuid) {
                throw new Error('Missing crew UUID after creation');
              }

              const { attachments: _attachments, ...courseData } = row;

              const saved = await crewPoolApiV2.createTrainingCourse(
                crewUuid,
                withAuditUser(mapLegacyTrainingCourseToV2(courseData)),
              );

              const trainUuid = saved?.trainUuid || saved?.train_uuid;

              if (!trainUuid) {
                throw new Error('Training save returned no UUID');
              }

              if (isCurrentSession()) {
                setFormData(previous =>
                  isCurrentSession()
                    ? {
                        ...previous,
                        trainingCourses: previous.trainingCourses.map(
                          course =>
                            course.id === row.id
                              ? { ...course, trainUuid }
                              : course,
                        ),
                      }
                    : previous,
                );
              }
            } catch (error) {
              failedDefaults++;
              console.error('Failed to save Matrix training course:', error);
            }
          }

          if (isCurrentSession()) {
            toast({
              title: failedDefaults ? 'Partially Saved' : 'Saved',
              description: failedDefaults
                ? `Crew member created, but ${failedDefaults} training course(s) failed. Click Save to retry.`
                : defaultsPendingAtSave
                  ? 'Current rows saved. Any training defaults loaded afterward are not saved; click Save again to include them.'
                  : 'Crew member created successfully. You can continue editing.',
              variant: failedDefaults ? 'destructive' : 'default',
              duration: failedDefaults ? 6000 : 3000,
            });
          }
        } catch (error: any) {
          console.error('[V2] Crew Save failed:', error);

          if (isCurrentSession()) {
            toast({
              title: 'Error',
              description: parentCreated
                ? 'Crew member was created, but saving did not finish. Please review and retry Save.'
                : `Failed to create crew member: ${error.message}`,
              variant: 'destructive',
              duration: 5000,
            });
          }
        } finally {
          if (operation) {
            try {
              if (createdUuid) {
                void queryClient.invalidateQueries({
                  queryKey: [V2_QUERY_KEY, 'crew', createdUuid],
                  refetchType: 'none',
                });
              }
            } finally {
              if (firstCreateOwnerRef.current === operation) {
                firstCreateOwnerRef.current = null;
                isBatchSavingRef.current = false;
                setIsBatchSaving(false);
              }

              operation.ticket.finish();
            }
          }
        }
      })();
    },
    isPending: createCrewMutationV2.isPending,
  };

  // Wrapper for update mutation with UI feedback
  const updateCrewMutation = {
    mutate: ({ id, data }: { id: string; data: any }) => {
      updateCrewMutationV2.mutate({ crewUuid: id, data }, {
        onSuccess: () => {
          toast({
            title: "Saved", 
            description: "Crew member updated successfully. You can continue editing.",
            duration: 3000,
          });
        },
        onError: (error: any) => {
          toast({
            title: "Error",
            description: `Failed to update crew member: ${error.message}`,
            variant: "destructive",
            duration: 5000,
          });
        },
      });
    },
    isPending: updateCrewMutationV2.isPending,
  };

  // V2: Status update mutation (for isActive toggle and nextAvailability)
  const statusUpdateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: { isActive?: boolean; nextAvailability?: string; recruitmentDate?: string } }) => {
      const response = await apiRequest('PATCH', `/api/v2/crew-pool/crew/${id}`, data);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        return await response.json();
      }
      return { success: true };
    },
    onSuccess: (_, variables) => {
      // V2: Invalidate V2 query keys
      queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool', 'crew'] });
      queryClient.invalidateQueries({ queryKey: [MANNING_AGENTS_WITH_ACTIVE_CREW_KEY] });
      queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool', 'crew', variables.id] });
      invalidateCrewData(variables.id);
      toast({
        title: "Status Updated",
        description: "Crew member status has been updated.",
        duration: 3000,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: `Failed to update status: ${error.message}`,
        variant: "destructive",
        duration: 5000,
      });
    },
  });

  const [reactivationDraft, setReactivationDraft] = useState<{
    crewUuid: string; isActive: boolean; reason: string;
  } | null>(null);
  const displayedCrewRef = useRef<string | null>(null);
  displayedCrewRef.current = String(crewMember?.crewUuid || crewMember?.id || createdCrewId || '') || null;
  useEffect(() => {
    setReactivationDraft(null);
  }, [isOpen, crewMember?.crewUuid, crewMember?.id]);

  const reactivationMutation = useMutation({
    mutationFn: async (draft: NonNullable<typeof reactivationDraft>) => {
      const response = await apiRequest('POST', '/api/v2/crew-pool/crew/' + draft.crewUuid + '/reactivate', {
        isActive: draft.isActive, reason: draft.reason,
      });
      return response.json();
    },
    onSuccess: (_, draft) => {
      queryClient.invalidateQueries({ predicate: ({ queryKey }) => {
        const key = queryKey[0];
        return ['/api/v2/crew-pool/crew', '/api/v2/crew-pool/crew/enriched',
          '/api/v2/crew-pool/crew/details', '/api/v2/training-retention/retention',
          '/api/v2/promotions/reviews'].includes(String(key))
          || (key === '/api/v2/rotation' && queryKey[1] === 'crew');
      } });
      queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool', 'crew'] });
      queryClient.invalidateQueries({ queryKey: [MANNING_AGENTS_WITH_ACTIVE_CREW_KEY] });
      invalidateCrewData(draft.crewUuid);
      if (displayedCrewRef.current === draft.crewUuid) {
        setReactivationDraft(null);
        onClose();
      }
      toast({ title: 'Crew Reactivated', description: 'The crew member has been reactivated.' });
    },
    onError: (error: Error) => {
      toast({ title: 'Reactivation failed', description: error.message, variant: 'destructive' });
    },
  });

  // Handle toggling isActive status
  const handleToggleActiveStatus = (newIsActive: boolean) => {
    if (isCrewTerminated) {
      if (!canReactivate || reactivationMutation.isPending) return;
      const id = displayedCrewRef.current;
      if (!id) return;
      setIsStatusEditOpen(false);
      setReactivationDraft({ crewUuid: id, isActive: newIsActive, reason: '' });
      return;
    }
    // V2: Use crewUuid as the primary identifier
    const crewId = crewMember?.crewUuid || crewMember?.id || createdCrewId;
    if (crewId) {
      statusUpdateMutation.mutate({ id: crewId, data: { isActive: newIsActive } });
    }
    setIsStatusEditOpen(false);
  };

  const today = new Date();
  const todayDateString = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const canSaveNextAvailability = Boolean(tempNextAvailability)
    && isNextAvailabilityDraftValid
    && tempNextAvailability >= todayDateString;

  // Handle updating next availability date
  const handleUpdateNextAvailability = () => {
    if (!canSaveNextAvailability) return;
    // V2: Use crewUuid as the primary identifier
    const crewId = crewMember?.crewUuid || crewMember?.id || createdCrewId;
    if (crewId && tempNextAvailability) {
      statusUpdateMutation.mutate({ id: crewId, data: { nextAvailability: tempNextAvailability } });
    }
    setIsNextAvailabilityEditOpen(false);
    setTempNextAvailability('');
  };

  // Handle updating date of recruitment (mirrors Next Availability pattern)
  const handleUpdateRecruitmentDate = async () => {
    if (!tempRecruitmentDate) return;
    // V2: Use crewUuid as the primary identifier. For manually added crew that
    // have not been persisted yet, hold the date locally; create the crew only
    // when both First Name and Date of Recruitment are present.
    let crewId = crewMember?.crewUuid || crewMember?.id || createdCrewId;
    if (!crewId) {
      // New unsaved crew: keep the date in the form (header now shows it)
      updateFormData('recruitmentDate', tempRecruitmentDate);
      setRecruitmentDateError('');
      if ((formData.firstName || '').trim()) {
        await ensureCrewExists(tempRecruitmentDate);
      } else {
        setFirstNameError('First name is required.');
        toast({
          title: "Validation Error",
          description: "Fill the First Name to create the crew record.",
          variant: "destructive",
        });
      }
      setIsRecruitmentDateEditOpen(false);
      setTempRecruitmentDate('');
      return;
    }
    // Existing saved crew: save the date to the server, but WITHOUT triggering
    // the full-profile refetch that would overwrite unsaved local edits.
    updateFormData('recruitmentDate', tempRecruitmentDate);   // date visible in header + validation passes
    setRecruitmentDateError('');
    try {
      const response = await apiRequest('PATCH', `/api/v2/crew-pool/crew/${crewId}`, { recruitmentDate: tempRecruitmentDate });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      // Refresh the crew list grid (safe — doesn't touch the open form)
      queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool', 'crew', 'list'] });
      // Mark the profile cache stale WITHOUT refetching now — fresh data loads
      // next time the form is opened; no reload = no wipe of unsaved edits
      queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool', 'crew', crewId, 'full-profile'], refetchType: 'none' });
      // Also mark the crew's broader caches (single crew, documents, visas, etc.)
      // stale without refetching now — same coverage as the old broad invalidation
      queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool', 'crew', crewId], refetchType: 'none' });
      queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool/crew', crewId, 'dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['/api/v2/crew-pool/crew', crewId, 'assignments'] });
      toast({
        title: "Status Updated",
        description: "Crew member status has been updated.",
        duration: 3000,
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: `Failed to update status: ${error.message}`,
        variant: "destructive",
        duration: 5000,
      });
    }
    setIsRecruitmentDateEditOpen(false);
    setTempRecruitmentDate('');
  };

  const handleSave = () => {
    if (isD3Blocked() || isBatchSavingRef.current) return;

    // Include the uploaded photo in the data to be saved
    const dataWithPhoto = { ...formData, uploadedPhoto: uploadedPhoto || null };
    
    // V2 uses crewUuid, fallback to id for compatibility
    const existingUuid = getEffectiveCrewUuid();
    
    if (existingUuid) {
      // Keep private particulars out of the operational update request.
      if (canEditCrewDatabase) {
        updateCrewMutation.mutate({ id: existingUuid, data: {
          firstName: formData.firstName,
          middleName: formData.middleName,
          familyName: formData.familyName,
          presentRank: formData.presentRank,
          nationality: formData.nationality,
          rankAppliedFor: formData.rankAppliedFor,
          vesselType: formData.vesselType,
          manningAgent: formData.manningAgent,
          crewPool: formData.crewPool,
          employeeId: formData.employeeId,
          empNo: (formData as any).empNo,
          recruitmentDate: formData.recruitmentDate,
          nextAvailability: formData.nextAvailability,
          uploadedPhoto: uploadedPhoto || null,
        } });
      }
      
      // V2: Also save section data to their respective tables
      // Personal Details (A1.1 fields like height, weight, DOB, languages, etc.)
      const personalDetailsData = {
        height: formData.heightCm,
        weight: formData.weightKg,
        bmi: formData.bmi,
        dob: formData.dateOfBirth,
        ageInYears: formData.ageInYears,
        placeOfBirthCity: formData.placeOfBirthCity,
        placeOfBirthCountry: formData.placeOfBirthCountry,
        nativeLanguage: formData.nativeLanguage,
        foreignLanguages: formData.foreignLanguages,
        englishProficiency: formData.englishProficiency,
        manningAgent: formData.manningAgent,
        crewPool: formData.crewPool,
      };
      if (canEditCrewDatabase || (canWritePersonal && personalProfileAllowed)) savePersonalDetailsMutationV2.mutate({ crewUuid: existingUuid,
        data: canWritePersonal && personalProfileAllowed ? personalDetailsData : {
          manningAgent:formData.manningAgent,crewPool:formData.crewPool,nextAvailability:formData.nextAvailability,
        } }, {
        onError: (err) => console.error('Personal Details Save Error:', err),
        onSuccess: () => {},
      });
      
      // Address (A1.2 fields)
      const addressData = {
        countryOfResidence: formData.countryOfResidence,
        nearestAirport: formData.nearestAirport,
        residentialAddressLine1: formData.residentialAddressLine1,
        residentialAddressLine2: formData.residentialAddressLine2,
        contactLandline: formData.contactLandline,
        mobile: formData.mobile,
        email: formData.email,
      };
      if (canWriteAddress && personalProfileAllowed) saveAddressMutationV2.mutate({ crewUuid: existingUuid, data: addressData });
      
      // Family Info (A1.3 fields)
      const familyInfoData = {
        maritalStatus: formData.maritalStatus,
        numberOfDependentChildren: formData.numberOfDependentChildren,
        fatherName: formData.fatherName,
        motherName: formData.motherName,
        spouseFirstName: formData.spouseFirstName,
        spouseMiddleName: formData.spouseMiddleName,
        spouseFamilyName: formData.spouseFamilyName,
        spouseDateOfBirth: formData.spouseDateOfBirth,
      };
      if (canWriteFamily && personalProfileAllowed) saveFamilyInfoMutationV2.mutate({ crewUuid: existingUuid, data: familyInfoData });
    } else {
      // Create new crew member via V2 API
      createCrewMutation.mutate(personalCanCreate ? dataWithPhoto : withoutPrivateCrewFields(dataWithPhoto));
    }
  };

  const isSaving = isBatchSaving || isCreatingCrew || createCrewMutation.isPending || updateCrewMutation.isPending || 
    savePersonalDetailsMutationV2.isPending || saveAddressMutationV2.isPending || saveFamilyInfoMutationV2.isPending;

  const handleCancel = () => {
    handleD3Close();
  };

  // Enhanced scroll detection for continuous scroll layout
  useEffect(() => {
    if (!isOpen) return;

    const observerOptions = {
      root: null,
      rootMargin: '-10% 0px -60% 0px', // More sensitive detection
      threshold: [0.1, 0.3, 0.5, 0.7] // Multiple thresholds for better detection
    };

    const observerCallback = (entries: IntersectionObserverEntry[]) => {
      // Find the section with the highest intersection ratio
      let maxRatio = 0;
      let mostVisibleSection = '';
      
      entries.forEach((entry) => {
        if (entry.isIntersecting && entry.intersectionRatio > maxRatio) {
          maxRatio = entry.intersectionRatio;
          const targetId = entry.target.getAttribute('data-section');
          if (targetId) {
            mostVisibleSection = targetId;
          }
        }
      });
      
      // Update active section only if we found a more visible section
      if (mostVisibleSection && mostVisibleSection !== activeSection) {
        setActiveSection(mostVisibleSection);
      }
    };

    const observer = new IntersectionObserver(observerCallback, observerOptions);

    const sectionRefMap: Record<string, React.RefObject<HTMLDivElement | null>> = {
      A: sectionARef, B: sectionBRef, C: sectionCRef,
      D: sectionDRef, E: sectionERef, F: sectionFRef, G: sectionGRef, H: sectionHRef,
    };
    sections.forEach((s) => {
      const ref = sectionRefMap[s.id];
      if (ref?.current) {
        observer.observe(ref.current);
      }
    });

    return () => {
      observer.disconnect();
    };
  }, [isOpen, activeSection, sections]);

  // Scroll to section functionality
  const scrollToSection = (sectionId: string) => {
    if (sectionId === "D3") {
      document.getElementById("crew-training-courses")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    let targetRef;
    switch (sectionId) {
      case 'A':
        targetRef = sectionARef;
        break;
      case 'B':
        targetRef = sectionBRef;
        break;
      case 'C':
        targetRef = sectionCRef;
        break;
      case 'D':
        targetRef = sectionDRef;
        break;
      case 'E':
        targetRef = sectionERef;
        break;
      case 'F':
        targetRef = sectionFRef;
        break;
      case 'G':
        targetRef = sectionGRef;
        break;
      case 'H':
        targetRef = sectionHRef;
        break;
      default:
        return;
    }
    
    if (targetRef.current) {
      targetRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'start'
      });
    }
  };

  useEffect(() => {
    if (isOpen && (initialSection || highlightDocUuid || highlightVisaUuid)) {
      const partCRestricted = !canViewSection('C') || detailedCrewData?.travelIdAccess === "Restricted";
      if (partCRestricted && (initialSection === 'C' || highlightDocUuid || highlightVisaUuid)) {
        const t = setTimeout(() => { scrollToSection('C'); }, 300);
        return () => clearTimeout(t);
      }
      const t = setTimeout(() => {
        const selector = highlightDocUuid
          ? `[data-doc-uuid="${highlightDocUuid}"]`
          : highlightVisaUuid
            ? `[data-visa-uuid="${highlightVisaUuid}"]`
            : null;
        const row = selector ? document.querySelector<HTMLElement>(selector) : null;
        if (row) {
          row.scrollIntoView({ behavior: 'smooth', block: 'center' });
          row.style.transition = 'background-color 0.4s ease';
          row.style.backgroundColor = '#f3f4f6'; // same light grey as the hover effect
          setTimeout(() => { row.style.backgroundColor = ''; }, 1400);
        } else if (initialSection) {
          scrollToSection(initialSection); // fallback: today's behavior
        }
      }, 500);
      return () => clearTimeout(t);
    }
  }, [isOpen, initialSection, highlightDocUuid, highlightVisaUuid, canViewSection, detailedCrewData?.travelIdAccess]);

  if (!isOpen) return null;
  if((briefingSubmissionUuid||debriefingSubmissionUuid)&&!canViewSection("G"))
    return <div className="fixed inset-0 z-[100] bg-background p-8"><button onClick={()=>{setBriefingSubmissionUuid(null);setDebriefingSubmissionUuid(null);}}>Back</button>
      <p data-testid="live-briefing-restricted">{briefingPermissionsReady||myBriefingPermissionsQuery.isError?"Restricted":"Verifying Part G access…"}</p></div>;
  if (briefingSubmissionUuid) {
    return <div className="fixed inset-0 z-[100] overflow-auto bg-background">
      <BriefingLiveSubmissionHost submissionUuid={briefingSubmissionUuid} onBack={() => setBriefingSubmissionUuid(null)}
        crewActionRights={{create:sectionWriteRight("G","create"),edit:sectionWriteRight("G","edit"),delete:sectionWriteRight("G","delete")}}/>
    </div>;
  }
  if (debriefingSubmissionUuid) {
    return <div className="fixed inset-0 z-[100] overflow-auto bg-background">
      <DebriefingLiveSubmissionHost submissionUuid={debriefingSubmissionUuid} onBack={() => setDebriefingSubmissionUuid(null)}
        crewActionRights={{create:sectionWriteRight("G","create"),edit:sectionWriteRight("G","edit"),delete:sectionWriteRight("G","delete")}}/>
    </div>;
  }

  if (isD3Blocked()) {
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[200] p-4">
        <div
          className="bg-white rounded-lg w-full max-w-lg p-6 space-y-4"
          role="dialog"
          aria-modal="true"
          aria-label="Loading crew information"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold">Crew information</h2>
            <Button
              variant="outline"
              onClick={handleD3Close}
              data-testid="button-close"
            >
              Close
            </Button>
          </div>

          <label className="block text-sm font-medium">
            Selected crew
            <select
              className="mt-1 block w-full rounded-md border p-2"
              value={crewUuid || ''}
              onChange={event => {
                const selected = allCrewMembers.find(
                  member =>
                    (member.crewUuid || member.id) === event.target.value,
                );

                if (selected) handleCrewMemberSelection(selected);
              }}
            >
              <option value="" disabled>New crew member</option>
              {allCrewMembers.map(member => (
                <option
                  key={member.crewUuid || member.id}
                  value={member.crewUuid || member.id}
                >
                  {[member.firstName, member.middleName, member.familyName]
                    .map((part) => (part ?? '').trim())
                    .filter(Boolean)
                    .join(' ')}
                </option>
              ))}
            </select>
          </label>

          {d3HandoffError ? (
            <>
              <p role="alert" className="text-sm text-red-600">
                {d3HandoffError}
              </p>
              <Button
                onClick={() => setD3Retry(value => value + 1)}
                data-testid="button-retry-crew-profile"
              >
                Retry profile load
              </Button>
            </>
          ) : (
            <p role="status" className="text-sm text-gray-600">
              {d3FirstCreates.pending().length > 0
                ? 'Finishing the previous Save before loading this crew.'
                : 'Loading the selected crew profile.'}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[200] p-2 sm:p-4">
      <div className="bg-white rounded-lg w-full max-w-none 2xl:max-w-[95vw] h-[calc(100vh-1rem)] sm:h-[calc(100vh-2rem)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="sticky top-0 bg-white border-b p-2 sm:p-3 lg:p-4 flex items-center justify-between">
          <div className="flex min-w-0 items-center gap-1 sm:gap-2 lg:gap-4">
            <Button variant="ghost" size="icon" onClick={handleD3Close} data-testid="button-close" className="shrink-0">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="relative min-w-0">
              <button
                type="button"
                onClick={(e) => {
                  if (!showCrewDropdown) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setDropdownPosition({
                      top: rect.bottom + window.scrollY + 8,
                      left: rect.left + window.scrollX
                    });
                  }
                  setShowCrewDropdown(!showCrewDropdown);
                }}
                ref={dropdownButtonRef}
                className="flex max-w-full items-center gap-2 text-sm sm:text-lg lg:text-xl font-bold truncate hover:text-blue-600 transition-colors"
                data-testid="button-crew-dropdown"
              >
                <span className="truncate">
                  {crewMember
                    ? [crewMember.firstName, crewMember.middleName, crewMember.familyName]
                        .map((part) => (part ?? '').trim())
                        .filter(Boolean)
                        .join(' ') + `, ${normalizeRank(crewMember.presentRank || '') || 'Crew Member'}`
                    : [formData.firstName, formData.middleName, formData.familyName]
                        .some((part) => (part ?? '').trim().length > 0)
                      ? [formData.firstName, formData.middleName, formData.familyName]
                          .map((part) => (part ?? '').trim())
                          .filter(Boolean)
                          .join(' ') + (formData.presentRank ? `, ${normalizeRank(formData.presentRank) || formData.presentRank}` : '')
                      : 'Crew Member'}
                </span>
                <ChevronDown className="h-4 w-4 flex-shrink-0" />
              </button>
              
              {showCrewDropdown && createPortal(
                <>
                  <div 
                    className="fixed inset-0 z-[999]" 
                    onClick={() => setShowCrewDropdown(false)}
                    data-testid="dropdown-overlay"
                  />
                  <div 
                    className="fixed w-80 bg-white border border-gray-200 rounded-lg shadow-lg z-[1000] max-h-64 overflow-y-auto"
                    style={{
                      top: `${dropdownPosition.top}px`,
                      left: `${dropdownPosition.left}px`,
                    }}
                  >
                    {allCrewMembers.length > 0 ? (
                      allCrewMembers.map((member) => (
                        <button
                          key={member.id}
                          type="button"
                          onClick={() => handleCrewMemberSelection(member)}
                          className={`w-full text-left px-4 py-3 hover:bg-gray-50 border-b border-gray-100 last:border-b-0 transition-colors ${
                            crewMember?.id === member.id ? 'bg-blue-50 text-blue-700' : 'text-gray-700'
                          }`}
                          data-testid={`option-crew-${member.id}`}
                        >
                          <div className="flex justify-between items-center">
                            <div>
                              <div className="font-medium">
                                {[member.firstName, member.middleName, member.familyName]
                                  .map((part) => (part ?? '').trim())
                                  .filter(Boolean)
                                  .join(' ')}
                              </div>
                              <div className="text-sm text-gray-500">
                                {normalizeRank(member.presentRank || '') || member.presentRank} • {member.empNo}
                              </div>
                            </div>
                            {crewMember?.id === member.id && (
                              <div className="text-blue-600 text-sm">Current</div>
                            )}
                          </div>
                        </button>
                      ))
                    ) : (
                      <div className="px-4 py-3 text-gray-500 text-sm">
                        No crew members available
                      </div>
                    )}
                  </div>
                </>,
                document.body
              )}
            </div>
          </div>
          <div className="flex shrink-0 gap-1 sm:gap-2">
            <Button 
              variant="outline" 
              size="sm"
              className="items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-white border-gray-300 text-gray-700 shadow-sm hover:bg-gray-50 h-8 rounded-md px-3 text-xs hidden sm:flex"
              onClick={handleExport}
              data-testid="button-export"
            >
              <FileText className="h-4 w-4 mr-2" />
              Export
            </Button>
            <Button 
              variant="outline" 
              size="sm"
              className="items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 text-primary-foreground shadow hover:bg-primary/90 h-8 rounded-md px-3 text-xs hidden sm:flex bg-[#5fa5fa]"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={handleSaveDraft}
              disabled={
                vesselActor ||
                isSaving ||
                isCrewTerminated ||
                isD3Blocked() ||
                d3PendingDeleteCount > 0
              }
              data-testid="button-save-draft"
            >
              <Save className="h-4 w-4 mr-2" />
              {isSaving ? 'Saving...' : 'Save'}
            </Button>
            <Button 
              variant="outline" 
              size="sm"
              className="sm:hidden"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={handleSaveDraft}
              disabled={
                vesselActor ||
                isSaving ||
                isCrewTerminated ||
                isD3Blocked() ||
                d3PendingDeleteCount > 0
              }
              data-testid="button-save-draft-mobile"
            >
              <Save className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Mobile Horizontal Stepper */}
        <div className="block sm:hidden bg-white border-b px-4 py-3">
          <nav className="flex justify-center space-x-4">
            {sections.map((section, index) => {
              const isActive = activeSection === section.id;
              
              return (
                <div key={section.id} className="flex items-center">
                  <button
                    type="button"
                    onClick={() => scrollToSection(section.id)}
                    className="flex items-center justify-center"
                    data-testid={`button-step-mobile-${section.id}`}
                  >
                    <span 
                      className={`flex items-center justify-center w-8 h-8 rounded-full text-sm font-semibold shrink-0 ${
                        isActive 
                          ? "bg-blue-600 text-white" 
                          : "bg-gray-600 text-white"
                      }`}
                    >
                      {section.number}
                    </span>
                  </button>
                  {index < sections.length - 1 && (
                    <div className="w-8 h-0.5 bg-gray-300 mx-2"></div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        <div className="flex h-full overflow-hidden bg-[#f9fafb]">
          {/* Left Sidebar - Photo + Enhanced Stepper (Hidden on Mobile) */}
          <aside className="hidden sm:block sticky top-0 self-start basis-16 md:basis-40 lg:basis-44 shrink-0 bg-gray-50 border-r overflow-y-auto">
            {/* Photo Upload Section */}
            <fieldset disabled={isCrewTerminated} className={isCrewTerminated ? 'terminated-lock' : ''}>
            {renderSidebarPhotoUpload()}
            
            {/* Crew Pool Dropdown */}
            <div className="px-3 pt-3">
              <Select 
                value={formData.crewPool} 
                onValueChange={(value) => updateFormData('crewPool', value)}
              >
                <SelectTrigger className="w-full text-xs" data-testid="select-sidebar-crew-pool">
                  <SelectValue placeholder="Crew Pool" />
                </SelectTrigger>
                <SelectContent className="max-h-[200px]">
                  {withLegacyCrewPool(crewPoolOptions, formData.crewPool).map((pool: any) => (
                    <SelectItem key={pool.id} value={pool.name} data-testid={`crew-pool-option-${pool.id}`}>
                      {pool.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            </fieldset>
            
            {/* Stepper Navigation */}
            <div className="p-3">
              <nav className="space-y-1">
                {sections.map((section, index) => {
                  const isActive = activeSection === section.id;
                  const isCompleted = false; // You can add completion logic here
                  
                  return (
                    <div key={section.id} className="relative">
                      <button
                        type="button"
                        onClick={() => scrollToSection(section.id)}
                        className={`group flex items-center w-full px-2 py-2 rounded-md transition-all border-l-4 min-h-[3rem] ${
                          isActive 
                            ? "bg-blue-50 border-blue-600 text-blue-700" 
                            : "border-transparent hover:bg-gray-100 text-gray-700"
                        }`}
                        aria-current={isActive ? "step" : undefined}
                        data-testid={`button-step-${section.id}`}
                      >
                        <span 
                          className={`flex items-center justify-center w-7 h-7 rounded-full text-xs font-semibold shrink-0 ${
                            isActive 
                              ? "bg-blue-600 text-white" 
                              : "bg-gray-600 text-white"
                          }`}
                        >
                          {section.number}
                        </span>
                        <span 
                          className="hidden xl:block ml-2 text-left text-xs leading-tight flex-1"
                          data-testid={`text-step-title-${section.id}`}
                          title={section.title}
                          style={{ 
                            wordBreak: 'break-word',
                            lineHeight: '1.2',
                            maxWidth: '6.5rem',
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden'
                          }}
                        >
                          {section.title}
                        </span>
                      </button>
                      {index < sections.length - 1 && (
                        <div className="absolute left-7 top-12 w-0.5 h-3 bg-gray-300"></div>
                      )}
                    </div>
                  );
                })}
              </nav>
            </div>
          </aside>
          
          {/* Main Content Area - Continuous Scroll */}
          <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-2 sm:p-3 lg:p-4 bg-[#f9fafb]">
            <div className="space-y-6">
            {/* A - Dashboard */}
            {canViewSection('A') && !dashboardServerRestricted ? (
            <Card className="bg-white border border-gray-200 shadow-sm" ref={sectionARef} data-section="A">
              <CardContent className="p-3 sm:p-4 lg:p-6">
                {renderDashboard()}
              </CardContent>
            </Card>
            ) : (
            <Card className="bg-white border border-gray-200 shadow-sm" ref={sectionARef} data-section="A" data-testid="part-a-restricted">
              <CardContent className="p-3 sm:p-4 lg:p-6 space-y-4">
                <div className="pb-2">
                  <h2 className="text-xl font-semibold mb-1" style={{ color: '#16569e' }}>Part A - Dashboard</h2>
                  <p className="text-sm text-gray-500">Restricted</p>
                </div>
                {isCrewTerminated && canReactivate && renderStatusCard()}
              </CardContent>
            </Card>
            )}
            <fieldset disabled={isCrewTerminated} className={`space-y-6 ${isCrewTerminated ? 'terminated-lock' : ''}`}>
            {/* B - Seafarers' Particulars (always visible) */}
            <Card className="bg-white border border-gray-200 shadow-sm" ref={sectionBRef} data-section="B">
              <CardContent className="p-3 sm:p-4 lg:p-6">
                <div className="pb-4 mb-6">
                  <div className="flex justify-between items-start gap-4">
                    <div>
                      <h2 className="text-xl font-semibold mb-2" style={{ color: '#16569e' }}>Part B Seafarers' Particulars</h2>
                      <div style={{ color: '#16569e' }} className="text-sm">Enter details as applicable</div>
                    </div>
                    <div className="text-right space-y-1">
                      {formData.employeeId && (
                        <div>
                          <span className="text-sm text-gray-500">Crew ID:</span>
                          <span className="ml-2 text-base font-medium" style={{ color: '#16569e' }} data-testid="text-crew-id">{formData.employeeId}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-end">
                        <span className="text-sm text-gray-500">Date of Recruitment: <span className="text-red-500">*</span></span>
                        <span className="ml-2 text-base font-medium" style={{ color: '#16569e' }} data-testid="text-recruitment-date">
                          {formData.recruitmentDate ? formatDate(formData.recruitmentDate) : '—'}
                        </span>
                        {canEditSection('B') && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-5 w-5 ml-2"
                            onClick={() => {
                              setTempRecruitmentDate(formData.recruitmentDate || '');
                              setIsRecruitmentDateEditOpen(true);
                            }}
                            data-testid="button-edit-recruitment-date"
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                      {recruitmentDateError && (
                        <p className="text-xs text-red-500" data-testid="text-recruitment-date-error">{recruitmentDateError}</p>
                      )}
                    </div>
                  </div>
                  <div className="w-full h-0.5 mt-2" style={{ backgroundColor: '#16569e' }}></div>
                </div>
                <div className="space-y-6">
                  <div className="space-y-6">
                    <div>
                      {sectionControls('B', renderA11GeneralParticulars())}
                    </div>
                    <div>
                      {renderA12AddressContact()}
                    </div>
                  </div>
                  <div>
                    {renderA13FamilyNOK()}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* C - Travel & ID Documents */}
            {canViewSection('C') && detailedCrewData?.travelIdAccess !== "Restricted" ? (
            <Card className="bg-white border border-gray-200 shadow-sm" ref={sectionCRef} data-section="C">
              <CardContent className="p-3 sm:p-4 lg:p-6">
                <div className="pb-4 mb-6">
                  <h2 className="text-xl font-semibold mb-2" style={{ color: '#16569e' }}>Part C - Travel & ID Documents</h2>
                  <div style={{ color: '#16569e' }} className="text-sm">Add from the list all applicable identification & travel documents</div>
                  <div className="w-full h-0.5 mt-2" style={{ backgroundColor: '#16569e' }}></div>
                </div>
                <div className="space-y-6">
                  {sectionControls('C', renderA21TravelDocs(), formData.documents)}
                  {sectionControls('C', renderA22Visas(), formData.visas)}
                </div>
              </CardContent>
            </Card>
            ) : (detailedCrewData?.travelIdAccess === "Restricted" || initialSection === 'C' || highlightDocUuid || highlightVisaUuid) ? (
            <Card className="bg-white border border-gray-200 shadow-sm" ref={sectionCRef} data-section="C" data-testid="part-c-restricted">
              <CardContent className="p-3 sm:p-4 lg:p-6">
                <div className="pb-4 mb-4">
                  <h2 className="text-xl font-semibold mb-2" style={{ color: '#16569e' }}>Part C - Travel & ID Documents</h2>
                  <div className="w-full h-0.5 mt-2" style={{ backgroundColor: '#16569e' }}></div>
                </div>
                <div className="text-sm text-gray-600">Restricted</div>
              </CardContent>
            </Card>
            ) : null}

            {/* D - Training & Certificates */}
            {canViewSection('D') && (
            <Card className="bg-white border border-gray-200 shadow-sm" ref={sectionDRef} data-section="D">
              <CardContent className="p-3 sm:p-4 lg:p-6">
                <div className="pb-4 mb-6">
                  <h2 className="text-xl font-semibold mb-2" style={{ color: '#16569e' }}>Part D - Training & Certificates</h2>
                  <div style={{ color: '#16569e' }} className="text-sm">Add Education, Competency & Training Information</div>
                  <div className="w-full h-0.5 mt-2" style={{ backgroundColor: '#16569e' }}></div>
                </div>
                <div className="space-y-6">
                  {sectionControls('D', renderA31Education(), formData.education)}
                  {sectionControls('D', renderA32LicenseDCE(), formData.licenses)}
                  {sectionControls('D', renderA33TrainingCourse(), formData.trainingCourses)}
                </div>
              </CardContent>
            </Card>
            )}

            {/* E - Sea Service */}
            {canViewSection('E') && (
            <Card className="min-w-0 bg-white border border-gray-200 shadow-sm" ref={sectionERef} data-section="E">
              <CardContent className="min-w-0 p-3 sm:p-4">
                <div className="pb-4 mb-6">
                  <h2 className="text-xl font-semibold mb-2" style={{ color: '#16569e' }}>Part E - Sea Service</h2>
                  <div style={{ color: '#16569e' }} className="text-sm">Add Sea service details, latest on top</div>
                  <div className="w-full h-0.5 mt-2" style={{ backgroundColor: '#16569e' }}></div>
                </div>
                <div className="space-y-6">
                  {sectionControls('E', renderE1CurrentCompanySeaService(), formData.currentCompanySeaService)}
                  {sectionControls('E', renderE2ExternalSeaService(), formData.externalSeaService)}
                </div>
              </CardContent>
            </Card>
            )}

            {/* F - Medical Records */}
            {canViewSection('F') && (
            <Card className="bg-white border border-gray-200 shadow-sm" ref={sectionFRef} data-section="F">
              <CardContent className="p-3 sm:p-4 lg:p-6">
                <div className="pb-4 mb-6">
                  <h2 className="text-xl font-semibold mb-2" style={{ color: '#16569e' }}>Part F - Medical Records</h2>
                  <div style={{ color: '#16569e' }} className="text-sm">Add medical record details, latest on top</div>
                  <div className="w-full h-0.5 mt-2" style={{ backgroundColor: '#16569e' }}></div>
                </div>
                <div className="space-y-6">
                  {renderF1PreJoiningMedicals()}
                  {renderF2DoctorVisits()}
                </div>
              </CardContent>
            </Card>
            )}

            {/* G - Briefing & De briefing */}
            {!canViewSection('G')&&<Card className="border bg-gray-50" ref={sectionGRef} data-section="G">
              <CardContent className="p-4"><h2>Part G — Briefing &amp; debriefing</h2>
                <p data-testid="briefing-restricted">{briefingPermissionsReady||myBriefingPermissionsQuery.isError?"Restricted":"Verifying Part G access…"}</p>
              </CardContent>
            </Card>}
            {canViewSection('G') && (
            <Card className="bg-white border border-gray-200 shadow-sm" ref={sectionGRef} data-section="G">
              <CardContent className="p-3 sm:p-4 lg:p-6">
                <div className="pb-4 mb-6">
                  <h2 className="text-xl font-semibold mb-2" style={{ color: '#16569e' }}>Part G - Briefing, Debriefing &amp; Other Forms</h2>
                  <div style={{ color: '#16569e' }} className="text-sm">Add briefing &amp; debriefing records</div>
                  <div className="w-full h-0.5 mt-2" style={{ backgroundColor: '#16569e' }}></div>
                </div>
                <div className="space-y-6">
                  {sectionControls('G', renderG1Briefing(), formData.briefings)}
                  {sectionControls('G', renderG2DeBriefing(), formData.debriefings)}
                  <CrewCompanyFormsHistory
                    crewUuid={crewUuid || undefined}
                    assignments={crewAssignmentsData}
                    assignmentHistoryLoading={assignmentHistoryLoading}
                    assignmentHistoryError={assignmentHistoryError?.message}
                  />
                </div>
              </CardContent>
            </Card>
            )}
            </fieldset>
            {crewUuid && canViewSection('H') && (
              <div ref={sectionHRef} data-section="H" className="mt-6">
                <CrewInternalRecords crewUuid={crewUuid} />
              </div>
            )}
            </div>
          </div>
        </div>
      </div>
      
      {/* Status Edit Dialog - Toggle Active/Inactive */}
      <Dialog open={isStatusEditOpen} onOpenChange={setIsStatusEditOpen}>
        <DialogContent className="sm:max-w-[350px]">
          <DialogHeader>
            <DialogTitle>Change Status</DialogTitle>
          </DialogHeader>
          <div className="py-4 space-y-3">
            <p className="text-sm text-gray-600 mb-4">
              Toggle between Active and Inactive status. Active crew members can be "On Board" (on vessel) or "On Leave" (not on vessel).
            </p>
            <Button
              variant={!isCrewTerminated && statusData?.isActive !== false ? "default" : "outline"}
              className="w-full justify-start"
              onClick={() => handleToggleActiveStatus(true)}
              data-testid="button-set-active"
            >
              <div className="w-3 h-3 rounded-full bg-green-500 mr-3"></div>
              {isCrewTerminated ? 'Active (On Leave)' : 'Active (On Board / On Leave)'}
            </Button>
            <Button
              variant={!isCrewTerminated && statusData?.isActive === false ? "default" : "outline"}
              className="w-full justify-start"
              disabled={isCheckingStatus}
              onClick={async () => {
                if (!(await ensureNotOnBoard('Inactive'))) return;
                handleToggleActiveStatus(false);
              }}
              data-testid="button-set-inactive"
            >
              <div className="w-3 h-3 rounded-full bg-gray-500 mr-3"></div>
              Inactive
            </Button>
            {!isCrewTerminated && <Button
              variant="outline"
              className="w-full justify-start"
              disabled={isCheckingStatus}
              onClick={async () => {
                if (!(await ensureNotOnBoard('Terminated'))) return;
                setIsStatusEditOpen(false);
                setTerminationDraft(initialTerminationDraft);
                setIsTerminateOpen(true);
              }}
              data-testid="button-open-terminate-employment"
            >
              <div className="w-3 h-3 rounded-full bg-orange-500 mr-3"></div>
              Terminate Employment
            </Button>}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={reactivationDraft !== null} onOpenChange={(open) => {
        if (!open && !reactivationMutation.isPending) setReactivationDraft(null);
      }}>
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader><DialogTitle>Reason of Reactivation</DialogTitle></DialogHeader>
          <label htmlFor="reactivation-reason" className="text-sm">Reason (optional)</label>
          <Textarea id="reactivation-reason" value={reactivationDraft?.reason || ''}
            disabled={reactivationMutation.isPending}
            onChange={(event) => setReactivationDraft(draft => draft ? { ...draft, reason: event.target.value } : null)}
            data-testid="input-reactivation-reason" />
          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" className="bg-white"
              disabled={reactivationMutation.isPending}
              onClick={() => setReactivationDraft(null)}>Cancel</Button>
            <Button type="button" className="bg-green-600 hover:bg-green-700"
              disabled={!canReactivate || !reactivationDraft || reactivationMutation.isPending}
              onClick={() => { if (canReactivate && reactivationDraft) reactivationMutation.mutate(reactivationDraft); }}
              data-testid="button-confirm-reactivation">
              {reactivationMutation.isPending ? 'Reactivating...' : 'Reactivate'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* On Board guard popup — blocks Inactive/Terminate for signed-on crew */}
      <AlertDialog open={!!onBoardBlockMsg} onOpenChange={(open) => { if (!open) setOnBoardBlockMsg(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Action not allowed</AlertDialogTitle>
            <AlertDialogDescription>{onBoardBlockMsg}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => setOnBoardBlockMsg(null)} data-testid="button-close-onboard-block">
              OK
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Terminate Employment Dialog */}
      <Dialog
        open={isTerminateOpen}
        onOpenChange={(open) => {
          setIsTerminateOpen(open);
          if (!open) setTerminationDraft(initialTerminationDraft);
        }}
      >
        <DialogContent className="sm:max-w-[560px]" data-testid="dialog-terminate-employment">
          <DialogHeader>
            <DialogTitle>Terminate Employment</DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-xs text-gray-600">Termination Date</Label>
                <FormattedDateInput
                  value={terminationDraft.terminationDate}
                  onChange={(e) => setTerminationDraft(prev => ({ ...prev, terminationDate: e.target.value }))}
                  className="mt-1"
                  data-testid="input-termination-date"
                />
              </div>
              <div>
                <Label className="text-xs text-gray-600">Termination Initiated by</Label>
                <Select
                  value={terminationDraft.initiatedBy}
                  onValueChange={(value) => setTerminationDraft(prev => ({ ...prev, initiatedBy: value as TerminationInitiatedBy }))}
                >
                  <SelectTrigger className="mt-1" data-testid="select-termination-initiated-by">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {TERMINATION_INITIATED_BY.map((v) => (
                      <SelectItem key={v} value={v}>{TERMINATION_INITIATED_BY_LABELS[v]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs text-gray-600">Reason for Termination</Label>
                <Select
                  value={terminationDraft.reason}
                  onValueChange={(value) => setTerminationDraft(prev => ({ ...prev, reason: value }))}
                >
                  <SelectTrigger className="mt-1" data-testid="select-termination-reason">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {TERMINATION_REASONS.map((v) => (
                      <SelectItem key={v} value={v}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs text-gray-600">Termination Category</Label>
                <Select
                  value={terminationDraft.category}
                  onValueChange={(value) => setTerminationDraft(prev => ({ ...prev, category: value as TerminationCategory }))}
                >
                  <SelectTrigger className="mt-1" data-testid="select-termination-category">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {TERMINATION_CATEGORIES.map((v) => (
                      <SelectItem key={v} value={v}>{TERMINATION_CATEGORY_LABELS[v]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={terminationDraft.notForHire}
                    onCheckedChange={(checked) => setTerminationDraft(prev => ({ ...prev, notForHire: checked === true }))}
                    data-testid="checkbox-not-for-hire"
                  />
                  <span className="text-sm font-medium text-red-500">Not for Hire</span>
                </label>
              </div>
            </div>
            <div>
              <Label className="text-xs text-gray-600">Comments</Label>
              <Textarea
                value={terminationDraft.comments}
                onChange={(e) => setTerminationDraft(prev => ({ ...prev, comments: e.target.value }))}
                rows={4}
                className="mt-1 resize-none"
                data-testid="textarea-termination-comments"
              />
            </div>
          </div>
          <DialogFooter className="flex !justify-between items-center sm:!justify-between">
            <div className="text-xs text-gray-500" data-testid="text-termination-submitted-by">
              {(() => {
                const dateStr = formatDateFns(new Date(), 'dd/MM/yyyy');
                const who = [submittedByName, submittedByRoleResolved].filter(Boolean).join(', ');
                return who ? `Submitted by: ${who} on ${dateStr}` : `Submitted on ${dateStr}`;
              })()}
            </div>
            <Button
              className="h-8 px-6 bg-[#5dc86f] hover:bg-[#218838] text-white"
              disabled={
                !terminationDraft.initiatedBy ||
                !terminationDraft.reason ||
                !terminationDraft.category ||
                terminateEmploymentMutationV2.isPending
              }
              onClick={async () => {
                if (!terminationDraft.initiatedBy || !terminationDraft.reason || !terminationDraft.category) {
                  return;
                }
                if (!crewUuid) {
                  toast({
                    title: "Cannot terminate",
                    description: "Crew member must be saved before termination.",
                    variant: "destructive",
                    duration: 3000,
                  });
                  return;
                }
                try {
                  // Use the same resolved identity values shown in the footer
                  // so the saved record matches what the user saw at submit time.
                  await terminateEmploymentMutationV2.mutateAsync({
                    crewUuid: String(crewUuid),
                    payload: {
                      terminationDate: terminationDraft.terminationDate || null,
                      initiatedBy: terminationDraft.initiatedBy,
                      reason: terminationDraft.reason,
                      category: terminationDraft.category,
                      notForHire: terminationDraft.notForHire,
                      comments: terminationDraft.comments || null,
                      submittedByUserId: submitter.userId || null,
                      submittedByName: submittedByName || null,
                      submittedByRole: submittedByRoleResolved || null,
                    },
                  });
                  toast({
                    title: "Employment terminated",
                    description: "Crew member moved to Terminated tab.",
                    duration: 3000,
                  });
                  setIsTerminateOpen(false);
                  setTerminationDraft(initialTerminationDraft);
                  handleD3Close();
                } catch (err: any) {
                  toast({
                    title: "Failed to terminate employment",
                    description: err?.message || "An unexpected error occurred.",
                    variant: "destructive",
                    duration: 4000,
                  });
                }
              }}
              data-testid="button-submit-termination"
            >
              {terminateEmploymentMutationV2.isPending ? 'Submitting…' : 'Submit'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Next Availability Edit Dialog */}
      <Dialog open={isNextAvailabilityEditOpen} onOpenChange={setIsNextAvailabilityEditOpen}>
        <DialogContent className="sm:max-w-[350px]">
          <DialogHeader>
            <DialogTitle>Set Next Availability</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <label className="text-sm font-medium text-gray-700">Next Availability Date</label>
            <FormattedDateInput
              value={tempNextAvailability}
              onChange={(e) => setTempNextAvailability(e.target.value)}
              className="mt-1"
              min={todayDateString}
              minDateErrorMessage="Next Availability Date cannot be before today"
              onDraftValidityChange={setIsNextAvailabilityDraftValid}
              data-testid="input-next-availability"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsNextAvailabilityEditOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleUpdateNextAvailability} disabled={!canSaveNextAvailability}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isRecruitmentDateEditOpen} onOpenChange={setIsRecruitmentDateEditOpen}>
        <DialogContent className="sm:max-w-[350px]">
          <DialogHeader>
            <DialogTitle>Set Date of Recruitment</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <label className="text-sm font-medium text-gray-700">Date of Recruitment</label>
            <FormattedDateInput
              value={tempRecruitmentDate}
              onChange={(e) => setTempRecruitmentDate(e.target.value)}
              className="mt-1"
              max={todayStr}
              data-testid="input-recruitment-date"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsRecruitmentDateEditOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleUpdateRecruitmentDate} disabled={!tempRecruitmentDate}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* License Selection Dialog - Add from Database */}
      <LicenseSelectionDialog
        open={isLicenseDialogOpen}
        onClose={() => setIsLicenseDialogOpen(false)}
        onConfirm={addLicensesFromDatabase}
        existingLicenseIds={formData.licenses.filter(l => !l.archivedAt).map(l => l.licenseId).filter(Boolean)}
      />
      
      {/* Training Course Selection Dialog - Add from Database */}
      <TrainingCourseSelectionDialog
        open={isTrainingDialogOpen}
        onClose={() => setIsTrainingDialogOpen(false)}
        onConfirm={addTrainingCoursesFromDatabase}
        existingCourseIds={formData.trainingCourses.map(c => c.courseId).filter((id): id is string => Boolean(id))}
        existingCourseNames={formData.trainingCourses.map(c => c.trainingCourse)}
      />
      
      {/* Travel Document Selection Dialog - Add from Database */}
      <TravelDocumentSelectionDialog
        open={isTravelDocDialogOpen}
        onClose={() => setIsTravelDocDialogOpen(false)}
        onConfirm={addTravelDocsFromDatabase}
        existingDocumentIds={formData.documents.map(d => d.documentId).filter(Boolean)}
      />
      
      {/* Visa Selection Dialog - Add from Database */}
      <VisaSelectionDialog
        open={isVisaDialogOpen}
        onClose={() => setIsVisaDialogOpen(false)}
        onConfirm={addVisasFromDatabase}
        existingCountryIds={formData.visas.flatMap(v => [v.countryId, v.issuingCountry]).filter(Boolean)}
      />

      <VesselSearchDialog
        open={isVesselSearchDialogOpen}
        onOpenChange={setIsVesselSearchDialogOpen}
        onSelectVessel={addExternalSeaServiceFromVessel}
      />
      
      {/* File Attachment Dialog */}
      <FileAttachmentDialog
        open={attachmentDialog.open &&
          (attachmentDialog.section === 'doctorVisit' ? medicalDoctorVisitsView :
            attachmentDialog.section !== 'preJoiningMedical' || medicalClinicalView)}
        onOpenChange={(open) => setAttachmentDialog(prev => ({ ...prev, open }))}
        attachments={getAttachmentsForItem()}
        onAttachmentsChange={updateAttachments}
        title="Attachments"
        canAdd={attachmentDialog.section === 'preJoiningMedical' || attachmentDialog.section === 'doctorVisit'
          ? canMedicalAction(attachmentDialog.section === 'doctorVisit' ? 'doctorVisits' : 'clinical', 'create') && !isBatchSaving
          : canCreateSection(({ document:'C', visa:'C', education:'D', license:'D', training:'D',
          seaService:'E', currentSeaService:'E', externalSeaService:'E', preJoiningMedical:'F',
          doctorVisit:'F', briefing:'G', debriefing:'G' })[attachmentDialog.section])}
        canDelete={attachmentDialog.section === 'preJoiningMedical' || attachmentDialog.section === 'doctorVisit'
          ? canMedicalAction(attachmentDialog.section === 'doctorVisit' ? 'doctorVisits' : 'clinical', 'delete') && !isBatchSaving
          : canDeleteSection(({ document:'C', visa:'C', education:'D', license:'D', training:'D',
          seaService:'E', currentSeaService:'E', externalSeaService:'E', preJoiningMedical:'F',
          doctorVisit:'F', briefing:'G', debriefing:'G' })[attachmentDialog.section])}
        itemName={attachmentDialog.itemName}
      />
    </div>
  );
};

export default CrewInfoForm_v2;
