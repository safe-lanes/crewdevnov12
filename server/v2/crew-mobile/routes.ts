import { Router } from "express";
import { crewMobileController } from "./controllers/crewMobileController";

/** Crew mobile app. Access is by identity, not permission: each route serves only the caller's own data. */
const router = Router();

router.get("/me", crewMobileController.getMe);
router.get("/forms", crewMobileController.getForms);
// Changes wait for office approval (see v2/crew-app-review); they are never written directly.
router.post("/submissions", crewMobileController.submitChange);
router.post("/submissions/:pendingUuid/withdraw", crewMobileController.withdrawChange);

export default router;
