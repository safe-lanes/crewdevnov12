import { Router } from "express";
import {remainingRead,readCandidates,partAExport} from "../../v2/recruitment/remainingReadAccess";
import {remainingWrite,partAAccess} from "../../v2/recruitment/remainingWriteAccess";
import {createCandidatePolicy,changeCandidatePolicy} from "../../v2/recruitment/lifecycleWritePolicy";
import {partAWrite} from "../../v2/recruitment/partAWritePolicy";
import {partCWrite} from "../../v2/recruitment/partCWritePolicy";
import {partCRead,partCAccess} from "../../v2/recruitment/partCAccess";
import {partCExport} from "../../v2/recruitment/partCExport";
import {c1Write,c1History,c1EligibleUsers,c1NominationPreview} from "../../v2/recruitment/c1DecisionService";
import {complianceWrite} from "../../v2/recruitment/complianceWriteAccess";
import { historyHandlers } from "../../v2/recruitment/sectionAggregate";
import { screeningAccessHandler } from "../../v2/recruitment/sectionReadAccess";
import { recruitmentAttachmentAccess } from "../../v2/shared/recruitmentAttachmentAccess";
import { recruitmentAggregateAttachmentAccess } from "../../v2/shared/attachmentAggregateAccess";
import { redactAttachmentJson } from "../../v2/shared/attachmentJsonAccess";
import {
  getAllCandidates,
  getCandidateById,
  getCandidateByUuid,
  createCandidate,
  updateCandidate,
  updateCandidateByUuid,
  deleteCandidate,
  deleteCandidateByUuid,
  getVesselTypesApplied,
  addVesselTypeApplied,
  removeVesselTypeApplied,
  replaceVesselTypes,
  getPersonalDetails,
  upsertPersonalDetails,
  getAddress,
  upsertAddress,
  getFamilyInfo,
  upsertFamilyInfo,
  getChildren,
  createChild,
  updateChild,
  deleteChild,
  replaceChildren,
  getNextOfKin,
  upsertNextOfKin,
  getNextFileNumber,
} from "../../v2/recruitment/controllers/candidateController";

import {
  getDocuments,
  createDocument,
  updateDocument,
  deleteDocument,
  getDocumentAttachments,
  createDocumentAttachment,
  getVisas,
  createVisa,
  updateVisa,
  deleteVisa,
  getVisaAttachments,
  createVisaAttachment,
  getEducation,
  createEducation,
  updateEducation,
  deleteEducation,
  getEducationAttachments,
  createEducationAttachment,
  getLicenses,
  createLicense,
  updateLicense,
  deleteLicense,
  getLicenseAttachments,
  createLicenseAttachment,
  getTrainingCourses,
  createTrainingCourse,
  updateTrainingCourse,
  deleteTrainingCourse,
  getTrainingAttachments,
  createTrainingAttachment,
  getSeaService,
  createSeaService,
  updateSeaService,
  deleteSeaService,
  getSeaServiceAttachments,
  createSeaServiceAttachment,
  getAdditionalInfo,
  createAdditionalInfo,
  updateAdditionalInfo,
  deleteAdditionalInfo,
  getAdditionalInfoAttachments,
  createAdditionalInfoAttachment,
  deleteDocumentAttachment,
  deleteVisaAttachment,
  deleteEducationAttachment,
  deleteLicenseAttachment,
  deleteTrainingAttachment,
  deleteSeaServiceAttachment,
  deleteAdditionalInfoAttachment,
  serveDocumentAttachment,
  serveVisaAttachment,
  serveEducationAttachment,
  serveLicenseAttachment,
  serveTrainingAttachment,
  serveSeaServiceAttachment,
  serveAdditionalInfoAttachment,
} from "../../v2/recruitment/controllers/documentsController";

import {
  screeningB1Controller,
  screeningB2Controller,
  screeningB3Controller,
  screeningB4Controller,
  screeningB5Controller,
  screeningB6Controller,
  screeningB7Controller,
  screeningB8Controller,
  screeningSummaryController,
} from "../../v2/recruitment/controllers/screeningController";

import {
  approvalsController,
  suitabilityController,
  recruitmentDecisionController,
} from "../../v2/recruitment/controllers/approvalsController";

