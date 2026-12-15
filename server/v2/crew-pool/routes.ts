import { Router, raw } from "express";
import { requirePermission, requireAnyPermission } from "../../middleware/requirePermission";
import { crewAttachmentAccess } from "../shared/attachmentAccess";
import { redactAttachmentJson } from "../shared/attachmentJsonAccess";
import { crewAggregateAttachmentAccess, crewExportAccess } from "../shared/attachmentAggregateAccess";
import { requireCrewBulkAccess } from "./middleware/bulkAccess";
import { crewWriteAccess } from "./middleware/writeAccess";
import { medicalClinicalReference } from "./medicalClinicalReference";
import { requestMedicalPermissions } from "./medicalPermissions";
import {
  crewMembersController,
  crewAssignmentsController,
  crewPersonalController,
  crewVesselTypesController,
  crewFamilyController,
  crewDocumentsController,
  crewVisasController,
  crewEducationController,
  crewLicensesController,
  crewTrainingController,
  crewSeaServiceController,
  crewMedicalController,
  crewBriefingController,
  crewTransferController,
  dashboardController,
  crewImportController,
  attachmentConverterController,
} from "./controllers";

import { crewReactivationController } from './controllers/crewReactivationController';
import { crewNameMatchRouter } from './controllers/crewNameMatchController';

const router = Router();
router.get("/personal-permissions", async(req,res)=>{
  try {res.json(await (await import("./personalPermissions")).requestPersonalPermissions(req));}
  catch {res.status(503).json({error:"Restricted",message:"Part B access could not be verified."});}
});
router.get("/briefing-permissions", async(req,res)=>{
  try { res.json(await (await import("./briefingPermissions")).requestBriefingPermissions(req)); }
  catch { res.status(503).json({error:"Restricted",message:"Part G access could not be verified."}); }
});
router.use(medicalClinicalReference);
router.use(crewWriteAccess);
router.use(crewAttachmentAccess);
router.use(redactAttachmentJson);
router.use(crewAggregateAttachmentAccess);
router.get("/medical-permissions", async (req, res) => {
  try { res.json(await requestMedicalPermissions(req)); }
  catch { res.status(503).json({ error: "Medical permissions could not be verified." }); }
});
router.use('/crew-name-match', crewNameMatchRouter);
router.get('/crew/reactivated', crewReactivationController.list);
router.post('/crew/:crewUuid/reactivate', crewReactivationController.reactivate);

// ============================================
// CREW MEMBERS
// ============================================
router.get("/crew", crewMembersController.getAll);
router.get("/crew/enriched", crewMembersController.getAllEnriched);
router.get("/crew/details", crewMembersController.getAllWithDetails);
router.post("/crew-export-details", crewExportAccess, crewMembersController.getExportDetails);
router.post("/crew", crewMembersController.create);
router.post("/crew/with-data", crewMembersController.createWithRelatedData);
router.get("/crew/by-emp-no/:empNo", crewMembersController.getByEmpNo);
router.get(
  "/crew/by-emp-no/:empNo/dashboard",
  requireAnyPermission(["Promotions", "Promotions All"], "view"),
  dashboardController.getDashboardByEmpNo,
);
router.get("/crew/:crewUuid", crewMembersController.getByUuid);
router.get("/crew/:crewUuid/profile", crewMembersController.getFullProfile);
router.get("/crew/:crewUuid/dashboard", dashboardController.getDashboardSummary);
router.patch("/crew/:crewUuid", crewMembersController.update);
router.patch("/crew/:crewUuid/protected", crewMembersController.updateWithProtection);
router.delete("/crew/:crewUuid", crewMembersController.delete);
router.post("/crew/:crewUuid/unarchive", crewMembersController.unarchive);
router.post("/crew/:crewUuid/terminations", crewMembersController.terminateEmployment);

// ============================================
// DASHBOARD (crew-pool charts)
// ============================================
router.post(
  "/dashboard/ranks-as-of",
  requirePermission("Dashboard", "view"),
  dashboardController.getRanksAsOf,
);

