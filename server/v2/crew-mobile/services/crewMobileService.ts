import { addMonths, parseISO } from "date-fns";
import type {
  CrewMobileAssignment,
  CrewMobileCertificate,
  CrewMobileEditable,
  CrewMobileProfile,
  CrewMobileSeaService,
} from "../../../../shared/v2/crew-mobile/types";
import { getDb } from "../../db";
import {
  CrewBriefingRepository,
  CrewDocumentsRepository,
  CrewEducationRepository,
  CrewFamilyRepository,
  CrewLicensesRepository,
  CrewMedicalRepository,
  CrewMembersRepository,
  CrewPersonalRepository,
  CrewSeaServiceRepository,
  CrewTrainingRepository,
  CrewVisasRepository,
} from "../../crew-pool/repositories";
import { crewSubmissionService } from "../../crew-app-review/crewSubmissionService";
import { toFormValues } from "../../crew-app-review/submissionValues";
import { crewSeaServiceService } from "../../crew-pool/services/crewSeaServiceService";
import { dashboardService } from "../../crew-pool/services/dashboardService";
import { loadOowRankCodes } from "../../shared/ranks/oowRanks";
import { CrewMobileError } from "../errors";
import { crewMobileRepository } from "../repositories/crewMobileRepository";
import { expiryStatus, healthItem, localDay, toDay } from "./expiryStatus";

const membersRepository = new CrewMembersRepository();
const personalRepository = new CrewPersonalRepository();
const familyRepository = new CrewFamilyRepository();
const documentsRepository = new CrewDocumentsRepository();
const visasRepository = new CrewVisasRepository();
const educationRepository = new CrewEducationRepository();
const licensesRepository = new CrewLicensesRepository();
const trainingRepository = new CrewTrainingRepository();
const seaServiceRepository = new CrewSeaServiceRepository();
const medicalRepository = new CrewMedicalRepository();
const briefingRepository = new CrewBriefingRepository();

type Text = string | null | undefined;

/** Row of dashboardService.getSeaService, which is untyped. */
interface SeaServiceRow {
  seaUuid: string;
  serviceType: Text;
  vesselName: Text;
  vesselTypeName: Text;
  deadweight: Text;
  engineTypePower: Text;
  rank: Text;
  fromDate: Text;
  toDate: Text;
  periodMonths: Text;
}

const text = (value: Text): string | null => value?.trim() || null;
const fullName = (...parts: Text[]): string => parts.map(text).filter(Boolean).join(" ");
const inOrder = <T extends { sortOrder: number | null }>(rows: T[]): T[] =>
  [...rows].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
const latestFirst = <T>(rows: T[], date: (row: T) => Text): T[] =>
  [...rows].sort((a, b) => (toDay(date(b)) ?? "").localeCompare(toDay(date(a)) ?? ""));

/** Required certificate rows are created empty; nothing filled in means it is missing. */
function certificateStatus(row: { number: Text; issued: Text; expiry: Text }): CrewMobileCertificate["status"] {
  const isEmpty = !text(row.number) && !text(row.issued) && !text(row.expiry);
  return isEmpty ? "missing" : expiryStatus(row.expiry);
}

async function getAssignment(crewUuid: string): Promise<CrewMobileAssignment | null> {
  const [plan] = await crewMobileRepository.findConfirmedJoinings(crewUuid);
  if (!plan) return null;

  const portName = await crewMobileRepository.portNames([plan.joiningPortUuid]);
  const vesselTypeName = await crewMobileRepository.vesselTypeNames([plan.vesselType]);
  const joiningDate = toDay(plan.joiningDate);
  return {
    vessel: text(plan.vessel),
    imoNumber: text(plan.imoNumber),
    vesselType: vesselTypeName(plan.vesselType),
    flag: text(plan.flag),
    rank: text(plan.rank),
    status: plan.status ?? "Confirmed",
    joiningPort: portName(plan.joiningPortUuid),
    joiningDate,
    contractMonths: plan.contractMonths,
    plannedSignOff:
      joiningDate && plan.contractMonths ? localDay(addMonths(parseISO(joiningDate), plan.contractMonths)) : null,
    relieving: plan.relievedUuid
      ? { name: fullName(plan.relievedFirstName, plan.relievedFamilyName), rank: text(plan.relievedRank) }
      : null,
  };
}

