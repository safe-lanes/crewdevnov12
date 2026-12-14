// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  BETWEEN_CONTRACTS_ASSIGNMENT_KEY,
  calculateChecklistProgress,
  canCancelVerification,
  countDistinctAcceptedVerifications,
  isDuplicateVerification,
  isLegacyVerification,
  type ChecklistVerificationRecord,
  type VerifierContext,
} from "@shared/v2/promotions/verificationUtils";
import { enforceAndMergePromotionWrite } from "@server/v2/promotions/sectionEnforcement";
import type { PromotionsActorPermissions } from "@server/v2/promotions/accessControl";

function makeActor(overrides: Partial<PromotionsActorPermissions> = {}): PromotionsActorPermissions {
  const full = { view: true, create: true, edit: true, delete: true };
  return {
    ok: true,
    masterUserId: 101,
    roleId: "role-master",
    roleName: "Vessel Admin",
    roleType: "Ship",
    isShipUser: true,
    isOfficeUser: false,
    actorUuid: "user-master-1",
    actorLogin: "master@v04.local",
    promotionsView: true,
    dashboardView: true,
    allCreate: true,
    allEdit: true,
    allDelete: true,
    canBackfill: false,
    vesselScope: ["vessel-04"],
    sections: { A1: full, A2: full, A3: full, A4: full, B: full, C: full },
    checklist: { checklist: full, completed: full, comments: full, verify: full },
    ...overrides,
  };
}

function makeShipContext(overrides: Partial<VerifierContext> = {}): VerifierContext {
  return {
    userType: "Ship",
    rawUserType: "Ship",
    verifierUserUuid: "user-master-1",
    verifierLogin: "master@v04.local",
    roleId: "role-master",
    roleName: "Vessel Admin",
    designation: "MASTER",
    officeName: null,
    vesselUuid: "vessel-04",
    vesselName: "MT Vessel 4",
    seafarerAssignmentUuid: "seafarer-assign-1",
    onboardMatchStatus: "matched",
    verifierAssignmentUuid: "master-assign-A",
    verifierCrewUuid: "crew-master-A",
    onboardVerifierName: "Capt. Rajesh Sharma",
    verifierTenureKey: "master-assign-A",
    ...overrides,
  };
}

function makeReviewWithVerifications(verifications: ChecklistVerificationRecord[]) {
  return {
    crewMemberId: "A100084",
    promotionToRank: "2nd Engineer",
    status: "draft",
    isLockForm: false,
    checklistProgressData: JSON.stringify({
      sections: [
        {
          id: "sec-1",
          title: "Engine Room",
          assessmentPoints: [
            {
              id: "pt-1",
              text: "Main engine overhaul",
              completed: true,
              verifications,
              comments: [],
              attachments: [],
            },
          ],
        },
      ],
    }),
  };
}

