import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
vi.mock("@/components/dialogs/AdditionalPromotionMoves", () => ({ AdditionalPromotionMoves: () => null }));

const mocks = vi.hoisted(() => ({
  api: vi.fn(), toast: vi.fn(), ask: vi.fn(async () => true), invalidate: vi.fn(), hierarchies: [] as any[],
}));
vi.mock("@/lib/queryClient", () => ({ apiRequest: mocks.api, queryClient: { invalidateQueries: mocks.invalidate } }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/hooks/use-app-dialog", () => ({ useAppDialog: () => ({ ask: mocks.ask, dialog: null }) }));
vi.mock("@/hooks/useCompanyRanks", () => ({
  useCompanyRanks: () => ({ data: ["AB", "Bosun", "Pumpman", "Master"].map(label => ({ label })) }),
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: any) => <>{children}</>, DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>, DialogFooter: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>, DialogDescription: ({ children }: any) => <p>{children}</p>,
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children, disabled }: any) => {
    const trigger: any = React.Children.toArray(children).find((child: any) => child.props?.["aria-label"]);
    return <select aria-label={trigger?.props?.["aria-label"] ?? "Add rank"} value={value}
      onChange={e => onValueChange(e.target.value)} disabled={disabled}><option value="">Choose</option>{children}</select>;
  },
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => <option value={value}>{children}</option>,
  SelectTrigger: () => null, SelectValue: () => null,
}));
import { PromotionHierarchyDialog } from "@/components/dialogs/PromotionHierarchyDialog";

