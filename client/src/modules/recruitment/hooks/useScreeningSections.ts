import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { screeningHistoryKey, screeningRequest } from "../lib/screeningApi";
import { collectPersisted, emptyIds, remapScreeningIds, screeningFingerprint, screeningFormPatch,
  serializeScreeningSection, type ScreeningAggregate } from "../lib/screeningSections";

const sections = [1, 2, 3, 4, 5, 6, 7, 8];
const key = (candidate: string | null | undefined, section: number) => ["recruitment-section", candidate, section];
function isOlder(incoming: ScreeningAggregate, latest?: ScreeningAggregate) {
  if (!latest) return false;
  const incomingRevision = BigInt(incoming.history.state?.contentRevision ?? "0");
  const latestRevision = BigInt(latest.history.state?.contentRevision ?? "0");
  if (incomingRevision !== latestRevision) return incomingRevision < latestRevision;
  return (incoming.history.entries[0]?.sequence ?? 0) < (latest.history.entries[0]?.sequence ?? 0);
}
export function useScreeningSections<T extends Record<string, any>>(candidate: string | null | undefined,
  form: T, setForm: Dispatch<SetStateAction<T>>, visible?:boolean[]) {
  const queryClient = useQueryClient(), current = useRef(form);
  current.current = form;
  const owner = useRef(candidate);
  const baseline = useRef<Record<number, Record<string, any>>>({});
  const persisted = useRef(Object.fromEntries(sections.map(n => [n, emptyIds()])));
  const seen = useRef<Record<number, ScreeningAggregate>>({});
  if (owner.current !== candidate) {
    owner.current = candidate; baseline.current = {}; seen.current = {};
    persisted.current = Object.fromEntries(sections.map(n => [n, emptyIds()]));
  }
  for (const n of sections) if (!baseline.current[n]) baseline.current[n] = form;
  const queries = useQueries({ queries: sections.map(section => ({
    queryKey: key(candidate, section),
    queryFn: () => screeningRequest<ScreeningAggregate>(candidate!, section, "/aggregate"),
    enabled: !!candidate && (visible?.[section-1]??visible===undefined), staleTime: 20000,
  })) });
  useEffect(() => {
    for (const [index, query] of queries.entries()) {
      const section = index + 1, saved = query.data;
      if(visible&&!visible[index]){
        if(seen.current[section]){
          delete seen.current[section];persisted.current[section]=emptyIds();
          queryClient.removeQueries({queryKey:key(candidate,section)});
          queryClient.removeQueries({queryKey:screeningHistoryKey(candidate!,section)});
        }
        continue;
      }
      if (!saved || seen.current[section] === saved) continue;
      // A read started before a save must not restore an older row/ID set or
      // submission stamp after that save has completed.
      if (isOlder(saved, seen.current[section])) {
        queryClient.setQueryData(key(candidate, section), seen.current[section]);
        continue;
      }
      seen.current[section] = saved; collectPersisted(section, saved, persisted.current[section]);
      const old = baseline.current[section], patch = screeningFormPatch(section, saved, old);
      baseline.current[section] = { ...old, ...patch };
      queryClient.setQueryData(screeningHistoryKey(candidate!, section), saved.history);
      setForm(prev => (screeningFingerprint(prev, section) === screeningFingerprint(old, section)
        || screeningFingerprint(prev, section) === screeningFingerprint({ ...old, ...patch }, section))
        ? { ...prev, ...patch } : prev);
    }
  }, [queries, candidate, queryClient, setForm]);
  const dirty = (section: number) => screeningFingerprint(form, section) !== screeningFingerprint(baseline.current[section], section);
  async function save(section: number, submit = false) {
    if (!candidate) throw Error("Save the candidate before saving screening.");
    if (!queries[section - 1].isSuccess) throw Error(`B${section} has not finished loading. Reload the section and try again.`);
    const requestedOwner = candidate, sent = current.current;
    const body = { ...serializeScreeningSection(sent, section, persisted.current[section]), submitSection: submit };
    const result = await screeningRequest<ScreeningAggregate>(candidate, section, "/aggregate", { method: "PUT", body });
    if(!result.history){
      await queryClient.invalidateQueries({queryKey:["recruitment-section-access",candidate]});
      throw Error("This section was saved but your read access changed. Reload the candidate before continuing.");
    }
    if (owner.current !== requestedOwner) return result; // A completed save must never hydrate another candidate.
    collectPersisted(section, result, persisted.current[section]);
    const savedPatch = screeningFormPatch(section, result, sent);
    baseline.current[section] = { ...sent, ...savedPatch };
    seen.current[section] = result;
    setForm(prev => {
      if (screeningFingerprint(prev, section) === screeningFingerprint(sent, section)) return { ...prev, ...savedPatch };
      const remapped = remapScreeningIds(prev, section, result.clientMappings);
      // A save response must refresh verified stamps even when the user typed
      // more text while it was in flight. Keep that newer text and row order.
      const commentKey = `b${section}Comments`;
      if (section !== 7) {
        const savedComments = Object.values(savedPatch[commentKey] || {}).flat() as any[];
        remapped[commentKey] = Object.fromEntries(Object.entries(remapped[commentKey] || {}).map(([field, values]) =>
          [field, (values as any[]).map(row => {
            const saved = savedComments.find(item => item.id === row.id);
            return saved ? { ...saved, ...row, user: saved.user, authorshipRecorded: saved.authorshipRecorded,
              authorUuid: saved.authorUuid, authorName: saved.authorName, authorDesignation: saved.authorDesignation,
              authoredAt: saved.authoredAt, editorName: saved.editorName, editorDesignation: saved.editorDesignation,
              editedAt: saved.editedAt } : row;
          })]));
      }
      return { ...prev, ...remapped,
        [`b${section}SubmittedBy`]: savedPatch[`b${section}SubmittedBy`],
        [`b${section}SubmittedDate`]: savedPatch[`b${section}SubmittedDate`] };
    });
    queryClient.setQueryData(key(candidate, section), result);
    queryClient.setQueryData(["v2", `screening-b${section}`, candidate], result.parent);
    queryClient.setQueryData(screeningHistoryKey(candidate, section), result.history);
    return result;
  }
  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["recruitment-section", candidate] }),
      queryClient.invalidateQueries({ queryKey: ["recruitment-section-history", candidate] }),
    ]);
  }
  return { dirty, save, refresh, loaded: (section: number) => !!seen.current[section],
    ready: (section: number) => queries[section - 1].isSuccess,
    errors: queries.flatMap((q, i) => q.error ? [{ section: i + 1, message: q.error.message, retry: q.refetch }] : []) };
}
