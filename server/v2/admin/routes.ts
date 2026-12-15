import { Router } from "express";
import {
  formsController,
  formStructureController,
  rankGroupsController,
  availableRanksController,
  promotionHierarchiesController,
  trainingMasterController,
  companyTrainingGroupsController,
  companyTrainingsController,
  companyTrainingRequirementsController,
  companyRanksController,
  vesselGroupsController,
  vesselDraftsController,
  vesselRevisionsController,
  trainingMatrixVesselDraftsController,
  trainingMatrixVesselRevisionsController,
  accessControlController,
  vesselOrgChartController,
} from "./controllers";
import { requirePermission } from "../../middleware/requirePermission";
import { trainingMatrixPolicyController } from "./controllers/trainingMatrixPolicyController";
import { requireTrustedAccessControlAdmin } from "../../middleware/requireTrustedAccessControlAdmin";
import { trainingComplianceSettingsController } from "./controllers/trainingComplianceSettingsController";
import { formPartController } from "./controllers/formPartController";
import { actionPermissionsController } from "./controllers/actionPermissionsController";
import { applicabilityController } from "./controllers/applicabilityController";
import { kpiTargetsController } from "./controllers/kpiTargetsController";
import { readDashboardKpis } from "./services/dashboardKpis";
import { kpiYear } from "./services/kpiTargets";
import { accessControlHandler } from "./controllers/accessControlController";
import { promotionDestinationsController } from "./controllers/promotionDestinationsController";

const router = Router();

router.get("/dashboard-kpis/:year", requirePermission("Dashboard", "view"),
  accessControlHandler(req => readDashboardKpis(kpiYear(req.params.year))));
router.get("/kpis", requirePermission("KPIs", "view"), kpiTargetsController.catalogue);
router.get("/kpis/:code/targets/:year", requirePermission("KPIs", "view"), kpiTargetsController.read);
router.put("/kpis/:code/targets/:year", requirePermission("KPIs", "view"), kpiTargetsController.save);

router.get("/forms", requirePermission("Forms", "view"), formsController.getAll);
router.get("/forms/:id/rule-dimensions", requirePermission("Forms", "view"), formsController.getRuleDimensions);
// Retired in favor of the relationship-scoped Company Form submission API.
// Keep this exact route ahead of /forms/:id so the old path cannot resolve as
// a form ID or fall through to the SPA.
router.get("/forms/eligible-submissions", (_req, res) => {
  res.status(410).json({
    error: "endpoint_retired",
    message: "Use the relationship-scoped Company Form submission endpoints.",
  });
});
router.get("/forms/for-rank/:rankLabel", formsController.getFormForRank);
router.post("/forms/cleanup-duplicates", requirePermission("Forms", "delete"), formsController.cleanupDuplicates);
router.get("/forms/:id/subject-stages", requirePermission("Forms", "view"), formsController.getSubjectStages);
router.get("/forms/:id/parts", requirePermission("Forms", "view"), formsController.getParts);
router.get("/forms/:id", requirePermission("Forms", "view"), formsController.getById);
router.post("/forms", requirePermission("Forms", "create"), formsController.create);
router.post("/forms/:id/archive", requirePermission("Forms", "delete"), formsController.archive);
router.put("/forms/:id", requirePermission("Forms", "edit"), formsController.update);
router.patch("/forms/:id", requirePermission("Forms", "edit"), formsController.updateLockFlag);
router.delete("/forms/:id", requirePermission("Forms", "delete"), formsController.delete);

router.get("/forms/:id/versions", requirePermission("Forms", "view"), formsController.getVersions);
router.post("/forms/:id/versions", requirePermission("Forms", "create"), formsController.createVersion);
router.post("/forms/:id/initial-draft", requirePermission("Forms", "create"), requirePermission("Forms", "edit"), formsController.ensureInitialStandardDraft);

