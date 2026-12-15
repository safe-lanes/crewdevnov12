import {
  AppraisalResultsRepository,
  ApprTrainingsRepository,
  ApprTargetsRepository,
  ApprCompetenceAssessmentsRepository,
  ApprBehaviouralAssessmentsRepository,
  ApprTrainingNeedsRepository,
  ApprRecommendationsRepository,
  ApprAppraiserCommentsRepository,
  ApprSeafarerCommentsRepository,
  ApprOfficeReviewsRepository,
  ApprTrainingFollowupsRepository,
  ApprReviewersRepository,
} from "../repositories";
import { CrewMembersRepository } from "../../crew-pool/repositories";
import { assembleV1Response } from "../utils/responseAssembler";
import { applyAuditUser } from "../../admin/utils/auditUser";
import { formsService } from "../../admin/services";
import { v4 as uuidv4 } from "uuid";
import { getDb } from "../../db";
import { masterUsers } from "../../../../shared/schema";
import { eq, and, isNull, isNotNull } from "drizzle-orm";
import { sendEmail, logEmailEvent } from "../../shared/emailService";
import { buildAppraisalReviewEmail } from "../templates/appraisalReviewNotificationTemplate";
import { apprOfficeReviewsV2 } from "../../../../shared/v2/appraisals/schema";
import { keepSavedSeafarersRank } from "../../shared/ranks/liveAppraisalPromotionRankColumns";
import {
  getCurrentlyOnboardCrewIdentifiers,
  isCrewCurrentlyOnboardInVessels,
  isVesselPathOnlyFor,
  type AppraisalActorPermissions,
} from "../sectionPermissions";
import type { AppraisalPartId } from "../../../../shared/appraisal-section-permissions";
import {
  AppraisalSectionPermissionError,
  assertCreateSectionPermissions,
  checkPartAUpdate,
  checkSectionArrayUpdate,
} from "../sectionWriteGuard";
export { AppraisalSectionPermissionError };
import {
  AppraisalRatingVersionError,
  readEffectivenessOptions,
  validateEffectivenessSelections,
  type EffectivenessOption,
  type EffectivenessSelections,
} from "../../../../shared/appraisal-effectiveness";

const appraisalResultsRepo = new AppraisalResultsRepository();
const trainingsRepo = new ApprTrainingsRepository();
const targetsRepo = new ApprTargetsRepository();
const competenceAssessmentsRepo = new ApprCompetenceAssessmentsRepository();
const behaviouralAssessmentsRepo = new ApprBehaviouralAssessmentsRepository();
const trainingNeedsRepo = new ApprTrainingNeedsRepository();
const recommendationsRepo = new ApprRecommendationsRepository();
const appraiserCommentsRepo = new ApprAppraiserCommentsRepository();
const seafarerCommentsRepo = new ApprSeafarerCommentsRepository();
const officeReviewsRepo = new ApprOfficeReviewsRepository();
const trainingFollowupsRepo = new ApprTrainingFollowupsRepository();
const reviewersRepo = new ApprReviewersRepository();
const crewMembersRepo = new CrewMembersRepository();

const APPRAISAL_PINNED_STATUSES = new Set([
  "preliminary",
  "submitted",
  "pending_review",
  "stage2_submitted",
  "reviewed",
  "stage3_submitted",
]);

type ResolvedAppraisalFormVersion = {
  formVersionId: number;
  formVersionUuid: string;
  rankGroupConfig: unknown;
  isLockForm?: boolean;
};

export class FormVersionPinError extends Error {
  constructor(message: string, public readonly reason?: "no_rank" | "unconfigured_rank" | "no_release") {
    super(message);
    this.name = "FormVersionPinError";
  }
}

function statusRequiresAppraisalVersionPin(status: string | null | undefined): boolean {
  return APPRAISAL_PINNED_STATUSES.has((status ?? "").trim().toLowerCase());
}

function sectionViewFromActor(actor?: AppraisalActorPermissions): Record<AppraisalPartId, boolean> | undefined {
  if (!actor) return undefined;
  return {
    A: actor.sections.A.view,
    B: actor.sections.B.view,
    C: actor.sections.C.view,
    D: actor.sections.D.view,
    E: actor.sections.E.view,
    F: actor.sections.F.view,
    G: actor.sections.G.view,
  };
}

async function fetchChildDataForUuids(
  appraisalUuids: string[],
  sectionView?: Record<AppraisalPartId, boolean>,
) {
  const empty = () => Promise.resolve(new Map());
  if (appraisalUuids.length === 0) {
    return {
      trainings: new Map(), targets: new Map(),
      competenceAssessments: new Map(), behaviouralAssessments: new Map(),
      trainingNeeds: new Map(), recommendations: new Map(),
      appraiserComments: new Map(), seafarerComments: new Map(),
      officeReviews: new Map(), trainingFollowups: new Map(),
      reviewers: new Map(),
    };
  }
  const canB = sectionView ? sectionView.B : true;
  const canC = sectionView ? sectionView.C : true;
  const canD = sectionView ? sectionView.D : true;
  const canE = sectionView ? sectionView.E : true;
  const canF = sectionView ? sectionView.F : true;
  const canG = sectionView ? sectionView.G : true;
  const [trainings, targets, competenceAssessments, behaviouralAssessments,
         trainingNeeds, recommendations, appraiserComments, seafarerComments,
         officeReviews, trainingFollowups, reviewers] = await Promise.all([
    canB ? trainingsRepo.findByAppraisalUuids(appraisalUuids) : empty(),
    canB ? targetsRepo.findByAppraisalUuids(appraisalUuids) : empty(),
    canC ? competenceAssessmentsRepo.findByAppraisalUuids(appraisalUuids) : empty(),
    canD ? behaviouralAssessmentsRepo.findByAppraisalUuids(appraisalUuids) : empty(),
    canE ? trainingNeedsRepo.findByAppraisalUuids(appraisalUuids) : empty(),
    canF ? recommendationsRepo.findByAppraisalUuids(appraisalUuids) : empty(),
    canF ? appraiserCommentsRepo.findByAppraisalUuids(appraisalUuids) : empty(),
    canF ? seafarerCommentsRepo.findByAppraisalUuids(appraisalUuids) : empty(),
    canG ? officeReviewsRepo.findByAppraisalUuids(appraisalUuids) : empty(),
    canG ? trainingFollowupsRepo.findByAppraisalUuids(appraisalUuids) : empty(),
    canF ? reviewersRepo.findByAppraisalUuids(appraisalUuids) : empty(),
  ]);
  return { trainings, targets, competenceAssessments, behaviouralAssessments,
           trainingNeeds, recommendations, appraiserComments, seafarerComments,
           officeReviews, trainingFollowups, reviewers };
}

