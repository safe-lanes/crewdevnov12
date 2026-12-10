import type { AppraisalResultV2 } from "../../../../shared/v2/appraisals/types";
import type { ApprTrainingV2 } from "../../../../shared/v2/appraisals/types";
import type { ApprTargetV2 } from "../../../../shared/v2/appraisals/types";
import type { ApprCompetenceAssessmentV2 } from "../../../../shared/v2/appraisals/types";
import type { ApprBehaviouralAssessmentV2 } from "../../../../shared/v2/appraisals/types";
import type { ApprTrainingNeedV2 } from "../../../../shared/v2/appraisals/types";
import type { ApprRecommendationV2 } from "../../../../shared/v2/appraisals/types";
import type { ApprAppraiserCommentV2 } from "../../../../shared/v2/appraisals/types";
import type { ApprSeafarerCommentV2 } from "../../../../shared/v2/appraisals/types";
import type { ApprOfficeReviewV2 } from "../../../../shared/v2/appraisals/types";
import type { ApprTrainingFollowupV2 } from "../../../../shared/v2/appraisals/types";
import type { AppraisalPartId, AppraisalSectionViewStatus } from "../../../../shared/appraisal-section-permissions";

const s = (v: string | null | undefined): string => v ?? "";
const RESTRICTED = "Restricted";

