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
it("uses the explicit v1 legacy fallback when no questionnaire was recorded and preserves captured content", async () => {
  show(); await open();
  expect(screen.getAllByText("Original Interviewer, Master").length).toBeGreaterThan(0);
  expect(screen.getByText("Original interview")).toBeTruthy();
  expect(screen.getByText("Original comment")).toBeTruthy();
  expect(screen.getByText("original.pdf")).toBeTruthy();
  expect(screen.getByText("Shortlisted (Initial Screening)?")).toBeTruthy();
  expect(screen.getAllByText("Not answered")).toHaveLength(3);
  expect(screen.queryByText("Not recorded")).toBeNull();
  expect(screen.getByText("Original question wording was not recorded. Current question labels are shown; recorded answers are unchanged.")).toBeTruthy();
  for (const value of ["hidden-parent", "hidden-candidate", "hidden-row", actor]) expect(screen.queryByText(value)).toBeNull();
  expect(screen.getByRole("button", { name: "Open" })).toBeTruthy();
});
it("preserves recorded browser-supplied comment authors and literal free text rather than translating them as answer codes", async () => {
  const snapshot = { ...frozen, rows: [{ interviewerUuid: actor, comments: "na", trainItemUuid: "hidden-training-row", refUuid: "hidden-reference-row" }],
    comments: [{ fieldKey: "general", commentText: "yes", userUuid: "SAIL, other" }] };
  const saved = { ...entry, snapshot };
  request.mockImplementation(async (_candidate, _section, suffix) => suffix === "/history"
    ? { state: { changedSinceSubmitted: false }, entries: [saved] } : saved);
  show(); await open();
  expect(screen.getByText("SAIL, other")).toBeTruthy();
  const info = screen.getByRole("button", { name: "About this legacy comment" });
  act(() => info.focus());
  expect(document.activeElement).toBe(info);
  expect(screen.getByRole("tooltip").textContent).toBe("Recorded before authorship was verified by sign-in.");
  fireEvent.blur(info);
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.click(info);
  expect(screen.getByRole("tooltip")).toBeTruthy();
  expect(screen.getByText("yes", { exact: true })).toBeTruthy();
  expect(screen.getByText("na", { exact: true })).toBeTruthy();
  expect(screen.getByText("Yes", { exact: true })).toBeTruthy();
  for (const text of ["hidden-training-row", "hidden-reference-row", "Train Item", "Ref"])
    expect(screen.queryByText(text, { exact: true })).toBeNull();
});
it("shows frozen verified comment author and editor without a legacy marker or any live-name lookup", async () => {
  const snapshot = { ...frozen, comments: [{ commentUuid: "comment", commentText: "Verified text", userUuid: null,
    authorUuid: actor, authorName: "Author at writing", authorDesignation: "Original designation", authoredAt: "2026-10-13T04:03:00Z",
    editorUuid: "other", editorName: "Editor at editing", editorDesignation: "designation not recorded", editedAt: "2026-10-14T05:04:00Z" }],
    labels: { [actor]: { name: "Different name at submission", designation: "Changed designation" } } };
  const saved = { ...entry, snapshot };
  request.mockImplementation(async (_candidate, _section, suffix) => suffix === "/history"
    ? { state: null, entries: [saved] } : saved);
  show(); await open();
  expect(screen.getByText("Author at writing, Original designation")).toBeTruthy();
  expect(screen.getByText(/Edited by Editor at editing, designation not recorded on 14-Oct-2026 05:04 UTC/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "About this legacy comment" })).toBeNull();
});
it("calls null, empty, absent and empty-selection answers Not answered, reserving Not recorded for uncaptured system facts", async () => {
  const snapshot: ScreeningSnapshot = { ...frozen, answers: { nullAnswer: null, emptyAnswer: "", emptySelection: [] },
    rows: [{ interviewerUuid: actor }], comments: [], labels: {},
    questionnaire: { title: "Blank answers", questions: [
      { number: "1", label: "Null answer", key: "nullAnswer" },
      { number: "2", label: "Empty answer", key: "emptyAnswer" },
      { number: "3", label: "Empty selection", key: "emptySelection" },
      { number: "4", label: "Absent answer", key: "absentAnswer" },
    ] } };
  const saved = { ...entry, snapshot };
  request.mockImplementation(async (_candidate, _section, suffix) => suffix === "/history"
    ? { state: null, entries: [saved] } : saved);
  show(); await open();
  expect(screen.getAllByText("Not answered")).toHaveLength(4);
  expect(screen.getByText("Not recorded")).toBeTruthy();
});
it("uses v1 frozen questionnaire order and wording, value labels, table headings, comment labels and captured actors", async () => {
  const snapshot: ScreeningSnapshot = {
    schemaVersion: 1,
    section: 2,
    answers: { secondAnswer: "no", firstAnswer: "yes", thirdAnswer: "na" },
    rows: [
      { refDate: "2026-10-12", interviewerUuid: actor, contactInfo: "Vessel office", status: "scheduled" },
      { refDate: "2026-10-14", interviewerUuid: actor, contactInfo: "Port captain", status: "scheduled" },
    ],
    comments: [{ fieldKey: "first-comment", commentText: "Captured wording comment", userUuid: actor }],
    legacyApprovers: [],
    attachments: [],
    labels: { [actor]: { name: "Original Interviewer", designation: "Master" } },
    questionnaire: {
      title: "Frozen B2 wording",
      questions: [
        { number: "Q.2", label: "Frozen second question", key: "secondAnswer" },
        { number: "Q.1", label: "Frozen first question", key: "firstAnswer", commentKeys: ["first-comment"] },
        { number: "Q.3", label: "Frozen third question", key: "thirdAnswer" },
        { number: "Q.4", label: "Frozen reference table", columns: [
          { key: "contactInfo", label: "Frozen contact" },
          { key: "refDate", label: "Frozen date" },
          { key: "interviewerUuid", label: "Recorded interviewer" },
          { key: "status", label: "Frozen status" },
        ] },
      ],
      valueLabels: { yes: "Yes (captured)", no: "No (captured)", na: "NA (captured)", scheduled: "Scheduled (captured)" },
    },
  };
  const saved = { ...entry, submissionUuid: "entry-v2", snapshot };
  request.mockImplementation(async (_candidate, _section, suffix) => suffix === "/history"
    ? { state: { changedSinceSubmitted: false }, entries: [saved] } : saved);
  render(<QueryClientProvider client={client}>
    <RecruitmentSectionHistory candidateUuid="candidate-v2" section={2} stamp={stamp} localChanged={false} />
  </QueryClientProvider>);
  await open();
  const second = screen.getByText("Frozen second question").closest("div")!;
  const firstLabel = screen.getAllByText("Frozen first question")[0];
  const first = firstLabel.closest("div")!;
  const third = screen.getByText("Frozen third question").closest("div")!;
  expect(second.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(first.compareDocumentPosition(third) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText("No (captured)")).toBeTruthy();
  expect(screen.getByText("Yes (captured)")).toBeTruthy();
  expect(screen.getByText("NA (captured)")).toBeTruthy();
  expect(screen.getByText("Captured wording comment")).toBeTruthy();
  expect(firstLabel.closest("h4")?.textContent).toContain("Q.1");
  const headings = Array.from(screen.getByRole("table").querySelectorAll("th")).map(item => item.textContent);
  expect(headings).toEqual(["Frozen contact", "Frozen date", "Recorded interviewer", "Frozen status"]);
  const tableRows = Array.from(screen.getByRole("table").querySelectorAll("tbody tr"));
  expect(tableRows).toHaveLength(2);
  expect(tableRows.map(row => row.querySelector("td")?.textContent)).toEqual(["Vessel office", "Port captain"]);
  expect(screen.getAllByText("Scheduled (captured)")).toHaveLength(2);
  expect(screen.getByText("Vessel office")).toBeTruthy();
  expect(screen.getAllByText("Original Interviewer, Master")).toHaveLength(3);
  expect(screen.queryByText(actor)).toBeNull();
  expect(screen.queryByText("Original question wording was not recorded. Current question labels are shown; recorded answers are unchanged.")).toBeNull();
});
it("shows v1 frozen B8 selected approver names beneath the unnumbered approval prompt", async () => {
  const snapshot: ScreeningSnapshot = {
    schemaVersion: 1,
    section: 8,
    answers: { shortlisted: "yes", selectedApproverUuids: [actor] },
    rows: [],
    comments: [],
    legacyApprovers: [],
    attachments: [],
    labels: { [actor]: { name: "Original Approver", designation: "Crewing Manager" } },
    questionnaire: {
      title: "Frozen B8",
      questions: [
        { number: "B8.1", label: "Frozen shortlisted wording", key: "shortlisted" },
        { number: "", label: "Submit for Approval to:", key: "selectedApproverUuids" },
      ],
      valueLabels: { yes: "Yes", no: "No", na: "NA" },
    },
  };
  const saved = { ...entry, submissionUuid: "entry-b8", snapshot };
  request.mockImplementation(async (_candidate, _section, suffix) => suffix === "/history"
    ? { state: { changedSinceSubmitted: false }, entries: [saved] } : saved);
  render(<QueryClientProvider client={client}>
    <RecruitmentSectionHistory candidateUuid="candidate-b8" section={8} stamp={stamp} localChanged={false} />
  </QueryClientProvider>);
  await open();
  expect(screen.getByText("Submit for Approval to:")).toBeTruthy();
  expect(screen.getByText("Original Approver, Crewing Manager")).toBeTruthy();
  expect(screen.queryByText(actor)).toBeNull();
});
it("retains the unsupported-version error presentation for version 2", async () => {
  const snapshot = { ...frozen, schemaVersion: 2 } as ScreeningSnapshot;
  const unsupported = { ...entry, snapshot };
  request.mockImplementation(async (_candidate, _section, suffix) => suffix === "/history"
    ? { state: { changedSinceSubmitted: false }, entries: [unsupported] } : unsupported);
  show(); await open();
  expect(screen.getByText("This content snapshot version cannot be displayed.")).toBeTruthy();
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
