// @vitest-environment happy-dom
import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { PromotionChecklistForm } from "@/modules/promotions/PromotionChecklistForm";

const mockToast = vi.fn();

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

vi.mock("@/contexts/PermissionsContext", () => ({
  usePermissions: () => ({
    actorUserUuid: "user-master-uuid",
    promotionChecklist: {
      checklist: { view: true, create: false, edit: false, delete: false },
      completed: { view: true, create: false, edit: false, delete: false },
      comments: { view: true, create: true, edit: true, delete: true },
      verify: { view: true, create: true, edit: false, delete: true },
    },
  }),
}));

vi.mock("@/lib/queryClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/queryClient")>();
  return {
    ...actual,
    apiRequest: vi.fn(),
  };
});

const sampleConfig: any = {
  minChecklistVerifications: 2,
  minChecklistCompletionPercent: 100,
  checklistSections: [
    {
      id: "B1",
      title: "Leadership & Crew Management",
      assessmentPoints: [
        {
          id: "B1.1",
          text: "Ability to supervise and manage deck crew effectively",
        },
      ],
    },
  ],
};

const samplePromotionData = {
  crewMemberId: "A100078",
  name: "Vikram Reddy",
  currentRank: "Chief Officer",
  promotionToRank: "Master",
  vesselLeave: "vessel 04",
  dob: "1985-01-01",
  age: "41",
  nationality: "Indian",
};

const legacyChecklistJson = JSON.stringify({
  sections: [
    {
      id: "B1",
      title: "Leadership & Crew Management",
      assessmentPoints: [
        {
          id: "B1.1",
          text: "Ability to supervise and manage deck crew effectively",
          completed: true,
          verifications: [
            { id: "verify-1775814964602", verifierName: "Office User 5", rank: "Office User", date: "10 Apr 26" },
          ],
          comments: [
            { id: "vcomment-1775814964602", userName: "Office User 5", rank: "Office User", text: "", date: "10 Apr 26" },
          ],
          attachments: [],
        },
      ],
    },
  ],
});

function renderChecklist(props: Partial<React.ComponentProps<typeof PromotionChecklistForm>> = {}) {
  const onClose = props.onClose ?? vi.fn();
  return {
    onClose,
    ...render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <PromotionChecklistForm
            promotionData={samplePromotionData}
            onClose={onClose}
            checklistConfig={sampleConfig}
            promotionReviewUuid="review-uuid-1"
            existingChecklistData={legacyChecklistJson}
            existingChecklistVersion="ver-abc123"
            {...props}
          />
        </TooltipProvider>
      </QueryClientProvider>,
    ),
  };
}