router.get("/form-versions/:versionId/configuration", formsController.getVersionConfiguration);
router.post("/form-versions/:fvUuid/parts", requirePermission("Forms", "edit"), formPartController.create);
router.put("/form-versions/:fvUuid/parts/reorder", requirePermission("Forms", "edit"), formPartController.reorder);
router.patch("/form-versions/:fvUuid/parts/:partUuid", requirePermission("Forms", "edit"), formPartController.rename);
router.delete("/form-versions/:fvUuid/parts/:partUuid", requirePermission("Forms", "edit"), formPartController.remove);
router.get(
  "/form-versions/:fvUuid/parts/:partUuid/structure",
  requirePermission("Forms", "view"),
  formStructureController.getStructure,
);
router.put(
  "/form-versions/:fvUuid/parts/:partUuid/structure",
  requirePermission("Forms", "edit"),
  formStructureController.replaceStructure,
);
router.put(
  "/form-versions/:fvUuid/structures",
  requirePermission("Forms", "edit"),
  formStructureController.replaceStructures,
);
router.get("/form-versions/:id/applicability", requirePermission("Forms", "view"), applicabilityController.read);
router.get("/form-versions/:id/applicability/assignments", requirePermission("Forms", "view"), applicabilityController.assignments);
router.post("/form-versions/:id/applicability/preview", requirePermission("Forms", "view"), applicabilityController.preview);
router.put("/form-versions/:id/applicability", requirePermission("Forms", "edit"), applicabilityController.write);
router.get("/form-versions/:id", requirePermission("Forms", "view"), formsController.getVersionById);
router.put("/form-versions/:id", requirePermission("Forms", "edit"), formsController.updateVersion);
router.post("/form-versions/:id/release", requirePermission("Forms", "edit"), formsController.releaseVersion);
router.delete("/form-versions/:id", requirePermission("Forms", "delete"), formsController.deleteVersion);

router.get("/rank-groups", requirePermission("Forms", "view"), rankGroupsController.getAll);
router.get("/rank-groups/check-assignment", requirePermission("Forms", "view"), rankGroupsController.checkAssignment);
router.get("/rank-groups/form/:formId", requirePermission("Forms", "view"), rankGroupsController.getByFormId);
router.get("/rank-groups/form/:formId/rank-conflicts", requirePermission("Forms", "view"), rankGroupsController.getRankConflicts);
router.get("/rank-groups/:id/copy-sources", requirePermission("Forms", "view"), rankGroupsController.getCopySources);
router.post("/rank-groups/:id/copy-configuration", requirePermission("Forms", "create"), rankGroupsController.copyConfiguration);
router.get("/rank-groups/:id", requirePermission("Forms", "view"), rankGroupsController.getById);
router.post("/rank-groups", requirePermission("Forms", "create"), rankGroupsController.create);
router.put("/rank-groups/:id", requirePermission("Forms", "edit"), rankGroupsController.update);
router.put("/rank-groups/:id/configuration", requirePermission("Forms", "edit"), rankGroupsController.updateConfiguration);
router.post("/rank-groups/:id/release-configuration", requirePermission("Forms", "edit"), rankGroupsController.releaseConfiguration);
router.post("/rank-groups/:id/archive", requirePermission("Forms", "delete"), rankGroupsController.archive);
router.post("/rank-groups/:id/unarchive", requirePermission("Forms", "edit"), rankGroupsController.unarchive);
router.delete("/rank-groups/:id", requirePermission("Forms", "delete"), rankGroupsController.delete);

router.get("/available-ranks", availableRanksController.getAll);
router.post("/available-ranks", availableRanksController.create);
router.post("/available-ranks/reorder", availableRanksController.reorder);
router.put("/available-ranks/:id", availableRanksController.update);
router.delete("/available-ranks/:id", availableRanksController.delete);
router.delete("/available-ranks", availableRanksController.deleteAll);

router.get("/promotion-hierarchies", promotionHierarchiesController.getAll);
router.get("/promotion-destinations", promotionDestinationsController.list);
router.get("/promotion-destination-ranks", promotionDestinationsController.catalog);
router.put("/promotion-destinations/:sourceRankUuid", requirePermission("Rank Admin", "edit"), promotionDestinationsController.save);
router.delete("/promotion-destinations/:sourceRankUuid", requirePermission("Rank Admin", "edit"), promotionDestinationsController.remove);
router.get("/promotion-hierarchies/:id", promotionHierarchiesController.getById);
router.post("/promotion-hierarchies", requirePermission("Rank Admin", "create"), promotionHierarchiesController.create);
router.patch("/promotion-hierarchies/:id", requirePermission("Rank Admin", "edit"), promotionHierarchiesController.update);
router.delete("/promotion-hierarchies/:id", requirePermission("Rank Admin", "delete"), promotionHierarchiesController.delete);

