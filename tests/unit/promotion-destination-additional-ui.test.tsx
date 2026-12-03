import React from "react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const fake = vi.hoisted(() => ({
  api: vi.fn(), toast: vi.fn(), ask: vi.fn(), invalidate: vi.fn(), create: true, remove: true,
  moves: [] as any[], failLoad: false,
}));
vi.mock("@/lib/queryClient", () => ({ apiRequest: fake.api, queryClient: { invalidateQueries: fake.invalidate } }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: fake.toast }) }));
vi.mock("@/hooks/use-app-dialog", () => ({ useAppDialog: () => ({ ask: fake.ask, dialog: null }) }));
vi.mock("@/contexts/PermissionsContext", () => ({
  usePermissions: () => ({ canCreate: () => fake.create, canDelete: () => fake.remove }),
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children, disabled }: any) => {
    const trigger: any = React.Children.toArray(children).find((child: any) => child.props?.["aria-label"]);
    return <select aria-label={trigger?.props?.["aria-label"]} value={value} disabled={disabled}
      onChange={e => onValueChange(e.target.value)}><option value="">Choose</option>{children}</select>;
  },
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => <option value={value}>{children}</option>,
  SelectTrigger: () => null, SelectValue: () => null,
}));
import { AdditionalPromotionMoves } from "@/components/dialogs/AdditionalPromotionMoves";
const url = "/api/v2/admin/promotion-additional-moves";
const ranks = [{ crUuid: "pumpman", rank: "Pumpman" }, { crUuid: "bosun", rank: "Bosun" }, { crUuid: "os", rank: "OS" }];
function mount() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: {
    retry: false, queryFn: async ({ queryKey }) => (await fake.api("GET", queryKey[0])).json(),
  } } })}><AdditionalPromotionMoves open /></QueryClientProvider>);
}
async function selectMove() {
  await screen.findByText("No additional moves configured");
  fireEvent.change(screen.getByLabelText("Choose source rank"), { target: { value: "pumpman" } });
  fireEvent.change(screen.getByLabelText("Choose destination rank"), { target: { value: "bosun" } });
}
describe("Additional move configuration UI", () => {
  beforeEach(() => {
    vi.clearAllMocks(); fake.create = true; fake.remove = true; fake.moves = []; fake.failLoad = false;
    fake.ask.mockResolvedValue(true);
    fake.api.mockImplementation(async (method: string, path: string) => {
      if (fake.failLoad && method === "GET") throw new Error("load failed");
      return { ok: true, json: async () => path.endsWith("promotion-destination-ranks") ? ranks : fake.moves };
    });
  });
  afterEach(cleanup);
  it("creates only the confirmed direction and invalidates promotion choices", async () => {
    mount(); await selectMove();
    fireEvent.click(screen.getByRole("button", { name: /Add move/ }));
    await waitFor(() => expect(fake.api).toHaveBeenCalledWith("POST", url, { sourceRankUuid: "pumpman", targetRankUuid: "bosun" }));
    expect(fake.api.mock.calls.filter(([method]) => method === "POST")).toHaveLength(1);
    expect(fake.ask).toHaveBeenCalledOnce();
    await waitFor(() => expect(fake.invalidate).toHaveBeenCalledWith({ queryKey: [url] }));
  });
  it("does not save when confirmation is declined", async () => {
    fake.ask.mockResolvedValue(false); mount(); await selectMove();
    fireEvent.click(screen.getByRole("button", { name: /Add move/ }));
    await waitFor(() => expect(fake.ask).toHaveBeenCalledOnce());
    expect(fake.api.mock.calls.some(([method]) => method === "POST")).toBe(false);
  });
  it("retains choices and reports a rejected save", async () => {
    mount(); await selectMove();
    fake.api.mockRejectedValueOnce(new Error("Denied"));
    fireEvent.click(screen.getByRole("button", { name: /Add move/ }));
    await waitFor(() => expect(fake.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not add move", variant: "destructive" })));
    expect(screen.getByLabelText("Choose source rank")).toHaveValue("pumpman");
    expect(screen.getByLabelText("Choose destination rank")).toHaveValue("bosun");
  });
  it("does not expose mutation controls without explicit permissions", async () => {
    fake.create = false; fake.remove = false;
    fake.moves = [{ moveUuid: "move", sourceRankUuid: "pumpman", targetRankUuid: "bosun", sourceRank: "Pumpman", targetRank: "Bosun" }];
    mount(); await screen.findByText("Pumpman");
    expect(screen.queryByRole("button", { name: /Add move/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove Pumpman/ })).not.toBeInTheDocument();
  });
  it("soft removes only the selected direction after confirmation", async () => {
    fake.moves = [{ moveUuid: "move", sourceRankUuid: "pumpman", targetRankUuid: "bosun", sourceRank: "Pumpman", targetRank: "Bosun" }];
    mount(); fireEvent.click(await screen.findByRole("button", { name: "Remove Pumpman to Bosun" }));
    await waitFor(() => expect(fake.api).toHaveBeenCalledWith("DELETE", `${url}/move`));
  });
  it("displays load failure instead of claiming there are no configured moves", async () => {
    fake.failLoad = true; mount();
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be loaded/);
    expect(screen.queryByText("No additional moves configured")).not.toBeInTheDocument();
  });
  it("excludes self transitions and already configured targets", async () => {
    fake.moves = [{ moveUuid: "move", sourceRankUuid: "pumpman", targetRankUuid: "bosun", sourceRank: "Pumpman", targetRank: "Bosun" }];
    mount(); await screen.findByRole("button", { name: "Remove Pumpman to Bosun" });
    fireEvent.change(screen.getByLabelText("Choose source rank"), { target: { value: "pumpman" } });
    const target = screen.getByLabelText("Choose destination rank") as HTMLSelectElement;
    expect([...target.options].map(o => o.value)).toEqual(["", "os"]);
  });
});