// ============================================
// ASSIGNMENTS
// ============================================
router.get("/crew/:crewUuid/assignments", crewAssignmentsController.getAll);
router.get("/crew/:crewUuid/assignments/current", crewAssignmentsController.getCurrent);
router.get("/crew/:crewUuid/assignments/history", crewAssignmentsController.getHistory);
router.post("/crew/:crewUuid/assignments", crewAssignmentsController.create);
router.post("/crew/:crewUuid/sign-off", crewAssignmentsController.signOff);
router.patch("/crew/:crewUuid/assignments/:assignUuid", crewAssignmentsController.update);
router.delete("/crew/:crewUuid/assignments/:assignUuid", crewAssignmentsController.delete);

// ============================================
// VESSEL CREW (cross-reference)
// ============================================
router.get("/vessels/:vesselUuid/crew", crewAssignmentsController.getVesselCrew);

// ============================================
// VESSEL TYPES APPLIED
// ============================================
router.get("/crew/:crewUuid/vessel-types", crewVesselTypesController.getAll);
router.put("/crew/:crewUuid/vessel-types", crewVesselTypesController.sync);

// ============================================
// PERSONAL DETAILS
// ============================================
router.get("/crew/:crewUuid/personal", crewPersonalController.getPersonalDetails);
router.put("/crew/:crewUuid/personal", crewPersonalController.upsertPersonalDetails);
router.get("/crew/:crewUuid/address", crewPersonalController.getAddress);
router.put("/crew/:crewUuid/address", crewPersonalController.upsertAddress);

// ============================================
// FAMILY INFO
// ============================================
router.get("/crew/:crewUuid/family", crewFamilyController.getFamilyInfo);
router.put("/crew/:crewUuid/family", crewFamilyController.upsertFamilyInfo);
router.get("/crew/:crewUuid/children", crewFamilyController.getChildren);
router.post("/crew/:crewUuid/children", crewFamilyController.createChild);
router.patch("/crew/:crewUuid/children/:childUuid", crewFamilyController.updateChild);
router.delete("/crew/:crewUuid/children/:childUuid", crewFamilyController.deleteChild);
router.get("/crew/:crewUuid/next-of-kin", crewFamilyController.getNextOfKin);
router.put("/crew/:crewUuid/next-of-kin", crewFamilyController.upsertNextOfKin);

// ============================================
// DOCUMENTS
// ============================================
router.get("/crew/:crewUuid/documents", crewDocumentsController.getAll);
router.post("/crew/:crewUuid/documents", crewDocumentsController.create);
router.patch("/crew/:crewUuid/documents/:docUuid", crewDocumentsController.update);
router.delete("/crew/:crewUuid/documents/:docUuid", crewDocumentsController.delete);
router.post("/crew/:crewUuid/documents/:docUuid/attachments", crewDocumentsController.addAttachment);
router.delete("/crew/:crewUuid/documents/:docUuid/attachments/:attUuid", crewDocumentsController.removeAttachment);

// ============================================
// VISAS
// ============================================
router.get("/crew/:crewUuid/visas", crewVisasController.getAll);
router.get("/crew/:crewUuid/visas/expiring", crewVisasController.getExpiring);
router.post("/crew/:crewUuid/visas", crewVisasController.create);
router.patch("/crew/:crewUuid/visas/:visaUuid", crewVisasController.update);
router.delete("/crew/:crewUuid/visas/:visaUuid", crewVisasController.delete);
router.post("/crew/:crewUuid/visas/:visaUuid/attachments", crewVisasController.addAttachment);
router.delete("/crew/:crewUuid/visas/:visaUuid/attachments/:attUuid", crewVisasController.removeAttachment);

// ============================================
// EDUCATION
// ============================================
router.get("/crew/:crewUuid/education", crewEducationController.getAll);
router.post("/crew/:crewUuid/education", crewEducationController.create);
router.patch("/crew/:crewUuid/education/:eduUuid", crewEducationController.update);
router.delete("/crew/:crewUuid/education/:eduUuid", crewEducationController.delete);
router.post("/crew/:crewUuid/education/:eduUuid/attachments", crewEducationController.addAttachment);
router.delete("/crew/:crewUuid/education/:eduUuid/attachments/:attUuid", crewEducationController.removeAttachment);