import { searchVessels } from "../../v2/recruitment/controllers/vesselSearchController";
import { complianceScreeningController } from "../../v2/recruitment/controllers/complianceScreeningController";

import { candidateImportRouter } from "../../v2/recruitment/import/routes";

const router = Router();
router.use(recruitmentAttachmentAccess);
router.use(recruitmentAggregateAttachmentAccess);
router.use(redactAttachmentJson);
router.use("/import", candidateImportRouter);

// Vessel search (no role middleware beyond standard recruitment-module auth)
router.get("/vessel-search", searchVessels);

router.get("/candidates", readCandidates);
router.post("/candidates", remainingWrite(createCandidatePolicy,createCandidate));
router.get("/candidates/next-file-number", getNextFileNumber);
router.get("/candidates/:recCanUuid", readCandidates);
router.get("/candidates/:recCanUuid/part-a/access",remainingRead(partAAccess));
router.get("/candidates/:recCanUuid/part-a/export",remainingRead(partAExport));
router.patch("/candidates/:recCanUuid", remainingWrite(changeCandidatePolicy(),updateCandidateByUuid));
router.delete("/candidates/:recCanUuid", remainingWrite(changeCandidatePolicy(true),deleteCandidateByUuid));

router.get("/candidates/:recCanUuid/vessel-types", remainingRead(getVesselTypesApplied));
router.post("/candidates/:recCanUuid/vessel-types", partAWrite({table:"cand_vessel_types_applied"},addVesselTypeApplied));
router.put("/candidates/:recCanUuid/vessel-types", partAWrite({table:"cand_vessel_types_applied",list:"vessel-types"},replaceVesselTypes));
router.delete("/candidates/:recCanUuid/vessel-types/:id", partAWrite({table:"cand_vessel_types_applied",key:"id",param:"id"},removeVesselTypeApplied));

router.get("/candidates/:recCanUuid/personal-details", remainingRead(getPersonalDetails));
router.put("/candidates/:recCanUuid/personal-details", partAWrite({table:"cand_personal_details",upsert:true},upsertPersonalDetails));

router.get("/candidates/:recCanUuid/address", remainingRead(getAddress));
router.put("/candidates/:recCanUuid/address", partAWrite({table:"cand_addresses",upsert:true},upsertAddress));

router.get("/candidates/:recCanUuid/family-info", remainingRead(getFamilyInfo));
router.put("/candidates/:recCanUuid/family-info", partAWrite({table:"cand_family_info",upsert:true},upsertFamilyInfo));

router.get("/candidates/:recCanUuid/children", remainingRead(getChildren));
router.post("/candidates/:recCanUuid/children", partAWrite({table:"cand_children"},createChild));
router.put("/candidates/:recCanUuid/children", partAWrite({table:"cand_children",list:"children"},replaceChildren));
router.patch("/candidates/:recCanUuid/children/:id", partAWrite({table:"cand_children",key:"id",param:"id"},updateChild));
router.delete("/candidates/:recCanUuid/children/:id", partAWrite({table:"cand_children",key:"id",param:"id"},deleteChild));

router.get("/candidates/:recCanUuid/next-of-kin", remainingRead(getNextOfKin));
router.put("/candidates/:recCanUuid/next-of-kin", partAWrite({table:"cand_next_of_kin",upsert:true},upsertNextOfKin));

router.get("/candidates/:recCanUuid/documents", remainingRead(getDocuments));
router.post("/candidates/:recCanUuid/documents", partAWrite({table:"cand_documents"},createDocument));
router.patch("/documents/:id", partAWrite({table:"cand_documents",key:"id",param:"id"},updateDocument));
router.delete("/documents/:id", partAWrite({table:"cand_documents",key:"id",param:"id"},deleteDocument));
router.get("/documents/:docUuid/attachments", remainingRead(getDocumentAttachments));
router.post("/documents/:docUuid/attachments", partAWrite({table:"cand_documents_attachments",parent:{table:"cand_documents",key:"doc_uuid",param:"docUuid"}},createDocumentAttachment));
router.delete("/documents/attachments/:id", partAWrite({table:"cand_documents_attachments",key:"id",param:"id",parent:{table:"cand_documents",key:"doc_uuid"}},deleteDocumentAttachment));

