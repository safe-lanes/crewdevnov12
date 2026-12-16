import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { apiRequest, toast, syncSailProfile, canEdit } = vi.hoisted(() => ({
  apiRequest: vi.fn(), toast: vi.fn(), syncSailProfile: vi.fn(), canEdit: vi.fn(),
}));
vi.mock("@/lib/queryClient", () => ({ apiRequest }));
vi.mock("@/lib/sailApi", () => ({ syncSailProfile }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/contexts/PermissionsContext", () => ({ usePermissions: () => ({ permissions: [{}], canEdit }) }));

import CrewPortalSubmissionsPage from "../../client/src/modules/crew-pool/CrewPortalSubmissionsPage";

const submission = (extra: object = {}) => ({
  pendingUuid: "p1", crewUuid: "c1", crewName: "Lenin Kadali", empNo: "A000028", section: "particulars",
  sectionTitle: "Particulars", action: "update", targetUuid: null, recordLabel: null, status: "pending",
  changes: [{ label: "Middle Name", from: null, to: "Test" }], files: [], submittedAt: "2026-10-05T16:49:00.000Z",
  reviewedAt: null, reviewedByName: null, rejectionReason: null, ...extra,
});
const requests = (method: string) => apiRequest.mock.calls.filter((call) => call[0] === method);

function open(rows: object[], onPost?: () => never) {
  apiRequest.mockImplementation(async (method: string) => {
    if (method === "GET") return { json: async () => ({ data: rows, total: rows.length, page: 1, pageSize: 50 }) };
    onPost?.();
    return { json: async () => ({ data: { crewUuid: "c1", profile: { firstName: "Lenin" } } }) };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CrewPortalSubmissionsPage showFilters highlightPendingUuid={null} />
    </QueryClientProvider>,
  );
}

beforeEach(() => canEdit.mockReturnValue(true));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Crew Portal Submissions page", () => {
  it("shows who changed what, and approves", async () => {
    open([submission()]);
    const card = await screen.findByTestId("card-submission-p1");
    expect(card.textContent).toContain("Lenin Kadali(A000028)");
    expect(card.textContent).toContain("Middle Name: (empty) → Test");
    fireEvent.click(screen.getByTestId("button-approve-p1"));
    await waitFor(() => expect(requests("POST")).toEqual([
      ["POST", "/api/v2/crew-app-review/submissions/p1/approve", { overwriteOfficeChanges: false }],
    ]));
    await waitFor(() => expect(syncSailProfile).toHaveBeenCalledWith("c1", { firstName: "Lenin" }));
  });

  it("asks before replacing a newer office value", async () => {
    open([submission({ changes: [{ label: "Middle Name", from: null, to: "Test", officeValue: { value: "Raj" } }] })]);
    fireEvent.click(await screen.findByTestId("button-approve-p1"));
    expect(requests("POST")).toEqual([]);
    expect(screen.getByTestId("card-submission-p1").textContent).toContain("now Raj in Crew Database");
    fireEvent.click(await screen.findByTestId("button-confirm-overwrite"));
    await waitFor(() => expect(requests("POST")[0][2]).toEqual({ overwriteOfficeChanges: true }));
  });

  it("rejects only with a reason", async () => {
    open([submission()]);
    fireEvent.click(await screen.findByTestId("button-reject-p1"));
    const confirm = await screen.findByTestId("button-confirm-reject");
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("input-rejection-reason"), { target: { value: "Scan is not readable" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(requests("POST")).toEqual([
      ["POST", "/api/v2/crew-app-review/submissions/p1/reject", { reason: "Scan is not readable" }],
    ]));
  });

  it("shows the server's message when an approval is refused", async () => {
    open([submission()], () => { throw new Error('409: {"error":"already_decided","message":"Already reviewed."}'); });
    fireEvent.click(await screen.findByTestId("button-approve-p1"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Already reviewed.", variant: "destructive" })));
    expect(syncSailProfile).not.toHaveBeenCalled();
  });

  it("has no buttons for a view-only role", async () => {
    canEdit.mockReturnValue(false);
    open([submission()]);
    await screen.findByTestId("card-submission-p1");
    expect(screen.queryByTestId("button-approve-p1")).toBeNull();
  });
});