// ============================================
// LICENSES
// ============================================
router.get("/crew/:crewUuid/licenses", crewLicensesController.getAll);
router.get("/crew/:crewUuid/licenses/expiring", crewLicensesController.getExpiring);
router.post("/crew/:crewUuid/licenses", crewLicensesController.create);
router.patch("/crew/:crewUuid/licenses/:licUuid", crewLicensesController.update);
router.delete("/crew/:crewUuid/licenses/:licUuid", crewLicensesController.delete);
router.patch("/crew/:crewUuid/licenses/:licUuid/archive", crewLicensesController.archive);
router.patch("/crew/:crewUuid/licenses/:licUuid/unarchive", crewLicensesController.unarchive);
router.post("/crew/:crewUuid/licenses/:licUuid/attachments", crewLicensesController.addAttachment);
router.delete("/crew/:crewUuid/licenses/:licUuid/attachments/:attUuid", crewLicensesController.removeAttachment);

// ============================================
// TRAINING
// ============================================
router.get("/crew/:crewUuid/training", crewTrainingController.getAll);
router.get("/crew/:crewUuid/training/expiring", crewTrainingController.getExpiring);
router.post("/crew/:crewUuid/training", crewTrainingController.create);
router.patch("/crew/:crewUuid/training/:trainUuid", crewTrainingController.update);
router.delete("/crew/:crewUuid/training/:trainUuid", crewTrainingController.delete);
router.post("/crew/:crewUuid/training/:trainUuid/attachments", crewTrainingController.addAttachment);
router.delete("/crew/:crewUuid/training/:trainUuid/attachments/:attUuid", crewTrainingController.removeAttachment);

// ============================================
// SEA SERVICE
// ============================================
router.get("/crew/:crewUuid/sea-service", crewSeaServiceController.getAll);
router.get("/crew/:crewUuid/sea-service/by-type", crewSeaServiceController.getByType);
router.get("/crew/:crewUuid/sea-service/experience", crewSeaServiceController.getTotalExperience);
router.post("/crew/:crewUuid/sea-service", crewSeaServiceController.create);
router.patch("/crew/:crewUuid/sea-service/:seaUuid", crewSeaServiceController.update);
router.delete("/crew/:crewUuid/sea-service/:seaUuid", crewSeaServiceController.delete);
router.post("/crew/:crewUuid/sea-service/:seaUuid/attachments", crewSeaServiceController.addAttachment);
router.delete("/crew/:crewUuid/sea-service/:seaUuid/attachments/:attUuid", crewSeaServiceController.removeAttachment);

// ============================================
// MEDICALS
// ============================================
router.get("/crew/:crewUuid/medicals", crewMedicalController.getMedicals);
router.get("/crew/:crewUuid/medicals/fitness-status", crewMedicalController.getFitnessStatus);
router.get("/crew/:crewUuid/medicals/all", crewMedicalController.getAllMedicalData);
router.post("/crew/:crewUuid/medicals", crewMedicalController.createMedical);
router.patch("/crew/:crewUuid/medicals/:medUuid", crewMedicalController.updateMedical);
router.delete("/crew/:crewUuid/medicals/:medUuid", crewMedicalController.deleteMedical);
router.post("/crew/:crewUuid/medicals/:medUuid/attachments", crewMedicalController.addMedicalAttachment);
router.delete("/crew/:crewUuid/medicals/:medUuid/attachments/:attUuid", crewMedicalController.removeMedicalAttachment);

// ============================================
// DOCTOR VISITS
// ============================================
router.get("/crew/:crewUuid/doctor-visits", crewMedicalController.getDoctorVisits);
router.post("/crew/:crewUuid/doctor-visits", crewMedicalController.createDoctorVisit);
router.patch("/crew/:crewUuid/doctor-visits/:visitUuid", crewMedicalController.updateDoctorVisit);
router.delete("/crew/:crewUuid/doctor-visits/:visitUuid", crewMedicalController.deleteDoctorVisit);
router.post("/crew/:crewUuid/doctor-visits/:visitUuid/attachments", crewMedicalController.addDoctorVisitAttachment);
router.delete("/crew/:crewUuid/doctor-visits/:visitUuid/attachments/:attUuid", crewMedicalController.removeDoctorVisitAttachment);

// ============================================
// BRIEFINGS (G1)
// ============================================
router.get("/crew/:crewUuid/briefings", crewBriefingController.getBriefings);
router.get("/crew/:crewUuid/briefings/all", crewBriefingController.getAllBriefingData);
router.post("/crew/:crewUuid/briefings", crewBriefingController.createBriefing);
router.patch("/crew/:crewUuid/briefings/:briefingUuid", crewBriefingController.updateBriefing);
router.delete("/crew/:crewUuid/briefings/:briefingUuid", crewBriefingController.deleteBriefing);
router.post("/crew/:crewUuid/briefings/:briefingUuid/attachments", crewBriefingController.addBriefingAttachment);
router.delete("/crew/:crewUuid/briefings/:briefingUuid/attachments/:attUuid", crewBriefingController.removeBriefingAttachment);
router.get("/briefing-attachments/:attUuid/raw", crewBriefingController.serveBriefingAttachment);