function assembleOne(
  appraisal: any,
  childData: any,
  sectionView?: Record<AppraisalPartId, boolean>,
) {
  const uuid = appraisal.appraisalUuid;
  return assembleV1Response(
    appraisal,
    childData.trainings.get(uuid) || [],
    childData.targets.get(uuid) || [],
    childData.competenceAssessments.get(uuid) || [],
    childData.behaviouralAssessments.get(uuid) || [],
    childData.trainingNeeds.get(uuid) || [],
    childData.recommendations.get(uuid) || [],
    childData.appraiserComments.get(uuid) || [],
    childData.seafarerComments.get(uuid) || [],
    childData.officeReviews.get(uuid) || [],
    childData.trainingFollowups.get(uuid) || [],
    childData.reviewers.get(uuid) || [],
    sectionView,
  );
}

/**
 * Fire-and-forget helper: after G1 rows are synced on Save Draft, finds any
 * manually-added reviewer rows (isAssigned=false, userUuid set, emailSentAt null)
 * and sends them a notification email, then stamps emailSentAt so repeat saves
 * don't re-send.
 */
async function notifyNewManualG1Reviewers(
  appraisalUuid: string,
  seafarerName: string,
  rank: string,
): Promise<void> {
  const db = getDb();
  try {
    const pendingRows = await db
      .select()
      .from(apprOfficeReviewsV2)
      .where(and(
        eq(apprOfficeReviewsV2.appraisalUuid, appraisalUuid),
        eq(apprOfficeReviewsV2.isAssigned, false),
        eq(apprOfficeReviewsV2.isDeleted, false),
        isNull(apprOfficeReviewsV2.emailSentAt),
        isNotNull(apprOfficeReviewsV2.userUuid),
      ));

    if (pendingRows.length === 0) return;

    await triggerAppraisalReviewNotification(
      pendingRows.map((r: typeof apprOfficeReviewsV2.$inferSelect) => ({
        userUuid: r.userUuid!,
        reviewerName: r.name || undefined,
        designation: r.position || undefined,
      })),
      seafarerName,
      rank,
      appraisalUuid,
    );

    const now = new Date();
    await Promise.all(
      pendingRows.map((r: typeof apprOfficeReviewsV2.$inferSelect) =>
        db.update(apprOfficeReviewsV2)
          .set({ emailSentAt: now })
          .where(eq(apprOfficeReviewsV2.id, r.id))
      )
    );
  } catch (err: any) {
    logEmailEvent('ERROR', `[Appraisals V2] notifyNewManualG1Reviewers failed for ${appraisalUuid}:`, err?.message || err);
  }
}

/**
 * Fire-and-forget helper: looks up each reviewer's email from masterUsers
 * and sends them an appraisal review assignment notification.
 */
async function triggerAppraisalReviewNotification(
  reviewers: { userUuid?: string; reviewerName?: string; designation?: string }[],
  seafarerName: string,
  rank: string,
  appraisalUuid: string,
): Promise<void> {
  const origin = process.env.VITE_API_CREWING_URL;
  if (!origin) {
    logEmailEvent('WARN', '[Appraisals V2] VITE_API_CREWING_URL not set — appraisal link will be omitted from email body.');
  }
  const appraisalLink = origin ? `${origin}/crewing?appraisal=${appraisalUuid}` : '';
  const db = getDb();

  for (const reviewer of reviewers) {
    if (!reviewer.userUuid) continue;
    try {
      const userRows = await db
        .select({ email: masterUsers.email, fullname: masterUsers.fullname })
        .from(masterUsers)
        .where(eq(masterUsers.userUuid, reviewer.userUuid))
        .limit(1);
      const user = userRows[0];
      if (!user?.email) {
        logEmailEvent('WARN', `[Appraisals V2] No email for reviewer UUID ${reviewer.userUuid}`);
        continue;
      }
      const emailData = buildAppraisalReviewEmail({
        reviewerName: reviewer.reviewerName || user.fullname || 'Reviewer',
        seafarerName,
        rank,
        appraisalLink,
      });
      logEmailEvent('INFO', `[Appraisals V2] Sending review assignment email to ${user.email}`);
      sendEmail([user.email], emailData.subject, emailData.html);
    } catch (err: any) {
      logEmailEvent('ERROR', `[Appraisals V2] Failed to send email to reviewer ${reviewer.userUuid}:`, err?.message || err);
    }
  }
}

export class AppraisalResultsService {
  private async resolveRequiredAppraisalFormVersion(
    rank: string | null | undefined,
  ): Promise<ResolvedAppraisalFormVersion> {
    const normalizedRank = (rank ?? "").trim();
    if (!normalizedRank) {
      throw new FormVersionPinError(
        "Cannot save this appraisal without a seafarer rank and a released appraisal form version.",
        "no_rank",
      );
    }

    try {
      const formForRank = await formsService.getFormForRank(normalizedRank, "appraisal");
      if (!formForRank) {
        throw new FormVersionPinError(
          `No appraisal form configured for rank "${normalizedRank}". Assign the rank to an active appraisal rank group before saving this appraisal.`,
          "unconfigured_rank",
        );
      }
      const formVersionId = formForRank?.formVersionId;
      const formVersionUuid = formForRank?.formVersionUuid;
      if (formForRank.noReleasedVersion) {
        throw new FormVersionPinError(
          `No released appraisal form version exists for rank "${normalizedRank}". Release a form version before saving this appraisal.`,
          "no_release",
        );
      }
      if (
        typeof formVersionId !== "number" ||
        !Number.isInteger(formVersionId) ||
        formVersionId < 1 ||
        !formVersionUuid
      ) {
        throw new FormVersionPinError(
          `No released appraisal form version exists for rank "${normalizedRank}". Release a form version before saving this appraisal.`,
        );
      }
      return { formVersionId, formVersionUuid, rankGroupConfig: formForRank.rankGroupConfig, isLockForm: formForRank.isLockForm };
    } catch (error) {
      if (error instanceof FormVersionPinError) throw error;
      throw new FormVersionPinError(
        `Unable to resolve a released appraisal form version for rank "${normalizedRank}". This appraisal was not saved.`,
      );
    }
  }