describe("PromotionChecklistForm save error surfacing, cache update, dirty close, and lock mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient.clear();
    queryClient.setQueryData(["/api/v2/promotions/verifier-context/review-uuid-1"], {
      userType: "Ship",
      rawUserType: "Ship",
      verifierUserUuid: "user-master-1",
      verifierLogin: "master@vessel.local",
      roleId: "role-master",
      roleName: "Vessel Master",
      designation: "MASTER",
      officeName: null,
      vesselUuid: "vessel-uuid-1",
      vesselName: "MV Test",
      seafarerAssignmentUuid: "seafarer-assign-1",
      onboardMatchStatus: "matched",
      verifierAssignmentUuid: "master-assign-1",
      verifierCrewUuid: "master-crew-1",
      onboardVerifierName: "Capt. Vikram Master",
      verifierTenureKey: "master-assign-1",
      onboardHolders: [
        {
          assignUuid: "master-assign-1",
          crewUuid: "master-crew-1",
          fullName: "Capt. Vikram Master",
        },
      ],
    });
    sessionStorage.setItem("crewUserName", "Capt. Vikram Master");
    sessionStorage.setItem("crewDesignation", "MASTER");
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it("displays the server's exact 409 conflict and 403 error messages without closing or toasting success", async () => {
    const mockedApiRequest = vi.mocked(apiRequest);
    mockedApiRequest.mockRejectedValueOnce(
      new Error('409: {"error":"conflict","message":"This checklist was changed by someone else — please reload."}'),
    );

    const { onClose } = renderChecklist();
    fireEvent.click(screen.getByTestId("button-save-checklist"));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Save failed",
          description: "This checklist was changed by someone else — please reload.",
          variant: "destructive",
        }),
      );
    });
    expect(onClose).not.toHaveBeenCalled();

    mockToast.mockClear();
    mockedApiRequest.mockRejectedValueOnce(
      new Error('403: {"error":"forbidden","message":"This promotion review is locked and its checklist cannot be edited."}'),
    );

    fireEvent.click(screen.getByTestId("button-save-checklist"));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Save failed",
          description: "This promotion review is locked and its checklist cannot be edited.",
          variant: "destructive",
        }),
      );
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("sends expectedChecklistVersion without mutating legacy comments, refreshes from server, shows Saved toast, and stays open on 200", async () => {
    const updatedReview = {
      id: 67,
      reviewUuid: "review-uuid-1",
      crewMemberId: "A100078",
      promotionToRank: "Master",
      checklistProgressData: legacyChecklistJson,
      checklistVersion: "ver-def456",
    };
    const mockedApiRequest = vi.mocked(apiRequest);
    mockedApiRequest.mockResolvedValueOnce(
      new Response(JSON.stringify(updatedReview), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const reviewKey = ["/api/v2/promotions/reviews/crew/A100078/rank/Master"];
    const { onClose } = renderChecklist();

    fireEvent.click(screen.getByTestId("button-save-checklist"));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Saved",
        }),
      );
    });
    // Save keeps the checklist open; closing is via X
    expect(onClose).not.toHaveBeenCalled();

    expect(mockedApiRequest).toHaveBeenCalledTimes(1);
    const [, url, body] = mockedApiRequest.mock.calls[0] as [string, string, any];
    expect(url).toBe("/api/v2/promotions/reviews/review-uuid-1");
    expect(body.expectedChecklistVersion).toBe("ver-abc123");

    // Legacy placeholder comment must not have a synthetic verificationId injected on mount
    const sentChecklist = JSON.parse(body.checklistProgressData);
    expect(sentChecklist.sections[0].assessmentPoints[0].comments[0]).toEqual({
      id: "vcomment-1775814964602",
      userName: "Office User 5",
      rank: "Office User",
      text: "",
      date: "10 Apr 26",
    });

    // React Query cache updated immediately from save response
    expect(queryClient.getQueryData(reviewKey)).toEqual(updatedReview);

    // Closing via X after a clean save closes immediately without unsaved-changes dialog
    fireEvent.click(screen.getByTestId("button-close-checklist"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("warns via an in-app confirmation dialog before closing when there are unsaved checklist changes", async () => {
    const { onClose } = renderChecklist();
    fireEvent.click(screen.getByTestId("button-verify-B1.1"));

    // First close attempt -> opens confirmation dialog, stays open on Stay
    fireEvent.click(screen.getByTestId("button-close-checklist"));
    expect(await screen.findByTestId("checklist-unsaved-close-dialog")).toBeTruthy();
    fireEvent.click(screen.getByTestId("button-stay-checklist"));
    expect(onClose).not.toHaveBeenCalled();

    // Second close attempt -> accepts Close without saving -> closes
    fireEvent.click(screen.getByTestId("button-close-checklist"));
    expect(await screen.findByTestId("checklist-unsaved-close-dialog")).toBeTruthy();
    fireEvent.click(screen.getByTestId("button-discard-close-checklist"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("opens strictly read-only when isLocked is true (no Save button, all mutation controls disabled)", () => {
    renderChecklist({ isLocked: true });

    expect(screen.getByTestId("checklist-locked-banner")).toBeTruthy();
    expect(screen.queryByTestId("button-save-checklist")).toBeNull();
    expect((screen.getByTestId("button-verify-B1.1") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("button-comment-B1.1") as HTMLButtonElement).disabled).toBe(true);
    const checkbox = screen.getByTestId("checkbox-completed-B1.1") as HTMLButtonElement;
    expect(checkbox.disabled).toBe(true);
  });

  it("pre-selects single onboard holder in A4 dropdown and renders cancel × inline on the same verification line", async () => {
    renderChecklist();

    // Dropdown shown (not free-text input) and pre-selected with single holder
    const trigger = screen.getByTestId("select-verifier-name");
    expect(trigger.textContent).toContain("Capt. Vikram Master");
    expect(screen.queryByTestId("input-verifier-name")).toBeNull();

    // Verify B1.1 -> verification line contains cancel × directly inline inside verification-line-*
    fireEvent.click(screen.getByTestId("button-verify-B1.1"));
    const cancelBtn = await screen.findByLabelText("Cancel your verification");
    const verLine = cancelBtn.closest('[data-testid^="verification-line-"]');
    expect(verLine).not.toBeNull();
    expect(verLine!.textContent).toContain("Verified by: Capt. Vikram Master, MASTER, MV Test");
    expect(screen.getByTestId("badge-verified-B1.1").textContent).toBe("2");
  });

  it("supports two onboard holders during handover overlap (counted separately) and free-text no_match fallback when none onboard", async () => {
    // 1. Handover overlap: 2 Masters onboard -> Verify disabled until one is chosen
    queryClient.setQueryData(["/api/v2/promotions/verifier-context/review-uuid-1"], {
      userType: "Ship",
      rawUserType: "Ship",
      verifierUserUuid: "user-master-1",
      verifierLogin: "master@vessel.local",
      roleId: "role-master",
      roleName: "Vessel Master",
      designation: "MASTER",
      officeName: null,
      vesselUuid: "vessel-uuid-1",
      vesselName: "MV Test",
      seafarerAssignmentUuid: "seafarer-assign-1",
      onboardMatchStatus: "matched",
      verifierAssignmentUuid: null,
      verifierCrewUuid: null,
      onboardVerifierName: null,
      verifierTenureKey: null,
      onboardHolders: [
        { assignUuid: "master-assign-1", crewUuid: "master-crew-1", fullName: "Rajesh Sharma" },
        { assignUuid: "master-assign-2", crewUuid: "master-crew-2", fullName: "Vikram Nair" },
      ],
    });

    const { unmount } = renderChecklist();
    expect((screen.getByTestId("button-verify-B1.1") as HTMLButtonElement).disabled).toBe(true);

    const openSelect = (el: HTMLElement) => {
      if (!(el as any).hasPointerCapture) (el as any).hasPointerCapture = () => false;
      if (!(el as any).setPointerCapture) (el as any).setPointerCapture = () => {};
      if (!(el as any).releasePointerCapture) (el as any).releasePointerCapture = () => {};
      if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
      el.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          button: 0,
          ctrlKey: false,
          pointerType: "mouse",
        }),
      );
    };

    // Select holder 1
    openSelect(screen.getByTestId("select-verifier-name"));
    fireEvent.click(await screen.findByTestId("option-verifier-master-assign-1"));
    expect((screen.getByTestId("button-verify-B1.1") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("button-verify-B1.1"));
    expect(screen.getByTestId("badge-verified-B1.1").textContent).toBe("2");
    // Same holder cannot verify again
    expect((screen.getByTestId("button-verify-B1.1") as HTMLButtonElement).disabled).toBe(true);

    // Switch dropdown to holder 2 -> enabled and counted separately
    openSelect(screen.getByTestId("select-verifier-name"));
    fireEvent.click(await screen.findByTestId("option-verifier-master-assign-2"));
    expect((screen.getByTestId("button-verify-B1.1") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("button-verify-B1.1"));
    expect(screen.getByTestId("badge-verified-B1.1").textContent).toBe("3");
    unmount();

    // 2. No holder onboard -> falls back to free-text input recorded as no_match
    queryClient.setQueryData(["/api/v2/promotions/verifier-context/review-uuid-1"], {
      userType: "Ship",
      rawUserType: "Ship",
      verifierUserUuid: "user-master-1",
      verifierLogin: "master@vessel.local",
      roleId: "role-master",
      roleName: "Vessel Master",
      designation: "MASTER",
      officeName: null,
      vesselUuid: "vessel-uuid-1",
      vesselName: "MV Test",
      seafarerAssignmentUuid: "seafarer-assign-1",
      onboardMatchStatus: "no_match",
      verifierAssignmentUuid: null,
      verifierCrewUuid: null,
      onboardVerifierName: null,
      verifierTenureKey: "ship-no-match:vessel-uuid-1",
      onboardHolders: [],
    });

    renderChecklist();
    expect(screen.queryByTestId("select-verifier-name")).toBeNull();
    const input = screen.getByTestId("input-verifier-name") as HTMLInputElement;
    expect((screen.getByTestId("button-verify-B1.1") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: "Relief Master" } });
    expect((screen.getByTestId("button-verify-B1.1") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("button-verify-B1.1"));
    expect(screen.getByTestId("badge-verified-B1.1").textContent).toBe("2");
  });
});