router.get("/training-master", trainingMasterController.getAll);
router.patch("/training-master/batch", trainingMasterController.batchUpdate);
router.post("/training-master/reorder", trainingMasterController.reorder);
router.get("/training-master/:id", trainingMasterController.getById);
router.post("/training-master", trainingMasterController.create);
router.patch("/training-master/:id", trainingMasterController.update);
router.delete("/training-master/:id", trainingMasterController.delete);

router.get("/company-training-groups", companyTrainingGroupsController.getAll);
router.patch("/company-training-groups/:code", companyTrainingGroupsController.updateByCode);

router.get("/company-trainings", companyTrainingsController.getAll);
router.post("/company-trainings/import", companyTrainingsController.import);
router.post("/company-trainings/reorder", companyTrainingsController.reorder);
router.get("/company-trainings/:id", companyTrainingsController.getById);
router.post("/company-trainings", companyTrainingsController.create);
router.patch("/company-trainings/:id", companyTrainingsController.update);
router.delete("/company-trainings/:id", companyTrainingsController.delete);

router.get("/company-training-requirements", companyTrainingRequirementsController.getAll);
router.post("/company-training-requirements/batch", companyTrainingRequirementsController.upsertBatch);

router.get("/company-ranks", companyRanksController.getAll);
router.post("/company-ranks", companyRanksController.saveAll);
router.get("/company-ranks/by-name/:rankName", companyRanksController.getByName);

router.get("/vessel-groups", vesselGroupsController.getAll);
router.get("/vessel-groups/:id", vesselGroupsController.getById);
router.post("/vessel-groups", vesselGroupsController.create);
router.patch("/vessel-groups/:id", vesselGroupsController.update);
router.delete("/vessel-groups/:id", vesselGroupsController.delete);

router.get("/vessel-drafts", vesselDraftsController.getAll);
router.post("/vessel-drafts/upsert", vesselDraftsController.upsert);
router.get("/vessel-drafts/by-vessel/:vesselId", vesselDraftsController.getByVesselId);
router.get("/vessel-drafts/:id", vesselDraftsController.getById);
router.post("/vessel-drafts", vesselDraftsController.create);
router.patch("/vessel-drafts/:id", vesselDraftsController.update);
router.delete("/vessel-drafts/:id", vesselDraftsController.delete);

router.get("/vessel-revisions", vesselRevisionsController.getAll);
router.post("/vessel-revisions/submit", vesselRevisionsController.submit);
router.get("/vessel-revisions/by-vessel/:vesselId", vesselRevisionsController.getByVesselId);
router.get("/vessel-revisions/ranks/:vesselId", vesselRevisionsController.getRanks);
router.get("/vessel-revisions/next-revision/:vesselId", vesselRevisionsController.getNextRevision);
router.get("/vessel-revisions/:id", vesselRevisionsController.getById);
router.post("/vessel-revisions", vesselRevisionsController.create);

router.get("/training-matrix-equivalents/:vesselId", requirePermission("Admin Training Matrix", "view"), trainingMatrixPolicyController.read);
router.put("/training-matrix-equivalents/:vesselId", requirePermission("Admin Training Matrix", "edit"), trainingMatrixPolicyController.write);
router.get("/training-matrix-vessel-drafts", trainingMatrixVesselDraftsController.getAll);
router.post("/training-matrix-vessel-drafts/upsert", requirePermission("Admin Training Matrix", "edit"), trainingMatrixVesselDraftsController.upsert);
router.get("/training-matrix-vessel-drafts/by-vessel/:vesselId", trainingMatrixVesselDraftsController.getByVesselId);
router.get("/training-matrix-vessel-drafts/:id", trainingMatrixVesselDraftsController.getById);
router.post("/training-matrix-vessel-drafts", requirePermission("Admin Training Matrix", "edit"), trainingMatrixVesselDraftsController.create);
router.patch("/training-matrix-vessel-drafts/:id", requirePermission("Admin Training Matrix", "edit"), trainingMatrixVesselDraftsController.update);
router.delete("/training-matrix-vessel-drafts/:id", requirePermission("Admin Training Matrix", "delete"), trainingMatrixVesselDraftsController.delete);