  private async resolveAppraisalRatingVersion(params: {
    status: string | null | undefined;
    rank: string | null | undefined;
    formVersionId: number | null | undefined;
    formVersionUuid: string | null | undefined;
    expectedFormVersionId: unknown;
  }) {
    const hasId = params.formVersionId != null;
    const hasUuid = !!params.formVersionUuid;
    if (hasId !== hasUuid || (hasId && (!Number.isInteger(params.formVersionId) || params.formVersionId! < 1))) {
      throw new FormVersionPinError(
        "This appraisal has an incomplete form-version pin. Both valid form-version values are required before it can be saved or submitted.",
      );
    }
    const expected = params.expectedFormVersionId;
    if (expected !== undefined && (typeof expected !== "number" || !Number.isInteger(expected) || expected < 1)) {
      throw new AppraisalRatingVersionError("The appraisal form version could not be confirmed. Reopen the form.");
    }
    let version: ResolvedAppraisalFormVersion;
    try {
      version = hasId
        ? await formsService.getVersionConfiguration(params.formVersionId!)
        : await this.resolveRequiredAppraisalFormVersion(params.rank);
    } catch (error) {
      if (
        !hasId && expected === undefined && !statusRequiresAppraisalVersionPin(params.status) &&
        error instanceof FormVersionPinError && error.reason !== undefined
      ) {
        // Historical drafts may predate rank mapping or released forms.
        // Only explicit missing-configuration results preserve that path.
        return { version: null, options: null, newPin: null };
      }
      if (expected !== undefined) {
        throw new AppraisalRatingVersionError("The appraisal form version is unavailable. Reopen the appraisal before saving.");
      }
      if (error instanceof FormVersionPinError) throw error;
      throw new FormVersionPinError("The pinned appraisal form configuration could not be loaded. This appraisal was not saved.");
    }
    if (hasId && (version.formVersionId !== params.formVersionId || version.formVersionUuid !== params.formVersionUuid)) {
      throw new FormVersionPinError("The stored appraisal form-version pin does not match its configuration. This appraisal was not saved.");
    }
    if (expected !== undefined && version.formVersionId !== expected) {
      throw new AppraisalRatingVersionError("The appraisal form version has changed. Reopen the appraisal before saving.");
    }
    const options = readEffectivenessOptions(version.rankGroupConfig);
    if (!hasId && options !== null && expected === undefined) {
      throw new AppraisalRatingVersionError("This form uses configurable ratings. Reopen it before saving.");
    }
    return {
      version,
      options,
      newPin: !hasId && (statusRequiresAppraisalVersionPin(params.status) || options !== null) ? version : null,
    };
  }

  private async validatePersistedAppraisalRatings(
    appraisalUuid: string,
    incoming: EffectivenessSelections,
    options: readonly EffectivenessOption[] | null,
  ) {
    if (options === null) return;
    const [trainings, targets, competenceAssessments, behaviouralAssessments] = await Promise.all([
      incoming.trainings ?? trainingsRepo.findByAppraisalUuids([appraisalUuid]).then(rows => rows.get(appraisalUuid) || []),
      incoming.targets ?? targetsRepo.findByAppraisalUuids([appraisalUuid]).then(rows => rows.get(appraisalUuid) || []),
      incoming.competenceAssessments ?? competenceAssessmentsRepo.findByAppraisalUuids([appraisalUuid]).then(rows => rows.get(appraisalUuid) || []),
      incoming.behaviouralAssessments ?? behaviouralAssessmentsRepo.findByAppraisalUuids([appraisalUuid]).then(rows => rows.get(appraisalUuid) || []),
    ]);
    validateEffectivenessSelections({ trainings, targets, competenceAssessments, behaviouralAssessments }, options);
  }

  async getAll(actor?: AppraisalActorPermissions) {
    let appraisals = await appraisalResultsRepo.findAll();
    if (actor && !actor.moduleGrants.view && !actor.dashboardView && actor.vesselGrants.view) {
      const onboardIds = await getCurrentlyOnboardCrewIdentifiers(getDb(), actor.vesselScope);
      appraisals = appraisals.filter((a) => a.crewMemberId && onboardIds.has(a.crewMemberId));
    }
    if (appraisals.length === 0) return [];
    const uuids = appraisals.map(a => a.appraisalUuid);
    const dashboardOnly = !!(actor && !actor.moduleGrants.view && !actor.vesselGrants.view && actor.dashboardView);
    const sectionView = dashboardOnly
      ? { A: true, B: false, C: false, D: false, E: false, F: false, G: false }
      : sectionViewFromActor(actor);
    const childData = await fetchChildDataForUuids(uuids, sectionView);
    return appraisals.map(a => assembleOne(a, childData, sectionView));
  }

  async getById(id: number, actor?: AppraisalActorPermissions) {
    const appraisal = await appraisalResultsRepo.findById(id);
    if (!appraisal) return null;
    if (isVesselPathOnlyFor(actor, "view")) {
      const onboard = await isCrewCurrentlyOnboardInVessels(getDb(), appraisal.crewMemberId, actor!.vesselScope);
      if (!onboard) {
        throw new AppraisalSectionPermissionError(
          "You can only access appraisals for crew members currently onboard your vessel.",
        );
      }
    }
    const sectionView = sectionViewFromActor(actor);
    const childData = await fetchChildDataForUuids([appraisal.appraisalUuid], sectionView);
    return assembleOne(appraisal, childData, sectionView);
  }

  async getByCrewMember(crewMemberId: string, actor?: AppraisalActorPermissions) {
    if (isVesselPathOnlyFor(actor, "view")) {
      const onboard = await isCrewCurrentlyOnboardInVessels(getDb(), crewMemberId, actor!.vesselScope);
      if (!onboard) {
        throw new AppraisalSectionPermissionError(
          "You can only access appraisals for crew members currently onboard your vessel.",
        );
      }
    }
    const appraisals = await appraisalResultsRepo.findByCrewMemberId(crewMemberId);
    if (appraisals.length === 0) return [];
    const uuids = appraisals.map(a => a.appraisalUuid);
    const sectionView = sectionViewFromActor(actor);
    const childData = await fetchChildDataForUuids(uuids, sectionView);
    return appraisals.map(a => assembleOne(a, childData, sectionView));
  }

