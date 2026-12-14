import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PartACriteriaTable } from "@/components/promotion-review-parts/PartA-CriteriaTable";
import { ProgressBarRenderer } from "@/modules/promotions/PromotionsTable";
import type { CriteriaRow } from "@/components/promotion-review-parts/types";

const sampleCriteria: CriteriaRow[] = [
  {
    id: "a2.1",
    criteria: "A2.1 License Criteria",
    required: "COC",
    resultFromDb: "Valid",
    verified: "yes",
    hasInfo: false,
  },
  {
    id: "a2.5a",
    criteria: "A2.5a Promotion Checklist Completed?",
    required: "80%",
    resultFromDb: "50%",
    verified: "",
    hasInfo: false,
  },
];

const sampleChecklistJson = JSON.stringify({
  sections: [
    {
      id: "sec-1",
      assessmentPoints: [
        { id: "p-1", completed: true, verifications: [{ verifierName: "Master" }] },
        { id: "p-2", completed: false, verifications: [] },
      ],
    },
  ],
});

const basePartAProps = {
  criteriaData: sampleCriteria,
  vesselTypeOptions: ["Oil Tanker"],
  selectedVesselTypeForA2_3b: "Oil Tanker",
  onVesselTypeChange: vi.fn(),
  onUpdateVerified: vi.fn(),
  isParentCriteria: () => false,
  isOtherCriteriaSubItem: () => false,
  computeParentStatus: () => "pending" as const,
  computeOtherCriteriaMeetsCriterion: () => "pending" as const,
  getMeetsCriterionBadge: () => <span>Yes</span>,
  criteriaComments: {},
  newCriteriaComment: {},
  onSetNewCriteriaComment: vi.fn(),
  editingCriteriaComment: null,
  onSetEditingCriteriaComment: vi.fn(),
  onSetCriteriaComments: vi.fn(),
  onAddCesTest: vi.fn(),
  cesTestsSection: null,
  checklistProgressData: sampleChecklistJson,
  minChecklistVerifications: 1,
  minChecklistCompletionPercent: 80,
};

afterEach(() => {
  cleanup();
});

describe("Promotion Checklist link & progress bar follow Checklist View only", () => {
  it("allows opening the checklist from A2.5 when A2 is View-only and Part A is locked, while keeping A2 fields read-only", () => {
    const onShowChecklistForm = vi.fn();

    render(
      <fieldset disabled>
        <PartACriteriaTable
          {...basePartAProps}
          onShowChecklistForm={onShowChecklistForm}
          canViewChecklist={true}
          disabled={true}
        />
      </fieldset>,
    );

    const row = screen.getByTestId("row-promotion-checklist-progress");
    expect(screen.getByTestId("progress-text-a25").textContent).toBe("50%");
    expect(screen.queryByTestId("text-checklist-restricted-a25")).toBeNull();

    fireEvent.click(row);
    expect(onShowChecklistForm).toHaveBeenCalledTimes(1);

    // A2's own verified radio remains disabled (read-only)
    const verifiedRadio = screen.getByTestId("radio-verified-yes-a2.1") as HTMLButtonElement;
    expect(verifiedRadio.disabled).toBe(true);
  });

  it("shows Restricted and blocks opening the checklist from A2.5 when Checklist View is denied", () => {
    const onShowChecklistForm = vi.fn();

    render(
      <PartACriteriaTable
        {...basePartAProps}
        onShowChecklistForm={onShowChecklistForm}
        canViewChecklist={false}
        disabled={false}
      />,
    );

    expect(screen.getByTestId("text-checklist-restricted-a25").textContent?.trim()).toBe("Restricted");
    expect(screen.queryByTestId("progress-text-a25")).toBeNull();

    fireEvent.click(screen.getByTestId("row-promotion-checklist-progress"));
    expect(onShowChecklistForm).not.toHaveBeenCalled();
  });

  it("allows opening the checklist from the Promotions table progress bar when Checklist View is allowed, even if checklistLocked is true", () => {
    const onEdit = vi.fn();
    const rowData = {
      crewId: "EMP-04-01",
      presentRankForScope: "Chief Officer",
      checklistLocked: true,
      checklistProgressData: {
        percentage: 50,
        meetsThreshold: false,
        completedVerifications: 1,
        totalRequired: 2,
      },
    };

    render(
      <TooltipProvider>
        <ProgressBarRenderer
          {...({
            data: rowData,
            onEdit,
            canViewChecklist: true,
          } as any)}
        />
      </TooltipProvider>,
    );

    const bar = screen.getByTestId("progress-bar-tooltip-EMP-04-01");
    expect(screen.queryByTestId("checklist-restricted-EMP-04-01")).toBeNull();
    fireEvent.click(bar);
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledWith({ ...rowData, initialSection: "checklist" });
  });

  it("shows Restricted and blocks opening the checklist from the Promotions table when Checklist View is denied", () => {
    const onEdit = vi.fn();
    const rowData = {
      crewId: "EMP-04-02",
      presentRankForScope: "Chief Officer",
      checklistLocked: false,
      checklistProgressData: {
        percentage: 100,
        meetsThreshold: true,
        completedVerifications: 2,
        totalRequired: 2,
      },
    };

    render(
      <TooltipProvider>
        <ProgressBarRenderer
          {...({
            data: rowData,
            onEdit,
            canViewChecklist: false,
          } as any)}
        />
      </TooltipProvider>,
    );

    const restricted = screen.getByTestId("checklist-restricted-EMP-04-02");
    expect(restricted.textContent?.trim()).toBe("Restricted");
    expect(screen.queryByTestId("progress-bar-tooltip-EMP-04-02")).toBeNull();
    fireEvent.click(restricted);
    expect(onEdit).not.toHaveBeenCalled();
  });
});