router.get("/candidates/:recCanUuid/visas", remainingRead(getVisas));
router.post("/candidates/:recCanUuid/visas", partAWrite({table:"cand_visas"},createVisa));
router.patch("/visas/:id", partAWrite({table:"cand_visas",key:"id",param:"id"},updateVisa));
router.delete("/visas/:id", partAWrite({table:"cand_visas",key:"id",param:"id"},deleteVisa));
router.get("/visas/:visaUuid/attachments", remainingRead(getVisaAttachments));
router.post("/visas/:visaUuid/attachments", partAWrite({table:"cand_visas_attachments",parent:{table:"cand_visas",key:"visa_uuid",param:"visaUuid"}},createVisaAttachment));
router.delete("/visas/attachments/:id", partAWrite({table:"cand_visas_attachments",key:"id",param:"id",parent:{table:"cand_visas",key:"visa_uuid"}},deleteVisaAttachment));

router.get("/candidates/:recCanUuid/education", remainingRead(getEducation));
router.post("/candidates/:recCanUuid/education", partAWrite({table:"cand_education"},createEducation));
router.patch("/education/:id", partAWrite({table:"cand_education",key:"id",param:"id"},updateEducation));
router.delete("/education/:id", partAWrite({table:"cand_education",key:"id",param:"id"},deleteEducation));
router.get("/education/:eduUuid/attachments", remainingRead(getEducationAttachments));
router.post("/education/:eduUuid/attachments", partAWrite({table:"cand_education_attachments",parent:{table:"cand_education",key:"edu_uuid",param:"eduUuid"}},createEducationAttachment));
router.delete("/education/attachments/:id", partAWrite({table:"cand_education_attachments",key:"id",param:"id",parent:{table:"cand_education",key:"edu_uuid"}},deleteEducationAttachment));

router.get("/candidates/:recCanUuid/licenses", remainingRead(getLicenses));
router.post("/candidates/:recCanUuid/licenses", partAWrite({table:"cand_licenses"},createLicense));
router.patch("/licenses/:id", partAWrite({table:"cand_licenses",key:"id",param:"id"},updateLicense));
router.delete("/licenses/:id", partAWrite({table:"cand_licenses",key:"id",param:"id"},deleteLicense));
router.get("/licenses/:licUuid/attachments", remainingRead(getLicenseAttachments));
router.post("/licenses/:licUuid/attachments", partAWrite({table:"cand_licenses_attachments",parent:{table:"cand_licenses",key:"lic_uuid",param:"licUuid"}},createLicenseAttachment));
router.delete("/licenses/attachments/:id", partAWrite({table:"cand_licenses_attachments",key:"id",param:"id",parent:{table:"cand_licenses",key:"lic_uuid"}},deleteLicenseAttachment));

router.get("/candidates/:recCanUuid/training", remainingRead(getTrainingCourses));
router.post("/candidates/:recCanUuid/training", partAWrite({table:"cand_training_courses"},createTrainingCourse));
router.patch("/training/:id", partAWrite({table:"cand_training_courses",key:"id",param:"id"},updateTrainingCourse));
router.delete("/training/:id", partAWrite({table:"cand_training_courses",key:"id",param:"id"},deleteTrainingCourse));
router.get("/training/:trainUuid/attachments", remainingRead(getTrainingAttachments));
router.post("/training/:trainUuid/attachments", partAWrite({table:"cand_training_attachments",parent:{table:"cand_training_courses",key:"train_uuid",param:"trainUuid"}},createTrainingAttachment));
router.delete("/training/attachments/:id", partAWrite({table:"cand_training_attachments",key:"id",param:"id",parent:{table:"cand_training_courses",key:"train_uuid"}},deleteTrainingAttachment));