  async getPromotionRecommendations(crewMemberId: string, rank: string) {
    // Promotion and Appraisal modules historically disagree on what
    // crew_member_id means: Promotion stores the crew's emp_no (e.g. "A100084"),
    // while Appraisal stores the crew_uuid in most cases (and sometimes the
    // emp_no in older rows). Resolve the incoming identifier to the full set
    // of values an appraisal row might use for this crew, then look up
    // appraisals matching any of them.
    const candidateIds = new Set<string>();
    if (crewMemberId) candidateIds.add(crewMemberId);

    // Try to resolve the crew member. The incoming value is usually an emp_no
    // (from the Promotion form) but could also be a crew_uuid or numeric id.
    // Repo errors are intentionally allowed to propagate so real DB issues
    // surface as 5xx rather than silently undercounting.
    let crew = await crewMembersRepo.findByEmpNo(crewMemberId);
    if (!crew) {
      crew = await crewMembersRepo.findByUuid(crewMemberId);
    }
    if (!crew) {
      const numericId = Number(crewMemberId);
      if (Number.isFinite(numericId) && numericId > 0) {
        crew = await crewMembersRepo.findById(numericId);
      }
    }
    if (crew) {
      if (crew.empNo) candidateIds.add(crew.empNo);
      if (crew.crewUuid) candidateIds.add(crew.crewUuid);
      if (crew.id != null) candidateIds.add(String(crew.id));
    }

    const appraisals = await appraisalResultsRepo.findByCrewMemberIds(
      Array.from(candidateIds),
    );

    // Per spec, count is by crewId across all the crew's appraisal forms.
    // Rank is no longer used to filter — it is accepted only for backward
    // compatibility and echoed back in the response.
    // Only count appraisals whose work is at least preliminary — draft
    // appraisals are explicitly excluded (confirmed business rule).
    // `pending_review` (stage 2 submitted, awaiting office review) counts as eligible.
    const ELIGIBLE_STATUSES = new Set(["preliminary", "submitted", "pending_review", "stage2_submitted", "reviewed", "stage3_submitted"]);

    const eligibleUuids: string[] = [];
    const seen = new Set<string>();
    for (const appraisal of appraisals) {
      const statusLower = (appraisal.status || "").toLowerCase();
      if (!ELIGIBLE_STATUSES.has(statusLower)) continue;
      const uuid = appraisal.appraisalUuid;
      if (!uuid || seen.has(uuid)) continue;
      seen.add(uuid);
      eligibleUuids.push(uuid);
    }

    if (eligibleUuids.length === 0) {
      return { count: 0, rank, crewMemberId };
    }

    // Batched fetch — one query for all eligible appraisals rather than N.
    const recsByUuid = await recommendationsRepo.findByAppraisalUuids(eligibleUuids);

    let count = 0;
    for (const uuid of eligibleUuids) {
      const recs = recsByUuid.get(uuid) || [];
      const promotionRec = recs.find(
        (r: any) => r.question?.toLowerCase().includes("recommended for promotion")
      );
      if (promotionRec && (promotionRec.answer || "").toLowerCase() === "yes") {
        count++;
      }
    }

    return { count, rank, crewMemberId };
  }

  async create(body: any, actor?: AppraisalActorPermissions) {
    const auditData = applyAuditUser(body, true);
    const appraisalData = typeof auditData.appraisalData === "object"
      ? auditData.appraisalData
      : JSON.parse(auditData.appraisalData || "{}");

    if (isVesselPathOnlyFor(actor, "create")) {
      const onboard = await isCrewCurrentlyOnboardInVessels(getDb(), auditData.crewMemberId, actor!.vesselScope);
      if (!onboard) {
        throw new AppraisalSectionPermissionError(
          "You can only start appraisals for crew members currently onboard your vessel.",
        );
      }
    }

    if (actor) {
      assertCreateSectionPermissions(actor, appraisalData);
    }

    const appraisalUuid = uuidv4();

    const expectedVersionId: unknown = auditData.expectedFormVersionId;
    if (expectedVersionId !== undefined && (
      typeof expectedVersionId !== "number" ||
      !Number.isInteger(expectedVersionId) ||
      expectedVersionId < 1
    )) {
      throw new AppraisalRatingVersionError(
        "The appraisal form version could not be confirmed. Reopen the form."
      );
    }

    // Pin and validate against one resolved released version, including for
    // legacy callers that do not send an expected version.
    let resolvedForm: ResolvedAppraisalFormVersion;
    try {
      resolvedForm = await this.resolveRequiredAppraisalFormVersion(appraisalData?.seafarersRank);
    } catch (error) {
      if (expectedVersionId !== undefined && error instanceof FormVersionPinError) {
        throw new AppraisalRatingVersionError(
          "The released form version has changed or is unavailable. " +
          "Reopen the appraisal before saving."
        );
      }
      throw error;
    }
    const { formVersionId, formVersionUuid, rankGroupConfig } = resolvedForm;
    if (expectedVersionId !== undefined && formVersionId !== expectedVersionId) {
      throw new AppraisalRatingVersionError(
        "The released form version has changed or is unavailable. " +
        "Reopen the appraisal before saving."
      );
    }
    const options = readEffectivenessOptions(rankGroupConfig);
    if (expectedVersionId === undefined && options !== null) {
      throw new AppraisalRatingVersionError(
        "This form uses configurable ratings. Reopen it before saving."
      );
    }
    validateEffectivenessSelections(appraisalData, options);

    const created = await appraisalResultsRepo.createWithUuid({
      appraisalUuid,
      crewMemberId: auditData.crewMemberId,
      formUuid: auditData.formId?.toString() || null,
      formIdLegacy: typeof auditData.formId === "number" ? auditData.formId : (parseInt(auditData.formId) || null),
      formVersionId,
      formVersionUuid,
      appraisalType: auditData.appraisalType || "",
      appraisalDate: auditData.appraisalDate || new Date().toISOString(),
      seafarersName: appraisalData.seafarersName || null,
      seafarersRank: appraisalData.seafarersRank || null,
      nationality: appraisalData.nationality || null,
      vessel: appraisalData.vessel || null,
      signOn: appraisalData.signOn || null,
      appraisalPeriodFrom: appraisalData.appraisalPeriodFrom || null,
      appraisalPeriodTo: appraisalData.appraisalPeriodTo || null,
      personalityIndexCategory: appraisalData.personalityIndexCategory || null,
      primaryAppraiser: appraisalData.primaryAppraiser || null,
      competenceRating: auditData.competenceRating || null,
      behavioralRating: auditData.behavioralRating || null,
      overallRating: auditData.overallRating || null,
      submittedBy: auditData.submittedBy || "Unknown",
      status: auditData.status || "draft",
      createdByUuid: auditData.createdByUuid || null,
      updatedByUuid: auditData.updatedByUuid || null,
    });

    const auditUserUuid = auditData.createdByUuid || null;
    await Promise.all([
      trainingsRepo.syncForAppraisal(appraisalUuid, appraisalData.trainings || [], auditUserUuid),
      targetsRepo.syncForAppraisal(appraisalUuid, appraisalData.targets || [], auditUserUuid),
      competenceAssessmentsRepo.syncForAppraisal(appraisalUuid, appraisalData.competenceAssessments || [], auditUserUuid),
      behaviouralAssessmentsRepo.syncForAppraisal(appraisalUuid, appraisalData.competenceAssessments ? appraisalData.behaviouralAssessments || [] : [], auditUserUuid),
      trainingNeedsRepo.syncForAppraisal(appraisalUuid, appraisalData.trainingNeeds || [], auditUserUuid),
      recommendationsRepo.syncForAppraisal(appraisalUuid, appraisalData.recommendations || [], auditUserUuid),
      appraiserCommentsRepo.syncForAppraisal(appraisalUuid, appraisalData.appraiserComments || [], auditUserUuid),
      seafarerCommentsRepo.syncForAppraisal(appraisalUuid, appraisalData.seafarerComments || [], auditUserUuid),
      officeReviewsRepo.syncForAppraisal(appraisalUuid, appraisalData.officeReviews || [], auditUserUuid),
      trainingFollowupsRepo.syncForAppraisal(appraisalUuid, appraisalData.trainingFollowups || [], auditUserUuid),
    ]);

    // Fire-and-forget: email any newly-added manual G1 reviewers (not assigned, not yet notified).
    void notifyNewManualG1Reviewers(
      appraisalUuid,
      appraisalData.seafarersName || '',
      appraisalData.seafarersRank || '',
    );

    return this.getById(created.id, actor);
  }

