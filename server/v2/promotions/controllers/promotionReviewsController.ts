import { Request, Response } from "express";
import { PromotionReviewsService } from "../services";
import { promotionLookupsService } from "../services/promotionLookupsService";
import { promotionReviewWritableSchema, PromotionGuardError, PromotionConflictError } from "../services/promotionReviewsService";
import { getDb } from "../../db.js";
import {
  promoChecklistAttachmentsV2,
  promoChecklistProgressV2,
  promotionReviewsV2,
} from "../../../../shared/v2/promotions/schema.js";
import { eq, and } from "drizzle-orm";
import { serveAttachmentFromFilePath } from "../../shared/serveAttachmentHelper.js";
import {
  PromotionsAccessError,
  getCurrentlyOnboardCrewIdentifiers,
  isCrewCurrentlyOnboardInVessels,
  resolvePromotionsActorPermissions,
  type PromotionsActorPermissions,
} from "../accessControl";
import {
  enforceAndMergePromotionWrite,
  redactPromotionReviewForActor,
} from "../sectionEnforcement";
import { resolveVerifierContext } from "../verifierContextService";
import { DestinationError } from "../services/promotionDestinationsService";

const service = new PromotionReviewsService();

async function getActor(req: Request): Promise<PromotionsActorPermissions> {
  if (req.promotionsPermissions) return req.promotionsPermissions;
  const actor = await resolvePromotionsActorPermissions(getDb(), req);
  req.promotionsPermissions = actor;
  return actor;
}

async function assertShipCrewOnboard(
  actor: PromotionsActorPermissions,
  crewMemberId: string | null | undefined,
): Promise<void> {
  if (!actor.isShipUser) return;
  const allowed = await isCrewCurrentlyOnboardInVessels(getDb(), crewMemberId, actor.vesselScope);
  if (!allowed) {
    throw new PromotionsAccessError(
      403,
      "Vessel users can only access promotion reviews for crew currently onboard their assigned vessel.",
    );
  }
}

export class PromotionReviewsController {
  async getDestinationOptions(req: Request, res: Response) {
    try {
      const options = await service.getDestinationOptions(req.params.crewMemberId,
        typeof req.query.reviewUuid === "string" ? req.query.reviewUuid : undefined);
      res.json(options);
    } catch (error) {
      if (error instanceof PromotionGuardError || error instanceof DestinationError) {
        return res.status(400).json({ error: error.message });
      }
      console.error("[Promotions V2] Destination options failed:", error);
      res.status(500).json({ error: "Unable to load promotion destinations." });
    }
  }
  async getCriteriaMaster(_req: Request, res: Response) {
    try {
      const criteria = await service.getCriteriaMaster();
      res.json(criteria);
    } catch (error) {
      console.error("[Promotions V2] Failed to fetch criteria master:", error);
      res.status(500).json({ error: "Failed to fetch criteria master" });
    }
  }

