import { Router, type NextFunction, type Request, type Response } from "express";
import { promotionAttachmentAccess } from "../shared/operationalAttachmentAccess";
import { promotionAggregateAttachmentAccess } from "../shared/attachmentAggregateAccess";
import { redactAttachmentJson } from "../shared/attachmentJsonAccess";
import { PromotionReviewsController } from "./controllers";
import { getDb } from "../db";
import { resolvePromotionsActorPermissions, type PromotionsActorPermissions } from "./accessControl";
import { promotionDestinationsController } from "../admin/controllers/promotionDestinationsController";

const router = Router();
router.use(promotionAttachmentAccess);
router.use(redactAttachmentJson);
router.use(promotionAggregateAttachmentAccess);
const controller = new PromotionReviewsController();

function requirePromotionsAccess(check: (actor: PromotionsActorPermissions) => boolean) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const actor = await resolvePromotionsActorPermissions(getDb(), req);
      if (!actor.ok || !check(actor)) {
        res.status(403).json({
          error: "forbidden",
          message: "You do not have permission to perform this action.",
        });
        return;
      }
      req.promotionsPermissions = actor;
      next();
    } catch (error) {
      console.error("[Promotions V2] Permission check failed:", error);
      res.status(403).json({
        error: "forbidden",
        message: "You do not have permission to perform this action.",
      });
    }
  };
}

const requirePromotionsView = requirePromotionsAccess((a) => a.promotionsView);
const requirePromotionsOrDashboardView = requirePromotionsAccess((a) => a.promotionsView || a.dashboardView);
const requirePromotionsCreateOrEdit = requirePromotionsAccess((a) => a.allCreate || a.allEdit);
const requirePromotionsDelete = requirePromotionsAccess((a) => a.allDelete);
const requirePromotionsBackfill = requirePromotionsAccess((a) => a.canBackfill);

router.get("/criteria-master", requirePromotionsView, (req, res) => controller.getCriteriaMaster(req, res));
router.get("/candidates", requirePromotionsView, (req, res) => controller.getCandidates(req, res));
router.get("/candidates/:empNo/context", requirePromotionsView, (req, res) => controller.getCandidateContext(req, res));
router.get("/rank-group-config", requirePromotionsView, (req, res) => controller.getRankGroupConfig(req, res));
router.get("/hierarchies", requirePromotionsView, (req, res) => controller.getHierarchies(req, res));
router.get("/company-trainings", requirePromotionsView, (req, res) => controller.getCompanyTrainings(req, res));
router.get("/vessel-ranks/:vesselUuid", requirePromotionsView, (req, res) => controller.getVesselRanks(req, res));
router.get("/reviews", requirePromotionsOrDashboardView, (req, res) => controller.getAllReviews(req, res));
router.get("/verifier-context/:reviewUuid", requirePromotionsView, (req, res) => controller.getVerifierContext(req, res));
router.get("/reviews/by-uuid/:reviewUuid", requirePromotionsView, (req, res) => controller.getReviewByUuid(req, res));
router.get("/reviews/by-id/:id", requirePromotionsView, (req, res) => controller.getReviewById(req, res));
router.get("/reviews/crew/:crewMemberId", requirePromotionsView, (req, res) => controller.getReviewsByCrewMember(req, res));
router.get("/reviews/crew/:crewMemberId/rank/:promotionToRank", requirePromotionsView, (req, res) => controller.getReviewByCrewAndRank(req, res));
router.post("/reviews/backfill", requirePromotionsBackfill, (req, res) => controller.runHistoricalBackfill(req, res));
router.post("/reviews", requirePromotionsCreateOrEdit, (req, res) => controller.createReview(req, res));
// PATCH requires Promotions View at the route gate; controller enforces Stage 2
// per-section and per-checklist permissions with safe point-by-point merge.
router.patch("/reviews/:reviewUuid", requirePromotionsView, (req, res) => controller.updateReview(req, res));
router.delete("/reviews/:reviewUuid", requirePromotionsDelete, (req, res) => controller.deleteReview(req, res));
router.get("/attachments/:attUuid/raw", requirePromotionsView, (req, res) => controller.serveRawAttachment(req, res));
// Promotion destination choices for one crew member (Promotions-owned; Promotions View required).
router.get("/destinations/crew/:crewMemberId", requirePromotionsView, (req, res) => controller.getDestinationOptions(req, res));
// Promotions-owned read of the configured destination mappings (same data as the Admin list),
// so the Promotions table does not depend on Admin endpoints.
router.get("/destination-mappings", requirePromotionsView, promotionDestinationsController.list);

export default router;