  async update(id: number, body: any, actor?: AppraisalActorPermissions) {
    const existing = await appraisalResultsRepo.findById(id);
    if (!existing) return null;

    if (isVesselPathOnlyFor(actor, "edit")) {
      const onboard = await isCrewCurrentlyOnboardInVessels(getDb(), existing.crewMemberId, actor!.vesselScope);
      if (!onboard) {
        throw new AppraisalSectionPermissionError(
          "You can only edit appraisals for crew members currently onboard your vessel.",
        );
      }
    }

    const auditData = applyAuditUser(body);
    const appraisalData = auditData.appraisalData
      ? (typeof auditData.appraisalData === "object"
        ? auditData.appraisalData
        : JSON.parse(auditData.appraisalData || "{}"))
      : null;

    if (appraisalData?.competenceAssessments) {
      console.log('[DEBUG] competence comments in PUT payload:', appraisalData.competenceAssessments.map((c: any) => ({ id: c.id, comment: c.comment })));
    }
    if (appraisalData?.behaviouralAssessments) {
      console.log('[DEBUG] behavioural comments in PUT payload:', appraisalData.behaviouralAssessments.map((b: any) => ({ id: b.id, comment: b.comment })));
    }

    const updateFields: any = {};
    if (auditData.crewMemberId !== undefined) updateFields.crewMemberId = auditData.crewMemberId;
    if (auditData.formId !== undefined) {
      updateFields.formUuid = auditData.formId?.toString() || null;
      updateFields.formIdLegacy = typeof auditData.formId === "number" ? auditData.formId : (parseInt(auditData.formId) || null);
    }
    if (auditData.appraisalType !== undefined && auditData.appraisalType !== "Restricted") {
      updateFields.appraisalType = auditData.appraisalType;
    }
    if (auditData.appraisalDate !== undefined) updateFields.appraisalDate = auditData.appraisalDate;
    if (auditData.competenceRating !== undefined && (!actor || actor.sections.C.edit)) {
      updateFields.competenceRating = auditData.competenceRating;
    }
    if (auditData.behavioralRating !== undefined && (!actor || actor.sections.D.edit)) {
      updateFields.behavioralRating = auditData.behavioralRating;
    }
    if (auditData.overallRating !== undefined && (!actor || actor.sections.F.edit)) {
      updateFields.overallRating = auditData.overallRating;
    }
    if (auditData.submittedBy !== undefined) updateFields.submittedBy = auditData.submittedBy;
    if (auditData.status !== undefined) updateFields.status = auditData.status;
    if (auditData.updatedByUuid) updateFields.updatedByUuid = auditData.updatedByUuid;

    const childSyncTasks: Array<() => Promise<unknown>> = [];
    let partGChanged = false;

    if (appraisalData) {
      if (actor) {
        Object.assign(updateFields, checkPartAUpdate(actor, existing, appraisalData));
        // Re-saving the rank shown now keeps it exactly as saved (Rank ID conversion).
        if (updateFields.seafarersRank !== undefined) {
          updateFields.seafarersRank = keepSavedSeafarersRank(updateFields.seafarersRank || null, existing) || null;
        }
        const existingChildren = await fetchChildDataForUuids([existing.appraisalUuid]);
        const uuid = existing.appraisalUuid;

        const checks = [
          { part: "B" as const, key: "trainings" as const, repo: trainingsRepo, existing: existingChildren.trainings.get(uuid) || [], incoming: appraisalData.trainings },
          { part: "B" as const, key: "targets" as const, repo: targetsRepo, existing: existingChildren.targets.get(uuid) || [], incoming: appraisalData.targets },
          { part: "C" as const, key: "competenceAssessments" as const, repo: competenceAssessmentsRepo, existing: existingChildren.competenceAssessments.get(uuid) || [], incoming: appraisalData.competenceAssessments },
          { part: "D" as const, key: "behaviouralAssessments" as const, repo: behaviouralAssessmentsRepo, existing: existingChildren.behaviouralAssessments.get(uuid) || [], incoming: appraisalData.behaviouralAssessments },
          { part: "E" as const, key: "trainingNeeds" as const, repo: trainingNeedsRepo, existing: existingChildren.trainingNeeds.get(uuid) || [], incoming: appraisalData.trainingNeeds },
          { part: "F" as const, key: "recommendations" as const, repo: recommendationsRepo, existing: existingChildren.recommendations.get(uuid) || [], incoming: appraisalData.recommendations },
          { part: "F" as const, key: "appraiserComments" as const, repo: appraiserCommentsRepo, existing: existingChildren.appraiserComments.get(uuid) || [], incoming: appraisalData.appraiserComments },
          { part: "F" as const, key: "seafarerComments" as const, repo: seafarerCommentsRepo, existing: existingChildren.seafarerComments.get(uuid) || [], incoming: appraisalData.seafarerComments },
          { part: "G" as const, key: "officeReviews" as const, repo: officeReviewsRepo, existing: existingChildren.officeReviews.get(uuid) || [], incoming: appraisalData.officeReviews },
          { part: "G" as const, key: "trainingFollowups" as const, repo: trainingFollowupsRepo, existing: existingChildren.trainingFollowups.get(uuid) || [], incoming: appraisalData.trainingFollowups },
        ];

        const auditUserUuid = auditData.updatedByUuid || null;
        for (const item of checks) {
          const decision = checkSectionArrayUpdate(actor, item.part, item.key, item.existing, item.incoming);
          if (decision.shouldSync) {
            if (item.part === "G") partGChanged = true;
            childSyncTasks.push(() => item.repo.syncForAppraisal(uuid, decision.rows, auditUserUuid));
          }
        }
      } else {
        // Legacy internal callers without actor: preserve omitted/Restricted fields and arrays.
        if (appraisalData.seafarersName !== undefined && appraisalData.seafarersName !== "Restricted") updateFields.seafarersName = appraisalData.seafarersName || null;
        if (appraisalData.seafarersRank !== undefined && appraisalData.seafarersRank !== "Restricted") updateFields.seafarersRank = keepSavedSeafarersRank(appraisalData.seafarersRank || null, existing) || null;
        if (appraisalData.nationality !== undefined && appraisalData.nationality !== "Restricted") updateFields.nationality = appraisalData.nationality || null;
        if (appraisalData.vessel !== undefined && appraisalData.vessel !== "Restricted") updateFields.vessel = appraisalData.vessel || null;
        if (appraisalData.signOn !== undefined && appraisalData.signOn !== "Restricted") updateFields.signOn = appraisalData.signOn || null;
        if (appraisalData.appraisalPeriodFrom !== undefined && appraisalData.appraisalPeriodFrom !== "Restricted") updateFields.appraisalPeriodFrom = appraisalData.appraisalPeriodFrom || null;
        if (appraisalData.appraisalPeriodTo !== undefined && appraisalData.appraisalPeriodTo !== "Restricted") updateFields.appraisalPeriodTo = appraisalData.appraisalPeriodTo || null;
        if (appraisalData.personalityIndexCategory !== undefined && appraisalData.personalityIndexCategory !== "Restricted") updateFields.personalityIndexCategory = appraisalData.personalityIndexCategory || null;
        if (appraisalData.primaryAppraiser !== undefined && appraisalData.primaryAppraiser !== "Restricted") updateFields.primaryAppraiser = appraisalData.primaryAppraiser || null;

        const auditUserUuid = auditData.updatedByUuid || null;
        if (Array.isArray(appraisalData.trainings)) childSyncTasks.push(() => trainingsRepo.syncForAppraisal(existing.appraisalUuid, appraisalData.trainings, auditUserUuid));
        if (Array.isArray(appraisalData.targets)) childSyncTasks.push(() => targetsRepo.syncForAppraisal(existing.appraisalUuid, appraisalData.targets, auditUserUuid));
        if (Array.isArray(appraisalData.competenceAssessments)) childSyncTasks.push(() => competenceAssessmentsRepo.syncForAppraisal(existing.appraisalUuid, appraisalData.competenceAssessments, auditUserUuid));
        if (Array.isArray(appraisalData.behaviouralAssessments)) childSyncTasks.push(() => behaviouralAssessmentsRepo.syncForAppraisal(existing.appraisalUuid, appraisalData.behaviouralAssessments, auditUserUuid));
        if (Array.isArray(appraisalData.trainingNeeds)) childSyncTasks.push(() => trainingNeedsRepo.syncForAppraisal(existing.appraisalUuid, appraisalData.trainingNeeds, auditUserUuid));
        if (Array.isArray(appraisalData.recommendations)) childSyncTasks.push(() => recommendationsRepo.syncForAppraisal(existing.appraisalUuid, appraisalData.recommendations, auditUserUuid));
        if (Array.isArray(appraisalData.appraiserComments)) childSyncTasks.push(() => appraiserCommentsRepo.syncForAppraisal(existing.appraisalUuid, appraisalData.appraiserComments, auditUserUuid));
        if (Array.isArray(appraisalData.seafarerComments)) childSyncTasks.push(() => seafarerCommentsRepo.syncForAppraisal(existing.appraisalUuid, appraisalData.seafarerComments, auditUserUuid));
        if (Array.isArray(appraisalData.officeReviews)) {
          partGChanged = true;
          childSyncTasks.push(() => officeReviewsRepo.syncForAppraisal(existing.appraisalUuid, appraisalData.officeReviews, auditUserUuid));
        }
        if (Array.isArray(appraisalData.trainingFollowups)) childSyncTasks.push(() => trainingFollowupsRepo.syncForAppraisal(existing.appraisalUuid, appraisalData.trainingFollowups, auditUserUuid));
      }
    }

    const effectiveStatus = auditData.status !== undefined
      ? auditData.status
      : existing.status;
    const effectiveRank = updateFields.seafarersRank ?? existing.seafarersRank;
    const ratingVersion = await this.resolveAppraisalRatingVersion({
      status: effectiveStatus,
      rank: effectiveRank,
      formVersionId: existing.formVersionId,
      formVersionUuid: existing.formVersionUuid,
      expectedFormVersionId: auditData.expectedFormVersionId,
    });
    const resolvedPin = ratingVersion.newPin;
    if (appraisalData) {
      const ratingPayload: EffectivenessSelections = {
        ...(Array.isArray(appraisalData.trainings) ? { trainings: appraisalData.trainings } : {}),
        ...(Array.isArray(appraisalData.targets) ? { targets: appraisalData.targets } : {}),
        ...(Array.isArray(appraisalData.competenceAssessments) ? { competenceAssessments: appraisalData.competenceAssessments } : {}),
        ...(Array.isArray(appraisalData.behaviouralAssessments) ? { behaviouralAssessments: appraisalData.behaviouralAssessments } : {}),
      };
      await this.validatePersistedAppraisalRatings(existing.appraisalUuid, ratingPayload, ratingVersion.options);
    } else {
      await this.validatePersistedAppraisalRatings(existing.appraisalUuid, {}, ratingVersion.options);
    }
    if (resolvedPin) {
      updateFields.formVersionId = resolvedPin.formVersionId;
      updateFields.formVersionUuid = resolvedPin.formVersionUuid;
    }

    await appraisalResultsRepo.updateById(id, updateFields);

    if (childSyncTasks.length > 0) {
      await Promise.all(childSyncTasks.map((fn) => fn()));
    }

    if (partGChanged) {
      void notifyNewManualG1Reviewers(
        existing.appraisalUuid,
        updateFields.seafarersName || existing.seafarersName || '',
        updateFields.seafarersRank || existing.seafarersRank || '',
      );
    }

    return this.getById(id, actor);
  }