// ============================================
// DE-BRIEFINGS (G2)
// ============================================
router.get("/crew/:crewUuid/debriefings", crewBriefingController.getDebriefings);
router.post("/crew/:crewUuid/debriefings", crewBriefingController.createDebriefing);
router.patch("/crew/:crewUuid/debriefings/:debriefingUuid", crewBriefingController.updateDebriefing);
router.delete("/crew/:crewUuid/debriefings/:debriefingUuid", crewBriefingController.deleteDebriefing);
router.post("/crew/:crewUuid/debriefings/:debriefingUuid/attachments", crewBriefingController.addDebriefingAttachment);
router.delete("/crew/:crewUuid/debriefings/:debriefingUuid/attachments/:attUuid", crewBriefingController.removeDebriefingAttachment);
router.get("/debriefing-attachments/:attUuid/raw", crewBriefingController.serveDebriefingAttachment);

// ============================================
// ATTACHMENT RAW STREAMING ROUTES (filesystem)
// ============================================
router.get("/documents/attachments/:attUuid/raw", crewDocumentsController.serveAttachment);
router.get("/visas/attachments/:attUuid/raw", crewVisasController.serveAttachment);
router.get("/education/attachments/:attUuid/raw", crewEducationController.serveAttachment);
router.get("/licenses/attachments/:attUuid/raw", crewLicensesController.serveAttachment);
router.get("/training/attachments/:attUuid/raw", crewTrainingController.serveAttachment);
router.get("/sea-service/attachments/:attUuid/raw", crewSeaServiceController.serveAttachment);
router.get("/medical/attachments/:attUuid/raw", crewMedicalController.serveMedicalAttachment);
router.get("/doctor-visits/attachments/:attUuid/raw", crewMedicalController.serveDoctorVisitAttachment);

// ============================================
// TRANSFER FROM RECRUITMENT
// ============================================
router.post("/transfer/recruitment", crewTransferController.transferFromRecruitment);
router.get("/transfer/recruitment/:recCanUuid/check-duplicate", crewTransferController.checkDuplicate);
router.post("/transfer/validate", crewTransferController.validateTransfer);

// ============================================
// CREW IMPORT (Excel/CSV)
// ============================================
// Import files are sent as raw binary (application/octet-stream). Use a route-
// level body parser with a high limit so large workbooks (lakhs of rows) are
// accepted without raising the global JSON limit.
const importBodyParser = raw({ type: "application/octet-stream", limit: "200mb" });
// Attachment ZIP uploads may arrive with a zip content-type; accept both.
const attachmentZipBodyParser = raw({
  type: ["application/zip", "application/octet-stream", "application/x-zip-compressed"],
  limit: "200mb",
});
router.get("/import/template", requireCrewBulkAccess("view", true), requireCrewBulkAccess("create", true), crewImportController.downloadTemplate);
router.post("/import/validate", requireCrewBulkAccess("view", true), requireCrewBulkAccess("create", true), importBodyParser, crewImportController.validate);
router.post("/import/execute", requireCrewBulkAccess("view", true), requireCrewBulkAccess("create", true), importBodyParser, crewImportController.execute);
router.post("/import/attachments", requireCrewBulkAccess("view"), requireCrewBulkAccess("edit"), attachmentZipBodyParser, crewImportController.importAttachments);

// ============================================
// CLIENT ATTACHMENT CONVERTER
// ============================================
const converterZipBodyParser = raw({
  type: ["application/zip", "application/octet-stream", "application/x-zip-compressed"],
  limit: "200mb",
});
router.get("/attachment-converter/profiles", requireCrewBulkAccess("view"), attachmentConverterController.listProfiles);
router.post("/attachment-converter/analyze", requireCrewBulkAccess("view"), converterZipBodyParser, attachmentConverterController.analyze);
router.post("/attachment-converter/convert", requireCrewBulkAccess("view"), converterZipBodyParser, attachmentConverterController.convert);

export default router;
