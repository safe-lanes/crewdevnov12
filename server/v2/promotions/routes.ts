import { Router, type NextFunction, type Request, type Response } from "express";
import { promotionAttachmentAccess } from "../shared/operationalAttachmentAccess";
import { promotionAggregateAttachmentAccess } from "../shared/attachmentAggregateAccess";
import { redactAttachmentJson } from "../shared/attachmentJsonAccess";
import { PromotionReviewsController } from "./controllers";
import { getDb } from "../db";
import { resolvePromotionsActorPermissions, type PromotionsActorPermissions } from "./accessControl";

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
router.get("/reviews", requirePromotionsOrDashboardView, (req, res) => controller.getAllReviews(req, res));
router.get("/reviews/by-uuid/:reviewUuid", requirePromotionsView, (req, res) => controller.getReviewByUuid(req, res));
router.get("/reviews/by-id/:id", requirePromotionsView, (req, res) => controller.getReviewById(req, res));
router.get("/reviews/crew/:crewMemberId", requirePromotionsView, (req, res) => controller.getReviewsByCrewMember(req, res));
router.get("/reviews/crew/:crewMemberId/rank/:promotionToRank", requirePromotionsView, (req, res) => controller.getReviewByCrewAndRank(req, res));
router.post("/reviews/backfill", requirePromotionsBackfill, (req, res) => controller.runHistoricalBackfill(req, res));
router.post("/reviews", requirePromotionsCreateOrEdit, (req, res) => controller.createReview(req, res));
// PATCH requires Promotions View at the route gate; controller enforces Promotions All Edit
// for any non-checklist change (temporary Stage 1 checklist-only exception pending Stage 2).
router.patch("/reviews/:reviewUuid", requirePromotionsView, (req, res) => controller.updateReview(req, res));
router.delete("/reviews/:reviewUuid", requirePromotionsDelete, (req, res) => controller.deleteReview(req, res));
router.get("/attachments/:attUuid/raw", requirePromotionsView, (req, res) => controller.serveRawAttachment(req, res));

export default router;