  async delete(id: number, actor?: AppraisalActorPermissions) {
    if (isVesselPathOnlyFor(actor, "delete")) {
      const existing = await appraisalResultsRepo.findById(id);
      if (!existing) return false;
      const onboard = await isCrewCurrentlyOnboardInVessels(getDb(), existing.crewMemberId, actor!.vesselScope);
      if (!onboard) {
        throw new AppraisalSectionPermissionError(
          "You can only delete appraisals for crew members currently onboard your vessel.",
        );
      }
    }
    return appraisalResultsRepo.softDeleteById(id);
  }

  async submitStage(
    id: number,
    stage: "stage1" | "stage2" | "stage3",
    data: any,
    submittedBy: string,
    extra?: { competenceRating?: string | null; behavioralRating?: string | null; overallRating?: string | null },
    actor?: AppraisalActorPermissions,
  ) {
    const auditUserUuid = (data as any)?.auditUserUuid ?? null;

    const appraisal = await appraisalResultsRepo.findById(id);
    if (!appraisal) return null;

    if (isVesselPathOnlyFor(actor, "edit")) {
      const onboard = await isCrewCurrentlyOnboardInVessels(getDb(), appraisal.crewMemberId, actor!.vesselScope);
      if (!onboard) {
        throw new AppraisalSectionPermissionError(
          "You can only submit appraisals for crew members currently onboard your vessel.",
        );
      }
    }

    if (actor) {
      if (stage === "stage3") {
        if (actor.isShipUser) {
          throw new AppraisalSectionPermissionError(
            "Ship users cannot edit or submit Part G (Office Review & Follow-up).",
          );
        }
        if (!actor.sections.G.edit) {
          throw new AppraisalSectionPermissionError(
            "You do not have edit permission for Appraisal Part G.",
          );
        }
      }
      const existingChildren = await fetchChildDataForUuids([appraisal.appraisalUuid]);
      const uuid = appraisal.appraisalUuid;
      if (stage === "stage1") {
        checkPartAUpdate(actor, appraisal, data);
        checkSectionArrayUpdate(actor, "B", "trainings", existingChildren.trainings.get(uuid) || [], data.trainings);
        checkSectionArrayUpdate(actor, "B", "targets", existingChildren.targets.get(uuid) || [], data.targets);
      } else if (stage === "stage2") {
        checkSectionArrayUpdate(actor, "C", "competenceAssessments", existingChildren.competenceAssessments.get(uuid) || [], data.competenceAssessments);
        checkSectionArrayUpdate(actor, "D", "behaviouralAssessments", existingChildren.behaviouralAssessments.get(uuid) || [], data.behaviouralAssessments);
        checkSectionArrayUpdate(actor, "E", "trainingNeeds", existingChildren.trainingNeeds.get(uuid) || [], data.trainingNeeds);
        checkSectionArrayUpdate(actor, "F", "recommendations", existingChildren.recommendations.get(uuid) || [], data.recommendations);
        checkSectionArrayUpdate(actor, "F", "appraiserComments", existingChildren.appraiserComments.get(uuid) || [], data.appraiserComments);
        checkSectionArrayUpdate(actor, "F", "seafarerComments", existingChildren.seafarerComments.get(uuid) || [], data.seafarerComments);
        checkSectionArrayUpdate(actor, "F", "reviewers", existingChildren.reviewers.get(uuid) || [], data.reviewers);
        if (Array.isArray(data.trainings)) {
          checkSectionArrayUpdate(actor, "B", "trainings", existingChildren.trainings.get(uuid) || [], data.trainings);
        }
        if (Array.isArray(data.targets)) {
          checkSectionArrayUpdate(actor, "B", "targets", existingChildren.targets.get(uuid) || [], data.targets);
        }
      } else if (stage === "stage3") {
        checkSectionArrayUpdate(actor, "G", "officeReviews", existingChildren.officeReviews.get(uuid) || [], data.officeReviews);
        checkSectionArrayUpdate(actor, "G", "trainingFollowups", existingChildren.trainingFollowups.get(uuid) || [], data.trainingFollowups);
        if (Array.isArray(data.trainings)) {
          checkSectionArrayUpdate(actor, "B", "trainings", existingChildren.trainings.get(uuid) || [], data.trainings);
        }
      }
    }

    if (stage === "stage2" && !appraisal.stage1Status) {
      throw new Error("Stage 1 must be submitted before Stage 2");
    }
    if (stage === "stage3" && !appraisal.stage2Status) {
      throw new Error("Stage 2 must be submitted before Stage 3");
    }
    // Task #500: Stage 3 requires every B1 training row to carry a non-empty
    // Evaluation. We enforce this server-side as defense-in-depth. We prefer
    // validating the incoming payload (which carries any post-Stage-2 B1
    // Evaluation edits) and fall back to the persisted rows if the client
    // omits `trainings` (legacy callers).
    let stage3Trainings: any[] | undefined;
    if (stage === "stage3") {
      const incoming = Array.isArray((data as any)?.trainings) ? (data as any).trainings as any[] : null;
      const source = incoming
        ?? ((await trainingsRepo.findByAppraisalUuids([appraisal.appraisalUuid])).get(appraisal.appraisalUuid) || []);
      stage3Trainings = source;
      const missing = source.findIndex((t: any) => !((t?.evaluation ?? "").toString().trim()));
      if (missing !== -1) {
        throw new Error(
          `B1 Evaluation required for every training row before Stage 3 submission (row ${missing + 1} is missing).`,
        );
      }
    }

    // Forward-only status progression: draft < preliminary < submitted < reviewed.
    // A stage submission may advance the status to its nominal value but must
    // never regress an appraisal that is already further along (e.g. resubmitting
    // Stage 1 on a Submitted/Reviewed appraisal must not revert it to Preliminary).
    // Task #500: accept new status synonyms `stage2_submitted` and
    // `stage3_submitted` as equivalents of `submitted`/`reviewed` so existing
    // consumers (UI status checks, role-based filtering) keep working without
    // a coordinated rewrite. Server still emits the canonical short names.
    const STATUS_ORDER: Record<string, number> = {
      draft: 0,
      preliminary: 1,
      submitted: 2,
      stage2_submitted: 2,
      pending_review: 2,
      reviewed: 3,
      stage3_submitted: 3,
    };
    const normalize = (s: string | null | undefined) =>
      (s ?? "").trim().toLowerCase();
    const rank = (s: string | null | undefined) => {
      const key = normalize(s);
      return key in STATUS_ORDER ? STATUS_ORDER[key] : -1;
    };
    // Stage 2 now advances to `pending_review` (awaiting office review)
    // rather than `submitted`, so the form locks and reviewers get notified.
    const nominalForStage =
      stage === "stage1" ? "preliminary"
      : stage === "stage2" ? "pending_review"
      : "reviewed";
    const currentNormalized = normalize(appraisal.status);
    const newStatus = rank(nominalForStage) >= rank(currentNormalized)
      ? nominalForStage
      : (currentNormalized in STATUS_ORDER ? currentNormalized : nominalForStage);
    const rankForVersionResolution = stage === "stage1"
      ? data.seafarersRank
      : appraisal.seafarersRank;
    const ratingVersion = await this.resolveAppraisalRatingVersion({
      status: newStatus,
      rank: rankForVersionResolution,
      formVersionId: appraisal.formVersionId,
      formVersionUuid: appraisal.formVersionUuid,
      expectedFormVersionId: data.expectedFormVersionId,
    });
    const resolvedPin = ratingVersion.newPin;
    const incomingRatings: EffectivenessSelections = stage === "stage1"
      ? { trainings: data.trainings || [], targets: data.targets || [] }
      : stage === "stage2"
        ? {
            competenceAssessments: data.competenceAssessments || [],
            behaviouralAssessments: data.behaviouralAssessments || [],
            ...(Array.isArray(data.trainings) ? { trainings: data.trainings } : {}),
            ...(Array.isArray(data.targets) ? { targets: data.targets } : {}),
          }
        : { trainings: stage3Trainings };
    await this.validatePersistedAppraisalRatings(appraisal.appraisalUuid, incomingRatings, ratingVersion.options);

    const stageUpdate: any = {
      status: newStatus,
      submittedBy,
      submittedAt: new Date(),
      updatedByUuid: auditUserUuid,
    };
    if (resolvedPin) {
      stageUpdate.formVersionId = resolvedPin.formVersionId;
      stageUpdate.formVersionUuid = resolvedPin.formVersionUuid;
    }

    if (stage === "stage1") {
      stageUpdate.stage1Status = "completed";
      stageUpdate.stage1SubmittedAt = new Date().toISOString();
      stageUpdate.stage1SubmittedBy = submittedBy;
      stageUpdate.seafarersName = data.seafarersName;
      stageUpdate.seafarersRank = keepSavedSeafarersRank(data.seafarersRank, appraisal);
      stageUpdate.nationality = data.nationality;
      stageUpdate.vessel = data.vessel;
      stageUpdate.signOn = data.signOn;
      stageUpdate.appraisalPeriodFrom = data.appraisalPeriodFrom;
      stageUpdate.appraisalPeriodTo = data.appraisalPeriodTo;
      stageUpdate.personalityIndexCategory = data.personalityIndexCategory;
      stageUpdate.primaryAppraiser = data.primaryAppraiser;
      if (data.appraisalType) stageUpdate.appraisalType = data.appraisalType;
    } else if (stage === "stage2") {
      stageUpdate.stage2Status = "completed";
      stageUpdate.stage2SubmittedAt = new Date().toISOString();
      stageUpdate.stage2SubmittedBy = submittedBy;
      // Persist calculated scores so the Crew Appraisals table reflects the
      // Overall score immediately after Stage 2 submission (no reopen/save-draft needed).
      if (extra) {
        if (extra.competenceRating !== undefined) stageUpdate.competenceRating = extra.competenceRating;
        if (extra.behavioralRating !== undefined) stageUpdate.behavioralRating = extra.behavioralRating;
        if (extra.overallRating !== undefined) stageUpdate.overallRating = extra.overallRating;
      }
      // Task #500: snapshot the form's current lock-form flag onto this
      // appraisal so admin-side toggles after Stage 2 do not retroactively
      // unlock (or lock) already-submitted appraisals.
      stageUpdate.isLockForm = !!ratingVersion.version?.isLockForm;
    } else if (stage === "stage3") {
      stageUpdate.stage3Status = "completed";
      stageUpdate.stage3SubmittedAt = new Date().toISOString();
      stageUpdate.stage3SubmittedBy = submittedBy;
    }

    await appraisalResultsRepo.updateByAppraisalUuid(appraisal.appraisalUuid, stageUpdate);

    if (stage === "stage1") {
      const stage1Writes: Promise<unknown>[] = [];
      if (Array.isArray(data.trainings)) stage1Writes.push(trainingsRepo.syncForAppraisal(appraisal.appraisalUuid, data.trainings, auditUserUuid));
      if (Array.isArray(data.targets)) stage1Writes.push(targetsRepo.syncForAppraisal(appraisal.appraisalUuid, data.targets, auditUserUuid));
      if (stage1Writes.length > 0) await Promise.all(stage1Writes);
    } else if (stage === "stage2") {
      // Task #500: persist the current B1 trainings (and targets) snapshot
      // alongside the Stage-2 C-F writes. Only sync sections included in the
      // payload so omitted/denied sections stay untouched.
      const reviewerList: { userUuid?: string; reviewerName?: string; designation?: string }[] =
        Array.isArray((data as any)?.reviewers) ? (data as any).reviewers : [];

      const stage2Writes: Promise<unknown>[] = [];
      if (Array.isArray(data.competenceAssessments)) stage2Writes.push(competenceAssessmentsRepo.syncForAppraisal(appraisal.appraisalUuid, data.competenceAssessments, auditUserUuid));
      if (Array.isArray(data.behaviouralAssessments)) stage2Writes.push(behaviouralAssessmentsRepo.syncForAppraisal(appraisal.appraisalUuid, data.behaviouralAssessments, auditUserUuid));
      if (Array.isArray(data.trainingNeeds)) stage2Writes.push(trainingNeedsRepo.syncForAppraisal(appraisal.appraisalUuid, data.trainingNeeds, auditUserUuid));
      if (Array.isArray(data.recommendations)) stage2Writes.push(recommendationsRepo.syncForAppraisal(appraisal.appraisalUuid, data.recommendations, auditUserUuid));
      if (Array.isArray(data.appraiserComments)) stage2Writes.push(appraiserCommentsRepo.syncForAppraisal(appraisal.appraisalUuid, data.appraiserComments, auditUserUuid));
      if (Array.isArray(data.seafarerComments)) stage2Writes.push(seafarerCommentsRepo.syncForAppraisal(appraisal.appraisalUuid, data.seafarerComments, auditUserUuid));
      if (Array.isArray((data as any)?.reviewers)) stage2Writes.push(reviewersRepo.syncForAppraisal(appraisal.appraisalUuid, reviewerList, auditUserUuid));
      if (Array.isArray((data as any)?.trainings)) {
        stage2Writes.push(trainingsRepo.syncForAppraisal(appraisal.appraisalUuid, (data as any).trainings, auditUserUuid));
      }
      if (Array.isArray((data as any)?.targets)) {
        stage2Writes.push(targetsRepo.syncForAppraisal(appraisal.appraisalUuid, (data as any).targets, auditUserUuid));
      }
      if (stage2Writes.length > 0) await Promise.all(stage2Writes);

      // Send review assignment notification emails to each assigned reviewer
      if (reviewerList.length > 0) {
        triggerAppraisalReviewNotification(
          reviewerList,
          appraisal.seafarersName || 'Seafarer',
          appraisal.seafarersRank || 'N/A',
          appraisal.appraisalUuid,
        ).catch((e) => logEmailEvent('ERROR', '[Appraisals V2] Review notification error:', e?.message || e));
      }
    } else if (stage === "stage3") {
      // Task #500: persist any post-Stage-2 B1 Evaluation edits alongside
      // Section G. Only sync sections included in the payload.
      const stage3Writes: Promise<unknown>[] = [];
      if (Array.isArray(data.officeReviews)) stage3Writes.push(officeReviewsRepo.syncForAppraisal(appraisal.appraisalUuid, data.officeReviews, auditUserUuid));
      if (Array.isArray(data.trainingFollowups)) stage3Writes.push(trainingFollowupsRepo.syncForAppraisal(appraisal.appraisalUuid, data.trainingFollowups, auditUserUuid));
      if (Array.isArray((data as any)?.trainings)) {
        stage3Writes.push(trainingsRepo.syncForAppraisal(appraisal.appraisalUuid, (data as any).trainings, auditUserUuid));
      }
      if (stage3Writes.length > 0) await Promise.all(stage3Writes);
    }

    return this.getById(id, actor);
  }
}