router.get("/candidates/:recCanUuid/sea-service", remainingRead(getSeaService));
router.post("/candidates/:recCanUuid/sea-service", partAWrite({table:"cand_sea_service"},createSeaService));
router.patch("/sea-service/:id", partAWrite({table:"cand_sea_service",key:"id",param:"id"},updateSeaService));
router.delete("/sea-service/:id", partAWrite({table:"cand_sea_service",key:"id",param:"id"},deleteSeaService));
router.get("/sea-service/:seaUuid/attachments", remainingRead(getSeaServiceAttachments));
router.post("/sea-service/:seaUuid/attachments", partAWrite({table:"cand_sea_service_attachments",parent:{table:"cand_sea_service",key:"sea_uuid",param:"seaUuid"}},createSeaServiceAttachment));
router.delete("/sea-service/attachments/:id", partAWrite({table:"cand_sea_service_attachments",key:"id",param:"id",parent:{table:"cand_sea_service",key:"sea_uuid"}},deleteSeaServiceAttachment));

router.get("/candidates/:recCanUuid/additional-info", remainingRead(getAdditionalInfo));
router.post("/candidates/:recCanUuid/additional-info", partAWrite({table:"cand_additional_info"},createAdditionalInfo));
router.patch("/additional-info/:id", partAWrite({table:"cand_additional_info",key:"id",param:"id"},updateAdditionalInfo));
router.delete("/additional-info/:id", partAWrite({table:"cand_additional_info",key:"id",param:"id"},deleteAdditionalInfo));
router.get("/additional-info/:infoUuid/attachments", remainingRead(getAdditionalInfoAttachments));
router.post("/additional-info/:infoUuid/attachments", partAWrite({table:"cand_additional_info_attachments",parent:{table:"cand_additional_info",key:"info_uuid",param:"infoUuid"}},createAdditionalInfoAttachment));
router.delete("/additional-info/attachments/:id", partAWrite({table:"cand_additional_info_attachments",key:"id",param:"id",parent:{table:"cand_additional_info",key:"info_uuid"}},deleteAdditionalInfoAttachment));

router.get("/candidates/:recCanUuid/screening/summary", screeningSummaryController.get);
router.get("/candidates/:recCanUuid/screening/access", screeningAccessHandler());
router.get("/candidates/:recCanUuid/screening/export", screeningAccessHandler(true));

router.get("/candidates/:recCanUuid/screening/b1", screeningB1Controller.get);
router.put("/candidates/:recCanUuid/screening/b1", screeningB1Controller.upsert);
router.get("/screening/b1/:b1Uuid/comments", screeningB1Controller.getComments);
router.post("/screening/b1/:b1Uuid/comments", screeningB1Controller.createComment);
router.put("/screening/b1/comments/:commentUuid", screeningB1Controller.updateComment);
router.delete("/screening/b1/comments/:commentUuid", screeningB1Controller.deleteComment);
router.get("/screening/b1/:b1Uuid/attachments", screeningB1Controller.getAttachments);
router.post("/screening/b1/:b1Uuid/attachments", screeningB1Controller.createAttachment);
router.delete("/screening/b1/attachments/:id", screeningB1Controller.deleteAttachment);

router.get("/candidates/:recCanUuid/screening/b2", screeningB2Controller.get);
router.put("/candidates/:recCanUuid/screening/b2", screeningB2Controller.upsert);
router.get("/screening/b2/:b2Uuid/items", screeningB2Controller.getItems);
router.post("/screening/b2/:b2Uuid/items", screeningB2Controller.createItem);
router.put("/screening/b2/items/:refUuid", screeningB2Controller.updateItem);
router.get("/screening/b2/:b2Uuid/comments", screeningB2Controller.getComments);
router.post("/screening/b2/:b2Uuid/comments", screeningB2Controller.createComment);
router.put("/screening/b2/comments/:commentUuid", screeningB2Controller.updateComment);
router.delete("/screening/b2/comments/:commentUuid", screeningB2Controller.deleteComment);
router.delete("/screening/b2/items/:refUuid", screeningB2Controller.deleteItem);
router.get("/screening/b2/:b2Uuid/attachments", screeningB2Controller.getAttachments);
router.post("/screening/b2/:b2Uuid/attachments", screeningB2Controller.createAttachment);
router.delete("/screening/b2/attachments/:id", screeningB2Controller.deleteAttachment);

