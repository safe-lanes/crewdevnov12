import { Router, type NextFunction, type Request, type Response } from "express";
import { AppraisalResultsController } from "./controllers";
import { getDb } from "../db";
import { resolveAppraisalActorPermissions } from "./sectionPermissions";
import { requireAnyPermission } from "../../middleware/requirePermission";
import type { AppraisalSectionAction } from "../../../shared/appraisal-section-permissions";

const router = Router();
const controller = new AppraisalResultsController();

function requireAppraisalAccess(action: AppraisalSectionAction, options?: { allowDashboardView?: boolean }) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const actor = await resolveAppraisalActorPermissions(getDb(), req);
      const allowed =
        actor.ok &&
        (actor.allGrants[action] || (options?.allowDashboardView === true && actor.dashboardView));
      if (!allowed) {
        res.status(403).json({
          error: "forbidden",
          message: "You do not have permission to perform this action.",
        });
        return;
      }
      req.appraisalPermissions = actor;
      next();
    } catch (error) {
      console.error("[Appraisals V2] Permission check failed:", error);
      res.status(403).json({
        error: "forbidden",
        message: "You do not have permission to perform this action.",
      });
    }
  };
}

const requirePromotionsView = requireAnyPermission(["Promotions", "Promotions All"], "view");

async function requirePromotionRecommendationsAccess(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = await resolveAppraisalActorPermissions(getDb(), req);
    if (actor.ok && actor.moduleGrants.view) {
      req.appraisalPermissions = actor;
      next();
      return;
    }
  } catch {
    // Fall through to Promotions View check.
  }
  await requirePromotionsView(req, res, next);
}

router.get("/my-section-access", async (req, res) => {
  try {
    const actor = await resolveAppraisalActorPermissions(getDb(), req);
    res.json({
      ok: actor.ok,
      isShipUser: actor.isShipUser,
      moduleView: actor.moduleView,
      allGrants: actor.allGrants,
      sections: actor.sections,
    });
  } catch (error) {
    console.error("[Appraisals V2] Failed to resolve section access:", error);
    res.status(500).json({ error: "Failed to resolve section access" });
  }
});

router.get("/", requireAppraisalAccess("view", { allowDashboardView: true }), (req, res) => controller.getAll(req, res));
router.get("/crew/:crewMemberId/promotion-recommendations", requirePromotionRecommendationsAccess, (req, res) => controller.getPromotionRecommendations(req, res));
router.get("/crew/:crewMemberId", requireAppraisalAccess("view"), (req, res) => controller.getByCrewMember(req, res));
router.get("/:id", requireAppraisalAccess("view"), (req, res) => controller.getById(req, res));
router.post("/", requireAppraisalAccess("create"), (req, res) => controller.create(req, res));
router.put("/:id", requireAppraisalAccess("edit"), (req, res) => controller.update(req, res));
router.delete("/:id", requireAppraisalAccess("delete"), (req, res) => controller.deleteAppraisal(req, res));
router.post("/:id/submit-stage1", requireAppraisalAccess("edit"), (req, res) => controller.submitStage1(req, res));
router.post("/:id/submit-stage2", requireAppraisalAccess("edit"), (req, res) => controller.submitStage2(req, res));
router.post("/:id/submit-stage3", requireAppraisalAccess("edit"), (req, res) => controller.submitStage3(req, res));

export default router;
