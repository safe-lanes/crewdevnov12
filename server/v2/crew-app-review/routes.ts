import { Router } from "express";
import { requirePermission } from "../../middleware/requirePermission";
import { crewAppReviewController } from "./crewAppReviewController";

/** Office review of changes sent from the crew mobile app (Crew Pool > Portal Submissions). */
const MENU = "Crew Portal Submissions";
const router = Router();

router.get("/submissions", requirePermission(MENU, "view"), crewAppReviewController.list);
router.get("/submissions/:pendingUuid/files/:fileUuid", requirePermission(MENU, "view"), crewAppReviewController.file);
router.post("/submissions/:pendingUuid/approve", requirePermission(MENU, "edit"), crewAppReviewController.approve);
router.post("/submissions/:pendingUuid/reject", requirePermission(MENU, "edit"), crewAppReviewController.reject);

export default router;