router.get("/candidates/:recCanUuid/screening/b3", screeningB3Controller.get);
router.put("/candidates/:recCanUuid/screening/b3", screeningB3Controller.upsert);
router.get("/screening/b3/:b3Uuid/authorities", screeningB3Controller.getAuthorities);
router.post("/screening/b3/:b3Uuid/authorities", screeningB3Controller.createAuthority);
router.put("/screening/b3/authorities/:authUuid", screeningB3Controller.updateAuthority);
router.get("/screening/b3/:b3Uuid/comments", screeningB3Controller.getComments);
router.post("/screening/b3/:b3Uuid/comments", screeningB3Controller.createComment);
router.put("/screening/b3/comments/:commentUuid", screeningB3Controller.updateComment);
router.delete("/screening/b3/comments/:commentUuid", screeningB3Controller.deleteComment);
router.delete("/screening/b3/authorities/:authUuid", screeningB3Controller.deleteAuthority);
router.get("/screening/b3/:b3Uuid/attachments", screeningB3Controller.getAttachments);
router.post("/screening/b3/:b3Uuid/attachments", screeningB3Controller.createAttachment);
router.delete("/screening/b3/attachments/:id", screeningB3Controller.deleteAttachment);

router.get("/candidates/:recCanUuid/screening/b4", screeningB4Controller.get);
router.put("/candidates/:recCanUuid/screening/b4", screeningB4Controller.upsert);
router.get("/screening/b4/:b4Uuid/cert-items", screeningB4Controller.getCertItems);
router.post("/screening/b4/:b4Uuid/cert-items", screeningB4Controller.createCertItem);
router.put("/screening/b4/cert-items/:certUuid", screeningB4Controller.updateCertItem);
router.get("/screening/b4/:b4Uuid/comments", screeningB4Controller.getComments);
router.post("/screening/b4/:b4Uuid/comments", screeningB4Controller.createComment);
router.put("/screening/b4/comments/:commentUuid", screeningB4Controller.updateComment);
router.delete("/screening/b4/comments/:commentUuid", screeningB4Controller.deleteComment);
router.delete("/screening/b4/certs/:certUuid", screeningB4Controller.deleteCertItem);
router.get("/screening/b4/:b4Uuid/attachments", screeningB4Controller.getAttachments);
router.post("/screening/b4/:b4Uuid/attachments", screeningB4Controller.createAttachment);
router.delete("/screening/b4/attachments/:id", screeningB4Controller.deleteAttachment);

router.get("/candidates/:recCanUuid/screening/b5", screeningB5Controller.get);
router.put("/candidates/:recCanUuid/screening/b5", screeningB5Controller.upsert);
router.get("/screening/b5/:b5Uuid/test-items", screeningB5Controller.getTestItems);
router.post("/screening/b5/:b5Uuid/test-items", screeningB5Controller.createTestItem);
router.put("/screening/b5/test-items/:testUuid", screeningB5Controller.updateTestItem);
router.get("/screening/b5/:b5Uuid/comments", screeningB5Controller.getComments);
router.post("/screening/b5/:b5Uuid/comments", screeningB5Controller.createComment);
router.put("/screening/b5/comments/:commentUuid", screeningB5Controller.updateComment);
router.delete("/screening/b5/comments/:commentUuid", screeningB5Controller.deleteComment);
router.delete("/screening/b5/tests/:testUuid", screeningB5Controller.deleteTestItem);
router.get("/screening/b5/:b5Uuid/attachments", screeningB5Controller.getAttachments);
router.post("/screening/b5/:b5Uuid/attachments", screeningB5Controller.createAttachment);
router.delete("/screening/b5/attachments/:id", screeningB5Controller.deleteAttachment);

router.get("/candidates/:recCanUuid/screening/b6", screeningB6Controller.get);
router.put("/candidates/:recCanUuid/screening/b6", screeningB6Controller.upsert);
router.get("/screening/b6/:b6Uuid/interview-items", screeningB6Controller.getInterviewItems);
router.post("/screening/b6/:b6Uuid/interview-items", screeningB6Controller.createInterviewItem);
router.put("/screening/b6/interview-items/:intUuid", screeningB6Controller.updateInterviewItem);
router.get("/screening/b6/:b6Uuid/comments", screeningB6Controller.getComments);
router.post("/screening/b6/:b6Uuid/comments", screeningB6Controller.createComment);
router.put("/screening/b6/comments/:commentUuid", screeningB6Controller.updateComment);
router.delete("/screening/b6/comments/:commentUuid", screeningB6Controller.deleteComment);
router.delete("/screening/b6/interviews/:intUuid", screeningB6Controller.deleteInterviewItem);
router.get("/screening/b6/:b6Uuid/attachments", screeningB6Controller.getAttachments);
router.post("/screening/b6/:b6Uuid/attachments", screeningB6Controller.createAttachment);
router.delete("/screening/b6/attachments/:id", screeningB6Controller.deleteAttachment);