router.get("/training-matrix-vessel-revisions", trainingMatrixVesselRevisionsController.getAll);
router.post("/training-matrix-vessel-revisions/submit", requirePermission("Admin Training Matrix", "edit"), trainingMatrixVesselRevisionsController.submit);
router.get("/training-matrix-vessel-revisions/by-vessel/:vesselId", trainingMatrixVesselRevisionsController.getByVesselId);
router.get("/training-matrix-vessel-revisions/next-revision/:vesselId", trainingMatrixVesselRevisionsController.getNextRevision);
router.get("/training-matrix-vessel-revisions/:id", trainingMatrixVesselRevisionsController.getById);
router.post("/training-matrix-vessel-revisions", requirePermission("Admin Training Matrix", "edit"), trainingMatrixVesselRevisionsController.create);

router.get("/access-control/menus", accessControlController.getAllMenus);
router.post("/access-control/menus", requireTrustedAccessControlAdmin(), accessControlController.createMenu);
router.put("/access-control/menus/:muid", requireTrustedAccessControlAdmin(), accessControlController.updateMenu);
router.delete("/access-control/menus/:muid", requireTrustedAccessControlAdmin(), accessControlController.deleteMenu);

router.get("/access-control/roles", accessControlController.getAllRoles);
router.post("/access-control/roles", requireTrustedAccessControlAdmin(), accessControlController.createRole);
router.put("/access-control/roles/:ruid", requireTrustedAccessControlAdmin(), accessControlController.updateRole);
router.delete("/access-control/roles/:ruid", requireTrustedAccessControlAdmin(), accessControlController.deleteRole);

router.get("/access-control/my-permissions", accessControlController.getMyPermissions);
router.get("/training-compliance/my-permission", trainingComplianceSettingsController.mine);
router.get("/training-compliance/settings", requireTrustedAccessControlAdmin(), trainingComplianceSettingsController.get);
router.put("/training-compliance/settings", requireTrustedAccessControlAdmin(), trainingComplianceSettingsController.save);
router.get("/access-control/roles/:ruid/training-compliance", requireTrustedAccessControlAdmin(), trainingComplianceSettingsController.grant);
router.get("/access-control/roles/:ruid/kpi-targets", requireTrustedAccessControlAdmin(), kpiTargetsController.grant);
router.put("/access-control/roles/:ruid/training-compliance", requireTrustedAccessControlAdmin(), trainingComplianceSettingsController.saveGrant);
router.get("/access-control/state", requireTrustedAccessControlAdmin(), accessControlController.state);
router.get("/access-control/audit", requireTrustedAccessControlAdmin(), accessControlController.audit);
router.get("/access-control/roles/:ruid/management", requireTrustedAccessControlAdmin(), accessControlController.getManagement);
router.put("/access-control/roles/:ruid/management", requireTrustedAccessControlAdmin(), accessControlController.saveManagement);
router.get("/access-control/roles/:ruid/permissions", requireTrustedAccessControlAdmin(), accessControlController.getPermissions);
router.get("/access-control/roles/:ruid/recruitment-sections", requireTrustedAccessControlAdmin(), accessControlController.getRecruitmentSections);
router.get("/access-control/roles/:ruid/medical-sections", requireTrustedAccessControlAdmin(), accessControlController.getMedicalSections);
router.get("/access-control/roles/:ruid/briefing-section", requireTrustedAccessControlAdmin(), accessControlController.getBriefingSection);
router.get("/access-control/roles/:ruid/personal-section", requireTrustedAccessControlAdmin(), accessControlController.getPersonalSection);
router.get("/access-control/roles/:ruid/appraisal-sections", requireTrustedAccessControlAdmin(), accessControlController.getAppraisalSections);
router.get("/access-control/roles/:ruid/promotion-sections", requireTrustedAccessControlAdmin(), accessControlController.getPromotionSections);
router.put("/access-control/roles/:ruid/permissions", requireTrustedAccessControlAdmin(), accessControlController.savePermissions);
router.put("/access-control/roles/:ruid/combined-permissions", requireTrustedAccessControlAdmin(), accessControlController.saveCombinedPermissions);
router.get("/access-control/roles/:ruid/action-permissions", requireTrustedAccessControlAdmin(), actionPermissionsController.get);
router.put("/access-control/roles/:ruid/action-permissions", requireTrustedAccessControlAdmin(), actionPermissionsController.save);

router.get("/vessel-org-chart", vesselOrgChartController.getAll);
router.get("/vessel-org-chart/rank-scope", vesselOrgChartController.getRankScope);
router.post("/vessel-org-chart", vesselOrgChartController.saveAll);

export default router;
