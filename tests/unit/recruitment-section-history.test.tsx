import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RecruitmentSectionHistory } from "../../client/src/modules/recruitment/components/RecruitmentSectionHistory";
import type { ScreeningSnapshot, ScreeningSubmissionEntry } from "../../client/src/modules/recruitment/lib/screeningApi";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../../client/src/modules/recruitment/lib/screeningApi", async original => ({
  ...await original<object>(), screeningRequest: request,
}));
const actor = "11111111-1111-4111-8111-111111111111";
const stamp = { submittedByUuid: actor, submittedByName: "Original Author",
  submittedByDesignation: "Crew Executive", submittedAt: "2026-10-13T04:03:00.000Z" };
const frozen: ScreeningSnapshot = { schemaVersion: 1, section: 1,
  answers: { b1Uuid: "hidden-parent", recCanUuid: "hidden-candidate", ageMeetsCriteria: "yes", shortlisted: null },
  rows: [{ intUuid: "hidden-row", b6Uuid: "hidden-parent", interviewerUuid: actor, interviewDate: "2026-10-12", comments: "Original interview" }],
  comments: [{ fieldKey: "general", commentText: "Original comment", userUuid: actor }],
  attachments: [{ attUuid: "file", fileName: "original.pdf", fileType: "application/pdf", fileSize: 123, sha256: "hash" }],
  legacyApprovers: [], labels: { [actor]: { name: "Original Interviewer", designation: "Master" } } };
const entry: ScreeningSubmissionEntry = { ...stamp, submissionUuid: "entry", sequence: 1,
  origin: "SUBMISSION", hasSnapshot: true, snapshot: frozen };
let client: QueryClient;
beforeEach(() => {
  request.mockImplementation(async (_candidate, _section, suffix) => suffix === "/history"
    ? { state: { changedSinceSubmitted: false }, entries: [entry] } : entry);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
});
afterEach(() => { cleanup(); client.clear(); vi.restoreAllMocks(); vi.clearAllMocks(); });
function show(localChanged = false, legacy = false) {
  return render(<QueryClientProvider client={client}>
    <RecruitmentSectionHistory candidateUuid="candidate" section={1} stamp={legacy
      ? { legacySubmittedBy: "Legacy Author, Legacy role", submittedDate: "2026-10-01" } : stamp} localChanged={localChanged} />
  </QueryClientProvider>);
}
async function open() {
  const button = screen.getByRole("button", { name: "History" });
  act(() => button.focus());
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  await screen.findByRole("dialog");
  await screen.findByRole("heading", { name: "Original Author" });
}
it("keeps the existing verified Submitted by wording and adds a keyboard-focusable history action", async () => {
  show(); await open();
  expect(screen.getByTestId("submission-line").textContent).toContain("Submitted by: Original Author, Crew Executive on 13-Oct-2026");
  expect(screen.queryByTestId("legacy-submission-info")).toBeNull();
  expect(screen.getByText("Submitted 13-Oct-2026 04:03 UTC")).toBeTruthy();
});
it("renders only frozen answers, labels, comments and retained-file controls, without internal record IDs", async () => {
  show(); await open();
  expect(screen.getAllByText("Original Interviewer, Master").length).toBeGreaterThan(0);
  expect(screen.getByText("Original interview")).toBeTruthy();
  expect(screen.getByText("Original comment")).toBeTruthy();
  expect(screen.getByText("original.pdf")).toBeTruthy();
  expect(screen.getByText("Shortlisted")).toBeTruthy();
  expect(screen.getByText("Not recorded")).toBeTruthy();
  for (const value of ["hidden-parent", "hidden-candidate", "hidden-row", actor]) expect(screen.queryByText(value)).toBeNull();
  expect(screen.getByRole("button", { name: "Open" })).toBeTruthy();
});
it("states that a migrated stamp has no recorded content instead of showing current answers", async () => {
  const metadata = { ...entry, origin: "VERIFIED_STAMP", hasSnapshot: false, snapshot: null };
  request.mockImplementation(async (_c, _n, suffix) => suffix === "/history"
    ? { state: { changedSinceSubmitted: false }, entries: [metadata] } : metadata);
  show(); await open();
  expect(screen.getAllByText("Content snapshot not recorded").length).toBeGreaterThan(0);
  expect(screen.queryByText("Original interview")).toBeNull();
});
it("shows the exact changed notice for a persisted revision difference", async () => {
  request.mockImplementation(async () => ({ state: { changedSinceSubmitted: true }, entries: [entry] }));
  show();
  await waitFor(() => expect(screen.getByTestId("b1-changed-since-submission").textContent)
    .toBe("Changed since submitted by Original Author on 13-Oct-2026"));
});
it("shows the same notice for unsaved local changes and removes it after a clean resubmission", async () => {
  const view = show(true);
  await screen.findByTestId("b1-changed-since-submission");
  view.rerender(<QueryClientProvider client={client}>
    <RecruitmentSectionHistory candidateUuid="candidate" section={1} stamp={stamp} localChanged={false} />
  </QueryClientProvider>);
  await waitFor(() => expect(screen.queryByTestId("b1-changed-since-submission")).toBeNull());
});
it("preserves the discreet legacy information icon and explanation", async () => {
  show(false, true);
  const info = screen.getByTestId("legacy-submission-info");
  fireEvent.focus(info);
  expect(screen.getByRole("tooltip").textContent).toBe("Recorded before submissions were verified by sign-in.");
  fireEvent.keyDown(info, { key: "Escape" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  expect(screen.getByTestId("submission-line").textContent).toContain("Legacy Author, Legacy role");
});
it("shows a plain retryable history error", async () => {
  request.mockRejectedValueOnce(Error("raw SQL error"));
  show(); fireEvent.click(screen.getByRole("button", { name: "History" }));
  await screen.findByText("History could not be loaded.");
  expect(screen.queryByText("raw SQL error")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await screen.findByText("Submission 1");
});
it("does not expose raw transport errors while opening a retained attachment", async () => {
  const close = vi.fn();
  vi.spyOn(window, "open").mockReturnValue({ opener: null, document: { title: "", body: { textContent: "" } }, close } as any);
  vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(Error("raw transport detail"));
  show(); await open(); fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await screen.findByText("Attachment could not be opened. Try again, or ask your administrator to check your access.");
  expect(screen.queryByText("raw transport detail")).toBeNull();
  expect(close).toHaveBeenCalledOnce();
});