describe("Promotions Stage 3 verification rules (unit)", () => {
  it("refuses same Master verifying twice and ignores typed-name changes", () => {
    const existing: ChecklistVerificationRecord[] = [
      {
        id: "v-1",
        verifierName: "Capt. Rajesh Sharma",
        rank: "MASTER",
        date: "14-Dec-2026",
        verifierUserUuid: "user-master-1",
        verifierTenureKey: "master-assign-A",
        seafarerAssignmentUuid: "seafarer-assign-1",
        onboardMatchStatus: "matched",
      },
    ];
    const ctx = makeShipContext();
    expect(isDuplicateVerification(existing, ctx)).toBe(true);

    // Changing typed name alone must still throw 409
    const actor = makeActor();
    const review = makeReviewWithVerifications(existing);
    const incoming = {
      checklistProgressData: JSON.stringify({
        sections: [
          {
            id: "sec-1",
            title: "Engine Room",
            assessmentPoints: [
              {
                id: "pt-1",
                text: "Main engine overhaul",
                completed: true,
                verifications: [
                  ...existing,
                  { id: "v-2", verifierName: "Different Typed Name", rank: "MASTER", date: "14-Dec-2026" },
                ],
                comments: [],
                attachments: [],
              },
            ],
          },
        ],
      }),
    };

    expect(() => enforceAndMergePromotionWrite(review, incoming, actor, ctx)).toThrowError(
      "You have already verified this assessment point for the seafarer's current assignment.",
    );
  });

  it("blocks the no-match loophole when the same login already verified that point for the same seafarer assignment", () => {
    const existing: ChecklistVerificationRecord[] = [
      {
        id: "v-matched",
        verifierName: "Capt. Rajesh Sharma",
        rank: "MASTER",
        date: "14-Dec-2026",
        verifierUserUuid: "user-master-1",
        verifierTenureKey: "master-assign-A",
        seafarerAssignmentUuid: "seafarer-assign-1",
        onboardMatchStatus: "matched",
      },
    ];

    // Handover overlap causes no unique onboard match -> no_match tenure
    const noMatchCtx = makeShipContext({
      onboardMatchStatus: "no_match",
      verifierAssignmentUuid: null,
      verifierCrewUuid: null,
      onboardVerifierName: null,
      verifierTenureKey: "ship-no-match:vessel-04",
    });

    expect(isDuplicateVerification(existing, noMatchCtx)).toBe(true);
    expect(countDistinctAcceptedVerifications([
      ...existing,
      {
        id: "v-nomatch",
        verifierName: "Capt. Rajesh Sharma",
        rank: "MASTER",
        date: "14-Dec-2026",
        verifierUserUuid: "user-master-1",
        verifierTenureKey: "ship-no-match:vessel-04",
        seafarerAssignmentUuid: "seafarer-assign-1",
        onboardMatchStatus: "no_match",
      },
    ])).toBe(1);
  });

  it("accepts Master handover (different onboard assignment), Chief Engineer, and a later seafarer contract", () => {
    const existing: ChecklistVerificationRecord[] = [
      {
        id: "v-1",
        verifierName: "Capt. Rajesh Sharma",
        rank: "MASTER",
        date: "14-Dec-2026",
        verifierUserUuid: "user-master-1",
        verifierTenureKey: "master-assign-A",
        seafarerAssignmentUuid: "seafarer-assign-1",
        onboardMatchStatus: "matched",
      },
    ];

    // 1. Handover to new Master (same Ship login, new onboard assignment)
    const handoverCtx = makeShipContext({
      verifierAssignmentUuid: "master-assign-B",
      verifierCrewUuid: "crew-master-B",
      onboardVerifierName: "Capt. Vikram Nair",
      verifierTenureKey: "master-assign-B",
    });
    expect(isDuplicateVerification(existing, handoverCtx)).toBe(false);

    // 2. Chief Engineer (different login)
    const chiefEngCtx = makeShipContext({
      verifierUserUuid: "user-ce-1",
      designation: "Chief Engineer",
      verifierAssignmentUuid: "ce-assign-1",
      verifierTenureKey: "ce-assign-1",
    });
    expect(isDuplicateVerification(existing, chiefEngCtx)).toBe(false);

    // 3. Same Master on a later seafarer contract
    const laterContractCtx = makeShipContext({
      seafarerAssignmentUuid: "seafarer-assign-2",
    });
    expect(isDuplicateVerification(existing, laterContractCtx)).toBe(false);
  });

  it("blocks duplicate Office verifications while between contracts and allows a fresh verification after sign-on", () => {
    const officeBetween: VerifierContext = {
      userType: "Office",
      rawUserType: "Office",
      verifierUserUuid: "user-office-1",
      verifierLogin: "supt@office.local",
      roleId: "role-office",
      roleName: "Technical Superintendent",
      designation: "Technical Superintendent",
      officeName: "Priya Menon",
      vesselUuid: null,
      vesselName: null,
      seafarerAssignmentUuid: BETWEEN_CONTRACTS_ASSIGNMENT_KEY,
      onboardMatchStatus: "office",
      verifierAssignmentUuid: null,
      verifierCrewUuid: null,
      onboardVerifierName: null,
      verifierTenureKey: "user-office-1",
    };

    const existing: ChecklistVerificationRecord[] = [
      {
        id: "v-off-1",
        verifierName: "Priya Menon",
        rank: "Technical Superintendent",
        date: "14-Dec-2026",
        verifierUserUuid: "user-office-1",
        verifierTenureKey: "user-office-1",
        seafarerAssignmentUuid: BETWEEN_CONTRACTS_ASSIGNMENT_KEY,
        onboardMatchStatus: "office",
      },
    ];

    expect(isDuplicateVerification(existing, officeBetween)).toBe(true);
    expect(
      isDuplicateVerification(existing, {
        ...officeBetween,
        seafarerAssignmentUuid: "seafarer-new-contract-1",
      }),
    ).toBe(false);
  });

  it("enforces cancel-own by login + tenure and blocks cancelling legacy verifications", () => {
    const legacy: ChecklistVerificationRecord = {
      id: "v-legacy",
      verifierName: "Old Master",
      rank: "Master",
      date: "01-Jan-2026",
    };
    expect(isLegacyVerification(legacy)).toBe(true);
    expect(canCancelVerification(legacy, makeShipContext())).toBe(false);

    const ownVer: ChecklistVerificationRecord = {
      id: "v-own",
      verifierName: "Capt. Rajesh Sharma",
      rank: "MASTER",
      date: "14-Dec-2026",
      verifierUserUuid: "user-master-1",
      verifierTenureKey: "master-assign-A",
      seafarerAssignmentUuid: "seafarer-assign-1",
      onboardMatchStatus: "matched",
    };
    // Same login + same tenure -> allowed
    expect(canCancelVerification(ownVer, makeShipContext())).toBe(true);
    // Same login + different tenure (after handover) -> refused
    expect(
      canCancelVerification(
        ownVer,
        makeShipContext({ verifierAssignmentUuid: "master-assign-B", verifierTenureKey: "master-assign-B" }),
      ),
    ).toBe(false);
    // Different login -> refused
    expect(
      canCancelVerification(
        ownVer,
        makeShipContext({ verifierUserUuid: "user-ce-1", verifierTenureKey: "ce-assign-1" }),
      ),
    ).toBe(false);
  });

  it("counts distinct accepted verifications plus legacy verifications against rank-group thresholds", () => {
    const sections = [
      {
        id: "sec-1",
        assessmentPoints: [
          {
            id: "pt-1",
            verifications: [
              { id: "leg-1", verifierName: "Legacy", rank: "Master", date: "01-Jan-2026" },
              {
                id: "t-1",
                verifierName: "Capt. A",
                rank: "MASTER",
                date: "14-Dec-2026",
                verifierUserUuid: "u-1",
                verifierTenureKey: "a-1",
                seafarerAssignmentUuid: "s-1",
                onboardMatchStatus: "matched" as const,
              },
            ],
          },
          {
            id: "pt-2",
            verifications: [
              {
                id: "t-2",
                verifierName: "Capt. A",
                rank: "MASTER",
                date: "14-Dec-2026",
                verifierUserUuid: "u-1",
                verifierTenureKey: "a-1",
                seafarerAssignmentUuid: "s-1",
                onboardMatchStatus: "matched" as const,
              },
            ],
          },
        ],
      },
    ];

    // Required 2 per point, 75% threshold -> 3/4 = 75% -> meetsThreshold true
    const p1 = calculateChecklistProgress(sections, 2, 75);
    expect(p1).toEqual({
      completedVerifications: 3,
      totalRequired: 4,
      percentage: 75,
      thresholdPercent: 75,
      meetsThreshold: true,
    });

    // Same data with 80% threshold -> meetsThreshold false
    const p2 = calculateChecklistProgress(sections, 2, 80);
    expect(p2.meetsThreshold).toBe(false);
  });
});
