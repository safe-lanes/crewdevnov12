import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  api: vi.fn(), toast: vi.fn(), ask: vi.fn(async () => true), invalidate: vi.fn(),
}));
vi.mock("@/lib/queryClient", () => ({ apiRequest: mocks.api, queryClient: { invalidateQueries: mocks.invalidate } }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/hooks/use-app-dialog", () => ({ useAppDialog: () => ({ ask: mocks.ask, dialog: null }) }));
// Native selects keep this a deterministic interaction test; Radix itself is
// covered by the browser bundle, not reimplemented in this test.
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children, disabled }: any) => <select value={value} onChange={e => onValueChange(e.target.value)} disabled={disabled}><option value="">Choose</option>{children}</select>,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => <option value={value}>{children}</option>,
  SelectTrigger: () => null,
  SelectValue: () => null,
}));
import { PromotionDestinationAdmin } from "@/modules/promotions/PromotionDestinationAdmin";

const catalog = [
  { crUuid: "source-uuid", rank: "4th Engineer", rankId: "R1" },
  { crUuid: "primary-uuid", rank: "3rd Engineer", rankId: "R2" },
  { crUuid: "secondary-uuid", rank: "Electrical Officer", rankId: "R3" },
];
const existing = {
  sourceRankUuid: "source-uuid", sourceRank: "4th Engineer",
  primaryRankUuid: "primary-uuid", primaryRank: "3rd Engineer",
  secondaryRankUuid: "secondary-uuid", secondaryRank: "Electrical Officer",
};

describe("Promotion destination configuration interactions", () => {
  let mappings: any[];
  beforeEach(() => {
    vi.clearAllMocks(); mappings = [];
    mocks.ask.mockResolvedValue(true);
    mocks.api.mockImplementation(async (method: string, url: string) => ({
      ok: true, json: async () => method !== "GET" ? { success: true }
        : url.endsWith("promotion-destination-ranks") ? catalog : mappings,
    }));
  });
  afterEach(cleanup);
  const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PromotionDestinationAdmin /></QueryClientProvider>);
  it("saves generic engineering alternatives using UUIDs, not names", async () => {
    mount();
    const selects = await screen.findAllByRole("combobox");
    fireEvent.change(selects[0], { target: { value: "source-uuid" } });
    fireEvent.change(selects[1], { target: { value: "primary-uuid" } });
    fireEvent.change(selects[2], { target: { value: "secondary-uuid" } });
    fireEvent.click(screen.getByRole("button", { name: "Save destinations" }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith("PUT",
      "/api/v2/admin/promotion-destinations/source-uuid",
      { primaryRankUuid: "primary-uuid", secondaryRankUuid: "secondary-uuid" }));
  });
  it("reopens saved primary and secondary choices for the source", async () => {
    mappings = [existing]; mount();
    const selects = await screen.findAllByRole("combobox");
    fireEvent.change(selects[0], { target: { value: "source-uuid" } });
    expect(selects[1]).toHaveValue("primary-uuid");
    expect(selects[2]).toHaveValue("secondary-uuid");
  });
  it("saves a single primary with a null secondary", async () => {
    mount();
    const selects = await screen.findAllByRole("combobox");
    fireEvent.change(selects[0], { target: { value: "source-uuid" } });
    fireEvent.change(selects[1], { target: { value: "primary-uuid" } });
    fireEvent.click(screen.getByRole("button", { name: "Save destinations" }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith("PUT", expect.any(String),
      { primaryRankUuid: "primary-uuid", secondaryRankUuid: null }));
  });
  it("does not remove a mapping when confirmation is declined", async () => {
    mappings = [existing]; mocks.ask.mockResolvedValue(false); mount();
    fireEvent.click(await screen.findByRole("button", { name: "Remove 4th Engineer mapping" }));
    await waitFor(() => expect(mocks.ask).toHaveBeenCalledOnce());
    expect(mocks.api.mock.calls.filter(([method]) => method === "DELETE")).toHaveLength(0);
  });
  it("removes only the selected explicit mapping after confirmation", async () => {
    mappings = [existing]; mount();
    fireEvent.click(await screen.findByRole("button", { name: "Remove 4th Engineer mapping" }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith("DELETE", "/api/v2/admin/promotion-destinations/source-uuid"));
  });
  it("does not show save success when the server rejects configuration", async () => {
    mocks.api.mockImplementation(async (method: string, url: string) => {
      if (method === "PUT") throw new Error("Configuration rejected");
      return { ok: true, json: async () => url.endsWith("promotion-destination-ranks") ? catalog : [] };
    });
    mount();
    const selects = await screen.findAllByRole("combobox");
    fireEvent.change(selects[0], { target: { value: "source-uuid" } });
    fireEvent.change(selects[1], { target: { value: "primary-uuid" } });
    fireEvent.click(screen.getByRole("button", { name: "Save destinations" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not save destinations" })));
    expect(mocks.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Destinations saved" }));
  });
});