export const crewMobileService = {
  async getProfile(empNo: string): Promise<CrewMobileProfile> {
    const crew = await membersRepository.findByEmpNo(empNo);
    if (!crew) {
      throw new CrewMobileError(404, "crew_not_found", "No crew record is linked to this login.");
    }
    const { crewUuid } = crew;

    const [
      onBoardRows, personal, address, family, children, nextOfKin, vesselTypes, documents, visas, education,
      licenses, courses, seaServiceDetails, seaServiceRows, medicals, doctorVisits, briefings, debriefings,
      oowRankCodes, assignment, submissions,
    ] = await Promise.all([
      dashboardService.getActiveAssignments(crewUuid),
      personalRepository.findPersonalDetailsByCrewUuid(crewUuid),
      personalRepository.findAddressByCrewUuid(crewUuid),
      familyRepository.findFamilyInfoByCrewUuid(crewUuid),
      familyRepository.findChildrenByCrewUuid(crewUuid),
      familyRepository.findNextOfKinByCrewUuid(crewUuid),
      crewMobileRepository.findAppliedVesselTypes(crewUuid),
      documentsRepository.findByCrewUuid(crewUuid),
      visasRepository.findByCrewUuid(crewUuid),
      educationRepository.findByCrewUuid(crewUuid),
      licensesRepository.findActiveByCrewUuid(crewUuid),
      trainingRepository.findByCrewUuid(crewUuid),
      dashboardService.getSeaService(crewUuid),
      seaServiceRepository.findByCrewUuid(crewUuid),
      medicalRepository.findMedicalsByCrewUuid(crewUuid),
      medicalRepository.findVisitsByCrewUuid(crewUuid),
      briefingRepository.findBriefingsByCrewUuid(crewUuid),
      briefingRepository.findDebriefingsByCrewUuid(crewUuid),
      loadOowRankCodes(getDb()),
      getAssignment(crewUuid),
      crewSubmissionService.listForCrew(crewUuid),
    ]);

    const [countryName, languageName, nationalityName, vesselTypeName, agentName, vesselName, portName] =
      await Promise.all([
        crewMobileRepository.countryNames([
          personal?.placeOfBirthCountryUuid,
          address?.countryOfResidenceUuid,
          ...[...documents, ...licenses, ...courses].map((row) => row.issuingCountryUuid),
          ...visas.flatMap((row) => [row.countryUuid, row.country]),
        ]),
        crewMobileRepository.languageNames([personal?.nativeLanguageUuid]),
        crewMobileRepository.nationalityNames([crew.nationalityUuid]),
        crewMobileRepository.vesselTypeNames([...vesselTypes, crew.vesselTypeUuid]),
        crewMobileRepository.manningAgentNames([personal?.manningAgent]),
        crewMobileRepository.vesselNames([
          ...[...medicals, ...briefings, ...debriefings].flatMap((row) => [row.vesselUuid, row.vesselName]),
          ...doctorVisits.map((row) => row.vessel),
        ]),
        crewMobileRepository.portNames(doctorVisits.map((row) => row.port)),
      ]);

    const certificate = (editable: CrewMobileEditable, row: {
      name: Text; abbr?: Text; requirement?: Text; number: Text; issuingAuthority: Text;
      issuingCountryUuid: Text; issued: Text; expiry: Text;
    }): CrewMobileCertificate => ({
      ...editable,
      name: text(row.name),
      abbr: text(row.abbr),
      requirement: text(row.requirement),
      number: text(row.number),
      issuingAuthority: text(row.issuingAuthority),
      issuingCountry: countryName(row.issuingCountryUuid),
      issued: toDay(row.issued),
      expiry: toDay(row.expiry),
      status: certificateStatus(row),
    });

    const travelDocuments = inOrder(documents).map((row) => 
      certificate({ uuid: row.docUuid, values: toFormValues("documents", row) }, { ...row, name: row.documentName }));
    const licenseItems = inOrder(licenses).map((row) =>
      certificate(
        { uuid: row.licUuid, values: toFormValues("licenses", row) },
        { ...row, name: row.certificateDocument, number: row.certificateNo },
      ));
    const courseItems = inOrder(courses).map((row) =>
      certificate(
        { uuid: row.trainUuid, values: toFormValues("training", row) },
        { ...row, name: row.trainingCourse, number: row.certificateNo },
      ));
    const visaCountry = (row: { countryUuid: Text; country: Text }) =>
      countryName(row.countryUuid) ?? countryName(row.country);
    const visaItems = inOrder(visas).map((row) => ({
      uuid: row.visaUuid,
      values: toFormValues("visas", { ...row, country: visaCountry(row) }),
      country: visaCountry(row),
      visaType: text(row.visaType),
      serialNo: text(row.serialNo),
      issued: toDay(row.issued),
      expiry: toDay(row.expiry),
      status: expiryStatus(row.expiry),
    }));
    const medicalItems = latestFirst(medicals, (row) => row.examinationDate).map((row) => ({
      vessel: vesselName(row.vesselUuid) ?? vesselName(row.vesselName),
      examinationDate: toDay(row.examinationDate),
      bp: text(row.bp),
      weight: text(row.weight),
      medication: text(row.anyMedicationPrescribed),
      clinic: text(row.clinicHospital),
      fitForDuty: text(row.fitForDuty),
      expiry: toDay(row.expiryDate),
      status: expiryStatus(row.expiryDate),
    }));
    // As on the Crew Info form, only the medical that runs longest decides the medical status.
    const currentMedical = latestFirst(medicals, (row) => row.expiryDate)[0];

    const seaServiceList: SeaServiceRow[] = seaServiceDetails;
    const savedRows = new Map(seaServiceRows.map((row) => [row.seaUuid, row]));
    const seaService = (type: string): CrewMobileSeaService[] =>
      latestFirst(
        seaServiceList.filter((row) => row.serviceType === type),
        (row) => row.fromDate,
      ).map((row) => {
        const saved = savedRows.get(row.seaUuid);
        const months =
          (row.toDate && Number(row.periodMonths)) ||
          crewSeaServiceService.calculatePeriodMonths(row.fromDate, row.toDate);
        return {
          vessel: text(row.vesselName),
          vesselType: text(row.vesselTypeName),
          imoNumber: text(saved?.imoNumber),
          yearBuilt: text(saved?.yearBuilt),
          deadweight: text(row.deadweight),
          engine: text(row.engineTypePower),
          ownerOperator: text(saved?.ownerOperator),
          rank: text(row.rank),
          from: toDay(row.fromDate),
          to: toDay(row.toDate),
          months: months ? Math.round(months * 10) / 10 : null,
          signOffReason: text(saved?.signOffReason),
        };
      });

    const nextAvailability = toDay(crew.nextAvailability) ?? toDay(personal?.nextAvailability);
    const onBoard = onBoardRows[0];
    const nextOfKinName = fullName(nextOfKin?.firstName, nextOfKin?.middleName, nextOfKin?.familyName);
    const vesselTypeNames = [...vesselTypes, crew.vesselTypeUuid].map(vesselTypeName);

    return {
      syncedAt: new Date().toISOString(),
      crew: {
        empNo: crew.empNo,
        firstName: text(crew.firstName),
        middleName: text(crew.middleName),
        familyName: text(crew.familyName),
        gender: text(crew.gender),
        dob: toDay(crew.dob),
        rank: text(crew.presentRank),
        nationality: nationalityName(crew.nationalityUuid),
        vesselTypes: Array.from(new Set(vesselTypeNames.filter((name): name is string => !!name))),
        recruitmentDate: toDay(crew.recruitmentDate),
        nextAvailability,
      },
      onBoard: onBoard
        ? {
            vessel: text(onBoard.vesselName),
            signOnDate: toDay(onBoard.signOnDate),
            reliefDue: toDay(onBoard.reliefDue),
          }
        : null,
      personal: {
        heightCm: text(personal?.heightCm),
        weightKg: text(personal?.weightKg),
        bmi: text(personal?.bmi),
        placeOfBirthCity: text(personal?.placeOfBirthCity),
        placeOfBirthCountry: countryName(personal?.placeOfBirthCountryUuid),
        nativeLanguage: languageName(personal?.nativeLanguageUuid),
        foreignLanguages: text(personal?.foreignLanguages),
        englishProficiency: text(personal?.englishProficiency),
        manningAgent: agentName(personal?.manningAgent),
      },
      address: {
        countryOfResidence: countryName(address?.countryOfResidenceUuid),
        nearestAirport: text(address?.nearestAirport),
        addressLine1: text(address?.addressLine1),
        addressLine2: text(address?.addressLine2),
        landline: text(address?.contactLandline),
        mobile: text(address?.mobile),
        email: text(address?.email),
      },
      family: {
        maritalStatus: text(family?.maritalStatus),
        dependentChildren: text(family?.numDependentChildren),
        fatherName: text(family?.fatherName),
        motherName: text(family?.motherName),
        spouseName: fullName(family?.spouseFirstName, family?.spouseMiddleName, family?.spouseFamilyName) || null,
        spouseDob: toDay(family?.spouseDob),
        children: inOrder(children).map((row) => ({
          uuid: row.childUuid,
          values: toFormValues("children", row),
          name: fullName(row.firstName, row.middleName, row.familyName),
          gender: text(row.gender),
          dob: toDay(row.dob),
        })),
        nextOfKin: nextOfKin && nextOfKinName
          ? {
              name: nextOfKinName,
              relationship: text(nextOfKin.relationship),
              telephone: text(nextOfKin.telephone),
              email: text(nextOfKin.email),
              address: text(nextOfKin.address),
            }
          : null,
      },
      travelDocuments,
      visas: visaItems,
      education: inOrder(education).map((row) => ({
        uuid: row.eduUuid,
        values: toFormValues("education", row),
        qualification: text(row.qualifications),
        subject: text(row.subjectsField),
        institution: text(row.institution),
        completed: toDay(row.dateOfCompletion),
      })),
      licenses: licenseItems,
      trainingCourses: courseItems,
      experience: dashboardService.calculateExperience(
        seaServiceList.filter((row) => row.serviceType === "company"),
        seaServiceList.filter((row) => row.serviceType === "external"),
        crew.presentRank ?? "",
        oowRankCodes,
      ),
      seaService: { company: seaService("company"), external: seaService("external") },
      medicals: medicalItems,
      doctorVisits: latestFirst(doctorVisits, (row) => row.visitDate).map((row) => ({
        vessel: vesselName(row.vessel),
        port: portName(row.port),
        visitDate: toDay(row.visitDate),
        doctorName: text(row.doctorName),
        clinic: text(row.clinicHospital),
        reason: text(row.reason),
        diagnosis: text(row.diagnosis),
        treatment: text(row.treatment),
        followUpDate: toDay(row.followUpDate),
      })),
      briefings: latestFirst(briefings, (row) => row.dateSignOn).map((row) => ({
        vessel: vesselName(row.vesselUuid) ?? vesselName(row.vesselName),
        rank: text(row.joiningRank),
        signOnDate: toDay(row.dateSignOn),
      })),
      debriefings: latestFirst(debriefings, (row) => row.dateSignedOff).map((row) => ({
        vessel: vesselName(row.vesselUuid) ?? vesselName(row.vesselName),
        rank: text(row.rankServed),
        signOnDate: toDay(row.dateSignOn),
        signOffDate: toDay(row.dateSignedOff),
        reason: text(row.reasonForSignOff),
      })),
      health: [
        healthItem("travelDocuments", travelDocuments.map((row) => row.status)),
        healthItem("visas", visaItems.map((row) => row.status)),
        healthItem("licenses", licenseItems.map((row) => row.status)),
        healthItem("training", courseItems.map((row) => row.status)),
        healthItem("medical", [expiryStatus(currentMedical?.expiryDate)]),
      ],
      assignment,
      values: {
        contact: toFormValues("contact", address),
        family: toFormValues("family", family),
        "next-of-kin": toFormValues("next-of-kin", nextOfKin),
        availability: toFormValues("availability", { nextAvailability }),
      },
      submissions,
    };
  },
};
