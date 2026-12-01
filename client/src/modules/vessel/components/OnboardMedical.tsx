import React, { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { getAuthToken } from "@/lib/authToken";
import { getTenantId } from "@/lib/tenantStorage";
import { usePermissions } from "@/contexts/PermissionsContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormattedDateInput } from "@/components/ui/formatted-date-input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { AlertTriangle, Paperclip, Plus, RefreshCw, Stethoscope, Trash2 } from "lucide-react";

type OnboardCrew = {
  crewUuid: string; assignUuid: string; firstName: string; familyName: string; signOnDate: string;
};
type VisitAttachment = { attUuid: string; fileName: string; fileType: string; fileSize: string | number };
type OnboardVisit = {
  visitUuid: string; crewUuid: string; vessel: string; port: string; visitDate: string;
  doctorName: string; clinicHospital: string; reason: string; doctorComments: string;
  diagnosis: string; treatment: string; followUpDate: string; recordingOrigin: string | null;
  recordedByName: string | null; recordedByDesignation: string | null; recordedAt: string | null;
  recordedAssignmentUuid: string | null; recordedVesselUuid: string | null; editableOrigin: boolean;
  attachments: VisitAttachment[];
};
type Payload = { crew: OnboardCrew[]; visits: OnboardVisit[] };
type VisitDraft = Pick<OnboardVisit, "port" | "visitDate" | "doctorName" | "clinicHospital" | "reason" | "doctorComments" | "diagnosis" | "treatment" | "followUpDate">;

const blankDraft = (): VisitDraft => ({
  port: "", visitDate: "", doctorName: "", clinicHospital: "", reason: "",
  doctorComments: "", diagnosis: "", treatment: "", followUpDate: "",
});
const permissionName = "Onboard Medical";

export function OnboardMedical({ vesselUuid }: { vesselUuid: string | null | undefined }) {
  const queryClient = useQueryClient();
  const { canView, canCreate, canEdit, canDelete, permissions, userType } = usePermissions();
  const { toast } = useToast();
  const [selectedCrew, setSelectedCrew] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<OnboardVisit | null>(null);
  const [draft, setDraft] = useState<VisitDraft>(blankDraft);
  const [pendingDelete, setPendingDelete] = useState<{ crewUuid: string; visit: OnboardVisit } | null>(null);
  const [pendingAttachmentDelete, setPendingAttachmentDelete] = useState<{ visit: OnboardVisit; attachment: VisitAttachment } | null>(null);
  const [uploadTarget, setUploadTarget] = useState<OnboardVisit | null>(null);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const normalizedType = userType?.trim().toLowerCase();
  const trustedVesselUser = normalizedType === "ship" || normalizedType === "vessel";
  const resourcePermission = permissions.find(p => p.menuName.trim().toLowerCase() === permissionName.toLowerCase());
  const mayView = !!resourcePermission?.canview && canView(permissionName);
  const mayCreate = trustedVesselUser && !!resourcePermission?.cancreate && canCreate(permissionName);
  const mayEdit = trustedVesselUser && !!resourcePermission?.canedit && canEdit(permissionName);
  const mayDelete = trustedVesselUser && !!resourcePermission?.candelete && canDelete(permissionName);
  const base = `/api/v2/vessel/${encodeURIComponent(vesselUuid || "")}/onboard-medical`;
  const queryKey = useMemo(() => [base], [base]);
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<Payload>({
    queryKey,
    enabled: !!vesselUuid && mayView,
    queryFn: async () => {
      const response = await apiRequest("GET", base);
      return response.json();
    },
  });
  const crew = data?.crew || [];
  const visits = data?.visits || [];
  const selectedCrewRecord = crew.find(c => c.crewUuid === selectedCrew);
  const visibleVisits = visits.filter(v => !selectedCrew || v.crewUuid === selectedCrew);
  const refreshRelated = async (crewUuid?: string) => {
    await queryClient.invalidateQueries({ queryKey });
    await queryClient.invalidateQueries({ queryKey: ["/api/v2/crew-pool"] });
    if (crewUuid) {
      await queryClient.invalidateQueries({ queryKey: ["/api/v2/crew-pool/crew", crewUuid, "dashboard"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/v2/crew-pool", "crew", crewUuid, "full-profile"] });
    }
  };
  const saveVisit = useMutation({
    mutationFn: async () => {
      if (!selectedCrew) throw new Error("Choose a crew member first.");
      const payload = { ...draft, visitDate: draft.visitDate };
      const url = editing
        ? `${base}/crew/${encodeURIComponent(editing.crewUuid)}/visits/${encodeURIComponent(editing.visitUuid)}`
        : `${base}/crew/${encodeURIComponent(selectedCrew)}/visits`;
      const response = await apiRequest(editing ? "PATCH" : "POST", url, payload);
      return response.json().catch(() => null);
    },
    onSuccess: async () => {
      await refreshRelated(selectedCrew);
      setDialogOpen(false);
      toast({ title: editing ? "Visit updated" : "Visit recorded", description: "The shared crew medical record has been refreshed." });
    },
    onError: (e) => toast({ title: "Visit could not be saved", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" }),
  });
  const removeVisit = useMutation({
    mutationFn: async () => {
      if (!pendingDelete) return;
      await apiRequest("DELETE", `${base}/crew/${encodeURIComponent(pendingDelete.crewUuid)}/visits/${encodeURIComponent(pendingDelete.visit.visitUuid)}`);
    },
    onSuccess: async () => {
      const crewUuid = pendingDelete?.crewUuid;
      setPendingDelete(null);
      await refreshRelated(crewUuid);
      toast({ title: "Visit removed" });
    },
    onError: (e) => toast({ title: "Visit could not be removed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" }),
  });
  const openNew = () => { setEditing(null); setDraft(blankDraft()); setDialogOpen(true); };
  const openEdit = (visit: OnboardVisit) => {
    setSelectedCrew(visit.crewUuid);
    setEditing(visit);
    setDraft({
      port: visit.port || "", visitDate: visit.visitDate?.slice(0, 10) || "",
      doctorName: visit.doctorName || "", clinicHospital: visit.clinicHospital || "",
      reason: visit.reason || "", doctorComments: visit.doctorComments || "",
      diagnosis: visit.diagnosis || "", treatment: visit.treatment || "", followUpDate: visit.followUpDate?.slice(0, 10) || "",
    });
    setDialogOpen(true);
  };
  const fileToDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The selected file could not be read."));
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Invalid file data."));
    reader.readAsDataURL(file);
  });
  const uploadAttachment = async (visit: OnboardVisit, file: File) => {
    if (attachmentBusy) return;
    setAttachmentBusy(true);
    try {
      await apiRequest("POST", `${base}/crew/${encodeURIComponent(visit.crewUuid)}/visits/${encodeURIComponent(visit.visitUuid)}/attachments`, {
        fileName: file.name, fileData: await fileToDataUrl(file),
      });
      await refreshRelated(visit.crewUuid);
      toast({ title: "Attachment added", description: file.name });
    } catch (e) {
      toast({ title: "Attachment could not be added", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setAttachmentBusy(false);
    }
  };
  const removeAttachment = async () => {
    if (!pendingAttachmentDelete || attachmentBusy) return;
    setAttachmentBusy(true);
    const { visit, attachment } = pendingAttachmentDelete;
    try {
      await apiRequest("DELETE", `${base}/crew/${encodeURIComponent(visit.crewUuid)}/visits/${encodeURIComponent(visit.visitUuid)}/attachments/${encodeURIComponent(attachment.attUuid)}`);
      await refreshRelated(visit.crewUuid);
      setPendingAttachmentDelete(null);
      toast({ title: "Attachment removed", description: attachment.fileName });
    } catch (e) {
      toast({ title: "Attachment could not be removed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setAttachmentBusy(false);
    }
  };
  const downloadAttachment = async (visit: OnboardVisit, attachment: VisitAttachment) => {
    try {
      const headers: Record<string, string> = {};
      const token = getAuthToken();
      const tenantId = getTenantId();
      if (token) headers.Authorization = `Bearer ${token}`;
      if (tenantId) headers["x-tenant-id"] = tenantId;
      const response = await fetch(`${base}/crew/${encodeURIComponent(visit.crewUuid)}/visits/${encodeURIComponent(visit.visitUuid)}/attachments/${encodeURIComponent(attachment.attUuid)}/raw`, { credentials: "include", headers });
      if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = attachment.fileName;
      link.click();
      URL.revokeObjectURL(objectUrl);
    } catch (e) {
      toast({ title: "Attachment could not be opened", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    }
  };
  const displayDate = (value?: string | null) => {
    if (!value) return "—";
    const datePart = value.slice(0, 10);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
    if (match) {
      const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
      return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date).replaceAll(" ", "-");
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(date).replaceAll(" ", "-");
  };
  const displayRecordedAt = (value?: string | null) => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    const parts = new Intl.DateTimeFormat("en-GB", {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
      hourCycle: "h23", timeZoneName: "short",
    }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value || "";
    return `${get("day")}-${get("month")}-${get("year")} ${get("hour")}:${get("minute")} ${get("timeZoneName")}`;
  };
  if (!mayView) return <div className="rounded-xl border border-[#d7e1e3] bg-[#f7faf9] p-8 text-center text-sm text-[#53666b]">Onboard Medical is not available for this account.</div>;

  return (
    <section className="min-h-[420px] py-1" aria-label="Onboard Medical">
      <div className="mb-5 flex flex-col gap-4 border-b border-gray-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-base font-medium text-[#16569e]">Onboard Medical</h2>
          <p className="mt-1 max-w-xl text-sm text-gray-600">{trustedVesselUser ? "Medical visits recorded for crew serving aboard this vessel." : "Read-only medical visit record for this vessel."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="onboard-crew-select" className="sr-only">Choose crew member</label>
          <select id="onboard-crew-select" value={selectedCrew} onChange={e => setSelectedCrew(e.target.value)} className="h-10 min-w-[220px] rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#52baf3]" data-testid="select-onboard-medical-crew">
            <option value="">All onboard crew</option>
            {crew.map(c => <option key={c.crewUuid} value={c.crewUuid}>{c.firstName} {c.familyName}</option>)}
          </select>
          <Button type="button" variant="outline" className="h-10 border-gray-300 text-[#16569e]" onClick={() => void refetch()} disabled={isFetching} aria-label="Refresh medical records">
            <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> Refresh
          </Button>
          {mayCreate && (
            <Button type="button" className="h-10 bg-[#315f55] text-white hover:bg-[#274f46]" onClick={openNew} disabled={!crew.length} data-testid="button-onboard-add-visit">
              <Plus className="mr-2 h-4 w-4" /> Add visit
            </Button>
          )}
        </div>
      </div>

      {isLoading ? <div className="space-y-3" aria-label="Loading medical records">{[0, 1, 2].map(i => <div key={i} className="h-28 animate-pulse rounded-lg bg-[#e9efec]" />)}</div> :
        isError ? <div role="alert" className="flex items-center gap-3 rounded-lg border border-[#e8c9bc] bg-[#fff7f2] p-5 text-sm text-[#814b37]"><AlertTriangle className="h-5 w-5 shrink-0" /><div className="flex-1">{error instanceof Error ? error.message : "Medical records could not be loaded."}</div><Button variant="outline" onClick={() => void refetch()}>Try again</Button></div> :
          <>
            {!crew.length ? <div className="rounded-lg border border-dashed border-[#c9d8d2] bg-white px-6 py-12 text-center"><Stethoscope className="mx-auto mb-3 h-8 w-8 text-[#829a93]" /><h3 className="font-medium text-[#29463f]">No current crew found</h3><p className="mt-1 text-sm text-[#687c76]">Only active onboard assignments appear here.</p></div> :
              <>
                <div className="mb-4 flex items-center justify-between text-sm text-[#5e746d]">
                  <span>{selectedCrewRecord ? <span data-testid="text-onboard-selected-crew">{selectedCrewRecord.firstName} {selectedCrewRecord.familyName}</span> : "All current crew"}</span>
                  <span className="font-mono text-xs">{visibleVisits.length} {visibleVisits.length === 1 ? "visit" : "visits"}</span>
                </div>
                {!visibleVisits.length ? <div className="rounded-lg border border-dashed border-gray-300 bg-white px-6 py-12 text-center text-sm text-gray-600">No visits are recorded for this crew selection.</div> :
                  <div className="overflow-x-auto rounded-md border border-gray-200 bg-white">
                    <table className="w-full min-w-[980px] border-collapse text-left">
                      <thead className="bg-gray-100 text-[10px] font-semibold uppercase tracking-[0.1em] text-gray-600">
                        <tr><th className="px-3 py-2.5">Crew member</th><th className="px-3 py-2.5">Port</th><th className="px-3 py-2.5">Date</th><th className="px-3 py-2.5">Complaint / Illness / Injury</th><th className="px-3 py-2.5">Doctor comments</th><th className="px-3 py-2.5">Recorded by</th><th className="px-3 py-2.5">Actions</th></tr>
                      </thead>
                      <tbody>
                        {visibleVisits.map(visit => {
                          const editable = visit.editableOrigin === true;
                          const name = crew.find(c => c.crewUuid === visit.crewUuid);
                          const recordedOnboard = visit.recordingOrigin?.trim().toLowerCase() === "onboard";
                          const originText = recordedOnboard && visit.recordedByName
                            ? `Recorded on board by ${visit.recordedByName}${visit.recordedByDesignation ? `, ${visit.recordedByDesignation}` : ""}`
                            : visit.recordingOrigin === "office"
                              ? `Recorded in office${visit.recordedByName ? ` by ${visit.recordedByName}${visit.recordedByDesignation ? `, ${visit.recordedByDesignation}` : ""}` : " · recorder unverified"} · read-only on board`
                              : "Legacy record · origin unverified · read-only on board";
                          return <React.Fragment key={visit.visitUuid}>
                            <tr className="border-t border-gray-200 align-top text-sm text-gray-700">
                              <td className="px-3 py-3 font-medium">{name ? `${name.firstName} ${name.familyName}` : "Crew member unavailable"}</td>
                              <td className="px-3 py-3">{visit.port || "—"}</td>
                              <td className="whitespace-nowrap px-3 py-3">{displayDate(visit.visitDate)}</td>
                              <td className="max-w-[240px] whitespace-pre-wrap px-3 py-3">{visit.reason || "—"}</td>
                              <td className="max-w-[240px] whitespace-pre-wrap px-3 py-3">{visit.doctorComments || "—"}</td>
                              <td className="px-3 py-3 text-xs"><span data-testid={`text-visit-origin-${visit.visitUuid}`}>{originText}</span>{visit.recordedAt && <span className="mt-1 block whitespace-nowrap text-gray-500">Recorded {displayRecordedAt(visit.recordedAt)}</span>}</td>
                              <td className="whitespace-nowrap px-3 py-2">
                                {editable && mayEdit && <Button type="button" variant="ghost" size="sm" onClick={() => openEdit(visit)} data-testid={`button-onboard-edit-${visit.visitUuid}`}>Edit</Button>}
                                {editable && mayDelete && <Button type="button" variant="ghost" size="sm" className="text-[#9c5149] hover:text-[#813f38]" onClick={() => setPendingDelete({ crewUuid: visit.crewUuid, visit })} data-testid={`button-onboard-delete-${visit.visitUuid}`}><Trash2 className="mr-1 h-4 w-4" /> Remove</Button>}
                              </td>
                            </tr>
                            <tr className="border-t border-gray-200 bg-gray-50">
                              <td colSpan={7} className="px-3 py-2">
                                <details>
                                  <summary className="cursor-pointer text-xs font-medium text-[#16569e]">More visit details</summary>
                                  <div className="grid gap-x-6 gap-y-3 px-1 py-3 sm:grid-cols-2 lg:grid-cols-4">
                                    {[["Vessel", visit.vessel], ["Doctor", visit.doctorName], ["Clinic / hospital", visit.clinicHospital], ["Diagnosis", visit.diagnosis], ["Treatment", visit.treatment], ["Follow-up date", displayDate(visit.followUpDate)]].map(([label, value]) => <div key={label}><p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-gray-500">{label}</p><p className="mt-1 whitespace-pre-wrap text-sm text-gray-700">{value || "—"}</p></div>)}
                                  </div>
                                </details>
                              </td>
                            </tr>
                            <tr className="border-t border-gray-200 bg-white">
                              <td colSpan={7} className="px-3 py-2">
                                <div className="flex flex-wrap items-center gap-2" data-testid={`visit-attachments-${visit.visitUuid}`}>
                                  <Paperclip className="h-4 w-4 text-gray-500" />
                                  {visit.attachments?.length ? visit.attachments.map(a => <div key={a.attUuid} className="flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-xs">
                                    <button type="button" className="max-w-[180px] truncate text-[#16569e] underline-offset-2 hover:underline" onClick={() => void downloadAttachment(visit, a)}>{a.fileName}</button>
                                    <span className="text-gray-500">{typeof a.fileSize === "number" ? `${Math.round(a.fileSize / 1024)} KB` : a.fileSize}</span>
                                    {editable && mayDelete && <button type="button" className="ml-1 text-[#9c5149] hover:text-[#813f38] disabled:opacity-50" disabled={attachmentBusy} onClick={() => setPendingAttachmentDelete({ visit, attachment: a })} aria-label={`Remove ${a.fileName}`}><Trash2 className="h-3.5 w-3.5" /></button>}
                                  </div>) : <span className="text-xs text-gray-500">No attachments</span>}
                                  {editable && mayCreate && <Button type="button" variant="outline" size="sm" className="ml-auto h-8 border-gray-300 text-[#16569e]" disabled={attachmentBusy} onClick={() => { setUploadTarget(visit); fileRef.current?.click(); }} data-testid={`button-onboard-attachment-${visit.visitUuid}`}><Plus className="mr-1 h-3.5 w-3.5" /> {attachmentBusy ? "Uploading…" : "Add attachment"}</Button>}
                                </div>
                              </td>
                            </tr>
                          </React.Fragment>;
                        })}
                      </tbody>
                    </table>
                  </div>
                }
              </>
            }
          </>
      }
      <input ref={fileRef} type="file" className="hidden" onChange={e => { const file = e.target.files?.[0]; if (file && uploadTarget) void uploadAttachment(uploadTarget, file); setUploadTarget(null); e.currentTarget.value = ""; }} />
      <Dialog open={dialogOpen} onOpenChange={open => { if (!saveVisit.isPending) setDialogOpen(open); }}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle className="text-[#29463f]">{editing ? "Update visit" : "Record an onboard visit"}</DialogTitle></DialogHeader>
          {!editing && <div className="space-y-1"><label className="text-sm font-medium text-[#425a53]">Crew member</label><select value={selectedCrew} onChange={e => setSelectedCrew(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="select-onboard-crew-choice"><option value="">Select crew member</option>{crew.map(c => <option key={c.crewUuid} value={c.crewUuid}>{c.firstName} {c.familyName} · signed on {displayDate(c.signOnDate)}</option>)}</select></div>}
          <div className="grid gap-4 py-2 sm:grid-cols-2">
            <div className="space-y-1"><label className="text-sm font-medium text-[#425a53]">Visit date <span className="text-[#a35247]">*</span></label><FormattedDateInput value={draft.visitDate} onChange={e => setDraft({ ...draft, visitDate: e.target.value })} data-testid="input-onboard-visit-date" /></div>
            <div className="space-y-1"><label className="text-sm font-medium text-[#425a53]">Port <span className="text-[#a35247]">*</span></label><Input value={draft.port} onChange={e => setDraft({ ...draft, port: e.target.value })} placeholder="Port of visit" /></div>
            <div className="space-y-1 sm:col-span-2"><label className="text-sm font-medium text-[#425a53]">Reason / complaint <span className="text-[#a35247]">*</span></label><Input value={draft.reason} onChange={e => setDraft({ ...draft, reason: e.target.value })} placeholder="Illness, injury or reason for care" data-testid="input-onboard-visit-reason" /></div>
            <div className="space-y-1"><label className="text-sm font-medium text-[#425a53]">Doctor name</label><Input value={draft.doctorName} onChange={e => setDraft({ ...draft, doctorName: e.target.value })} /></div>
            <div className="space-y-1"><label className="text-sm font-medium text-[#425a53]">Clinic / hospital</label><Input value={draft.clinicHospital} onChange={e => setDraft({ ...draft, clinicHospital: e.target.value })} /></div>
            <div className="space-y-1"><label className="text-sm font-medium text-[#425a53]">Diagnosis</label><Textarea value={draft.diagnosis} onChange={e => setDraft({ ...draft, diagnosis: e.target.value })} /></div>
            <div className="space-y-1"><label className="text-sm font-medium text-[#425a53]">Treatment</label><Textarea value={draft.treatment} onChange={e => setDraft({ ...draft, treatment: e.target.value })} /></div>
            <div className="space-y-1"><label className="text-sm font-medium text-[#425a53]">Doctor comments</label><Textarea value={draft.doctorComments} onChange={e => setDraft({ ...draft, doctorComments: e.target.value })} /></div>
            <div className="space-y-1"><label className="text-sm font-medium text-[#425a53]">Follow-up date</label><FormattedDateInput value={draft.followUpDate} onChange={e => setDraft({ ...draft, followUpDate: e.target.value })} data-testid="input-onboard-follow-up-date" /></div>
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saveVisit.isPending}>Cancel</Button><Button type="button" className="bg-[#315f55] text-white hover:bg-[#274f46]" disabled={saveVisit.isPending || !selectedCrew || !draft.port.trim() || !draft.visitDate || !draft.reason.trim()} onClick={() => saveVisit.mutate()} data-testid="button-onboard-save-visit">{saveVisit.isPending ? "Saving…" : editing ? "Save changes" : "Save visit"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={!!pendingDelete} onOpenChange={open => { if (!open && !removeVisit.isPending) setPendingDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Remove this visit?</AlertDialogTitle><AlertDialogDescription>This removes the onboard visit from the shared crew medical record. This action cannot be undone.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel disabled={removeVisit.isPending}>Cancel</AlertDialogCancel><AlertDialogAction className="bg-[#9c5149] hover:bg-[#813f38]" onClick={e => { e.preventDefault(); removeVisit.mutate(); }} disabled={removeVisit.isPending} data-testid="button-onboard-confirm-delete">{removeVisit.isPending ? "Removing…" : "Remove visit"}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!pendingAttachmentDelete} onOpenChange={open => { if (!open && !attachmentBusy) setPendingAttachmentDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Remove this attachment?</AlertDialogTitle><AlertDialogDescription>The attachment will be removed from this visit.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel disabled={attachmentBusy}>Cancel</AlertDialogCancel><AlertDialogAction className="bg-[#9c5149] hover:bg-[#813f38]" onClick={e => { e.preventDefault(); void removeAttachment(); }} disabled={attachmentBusy} data-testid="button-onboard-confirm-attachment-delete">{attachmentBusy ? "Removing…" : "Remove attachment"}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
