import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
const fixture = vi.hoisted(() => ({ api: vi.fn(), toast: vi.fn(), close: vi.fn(), invalidate: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: {} }) }));
vi.mock("@/lib/queryClient", () => ({ apiRequest: fixture.api, queryClient: { invalidateQueries: fixture.invalidate } }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: fixture.toast }) }));
vi.mock("@/lib/crewUser", () => ({ getCrewUserId: () => "fixture-user" }));
// crew_sahil: checklist rights come from PermissionsContext; null means unrestricted.
vi.mock("@/contexts/PermissionsContext", () => ({ usePermissions: () => ({ promotionChecklist: null, actorUserUuid: "fixture-user" }) }));
import { PromotionChecklistForm } from "@/modules/promotions/PromotionChecklistForm";
import { TooltipProvider } from "@/components/ui/tooltip";

describe("Checklist destination expectation", () => {
  beforeEach(() => { vi.clearAllMocks(); fixture.api.mockResolvedValue({ ok: true, json: async () => null }); });
  afterEach(cleanup);
  function mount() {
    return render(<TooltipProvider><PromotionChecklistForm
      promotionData={{ crewMemberId: "CREW", name: "Fixture", currentRank: "AB", promotionToRank: "Bosun", vesselLeave: "", dob: "", age: "" }}
      promotionReviewUuid="stable-review" onClose={fixture.close} /></TooltipProvider>);
  }
  it("sends the destination from the opened checklist with each save", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    await waitFor(() => expect(fixture.api).toHaveBeenCalledWith("PATCH", "/api/v2/promotions/reviews/stable-review",
      expect.objectContaining({ expectedPromotionToRank: "Bosun", checklistProgressData: expect.any(String) })));
    // crew_sahil keeps the checklist open after Save (keep-open Save behaviour).
    expect(fixture.close).not.toHaveBeenCalled();
    expect(fixture.invalidate).toHaveBeenCalledWith({ queryKey: ["/api/v2/promotions/reviews/by-uuid/stable-review"] });
  });
  it("keeps the checklist open with a readable stale-destination error", async () => {
    fixture.api.mockRejectedValueOnce(new Error("The promotion destination changed. Refresh and reopen the review."));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    await waitFor(() => expect(fixture.toast).toHaveBeenCalledWith(expect.objectContaining({
      title: "Save failed", description: expect.stringContaining("Refresh and reopen"), variant: "destructive",
    })));
    expect(fixture.close).not.toHaveBeenCalled();
    expect(fixture.invalidate).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
