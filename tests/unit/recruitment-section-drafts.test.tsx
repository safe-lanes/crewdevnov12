import React, { useState } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useScreeningSections } from "../../client/src/modules/recruitment/hooks/useScreeningSections";
import { collectPersisted, emptyIds, screeningFingerprint, screeningFormPatch, screeningValidation,
  serializeScreeningSection, type ScreeningAggregate } from "../../client/src/modules/recruitment/lib/screeningSections";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../../client/src/modules/recruitment/lib/screeningApi", async importOriginal => ({
  ...await importOriginal<object>(), screeningRequest: request,
}));
const history = { state: null, entries: [] };
const aggregate = (parent: Record<string, any> = {}, extra: Partial<ScreeningAggregate> = {}): ScreeningAggregate =>
  ({ parent, rows: [], comments: [], attachments: [], history, ...extra });
function form() {
  return {
    b1AgeMeetsCriteria: "", b1RankMeetsCriteria: "", b1CertificatesValid: "", b1Shortlisted: "",
    b2ReferencesCompleted: "", b2EmployerFeedback: "", b2References: [{ id: "local", date: "", nameDesignation: "", contactInfo: "" }],
    b3ChecksCompleted: "", b3Results: "", b3Authorities: [],
    b4CertificatesAuthenticated: "", b4Results: "", b4Certs: [],
    b5TestsCompleted: "", b5Tests: [], b6InterviewCompleted: "", b6Interviews: [],
    b7TrainingNeeds: [], b8Shortlisted: "", selectedApproversForSubmission: [],
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].flatMap(n => [[`b${n}Comments`, {}], [`b${n}Attachments`, []]])),
  } as Record<string, any>;
}
let client: QueryClient;
afterEach(() => { cleanup(); client?.clear(); vi.clearAllMocks(); });
function mount(saved = new Map<number, ScreeningAggregate>()) {
  request.mockImplementation(async (_candidate, n, _suffix, options) => {
    if (options) return aggregate(options.body.answers);
    return saved.get(n) || aggregate();
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => {
    const [values, setValues] = useState(form);
    return { values, setValues, sections: useScreeningSections("candidate", values, setValues) };
  }, { wrapper });
}
async function loaded(h: ReturnType<typeof mount>) {
  await waitFor(() => expect([1, 2, 3, 4, 5, 6, 7, 8].every(h.result.current.sections.loaded)).toBe(true));
}
describe("independent screening section drafts", () => {
  it("serializes only the requested section and does not validate another section", () => {
    const values = { ...form(), b1AgeMeetsCriteria: "yes", b3Results: "unsaved",
      b6InterviewCompleted: "yes", b6Interviews: [{ id: "invalid", interviewer: "" }],
      b7TrainingNeeds: [{ id: "invalid", category: "pending" }] };
    expect(serializeScreeningSection(values, 1, emptyIds())).toEqual({
      answers: { ageMeetsCriteria: "yes", rankMeetsCriteria: null, certificatesValid: null, shortlisted: null },
      rows: [], comments: [], attachments: [],
    });
    expect(screeningValidation(values, 1)).toEqual({});
    expect(Object.keys(screeningValidation(values, 6))).toEqual(["invalid"]);
    expect(Object.keys(screeningValidation(values, 7))).toEqual(["invalid"]);
  });
  it("omits untouched blank placeholders and stages attachment removal without losing new bytes", () => {
    const values = form(), ids = emptyIds();
    values.b1Attachments = [{ id: "removed", attUuid: "removed", isDeleted: true },
      { id: "new", name: "proof.pdf", type: "application/pdf", size: 3, data: "data:application/pdf;base64,YWJj", isNew: true }];
    expect(serializeScreeningSection(values, 2, ids).rows).toEqual([]);
    const files = serializeScreeningSection(values, 1, ids).attachments;
    expect(files).toHaveLength(1);
    expect(files[0].values.fileData).toBe("data:application/pdf;base64,YWJj");
    expect(files[0].id).toBeUndefined();
  });
  it("hydrates recorded identifiers, displayable file links, and independent dirty baselines", async () => {
    const saved = new Map([[2, aggregate({}, { rows: [{ refUuid: "saved", refDate: "2026-01-01", nameDesignation: "Reference" }] })]]);
    const h = mount(saved); await loaded(h);
    expect(h.result.current.values.b2References[0].id).toBe("saved");
    expect(h.result.current.sections.dirty(2)).toBe(false);
    act(() => h.result.current.setValues(prev => ({ ...prev, b3Results: "Keep this edit" })));
    await act(() => h.result.current.sections.save(1, true));
    expect(h.result.current.values.b3Results).toBe("Keep this edit");
    expect(h.result.current.sections.dirty(3)).toBe(true);
    expect(request.mock.calls.filter(c => c[3]).map(c => c[1])).toEqual([1]);
    const patch = screeningFormPatch(1, aggregate({}, { attachments: [{ id: 12, attUuid: "file", fileName: "proof.pdf" }] }));
    expect(patch.b1Attachments[0]).toMatchObject({ numericId: 12, name: "proof.pdf", viewUrl: "/api/v2/recruitment/screening/b1/attachments/file/raw" });
  });
  it("preserves unsaved edits across refetches of that and other sections", async () => {
    const h = mount(); await loaded(h);
    act(() => h.result.current.setValues(prev => ({ ...prev, b3Results: "Do not overwrite" })));
    await act(() => h.result.current.sections.refresh());
    expect(h.result.current.values.b3Results).toBe("Do not overwrite");
    expect(h.result.current.sections.dirty(3)).toBe(true);
  });
  it("does not let one failed draft discard an independently successful draft", async () => {
    const h = mount(); await loaded(h);
    act(() => h.result.current.setValues(prev => ({ ...prev, b1AgeMeetsCriteria: "yes", b3Results: "Keep after failure" })));
    request.mockImplementation(async (_candidate, n, _suffix, options) => {
      if (options && n === 3) throw Error("B3 could not save.");
      return aggregate(options?.body.answers);
    });
    let outcomes: PromiseSettledResult<unknown>[] = [];
    await act(async () => { outcomes = await Promise.allSettled([h.result.current.sections.save(1), h.result.current.sections.save(3)]); });
    expect(outcomes.map(o => o.status)).toEqual(["fulfilled", "rejected"]);
    expect(h.result.current.sections.dirty(1)).toBe(false);
    expect(h.result.current.sections.dirty(3)).toBe(true);
    expect(h.result.current.values.b3Results).toBe("Keep after failure");
  });
  it("keeps newer in-flight edits and reconciles generated row IDs before the next save", async () => {
    const h = mount(); await loaded(h);
    act(() => h.result.current.setValues(prev => ({ ...prev, b2References: [{ id: "new", date: "", nameDesignation: "First", contactInfo: "" }] })));
    let resolve!: (value: ScreeningAggregate) => void;
    request.mockImplementationOnce(() => new Promise<ScreeningAggregate>(r => { resolve = r; }));
    let pending!: Promise<ScreeningAggregate>;
    act(() => { pending = h.result.current.sections.save(2); });
    act(() => h.result.current.setValues(prev => ({ ...prev, b2References: [{ ...prev.b2References[0], nameDesignation: "Newer" }] })));
    await act(async () => {
      resolve(aggregate({}, { rows: [{ refUuid: "stored-id", nameDesignation: "First" }],
        clientMappings: { rows: { new: "stored-id" }, comments: {}, attachments: {} } }));
      await pending;
    });
    expect(h.result.current.values.b2References[0]).toMatchObject({ id: "stored-id", nameDesignation: "Newer" });
    expect(h.result.current.sections.dirty(2)).toBe(true);
    const ids = emptyIds(); collectPersisted(2, aggregate({}, { rows: [{ refUuid: "stored-id" }] }), ids);
    expect(serializeScreeningSection(h.result.current.values, 2, ids).rows[0].id).toBe("stored-id");
  });
  it("distinguishes semantic changes from regenerated local IDs", () => {
    const a = { ...form(), b2References: [{ id: "new", nameDesignation: "Same" }] };
    const b = { ...a, b2References: [{ id: "server", nameDesignation: "Same" }] };
    expect(screeningFingerprint(a, 2)).toBe(screeningFingerprint(b, 2));
    expect(screeningFingerprint(a, 2)).not.toBe(screeningFingerprint({ ...b, b2References: [] }, 2));
  });
  it("serializes only comment text and question, never echoed legacy or verified identity or dates", () => {
    const saved = aggregate({}, { comments: [{ commentUuid: "saved", fieldKey: "general", commentText: "Existing",
      userUuid: "SAIL, other", authorUuid: "server-author", authorName: "Frozen name", authorDesignation: "Crew Executive",
      authoredAt: "2026-10-01T01:02:00Z", editorName: "Editor", editedAt: "2026-10-02T01:02:00Z" }] });
    const ids = emptyIds(); collectPersisted(1, saved, ids);
    const values = { ...form(), ...screeningFormPatch(1, saved) };
    const comments = serializeScreeningSection(values, 1, ids).comments;
    expect(comments[0].values).toEqual({ fieldKey: "general", commentText: "Existing" });
    expect(values.b1Comments.general[0]).toMatchObject({ authorName: "Frozen name", editorName: "Editor" });
  });
  it("hydrates verified comment stamps after saving without losing text entered during the request", async () => {
    const h = mount(); await loaded(h);
    act(() => h.result.current.setValues(v => ({ ...v, b1Comments: { general: [{ id: "new", user: "Browser name", text: "Sent" }] } })));
    let complete!: (value: ScreeningAggregate) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    let pending!: Promise<any>;
    act(() => { pending = h.result.current.sections.save(1); });
    act(() => h.result.current.setValues(v => ({ ...v, b1Comments: { general: [{ ...v.b1Comments.general[0], text: "Typed while saving" }] } })));
    await act(async () => {
      complete(aggregate({}, { comments: [{ commentUuid: "persisted", fieldKey: "general", commentText: "Sent",
        authorUuid: "verified", authorName: "Frozen server name", authorDesignation: "Crew Executive", authoredAt: "2026-10-01T00:00:00Z" }],
        clientMappings: { comments: { new: "persisted" }, rows: {}, attachments: {} } }));
      await pending;
    });
    expect(h.result.current.values.b1Comments.general[0]).toMatchObject({
      id: "persisted", text: "Typed while saving", authorName: "Frozen server name", authorshipRecorded: true,
    });
    expect(h.result.current.sections.dirty(1)).toBe(true);
  });
  it.each(["content revision", "submission sequence"])("rejects a stale %s response after a completed save", async kind => {
    const h = mount(); await loaded(h);
    await act(async () => h.result.current.setValues(v => ({ ...v,
      b2References: [{ id: "new-row", nameDesignation: "Saved reference" }] })));
    const latest = aggregate({ b2Uuid: "parent" }, {
      rows: [{ refUuid: "saved-id", nameDesignation: "Saved reference" }],
      clientMappings: { rows: { "new-row": "saved-id" }, comments: {}, attachments: {} },
      history: { state: { contentRevision: "3", submittedRevision: "3", changedSinceSubmitted: false, latestSubmissionUuid: "latest" },
        entries: [{ submissionUuid: "latest", sequence: 2 } as any] },
    });
    request.mockResolvedValueOnce(latest);
    await act(async () => { await h.result.current.sections.save(2); });
    const stale = aggregate({ b2Uuid: "parent" }, {
      rows: kind === "content revision" ? [] : latest.rows,
      history: { state: { contentRevision: kind === "content revision" ? "2" : "3",
        submittedRevision: "2", changedSinceSubmitted: false, latestSubmissionUuid: "earlier" },
        entries: [{ submissionUuid: "earlier", sequence: 1 } as any] },
    });
    act(() => client.setQueryData(["recruitment-section", "candidate", 2], stale));
    await waitFor(() => expect(client.getQueryData(["recruitment-section", "candidate", 2])).toEqual(latest));
    expect(h.result.current.values.b2References).toEqual(expect.arrayContaining([expect.objectContaining({ id: "saved-id", nameDesignation: "Saved reference" })]));
    expect(h.result.current.sections.dirty(2)).toBe(false);
  });
});