router.get("/candidates/:recCanUuid/screening/b7", screeningB7Controller.get);
router.put("/candidates/:recCanUuid/screening/b7", screeningB7Controller.upsert);
router.get("/screening/b7/:b7Uuid/training-items", screeningB7Controller.getTrainingItems);
router.post("/screening/b7/:b7Uuid/training-items", screeningB7Controller.createTrainingItem);
router.put("/screening/b7/training-items/:trainItemUuid", screeningB7Controller.updateTrainingItem);
router.delete("/screening/b7/training/:trainItemUuid", screeningB7Controller.deleteTrainingItem);

router.get("/candidates/:recCanUuid/screening/b8", screeningB8Controller.get);
router.put("/candidates/:recCanUuid/screening/b8", screeningB8Controller.upsert);
router.get("/screening/b8/:b8Uuid/approvers", screeningB8Controller.getApprovers);
router.post("/screening/b8/:b8Uuid/approvers", screeningB8Controller.createApprover);
router.post("/screening/b8/approver-details", screeningB8Controller.getApproverDetails);
router.get("/screening/b8/:b8Uuid/comments", screeningB8Controller.getComments);
router.post("/screening/b8/:b8Uuid/comments", screeningB8Controller.createComment);
router.put("/screening/b8/comments/:commentUuid", screeningB8Controller.updateComment);
router.delete("/screening/b8/comments/:commentUuid", screeningB8Controller.deleteComment);
router.get("/screening/b8/:b8Uuid/attachments", screeningB8Controller.getAttachments);
router.post("/screening/b8/:b8Uuid/attachments", screeningB8Controller.createAttachment);
router.delete("/screening/b8/attachments/:id", screeningB8Controller.deleteAttachment);

router.get("/candidates/:recCanUuid/part-c/access",partCAccess);
router.get("/candidates/:recCanUuid/part-c/export",partCExport);
router.get("/candidates/:recCanUuid/approvals", partCRead("approval",approvalsController.getApprovals));
router.post("/candidates/:recCanUuid/approvals",c1Write("create"));
router.patch("/approvals/:id",c1Write("update"));
router.delete("/approvals/:id",c1Write("delete"));
router.patch("/approvals/:id/decision",c1Write("decision"));
router.post("/candidates/:recCanUuid/approvals/no-assignee-decision",c1Write("fallback"));
router.post("/candidates/:recCanUuid/approvals/reconcile-nominations",c1Write("reconcile"));
router.get("/candidates/:recCanUuid/approvals/eligible-users",partCRead("approval",c1EligibleUsers));
router.get("/candidates/:recCanUuid/approvals/nomination-preview",partCRead("approval",c1NominationPreview));
router.get("/candidates/:recCanUuid/approvals/:id/history",partCRead("approval",c1History));

router.get("/candidates/:recCanUuid/suitability", partCRead("suitability",suitabilityController.get));
router.put("/candidates/:recCanUuid/suitability", partCWrite("suitability",suitabilityController.upsert));
router.get("/suitability/:suitUuid/vessel-types", partCRead("vessel-type",suitabilityController.getVesselTypes));
router.post("/suitability/:suitUuid/vessel-types", partCWrite("vessel-type",suitabilityController.addVesselType));
router.get("/suitability/:suitUuid/fleet-groups", partCRead("fleet-group",suitabilityController.getFleetGroups));
router.post("/suitability/:suitUuid/fleet-groups", partCWrite("fleet-group",suitabilityController.addFleetGroup));

router.get("/candidates/:recCanUuid/decision", partCRead("decision",recruitmentDecisionController.get));
router.put("/candidates/:recCanUuid/decision", partCWrite("decision",recruitmentDecisionController.upsert));
router.get("/decisions/:decisionUuid/assigned-groups", partCRead("assigned-group",recruitmentDecisionController.getAssignedGroups));
router.post("/decisions/:decisionUuid/assigned-groups", partCWrite("assigned-group",recruitmentDecisionController.addAssignedGroup));

