import type { CrewSectionKey } from "../../../shared/v2/crew-app/sections";
import type { CrewFieldValues, CrewSubmissionStoredFile } from "../../../shared/v2/crew-app/types";
import {
  CrewDocumentsRepository,
  CrewEducationRepository,
  CrewFamilyRepository,
  CrewLicensesRepository,
  CrewMembersRepository,
  CrewPersonalRepository,
  CrewTrainingRepository,
  CrewVisasRepository,
} from "../crew-pool/repositories";
import {
  crewCertificatesService,
  crewDocumentsService,
  crewEducationService,
  crewMedicalService,
  crewMembersService,
  crewProfileService,
  crewVisasService,
} from "../crew-pool/services";
import { assertProfileWrite, type ProfileWriteKind } from "../crew-pool/services/profileWriteValidation";
import { crewMobileRepository } from "../crew-mobile/repositories/crewMobileRepository";
import type { CrewLists } from "./crewLists";

const membersRepository = new CrewMembersRepository();
const personalRepository = new CrewPersonalRepository();
const familyRepository = new CrewFamilyRepository();
const documentsRepository = new CrewDocumentsRepository();
const visasRepository = new CrewVisasRepository();
const educationRepository = new CrewEducationRepository();
const licensesRepository = new CrewLicensesRepository();
const trainingRepository = new CrewTrainingRepository();

type SavedRow = object | undefined;

/**
 * The saved row a submission is about. Records are looked up among the crew member's own, so
 * another person's record is never found.
 */
export async function findSavedRow(section: CrewSectionKey, crewUuid: string, targetUuid: string | null): Promise<SavedRow> {
  switch (section) {
    case "particulars":
      return membersRepository.findByUuid(crewUuid);
    case "availability": {
      const crew = await membersRepository.findByUuid(crewUuid);
      const personal = await personalRepository.findPersonalDetailsByCrewUuid(crewUuid);
      return { nextAvailability: crew?.nextAvailability || personal?.nextAvailability };
    }
    case "contact":
      return personalRepository.findAddressByCrewUuid(crewUuid);
    case "family":
      return familyRepository.findFamilyInfoByCrewUuid(crewUuid);
    case "next-of-kin":
      return familyRepository.findNextOfKinByCrewUuid(crewUuid);
    case "children":
      return (await familyRepository.findChildrenByCrewUuid(crewUuid)).find((row) => row.childUuid === targetUuid);
    case "documents":
      return (await documentsRepository.findByCrewUuid(crewUuid)).find((row) => row.docUuid === targetUuid);
    case "visas": {
      const visa = (await visasRepository.findByCrewUuid(crewUuid)).find((row) => row.visaUuid === targetUuid);
      if (!visa) return undefined;
      // Older rows hold the country's uuid; the form and the office page work with its name.
      const countryName = await crewMobileRepository.countryNames([visa.countryUuid, visa.country]);
      return { ...visa, country: countryName(visa.countryUuid) ?? countryName(visa.country) };
    }
    case "education":
      return (await educationRepository.findByCrewUuid(crewUuid)).find((row) => row.eduUuid === targetUuid);
    case "licenses":
      return (await licensesRepository.findActiveByCrewUuid(crewUuid)).find((row) => row.licUuid === targetUuid);
    case "training":
      return (await trainingRepository.findByCrewUuid(crewUuid)).find((row) => row.trainUuid === targetUuid);
    case "medicals":
      return undefined;
  }
}

const PROFILE_RULES: Partial<Record<CrewSectionKey, ProfileWriteKind>> = {
  contact: "address",
  family: "family",
  "next-of-kin": "nok",
};

/** The same rules the Crew Info form is saved with. Throws a ZodError. */
export async function assertCrewPoolRules(section: CrewSectionKey, changes: CrewFieldValues, saved: SavedRow): Promise<void> {
  const kind = PROFILE_RULES[section];
  if (kind) await assertProfileWrite(kind, changes, saved ?? {});
}

interface ApplyInput {
  section: CrewSectionKey;
  crewUuid: string;
  targetUuid: string | null;
  values: CrewFieldValues;
  reviewerUuid: string;
  lists: CrewLists;
}

