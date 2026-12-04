type Rights = Array<{ view: boolean }>;
type Bundle = { rights: Rights; sections: Record<string, any> };
type Read = (path: string) => Promise<any>;

/** No React Query or form-draft input is accepted at this boundary. */
export async function freshRecruitmentExport(read: Read) {
  const [partA, partB, partC]: [{ view: boolean }, Bundle, Bundle] = await Promise.all([
    read("part-a/access"), read("screening/export"), read("part-c/export"),
  ]);
  const profile = partA.view ? await read("part-a/export") : null;
  const view = (rights: Rights) => rights.map(r => r.view === true);
  return {
    partA, partB, partC, profile,
    async assertCurrent() {
      const [a, b, c] = await Promise.all([
        read("part-a/access"), read("screening/access"), read("part-c/access"),
      ]);
      if (a.view !== partA.view || JSON.stringify(view(b.rights)) !== JSON.stringify(view(partB.rights))
        || JSON.stringify(view(c.rights)) !== JSON.stringify(view(partC.rights)))
        throw Error("Your access changed. Reload before exporting.");
    },
  };
}

export function partCExportPatch(sections: Record<string, any>) {
  const c2 = sections[2], c3 = sections[3];
  return {
    c1Approvers: (sections[1] ?? []).map((a: any) => ({
      id: a.approvalUuid, date: a.approvalDate || "",
      approver: a.assignedAt
        ? `${a.assignedName || "Name not recorded"} · ${a.assignedDesignation || "Designation not recorded"}`
        : a.approverUuid || "",
      status: a.status || "", approval: a.approvalResult || "", comments: a.comments || "",
    })),
    c2VesselTypes: (c2?.vesselTypes ?? []).map((v: any) => v.vesselTypeName || v.vesselTypeUuid).filter(Boolean),
    c2FleetGroups: (c2?.fleetGroups ?? []).map((g: any) => g.fleetGroupName || g.fleetGroupUuid).filter(Boolean),
    c3RecruitmentStatus: c3?.recruitmentStatus || "",
    c3AssignedGroups: (c3?.assignedGroups ?? []).map((g: any) => g.groupUuid),
    c3RecruitmentDate: c3?.recruitmentDate || "",
    c3SubmittedBy: c3?.submittedByUuid || "", c3SubmittedDate: c3?.submittedDate || "",
  };
}