// ============================================
// COMPLIANCE SCREENING (Task 578 — OFAC / Global Sanctions)
// ============================================
router.post("/candidates/:recCanUuid/compliance-screening/screen", complianceWrite((req, res) => complianceScreeningController.screen(req, res)));
router.get("/candidates/:recCanUuid/compliance-screening", remainingRead((req, res) => complianceScreeningController.getScreening(req, res)));
router.put("/candidates/:recCanUuid/compliance-screening/remark", complianceWrite((req, res) => complianceScreeningController.setRemark(req, res)));

// ============================================
// ATTACHMENT RAW STREAMING ROUTES (filesystem)
// ============================================
router.get("/documents/attachments/:attUuid/raw", remainingRead(serveDocumentAttachment));
router.get("/visas/attachments/:attUuid/raw", remainingRead(serveVisaAttachment));
router.get("/education/attachments/:attUuid/raw", remainingRead(serveEducationAttachment));
router.get("/licenses/attachments/:attUuid/raw", remainingRead(serveLicenseAttachment));
router.get("/training/attachments/:attUuid/raw", remainingRead(serveTrainingAttachment));
router.get("/sea-service/attachments/:attUuid/raw", remainingRead(serveSeaServiceAttachment));
router.get("/additional-info/attachments/:attUuid/raw", remainingRead(serveAdditionalInfoAttachment));
router.get("/screening/b1/attachments/:attUuid/raw", screeningB1Controller.serveAttachment);
router.get("/screening/b2/attachments/:attUuid/raw", screeningB2Controller.serveAttachment);
router.get("/screening/b3/attachments/:attUuid/raw", screeningB3Controller.serveAttachment);
router.get("/screening/b4/attachments/:attUuid/raw", screeningB4Controller.serveAttachment);
router.get("/screening/b5/attachments/:attUuid/raw", screeningB5Controller.serveAttachment);
router.get("/screening/b6/attachments/:attUuid/raw", screeningB6Controller.serveAttachment);
router.get("/screening/b8/attachments/:attUuid/raw", screeningB8Controller.serveAttachment);

// Master data endpoints for dropdowns
router.put("/candidates/:recCanUuid/screening/b1/aggregate", screeningB1Controller.updateAggregate);
router.put("/candidates/:recCanUuid/screening/b2/aggregate", screeningB2Controller.updateAggregate);
router.put("/candidates/:recCanUuid/screening/b3/aggregate", screeningB3Controller.updateAggregate);
router.put("/candidates/:recCanUuid/screening/b4/aggregate", screeningB4Controller.updateAggregate);
router.put("/candidates/:recCanUuid/screening/b5/aggregate", screeningB5Controller.updateAggregate);
router.put("/candidates/:recCanUuid/screening/b6/aggregate", screeningB6Controller.updateAggregate);
router.put("/candidates/:recCanUuid/screening/b7/aggregate", screeningB7Controller.updateAggregate);
router.put("/candidates/:recCanUuid/screening/b8/aggregate", screeningB8Controller.updateAggregate);
for (let section = 1; section <= 8; section++) {
  const history = historyHandlers(section);
  const base = `/candidates/:recCanUuid/screening/b${section}/history`;
  router.get(`/candidates/:recCanUuid/screening/b${section}/aggregate`, history.aggregate);
  router.get(base, history.list);
  router.get(`${base}/:submissionUuid`, history.detail);
  router.get(`${base}/:submissionUuid/attachments/:attUuid`, history.file);
}

router.get("/fleet-groups", async (_req, res) => {
  try {
    const { getDb } = await import("../../v2/db");
    const { masterFleetGroups } = await import("@shared/schema");
    const db = getDb();
    const fleetGroups = await db.select({
      fgUuid: masterFleetGroups.fgUuid,
      name: masterFleetGroups.name,
      vessels: masterFleetGroups.vessels,
    }).from(masterFleetGroups);
    res.json({ fleetGroups });
  } catch (error) {
    console.error("Error fetching fleet groups:", error);
    res.status(500).json({ error: "Failed to fetch fleet groups" });
  }
});

export default router;