const hierarchy = (extra = {}) => ({
  id: 1, groupName: "Ratings", rankPath: ["AB", "Bosun", "Pumpman"],
  rankPriorities: { AB: "primary", Bosun: "primary", Pumpman: "secondary" }, ...extra,
});
describe("Inline promotion hierarchy controls", () => {
  beforeEach(() => {
    vi.clearAllMocks(); mocks.hierarchies = [];
    mocks.ask.mockResolvedValue(true);
    mocks.api.mockImplementation(async (method: string, _url: string, data: any) => ({
      ok: true, json: async () => method === "GET" ? _url.endsWith("/promotion-destinations") ? [] : mocks.hierarchies : data,
    }));
  });
  afterEach(cleanup);
  const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: {
    retry: false, queryFn: async ({ queryKey }) => (await mocks.api("GET", queryKey[0])).json(),
  } } })}><PromotionHierarchyDialog open onOpenChange={() => {}} apiBasePath="/api/v2/admin/promotion-hierarchies" /></QueryClientProvider>);
  const add = (rank: string) => {
    fireEvent.change(screen.getByLabelText("Add rank"), { target: { value: rank } });
    fireEvent.click(screen.getByTestId("button-add-rank"));
  };
  it("has no separate destination section and defaults every new row to Select", async () => {
    mount(); await screen.findByText("No hierarchies configured yet.");
    expect(screen.queryByText("Save destinations")).not.toBeInTheDocument();
    add("AB"); add("Bosun"); add("Pumpman");
    for (const rank of ["AB", "Bosun", "Pumpman"]) expect(screen.getByLabelText(`${rank} promotion priority`)).toHaveValue("__neutral__");
  });
  it("creates hierarchy and priorities with one request, not separate destination writes", async () => {
    mount(); await screen.findByText("No hierarchies configured yet.");
    fireEvent.change(screen.getByTestId("input-hierarchy-group-name"), { target: { value: "Ratings" } });
    add("AB"); add("Bosun"); add("Pumpman");
    fireEvent.change(screen.getByLabelText("Pumpman promotion priority"), { target: { value: "secondary" } });
    fireEvent.click(screen.getByTestId("button-save-hierarchy"));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith("POST", "/api/v2/admin/promotion-hierarchies", {
      groupName: "Ratings", rankPath: ["AB", "Bosun", "Pumpman"],
      rankPriorities: { Pumpman: "secondary" },
    }));
    expect(mocks.api.mock.calls.filter(([method]) => method !== "GET")).toHaveLength(1);
  });
  it("reopens saved priorities and retains them on a rank reorder", async () => {
    mocks.hierarchies = [hierarchy()]; mount();
    fireEvent.click(await screen.findByTestId("button-edit-hierarchy-1"));
    expect(screen.getByLabelText("Pumpman promotion priority")).toHaveValue("secondary");
    fireEvent.click(screen.getByTestId("button-move-down-0"));
    expect(screen.getByLabelText("Pumpman promotion priority")).toHaveValue("secondary");
    fireEvent.click(screen.getByTestId("button-save-hierarchy"));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith("PATCH", "/api/v2/admin/promotion-hierarchies/1", expect.objectContaining({
      rankPath: ["AB", "Pumpman", "Bosun"], rankPriorities: expect.objectContaining({ Pumpman: "secondary" }),
    })));
  });
  it("clears a removed priority and defaults a re-added rank to Select", async () => {
    mocks.hierarchies = [hierarchy()]; mount();
    fireEvent.click(await screen.findByTestId("button-edit-hierarchy-1"));
    fireEvent.click(screen.getByTestId("button-remove-0"));
    add("Pumpman");
    expect(screen.getByLabelText("Pumpman promotion priority")).toHaveValue("__neutral__");
  });
  it("loads legacy rows as Select without fabricating explicit priorities", async () => {
    mocks.hierarchies = [hierarchy({ rankPriorities: undefined })]; mount();
    fireEvent.click(await screen.findByTestId("button-edit-hierarchy-1"));
    expect(screen.getByLabelText("Pumpman promotion priority")).toHaveValue("__neutral__");
  });
  it("resets a saved choice to Select without sending a placeholder to the API", async () => {
    mocks.hierarchies = [hierarchy()]; mount();
    fireEvent.click(await screen.findByTestId("button-edit-hierarchy-1"));
    fireEvent.change(screen.getByLabelText("Pumpman promotion priority"), { target: { value: "__neutral__" } });
    fireEvent.click(screen.getByTestId("button-save-hierarchy"));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith("PATCH", "/api/v2/admin/promotion-hierarchies/1",
      expect.objectContaining({ rankPriorities: { AB: "primary", Bosun: "primary" } })));
  });
  it("puts arrows between groups and a slash between alternatives with compact pair badges", async () => {
    mocks.hierarchies = [hierarchy({ rankPath: ["AB", "Bosun", "Pumpman", "Master"] })]; mount();
    const card = (await screen.findByText("Ratings")).closest(".border") as HTMLElement;
    const text = card.textContent!.replace(/\s+/g, " ");
    expect(text).toMatch(/AB\s*→\s*Bosun\s*Primary\s*\/\s*Pumpman\s*Secondary\s*→\s*Master/);
    expect(within(card).getAllByText("→")).toHaveLength(2);
    expect(within(card).getAllByText("Primary")).toHaveLength(1);
  });
  it("blocks incompatible configurations from editing or deletion and displays the reason", async () => {
    mocks.hierarchies = [hierarchy({ compatibilityError: "Existing destinations cannot be represented." })]; mount();
    expect(await screen.findByText(/Existing destinations cannot be represented/)).toBeVisible();
    expect(screen.getByTestId("button-edit-hierarchy-1")).toBeDisabled();
    expect(screen.getByTestId("button-delete-hierarchy-1")).toBeDisabled();
  });
  it("keeps unsaved selections and shows failure rather than success", async () => {
    mocks.hierarchies = [hierarchy()]; mocks.api.mockImplementation(async (method: string) => {
      if (method === "PATCH") throw new Error("Configuration rejected");
      return { json: async () => mocks.hierarchies };
    });
    mount(); fireEvent.click(await screen.findByTestId("button-edit-hierarchy-1"));
    fireEvent.click(screen.getByTestId("button-save-hierarchy"));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Configuration rejected" })));
    expect(screen.getByLabelText("Pumpman promotion priority")).toHaveValue("secondary");
    expect(mocks.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Success" }));
  });
  it("does not delete when confirmation is declined", async () => {
    mocks.hierarchies = [hierarchy()]; mocks.ask.mockResolvedValue(false); mount();
    fireEvent.click(await screen.findByTestId("button-delete-hierarchy-1"));
    await waitFor(() => expect(mocks.ask).toHaveBeenCalledOnce());
    expect(mocks.api.mock.calls.some(([m]) => m === "DELETE")).toBe(false);
  });
});