/** Writes an approved new record or change through the Crew Pool services. Returns the record's uuid. */
export async function saveApproved(input: ApplyInput): Promise<string | null> {
  const { section, crewUuid, targetUuid, values, lists } = input;
  const data = { ...values, auditUserUuid: input.reviewerUuid };

  switch (section) {
    case "availability":
      await crewMembersService.update(crewUuid, data);
      return null;
    case "contact":
      await crewProfileService.upsertAddress(crewUuid, data);
      return null;
    case "family":
      await crewProfileService.upsertFamilyInfo(crewUuid, data);
      return null;
    case "next-of-kin":
      await crewProfileService.upsertNextOfKin(crewUuid, data);
      return null;
    case "children":
      return targetUuid
        ? (await crewProfileService.updateChild(targetUuid, data)).childUuid
        : (await crewProfileService.createChild(crewUuid, data)).childUuid;
    case "documents": {
      if (targetUuid) return (await crewDocumentsService.update(targetUuid, data)).docUuid;
      const type = lists.documentTypes.get(values.documentId ?? "");
      return (await crewDocumentsService.create(crewUuid, { ...data, documentName: type?.label })).docUuid;
    }
    case "visas":
      return targetUuid
        ? (await crewVisasService.update(targetUuid, data)).visaUuid
        : (await crewVisasService.create(crewUuid, data)).visaUuid;
    case "education":
      return targetUuid
        ? (await crewEducationService.update(targetUuid, data)).eduUuid
        : (await crewEducationService.create(crewUuid, data)).eduUuid;
    case "licenses": {
      if (targetUuid) return (await crewCertificatesService.updateLicense(targetUuid, data)).licUuid;
      const type = lists.licenses.get(values.licenseId ?? "");
      return (
        await crewCertificatesService.createLicense(crewUuid, {
          ...data, certificateDocument: type?.label, abbr: type?.abbr, requirement: type?.requirement,
        })
      ).licUuid;
    }
    case "training": {
      if (targetUuid) return (await crewCertificatesService.updateTraining(targetUuid, data)).trainUuid;
      const type = lists.courses.get(values.courseId ?? "");
      return (
        await crewCertificatesService.createTraining(crewUuid, {
          ...data, trainingCourse: type?.label, abbr: type?.abbr, requirement: type?.requirement,
        })
      ).trainUuid;
    }
    case "medicals":
      return (await crewMedicalService.createMedical(crewUuid, data)).medUuid;
    default: throw new Error(`Section ${section} cannot be changed from the app`);
  }
}

/** Soft delete, like the website. */
export async function removeApproved(section: CrewSectionKey, targetUuid: string): Promise<void> {
  switch (section) {
    case "children": return crewProfileService.deleteChild(targetUuid);
    case "documents": return crewDocumentsService.delete(targetUuid);
    case "visas": return crewVisasService.delete(targetUuid);
    case "education": return crewEducationService.delete(targetUuid);
    case "licenses": return crewCertificatesService.deleteLicense(targetUuid);
    case "training": return crewCertificatesService.deleteTraining(targetUuid);
    default: throw new Error(`Records of section ${section} cannot be removed`);
  }
}

/** Adds the files sent with a submission to the approved record. */
export async function attachFiles(
  section: CrewSectionKey, recordUuid: string, files: CrewSubmissionStoredFile[], crewUuid: string,
): Promise<void> {
  for (const { fileName, filePath, fileType, fileSize } of files) {
    const file = { fileName, filePath, fileType, fileSize, fileData: null, uploadedByUuid: crewUuid };
    switch (section) {
      case "documents": await crewDocumentsService.addAttachment(recordUuid, file); break;
      case "visas": await crewVisasService.addAttachment(recordUuid, file); break;
      case "education": await crewEducationService.addAttachment(recordUuid, file); break;
      case "licenses": await crewCertificatesService.addLicenseAttachment(recordUuid, file); break;
      case "training": await crewCertificatesService.addTrainingAttachment(recordUuid, file); break;
      case "medicals": await crewMedicalService.addMedicalAttachment(recordUuid, file); break;
      default: throw new Error(`Section ${section} does not take files`);
    }
  }
}
