import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({ api: vi.fn(), toast: vi.fn(), review: null as any, options: null as any }));
vi.mock("@/lib/queryClient", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  return {
    apiRequest: mocks.api,
    queryClient: new QueryClient({ defaultOptions: { queries: {
      retry: false, queryFn: async ({ queryKey }: any) => (await mocks.api("GET", queryKey[0])).json(),
    } } }),
  };
});
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/lib/crewUser", () => ({ getCrewUserId: () => "actor" }));
vi.mock("@/contexts/PermissionsContext", () => ({ usePermissions: () => ({ permissions: [], canView: () => true, userType: "Office" }) }));
vi.mock("@/hooks/useRankNormalization", () => {
  const normalizeRank = (rank: string) => rank;
  return { useRankNormalization: () => ({ normalizeRank }) };
});
vi.mock("@/hooks/v2/useMasterDataV2", () => {
  const data: any[] = [];
  return { useVesselTypesV2: () => ({ data }), useUsersV2: () => ({ data }), useFleetGroupsV2: () => ({ data }) };
});
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children, disabled }: any) => <select aria-label="Promotion destination" value={value} onChange={e => onValueChange(e.target.value)} disabled={disabled}>{children}</select>,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => <option value={value}>{children}</option>,
  SelectTrigger: () => null, SelectValue: () => null,
}));
vi.mock("@/components/BaseSubmoduleForm", async () => {
  const { useForm } = await import("react-hook-form");
  return { BaseSubmoduleForm: ({ children, onSubmit, disableSaveDraft }: any) => {
    const form = useForm({ defaultValues: { partANotes: "", partBNotes: "", partCNotes: "" } });
    return <><button disabled={disableSaveDraft} onClick={() => onSubmit(form.getValues())}>Save draft fixture</button>
      {children({ activeSection: "a", form, showConfirmDialog: (_title: string, _message: string, callback: any) => callback() })}</>;
  } };
});
vi.mock("@/components/promotion-review-parts", () => ({
  PartACriteriaTable: ({ criteriaData }: any) => <div data-testid="criteria-fixture">{criteriaData.find((r: any) => r.id === "a2.2")?.required}<input aria-label="Local evidence fixture" /></div>,
  PartACesTests: () => null, PartATrainingNeeds: () => null, PartBApproval: () => null, PartCExecution: () => null,
}));
vi.mock("@/modules/promotions/PromotionChecklistForm", () => ({ PromotionChecklistForm: () => null }));
vi.mock("@/modules/crew-pool/TrainingCourseSelectionDialog", () => ({ TrainingCourseSelectionDialog: () => null }));
vi.mock("@/components/promotion-review-parts/PromotionPositionSelectDialog", () => ({ PromotionPositionSelectDialog: () => null }));

import { queryClient } from "@/lib/queryClient";
import { PromotionReviewForm } from "@/modules/promotions/PromotionReviewForm";