export function assembleV1Response(
  appraisal: AppraisalResultV2,
  trainings: ApprTrainingV2[],
  targets: ApprTargetV2[],
  competenceAssessments: ApprCompetenceAssessmentV2[],
  behaviouralAssessments: ApprBehaviouralAssessmentV2[],
  trainingNeeds: ApprTrainingNeedV2[],
  recommendations: ApprRecommendationV2[],
  appraiserComments: ApprAppraiserCommentV2[],
  seafarerComments: ApprSeafarerCommentV2[],
  officeReviews: ApprOfficeReviewV2[],
  trainingFollowups: ApprTrainingFollowupV2[],
  reviewers: { reviewerName?: string | null; designation?: string | null; userUuid?: string | null }[] = [],
  sectionView?: Record<AppraisalPartId, boolean>,
) {
  const canA = sectionView ? sectionView.A : true;
  const canB = sectionView ? sectionView.B : true;
  const canC = sectionView ? sectionView.C : true;
  const canD = sectionView ? sectionView.D : true;
  const canE = sectionView ? sectionView.E : true;
  const canF = sectionView ? sectionView.F : true;
  const canG = sectionView ? sectionView.G : true;

  const sectionAccess: AppraisalSectionViewStatus = {
    A: canA ? "Allowed" : RESTRICTED,
    B: canB ? "Allowed" : RESTRICTED,
    C: canC ? "Allowed" : RESTRICTED,
    D: canD ? "Allowed" : RESTRICTED,
    E: canE ? "Allowed" : RESTRICTED,
    F: canF ? "Allowed" : RESTRICTED,
    G: canG ? "Allowed" : RESTRICTED,
  };

  const appraisalDataObj: Record<string, any> = {
    seafarersName: canA ? appraisal.seafarersName : RESTRICTED,
    seafarersRank: canA ? appraisal.seafarersRank : RESTRICTED,
    nationality: canA ? appraisal.nationality : RESTRICTED,
    vessel: canA ? appraisal.vessel : RESTRICTED,
    signOn: canA ? appraisal.signOn : RESTRICTED,
    appraisalType: canA ? appraisal.appraisalType : RESTRICTED,
    appraisalPeriodFrom: canA ? appraisal.appraisalPeriodFrom : RESTRICTED,
    appraisalPeriodTo: canA ? appraisal.appraisalPeriodTo : RESTRICTED,
    personalityIndexCategory: canA ? appraisal.personalityIndexCategory : RESTRICTED,
    primaryAppraiser: canA ? appraisal.primaryAppraiser : RESTRICTED,
    trainings: canB ? trainings.map((t, i) => ({
      id: String(i + 1),
      training: s(t.training),
      evaluation: s(t.evaluation),
      comment: s(t.comment),
      source: (t as any).source || "manual",
    })) : RESTRICTED,
    targets: canB ? targets.map((t, i) => ({
      id: String(i + 1),
      targetSetting: s(t.targetSetting),
      evaluation: s(t.evaluation),
      comment: s(t.comment),
    })) : RESTRICTED,
    competenceAssessments: canC ? competenceAssessments.map((ca, i) => ({
      id: String(i + 1),
      assessmentCriteria: s(ca.assessmentCriteria),
      weight: ca.weight,
      effectiveness: s(ca.effectiveness),
      comment: s(ca.comment),
    })) : RESTRICTED,
    behaviouralAssessments: canD ? behaviouralAssessments.map((ba, i) => ({
      id: String(i + 1),
      assessmentCriteria: s(ba.assessmentCriteria),
      weight: ba.weight,
      effectiveness: s(ba.effectiveness),
      comment: s(ba.comment),
    })) : RESTRICTED,
    trainingNeeds: canE ? trainingNeeds.map((tn, i) => ({
      id: String(i + 1),
      training: s(tn.training),
      correspondingInDB: s(tn.correspondingInDb),
      identifiedByUuid: s((tn as any).identifiedByUuid),
      comment: s(tn.comment),
      addedFromDB: (tn as { source?: string }).source === "db",
    })) : RESTRICTED,
    recommendations: canF ? recommendations.map((r, i) => ({
      id: String(i + 1),
      question: s(r.question),
      answer: s(r.answer),
      comment: s(r.comment),
    })) : RESTRICTED,
    appraiserComments: canF ? appraiserComments.map((ac, i) => ({
      id: String(i + 1),
      name: s(ac.name),
      rank: s(ac.rank),
      comment: s(ac.comment),
    })) : RESTRICTED,
    seafarerComments: canF ? seafarerComments.map((sc, i) => ({
      id: String(i + 1),
      name: s(sc.name),
      rank: s(sc.rank),
      comment: s(sc.comment),
    })) : RESTRICTED,
    officeReviews: canG ? officeReviews.map((or, i) => ({
      id: String(i + 1),
      name: s(or.name),
      position: s(or.position),
      feedback: s(or.feedback),
      userUuid: (or as any).userUuid ?? null,
      isAssigned: (or as any).isAssigned ?? false,
    })) : RESTRICTED,
    trainingFollowups: canG ? trainingFollowups.map((tf, i) => ({
      id: String(i + 1),
      training: s(tf.training),
      correspondingInDB: s(tf.correspondingInDb),
      identifiedByUuid: s((tf as any).identifiedByUuid),
      category: s(tf.category),
      status: s(tf.status),
      targetDate: s(tf.targetDate),
      comment: s(tf.comment),
    })) : RESTRICTED,
  };

  const stageStatuses: Record<string, any> = {};
  if (appraisal.stage1Status) {
    stageStatuses.stage1 = {
      status: appraisal.stage1Status,
      submittedAt: appraisal.stage1SubmittedAt,
      submittedBy: appraisal.stage1SubmittedBy,
    };
  }
  if (appraisal.stage2Status) {
    stageStatuses.stage2 = {
      status: appraisal.stage2Status,
      submittedAt: appraisal.stage2SubmittedAt,
      submittedBy: appraisal.stage2SubmittedBy,
    };
  }
  if (appraisal.stage3Status) {
    stageStatuses.stage3 = {
      status: appraisal.stage3Status,
      submittedAt: appraisal.stage3SubmittedAt,
      submittedBy: appraisal.stage3SubmittedBy,
    };
  }

  const stagePayloads: Record<string, any> = {};
  if (appraisal.stage1Status) {
    stagePayloads.stage1 = {
      ...(canA ? {
        seafarersName: appraisal.seafarersName,
        seafarersRank: appraisal.seafarersRank,
        nationality: appraisal.nationality,
        vessel: appraisal.vessel,
        signOn: appraisal.signOn,
        appraisalType: appraisal.appraisalType,
        appraisalPeriodFrom: appraisal.appraisalPeriodFrom,
        appraisalPeriodTo: appraisal.appraisalPeriodTo,
        personalityIndexCategory: appraisal.personalityIndexCategory,
        primaryAppraiser: appraisal.primaryAppraiser,
      } : { partA: RESTRICTED }),
      trainings: canB ? appraisalDataObj.trainings : RESTRICTED,
      targets: canB ? appraisalDataObj.targets : RESTRICTED,
    };
  }
  if (appraisal.stage2Status) {
    stagePayloads.stage2 = {
      competenceAssessments: canC ? appraisalDataObj.competenceAssessments : RESTRICTED,
      behaviouralAssessments: canD ? appraisalDataObj.behaviouralAssessments : RESTRICTED,
      trainingNeeds: canE ? appraisalDataObj.trainingNeeds : RESTRICTED,
      recommendations: canF ? appraisalDataObj.recommendations : RESTRICTED,
      appraiserComments: canF ? appraisalDataObj.appraiserComments : RESTRICTED,
      seafarerComments: canF ? appraisalDataObj.seafarerComments : RESTRICTED,
    };
  }
  const reviewerList = canF ? reviewers.map((r) => ({
    userUuid: r.userUuid ?? null,
    reviewerName: s(r.reviewerName),
    designation: s(r.designation),
  })) : [];
  if (appraisal.stage3Status) {
    stagePayloads.stage3 = {
      officeReviews: canG ? appraisalDataObj.officeReviews : RESTRICTED,
      trainingFollowups: canG ? appraisalDataObj.trainingFollowups : RESTRICTED,
    };
  }

  return {
    id: appraisal.id,
    appraisalUuid: appraisal.appraisalUuid,
    crewMemberId: appraisal.crewMemberId,
    formId: appraisal.formIdLegacy ?? (parseInt(appraisal.formUuid || "") || 1),
    formVersionId: appraisal.formVersionId ?? null,
    formVersionUuid: appraisal.formVersionUuid ?? null,
    appraisalType: canA ? appraisal.appraisalType : RESTRICTED,
    appraisalDate: appraisal.appraisalDate,
    appraisalData: JSON.stringify(appraisalDataObj),
    competenceRating: canC ? appraisal.competenceRating : null,
    behavioralRating: canD ? appraisal.behavioralRating : null,
    overallRating: canF ? appraisal.overallRating : null,
    submittedAt: appraisal.submittedAt,
    submittedBy: appraisal.submittedBy,
    status: appraisal.status,
    isLockForm: (appraisal as any).isLockForm ?? false,
    stageStatuses: JSON.stringify(stageStatuses),
    stagePayloads: JSON.stringify(stagePayloads),
    reviewers: reviewerList,
    sectionAccess,
  };
}