  async getCandidates(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const candidates = await promotionLookupsService.listCandidates(actor);
      res.json(candidates);
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to fetch promotion candidates:", error);
      res.status(500).json({ error: "Failed to fetch promotion candidates" });
    }
  }

  async getRankGroupConfig(req: Request, res: Response) {
    try {
      const rawPinned = req.query.pinnedVersionId;
      const pinnedVersionId =
        typeof rawPinned === "string" && rawPinned.trim() !== ""
          ? Number(rawPinned)
          : null;
      const config = await promotionLookupsService.getRankGroupConfig(
        Number.isFinite(pinnedVersionId) ? pinnedVersionId : null,
      );
      res.json(config);
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to fetch promotion rank group config:", error);
      res.status(500).json({ error: "Failed to fetch promotion rank group config" });
    }
  }

  async getCandidateContext(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const { empNo } = req.params;
      if (!empNo) {
        return res.status(400).json({ error: "Employee number is required" });
      }
      const context = await promotionLookupsService.getCandidateContext(actor, empNo);
      if (!context) {
        return res.status(404).json({ error: "Crew member not found" });
      }
      res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.set("Pragma", "no-cache");
      res.set("Expires", "0");
      res.json(context);
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to fetch candidate context:", error);
      res.status(500).json({ error: "Failed to fetch candidate context" });
    }
  }

  async getHierarchies(_req: Request, res: Response) {
    try {
      const hierarchies = await promotionLookupsService.getHierarchies();
      res.json(hierarchies);
    } catch (error) {
      console.error("[Promotions V2] Failed to fetch promotion hierarchies:", error);
      res.status(500).json({ error: "Failed to fetch promotion hierarchies" });
    }
  }

  async getCompanyTrainings(_req: Request, res: Response) {
    try {
      const trainings = await promotionLookupsService.getCompanyTrainings();
      res.json(trainings);
    } catch (error) {
      console.error("[Promotions V2] Failed to fetch company trainings:", error);
      res.status(500).json({ error: "Failed to fetch company trainings" });
    }
  }

  async getVesselRanks(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const { vesselUuid } = req.params;
      if (!vesselUuid) {
        return res.status(400).json({ error: "Vessel UUID is required" });
      }
      const ranks = await promotionLookupsService.getVesselRanks(actor, vesselUuid);
      res.json(ranks);
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to fetch vessel ranks:", error);
      res.status(500).json({ error: "Failed to fetch vessel ranks" });
    }
  }

  async getAllReviews(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const reviews = await service.getAllReviews();
      const scoped = actor.isShipUser
        ? await (async () => {
            const onboardIds = await getCurrentlyOnboardCrewIdentifiers(getDb(), actor.vesselScope);
            return reviews.filter((r: any) => r?.crewMemberId && onboardIds.has(r.crewMemberId));
          })()
        : reviews;
      res.json(scoped.map((r: any) => redactPromotionReviewForActor(r, actor)));
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to fetch reviews:", error);
      res.status(500).json({ error: "Failed to fetch promotion reviews" });
    }
  }

  async getReviewByUuid(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const { reviewUuid } = req.params;
      const review = await service.getReviewByUuid(reviewUuid);
      if (!review) return res.status(404).json({ error: "Promotion review not found" });
      await assertShipCrewOnboard(actor, review.crewMemberId);
      res.json(redactPromotionReviewForActor(review, actor));
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to fetch review:", error);
      res.status(500).json({ error: "Failed to fetch promotion review" });
    }
  }

  async getReviewById(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const id = parseInt(req.params.id);
      const review = await service.getReviewById(id);
      if (!review) return res.status(404).json({ error: "Promotion review not found" });
      await assertShipCrewOnboard(actor, review.crewMemberId);
      res.json(redactPromotionReviewForActor(review, actor));
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to fetch review:", error);
      res.status(500).json({ error: "Failed to fetch promotion review" });
    }
  }

  async getReviewsByCrewMember(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const { crewMemberId } = req.params;
      await assertShipCrewOnboard(actor, crewMemberId);
      const reviews = await service.getReviewsByCrewMember(crewMemberId);
      res.json(reviews.map((r: any) => redactPromotionReviewForActor(r, actor)));
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to fetch reviews for crew:", error);
      res.status(500).json({ error: "Failed to fetch promotion reviews" });
    }
  }

  async getReviewByCrewAndRank(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const { crewMemberId, promotionToRank } = req.params;
      await assertShipCrewOnboard(actor, crewMemberId);
      const review = await service.getReviewByCrewAndRank(crewMemberId, decodeURIComponent(promotionToRank));
      if (!review) return res.status(404).json({ error: "Promotion review not found" });
      res.json(redactPromotionReviewForActor(review, actor));
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to fetch review:", error);
      res.status(500).json({ error: "Failed to fetch promotion review" });
    }
  }

  async createReview(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const parsed = promotionReviewWritableSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid promotion review payload", details: parsed.error.flatten() });
      }
      await assertShipCrewOnboard(actor, parsed.data.crewMemberId);
      // Actor is always derived from the authenticated login; never trust req.body.auditUserUuid.
      const { auditUserUuid: _ignored, ...cleanPayload } = parsed.data as Record<string, unknown>;
      const verifierContext =
        cleanPayload.checklistProgressData !== undefined && typeof cleanPayload.crewMemberId === "string"
          ? await resolveVerifierContext(getDb(), actor, cleanPayload.crewMemberId)
          : null;
      const safePayload = enforceAndMergePromotionWrite(null, cleanPayload, actor, verifierContext);
      const review = await service.createReview({ ...safePayload, auditUserUuid: actor.actorUuid });
      console.log(`[Promotions V2] Created review ${review?.reviewUuid} for crew ${review?.crewMemberId}`);
      res.status(201).json(review ? redactPromotionReviewForActor(review, actor) : review);
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        const code = error.status === 409 ? "conflict" : error.status === 400 ? "validation_error" : "forbidden";
        return res.status(error.status).json({ error: code, message: error.message });
      }
      if (error instanceof PromotionGuardError) {
        return res.status(400).json({ error: error.message });
      }
      console.error("[Promotions V2] Failed to create review:", error);
      res.status(500).json({ error: "Failed to create promotion review" });
    }
  }

  async getVerifierContext(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const { reviewUuid } = req.params;
      const existing = await service.getReviewByUuid(reviewUuid);
      if (!existing) return res.status(404).json({ error: "Promotion review not found" });
      await assertShipCrewOnboard(actor, existing.crewMemberId);
      const context = await resolveVerifierContext(getDb(), actor, existing.crewMemberId);
      res.json(context);
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to resolve verifier context:", error);
      res.status(500).json({ error: "Failed to resolve verifier context" });
    }
  }

  async updateReview(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const { reviewUuid } = req.params;
      const parsed = promotionReviewWritableSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid promotion review payload", details: parsed.error.flatten() });
      }
      const existing = await service.getReviewByUuid(reviewUuid);
      if (!existing) return res.status(404).json({ error: "Promotion review not found" });

      await assertShipCrewOnboard(actor, existing.crewMemberId);
      if (
        parsed.data.crewMemberId &&
        parsed.data.crewMemberId !== existing.crewMemberId
      ) {
        await assertShipCrewOnboard(actor, parsed.data.crewMemberId);
      }

      // Actor is always derived from the authenticated login; never trust req.body.auditUserUuid.
      const {
        auditUserUuid: _ignored,
        expectedChecklistVersion,
        // Destination identity guard (crew_main): not a writable field, so it must
        // bypass the section merge and reach the service unchanged.
        expectedPromotionToRank,
        ...cleanPayload
      } = parsed.data as Record<string, unknown>;

      const applyUpdate = async (currentExisting: Record<string, any>) => {
        if (
          cleanPayload.checklistProgressData !== undefined &&
          typeof expectedChecklistVersion === "string" &&
          expectedChecklistVersion.length > 0 &&
          currentExisting.checklistVersion !== expectedChecklistVersion
        ) {
          throw new PromotionConflictError(
            "This checklist was changed by someone else — please reload.",
          );
        }
        const verifierContext =
          cleanPayload.checklistProgressData !== undefined
            ? await resolveVerifierContext(getDb(), actor, currentExisting.crewMemberId)
            : null;
        const safePayload = enforceAndMergePromotionWrite(
          currentExisting,
          cleanPayload,
          actor,
          verifierContext,
        );
        if (Object.keys(safePayload).length === 0) {
          return redactPromotionReviewForActor(currentExisting, actor);
        }
        const updated = await service.updateReview(reviewUuid, {
          ...safePayload,
          ...(typeof expectedPromotionToRank === "string" ? { expectedPromotionToRank } : {}),
          auditUserUuid: actor.actorUuid,
        });
        if (!updated) return null;
        console.log(`[Promotions V2] Updated review ${reviewUuid}`);
        return redactPromotionReviewForActor(updated, actor);
      };

      const result =
        cleanPayload.checklistProgressData !== undefined
          ? await service.withChecklistLock(reviewUuid, async () => {
              const freshExisting = await service.getReviewByUuid(reviewUuid);
              if (!freshExisting) return null;
              return applyUpdate(freshExisting);
            })
          : await applyUpdate(existing);

      if (!result) return res.status(404).json({ error: "Promotion review not found" });
      res.json(result);
    } catch (error) {
      if (error instanceof PromotionConflictError) {
        return res.status(409).json({ error: "conflict", message: error.message });
      }
      if (error instanceof PromotionsAccessError) {
        const code = error.status === 409 ? "conflict" : error.status === 400 ? "validation_error" : "forbidden";
        return res.status(error.status).json({ error: code, message: error.message });
      }
      if (error instanceof PromotionGuardError) {
        return res.status(400).json({ error: error.message });
      }
      console.error("[Promotions V2] Failed to update review:", error);
      res.status(500).json({ error: "Failed to update promotion review" });
    }
  }

  async runHistoricalBackfill(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      // Safe by default: only writes when ?dryRun=false is explicitly passed.
      const dryRun = String(req.query.dryRun ?? "true").toLowerCase() !== "false";
      const actorUuid = actor.actorUuid ?? (req.user?.id != null ? String(req.user.id) : null);
      const result = await service.applyHistoricalBackfill({ dryRun, actorUuid });
      console.log(
        `[Promotions V2] Historical backfill ${dryRun ? "dry-run" : "live"}: ` +
          `${result.applied} applied, ${result.alreadyApplied} already applied, ` +
          `${result.ineligible} ineligible, ${result.errors.length} error(s)`,
      );
      res.json(result);
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to run historical backfill:", error);
      res.status(500).json({ error: "Failed to run historical promotion backfill" });
    }
  }

  async deleteReview(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      const { reviewUuid } = req.params;
      const existing = await service.getReviewByUuid(reviewUuid);
      if (!existing) return res.status(404).json({ error: "Promotion review not found" });
      await assertShipCrewOnboard(actor, existing.crewMemberId);
      const deleted = await service.deleteReview(reviewUuid, actor.actorUuid);
      if (!deleted) return res.status(404).json({ error: "Promotion review not found" });
      console.log(`[Promotions V2] Deleted review ${reviewUuid}`);
      res.json({ success: true });
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to delete review:", error);
      res.status(500).json({ error: "Failed to delete promotion review" });
    }
  }

  async serveRawAttachment(req: Request, res: Response) {
    try {
      const actor = await getActor(req);
      if (!actor.checklist.checklist.view || !actor.checklist.completed.view) {
        return res.status(403).json({
          error: "forbidden",
          message: "You do not have permission to view promotion checklist attachments.",
        });
      }

      const { attUuid } = req.params;
      if (!attUuid) {
        return res.status(400).json({ error: "attUuid is required" });
      }

      const db = getDb();
      const results = await db
        .select({
          attUuid: promoChecklistAttachmentsV2.attUuid,
          fileName: promoChecklistAttachmentsV2.fileName,
          filePath: promoChecklistAttachmentsV2.filePath,
          fileType: promoChecklistAttachmentsV2.fileType,
          crewMemberId: promotionReviewsV2.crewMemberId,
        })
        .from(promoChecklistAttachmentsV2)
        .innerJoin(
          promoChecklistProgressV2,
          and(
            eq(promoChecklistProgressV2.cpUuid, promoChecklistAttachmentsV2.checklistProgressUuid),
            eq(promoChecklistProgressV2.isDeleted, false),
          ),
        )
        .innerJoin(
          promotionReviewsV2,
          and(
            eq(promotionReviewsV2.reviewUuid, promoChecklistProgressV2.reviewUuid),
            eq(promotionReviewsV2.isDeleted, false),
          ),
        )
        .where(
          and(
            eq(promoChecklistAttachmentsV2.attUuid, attUuid),
            eq(promoChecklistAttachmentsV2.isDeleted, false),
          ),
        )
        .limit(1);

      const attachment = results[0];
      if (!attachment) {
        return res.status(404).json({ error: "Attachment not found" });
      }

      await assertShipCrewOnboard(actor, attachment.crewMemberId);

      await serveAttachmentFromFilePath(res, {
        filePath: attachment.filePath,
        fileData: null,
        fileName: attachment.fileName,
        fileType: attachment.fileType,
      });
    } catch (error) {
      if (error instanceof PromotionsAccessError) {
        return res.status(error.status).json({ error: "forbidden", message: error.message });
      }
      console.error("[Promotions V2] Failed to serve raw attachment:", error);
      res.status(500).json({ error: "Failed to serve raw attachment" });
    }
  }
}