const groups = [
  { id: 1, formId: 10, ranks: '["Bosun"]', configuration: '{"ageMin":20}' },
  { id: 2, formId: 10, ranks: '["Pumpman"]', configuration: '{"ageMin":30}' },
];
describe("A1 promotion destination behavior", () => {
  beforeEach(() => {
    queryClient.clear(); vi.clearAllMocks();
    mocks.review = {
      id: 9, reviewUuid: "stable-review", crewMemberId: "CREW", promotionToRank: "Bosun",
      status: "draft", sourceRank: "AB",
    };
    mocks.options = { sourceRank: "AB", choices: [
      { rankUuid: "bosun", rank: "Bosun", priority: "primary" },
      { rankUuid: "pumpman", rank: "Pumpman", priority: "secondary" },
    ], canChange: true, reason: null };
    mocks.api.mockImplementation(async (method: string, url: string, payload?: any) => {
      let body: any = [];
      if (method === "PATCH") { mocks.review = { ...mocks.review, ...payload }; body = mocks.review; }
      else if (url.includes("/destinations/crew/")) body = mocks.options;
      // crew_sahil reads rank-group config from the Promotions-owned endpoint
      // (not /admin/forms + /admin/rank-groups); same fixture groups as below.
      else if (url.startsWith("/api/v2/promotions/rank-group-config")) body = {
        configuredRanks: ["Bosun", "Pumpman"], ageRequirementsByRank: {}, checklistConfigByRank: {}, pinnedA2Config: null,
        rankGroups: groups.map(g => ({ rankGroupId: g.id, ranks: JSON.parse(g.ranks), a2Config: JSON.parse(g.configuration) })),
      };
      else if (url.includes("/reviews/")) body = mocks.review;
      else if (url === "/api/v2/admin/forms") body = [{ id: 10, name: "Promotion Review Form" }];
      else if (url === "/api/v2/admin/rank-groups") body = groups;
      else if (url.endsWith("/dashboard")) body = {};
      else if (url.includes("/crew/by-emp-no/")) body = { presentRank: "AB" };
      else if (url.includes("/promotion-recommendations")) body = { count: 0 };
      return { ok: true, json: async () => body };
    });
  });
  afterEach(cleanup);
  const mount = () => render(<QueryClientProvider client={queryClient}><PromotionReviewForm
    promotionData={{ crewMemberId: "CREW", promotionToRank: "Bosun", reviewUuid: "stable-review", currentRank: "AB" }}
    onClose={() => undefined} /></QueryClientProvider>);
  it("loads by stable UUID and switches to target-specific criteria", async () => {
    mount();
    const select = await screen.findByLabelText("Promotion destination");
    await waitFor(() => expect(select).toBeEnabled());
    await waitFor(() => expect(screen.getByTestId("criteria-fixture")).toHaveTextContent("20"));
    fireEvent.change(select, { target: { value: "Pumpman" } });
    await waitFor(() => expect(screen.getByTestId("criteria-fixture")).toHaveTextContent("30"));
    expect(mocks.api).toHaveBeenCalledWith("GET", "/api/v2/promotions/reviews/by-uuid/stable-review");
    expect(mocks.api.mock.calls.some(([, url]) => url.includes("/reviews/crew/"))).toBe(false);
  });
  it("saves one selected rank to the existing review rather than creating another", async () => {
    mount();
    const select = await screen.findByLabelText("Promotion destination");
    await waitFor(() => expect(select).toBeEnabled());
    fireEvent.change(select, { target: { value: "Pumpman" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft fixture" }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith("PATCH", "/api/v2/promotions/reviews/stable-review",
      expect.objectContaining({ promotionToRank: "Pumpman", expectedPromotionToRank: "Bosun" })));
    expect(mocks.api.mock.calls.some(([method]) => method === "POST")).toBe(false);
  });
  it("retains the saved secondary on reopen despite primary being first", async () => {
    mocks.review.promotionToRank = "Pumpman";
    mount();
    await waitFor(() => expect(screen.getByLabelText("Promotion destination")).toHaveValue("Pumpman"));
  });
  it("locks a saved evidence review even if an outdated options response allows change", async () => {
    mocks.review.criteriaComments = '{"a2":[{"text":"retained comment"}]}';
    mount();
    await waitFor(() => expect(screen.getByLabelText("Promotion destination")).toBeDisabled());
    expect(screen.queryByText(/locked because|locked to protect|Save and reopen before changing/)).not.toBeInTheDocument();
    const options = screen.getByLabelText("Promotion destination").querySelectorAll("option");
    expect([...options].map(option => option.textContent)).toEqual(["Bosun", "Pumpman"]);
  });
  it("protects local unsaved edits from switching destinations", async () => {
    mount();
    await waitFor(() => expect(screen.getByLabelText("Promotion destination")).toBeEnabled());
    fireEvent.input(screen.getByLabelText("Local evidence fixture"), { target: { value: "unsaved" } });
    expect(screen.getByLabelText("Promotion destination")).toBeDisabled();
  });
  it("does not silently adopt another tab's target after a background refetch with local edits", async () => {
    mount();
    await waitFor(() => expect(screen.getByLabelText("Promotion destination")).toBeEnabled());
    fireEvent.input(screen.getByLabelText("Local evidence fixture"), { target: { value: "Bosun evidence" } });
    act(() => queryClient.setQueryData(["/api/v2/promotions/reviews/by-uuid/stable-review"], {
      ...mocks.review, promotionToRank: "Pumpman",
    }));
    await screen.findByText("The destination changed in another view. Close and reopen this review before saving.");
    expect(screen.getByLabelText("Promotion destination")).toHaveValue("Bosun");
    expect(screen.getByLabelText("Promotion destination")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save draft fixture" })).toBeDisabled();
    expect(mocks.api.mock.calls.some(([method]) => method === "PATCH" || method === "POST")).toBe(false);
  });
  it("blocks first submission of a removed destination without sending a save", async () => {
    mocks.review.promotionToRank = "Pumpman";
    mocks.options.choices = mocks.options.choices.slice(0, 1);
    mount();
    await waitFor(() => expect(screen.getByLabelText("Promotion destination")).toHaveValue("Pumpman"));
    fireEvent.click(screen.getByTestId("button-submit-part-a"));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Destination unavailable" })));
    expect(mocks.api.mock.calls.some(([method]) => method === "PATCH" || method === "POST")).toBe(false);
  });
});
