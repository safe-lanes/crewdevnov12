import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { emptyCompanyFormGrants } from "@shared/v2/admin/companyFormPermissions";

const mocks = vi.hoisted(() => ({
  state: { allowed: true, mode: "name_bootstrap", eligibleManagerCount: 0, categoryReady: false, recoveryRoute: "interim_names",
    currentRoleId: "reviewer", explicitManagers: [] as { roleId: string; roleName: string }[] },
  grants: { reviewer: false, manager: true } as Record<string, boolean>,
  policy: { blockExpiringDuringContract: false, blockMissingExpiry: false },
  saveManagement: vi.fn(), request: vi.fn(), saveMenu: vi.fn(), toast: vi.fn(), dismiss: vi.fn(),
  roles: [
    { id: 1, ruid: "reviewer", assignedRole: "Fixture Reviewer", roletype: "Office", isActive: true },
    { id: 2, ruid: "manager", assignedRole: "Fixture Manager", roletype: "Office", isActive: true },
  ],
  menus: [{ id: 1, muid: "crew", name: "Crew Database", displayName: null, parentMenu: null }],
  permissions: [],
  formsData: { grants: { view: false, fill_in: false, witness: false, sign_representative: false, void: false, void_completed: false, override_checklist: false } },
  formsError: false, formsFetching: false, refetchForms: vi.fn(), refetchMenus: vi.fn(),
  trainingAllowed: false, trainingError: false,
  kpiAllowed: false, kpiError: false,
  recruitmentDenials: [] as { resource: string; action: "view" | "create" | "edit" | "delete" }[],
  appraisalDenials: [] as { resource: string; action: "view" | "create" | "edit" | "delete" }[],
}));
vi.mock("@/contexts/PermissionsContext", () => ({ usePermissions: () => ({ accessControlManagement: true }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast, dismiss: mocks.dismiss }) }));
vi.mock("@/components/admin/CompanyDocumentBranding", () => ({
  CompanyDocumentBranding: () => <button>Company PDF branding</button>,
}));
vi.mock("@/modules/admin/AccessAuditHistory", () => ({
  AccessAuditHistory: () => <button>Access audit history</button>,
}));
vi.mock("@/modules/admin/api/adminApiV2", () => ({
  adminApiV2: {
    getPersonalSection:async()=>({source:{view:false,create:false,edit:false,delete:false},
      denies:[],effective:{view:false,create:false,edit:false,delete:false}}),
    getBriefingSection:async()=>({source:{view:false,create:false,edit:false,delete:false},
      effective:{view:false,create:false,edit:false,delete:false},denies:[]}),
    getRecruitmentSections:async()=>({denies:mocks.recruitmentDenials}),
    getAppraisalSections:async()=>({denies:mocks.appraisalDenials}),
    getPromotionSections:async()=>({denies:[]}),
    getMedicalSections:async()=>({
      source:{view:false,create:false,edit:false,delete:false},
      fitness:{view:false,create:false,edit:false,delete:false},
      clinical:{view:false,create:false,edit:false,delete:false},
      doctorVisits:{view:false,create:false,edit:false,delete:false},
      denies:[],operationalFitnessSource:false,
    }),
    getAccessControlState: async () => ({ ...mocks.state }),
    getRoleManagementGrant: async (id: string) => ({ allowed: mocks.grants[id] }),
    getRoleTrainingComplianceGrant: async () => {
      if (mocks.trainingError) throw new Error("training permission unavailable");
      return { allowed: mocks.trainingAllowed };
    },
    saveRoleManagementGrant: (...args: unknown[]) => mocks.saveManagement(...args),
  },
}));
vi.mock("@/modules/admin/hooks/useAdminV2", () => ({
  useAccessControlMenusV2: () => ({ data: mocks.menus, isLoading: false }),
  useAccessControlRolesV2: () => ({ data: mocks.roles, isLoading: false }),
  useAccessControlPermissionsV2: () => ({ data: mocks.permissions, isLoading: false, isFetching: false, isError: false, refetch: mocks.refetchMenus }),
  useRoleCompanyFormGrantsV2: () => ({ data: mocks.formsError ? undefined : mocks.formsData, isLoading: false, isFetching: mocks.formsFetching, isError: mocks.formsError, refetch: mocks.refetchForms }),
  useRoleTrainingComplianceGrantV2: (ruid: string) => useQuery({
    queryKey: [`/api/v2/admin/access-control/roles/${ruid}/training-compliance`],
    queryFn: async () => {
      if (mocks.trainingError) throw new Error("training permission unavailable");
      return { allowed: mocks.trainingAllowed };
    },
  }),
  useSaveCombinedAccessControlPermissionsV2: () => ({ mutateAsync: mocks.saveMenu, isPending: false }),
  useSaveAccessControlPermissionsV2: () => ({ mutate: mocks.saveMenu, isPending: false }),
  useAppraisalSectionPermissionsV2: () => ({ data: { denies: [] }, isLoading: false, isFetching: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/lib/queryClient", () => ({ apiRequest: (...args: unknown[]) => mocks.request(...args) }));
import AccessControlPage from "@/modules/admin/AccessControlPage";

let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.formsData = { grants: emptyCompanyFormGrants() };
  mocks.formsError = false; mocks.formsFetching = false;
  mocks.refetchForms.mockResolvedValue({});
  mocks.refetchMenus.mockResolvedValue({});
  mocks.saveMenu.mockResolvedValue({});
  Object.assign(mocks.state, { allowed: true, mode: "name_bootstrap", eligibleManagerCount: 0, categoryReady: false, recoveryRoute: "interim_names",
    currentRoleId: "reviewer", explicitManagers: [] });
  Object.assign(mocks.policy, { blockExpiringDuringContract: false, blockMissingExpiry: false });
  mocks.trainingAllowed = false; mocks.trainingError = false;
  mocks.kpiAllowed = false; mocks.kpiError = false;
  mocks.recruitmentDenials = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (!/^\/api\/v2\/admin\/access-control\/roles\/[^/]+\/kpi-targets$/.test(url))
      throw Error(`Unexpected unmocked request: ${url}`);
    return { ok: !mocks.kpiError, json: async () => ({ allowed: mocks.kpiAllowed }) };
  }));
  mocks.saveManagement.mockImplementation(async (role: string, allowed: boolean) => {
    mocks.grants[role] = allowed;
    return { allowed };
  });
  Object.assign(mocks.grants, { reviewer: false, manager: true });
  mocks.request.mockImplementation(async (method: string, url: string, body?: unknown) => {
    if (url.endsWith("/settings")) {
      if (method === "PUT") Object.assign(mocks.policy, body);
      return { json: async () => ({ ...mocks.policy }) };
    }
    return { json: async () => ({ allowed: false }) };
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => { cleanup(); client.clear(); vi.unstubAllGlobals(); });
async function boot(role = "reviewer", management = false) {
  render(<QueryClientProvider client={client}><AccessControlPage /></QueryClientProvider>);
  await screen.findByTestId("button-training-compliance-policy");
  if (mocks.state.allowed && !mocks.trainingError) {
    await screen.findByRole("checkbox", { name: "Override deployment block" });
  } else if (mocks.state.allowed && mocks.trainingError) {
    await screen.findByText("Unable to load deployment override permission.");
  }
  if (mocks.state.allowed && !mocks.kpiError)
    await screen.findByRole("checkbox", { name: "Set KPI targets" });
  if(mocks.state.allowed)await waitFor(()=>expect(screen.getByTestId("access-control-page")).toHaveAttribute("data-section-permissions-ready","true"));
  if (!management) return;
  fireEvent.click(screen.getByTestId("button-management-grants"));
  await screen.findByRole("checkbox", { name: "Management access granted" });
  if (role !== "reviewer") {
    fireEvent.change(screen.getByLabelText("Choose role for management grant"), { target: { value: role } });
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Management access granted" }))
      .toHaveAttribute("aria-checked", String(mocks.grants[role])));
  }
}
async function review(role = "reviewer") {
  await boot(role, true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Management access granted" }));
  fireEvent.click(screen.getByTestId("button-review-management-grant"));
  return screen.findByRole("alertdialog");
}
describe("Access Control configure-once panels", () => {
  const withCascadeCatalogue = async (run: () => Promise<void>) => {
    const original = [...mocks.menus];
    const definitions = [
      ["pool", "Crew Pool", null], ["crew", "Crew Database", "pool"],
      ["medical", "CP Medical", "pool"], ["dashboard", "CP Dashboard", "pool"],
      ["comments", "Internal Comments", "crew"], ["actions", "Internal Actions", "crew"],
      ["terminated", "Terminated", "pool"], ["recruitment", "Recruitment", null],
      ["progress", "In Progress", "recruitment"], ["recruited", "Recruited", "recruitment"],
      ["waitlist", "Waitlist", "recruitment"], ["rejected", "Rejected", "recruitment"],
      ["reports", "Reports", null], ["reports-crew", "Crew Reports", "reports"],
    ] as const;
    mocks.menus.splice(0, mocks.menus.length, ...definitions.map(([muid, name, parentMenu], id) => ({
      id, muid, name, parentMenu, displayName: null,
    })) as typeof mocks.menus);
    try { await run(); } finally { mocks.menus.splice(0, mocks.menus.length, ...original); }
  };

  it("cascades collapsed Crew Pool descendants, protects individual choices and leaves other modules unchanged", async () => {
    await withCascadeCatalogue(async () => {
      await boot();
      await waitFor(() => expect(screen.getByTestId("checkbox-pool-cancreate")).toBeEnabled());
      expect(screen.queryByTestId("checkbox-comments-cancreate")).toBeNull();
      fireEvent.click(screen.getByTestId("checkbox-pool-cancreate"));
      fireEvent.click(screen.getByTestId("toggle-menu-crew"));
      fireEvent.click(screen.getByTestId("toggle-menu-display-only:crew-pool:H"));
      expect(screen.getByTestId("checkbox-comments-cancreate")).toHaveAttribute("aria-checked", "true");
      expect(screen.getByTestId("checkbox-comments-canview")).toHaveAttribute("aria-checked", "false");
      expect(screen.getByTestId("checkbox-terminated-cancreate")).toHaveAttribute("aria-checked", "false");
      fireEvent.click(screen.getByTestId("checkbox-comments-cancreate"));
      fireEvent.click(screen.getByTestId("checkbox-pool-cancreate"));
      fireEvent.click(screen.getByTestId("checkbox-pool-cancreate"));
      expect(screen.getByTestId("checkbox-comments-cancreate")).toHaveAttribute("aria-checked", "false");
      expect(screen.getByTestId("checkbox-pool-cancreate")).toHaveAttribute("aria-checked", "true");
      expect(screen.getByTestId("cascade-marker-crew")).toHaveTextContent("sections changed");
      fireEvent.click(screen.getByTestId("checkbox-reports-cancreate"));
      expect(screen.getByTestId("checkbox-reports-crew-cancreate")).toHaveAttribute("aria-checked", "false");
      expect(screen.queryByTestId("cascade-reset-reports")).toBeNull();
    });
  });

  it("never clears Recruitment denials by parent tick or Select All; only confirmed Reset sweeps them", async () => {
    mocks.recruitmentDenials = [
      { resource: "recruitment.part_b.b7", action: "view" },
      { resource: "recruitment.part_c.c1", action: "edit" },
    ];
    await withCascadeCatalogue(async () => {
      await boot();
      await waitFor(() => expect(screen.getByTestId("checkbox-select-all-recruitment")).toBeEnabled());
      expect(screen.queryByTestId("recruitment-section-restriction-marker")).toBeNull();
      fireEvent.click(screen.getByTestId("checkbox-select-all-recruitment"));
      expect(screen.queryByText("No recruitment tabs are selected. This role can open Recruitment but cannot open a candidate tab.")).toBeNull();
      expect(screen.getByTestId("recruitment-section-restriction-marker")).toHaveTextContent("2 sections restricted");
      // Expand Application sections, Part B, and Part C (collapsed by default)
      fireEvent.click(screen.getByRole("button", { name: "Application sections — shared across all statuses" }));
      fireEvent.click(screen.getByRole("button", { name: /Part B — Company Processing/i }));
      fireEvent.click(screen.getByRole("button", { name: /Part C — Approval/i }));
      const b7 = () => screen.getByRole("checkbox", { name: "B7 — Training Needs view" });
      expect(b7()).toHaveAttribute("aria-checked", "false");
      expect(screen.getByRole("checkbox", { name: "C1 — Approval edit" })).toHaveAttribute("aria-checked", "false");
      expect(screen.getByTestId("recruitment-list-group-heading")).toHaveTextContent("Candidate lists this role can open");
      expect(screen.getByRole("button", { name: "Application sections — shared across all statuses" })).toBeVisible();
      expect(screen.getByTestId("recruitment-section-restriction-marker")).toHaveTextContent("2 sections restricted");
      fireEvent.click(screen.getByTestId("checkbox-recruited-canedit"));
      fireEvent.click(screen.getByTestId("checkbox-recruitment-canedit"));
      fireEvent.click(screen.getByTestId("checkbox-recruitment-canedit"));
      expect(b7()).toHaveAttribute("aria-checked", "false");
      expect(screen.getByTestId("checkbox-recruited-canedit")).toHaveAttribute("aria-checked", "false");
      fireEvent.click(screen.getByTestId("cascade-reset-recruitment"));
      expect(screen.getByTestId("cascade-reset-confirmation")).toHaveTextContent("View denials apply in every status and output");
      expect(screen.getByTestId("cascade-reset-confirmation")).toHaveTextContent("recruitment.part_b.b7) — view: clear denial");
      expect(screen.getByTestId("cascade-reset-confirmation")).toHaveTextContent("recruitment.part_c.c1) — edit: clear denial");
      fireEvent.click(screen.getByTestId("cascade-reset-cancel"));
      expect(b7()).toHaveAttribute("aria-checked", "false");
      fireEvent.click(screen.getByTestId("cascade-reset-recruitment"));
      fireEvent.click(screen.getByTestId("cascade-reset-confirm"));
      expect(b7()).toHaveAttribute("aria-checked", "true");
      expect(screen.getByTestId("checkbox-recruited-canedit")).toHaveAttribute("aria-checked", "true");
      expect(screen.getByTestId("checkbox-recruitment-canedit")).toHaveAttribute("aria-checked", "true");
      expect(screen.getByTestId("cascade-marker-recruitment")).toHaveTextContent("All lists match");
    });
  });

  it("retains cascade draft/protection after failed Save and discards it only after confirmed role switch", async () => {
    await withCascadeCatalogue(async () => {
      await boot();
      await waitFor(() => expect(screen.getByTestId("checkbox-select-all-recruitment")).toBeEnabled());
      fireEvent.click(screen.getByTestId("checkbox-select-all-recruitment"));
      fireEvent.click(screen.getByTestId("checkbox-recruited-canedit"));
      mocks.saveMenu.mockRejectedValueOnce(new Error("500: fixture refusal"));
      fireEvent.click(screen.getByTestId("button-save-access-control"));
      await screen.findByText("None of the permission changes were saved. Please retry.");
      fireEvent.click(screen.getByTestId("checkbox-recruitment-canedit"));
      fireEvent.click(screen.getByTestId("checkbox-recruitment-canedit"));
      expect(screen.getByTestId("checkbox-recruited-canedit")).toHaveAttribute("aria-checked", "false");
      fireEvent.click(screen.getByTestId("role-item-manager"));
      fireEvent.click(screen.getByTestId("button-cancel-role-change"));
      expect(screen.getByTestId("checkbox-recruitment-canedit")).toHaveAttribute("aria-checked", "true");
      fireEvent.click(screen.getByTestId("role-item-manager"));
      fireEvent.click(screen.getByTestId("button-confirm-role-change"));
      await waitFor(() => expect(screen.getByTestId("checkbox-recruitment-canedit")).toBeEnabled());
      expect(screen.getByTestId("checkbox-recruitment-canedit")).toHaveAttribute("aria-checked", "false");
      fireEvent.click(screen.getByTestId("checkbox-recruitment-canedit"));
      expect(screen.getByTestId("checkbox-recruited-canedit")).toHaveAttribute("aria-checked", "true");
    });
  });
  it.each([true, false])("restructures Crew Pool without changing resource controls or save keys (Medical View %s)", async view => {
    const originalMenus = [...mocks.menus];
    const definitions = [
      ["pool", "Crew Pool", null], ["crew", "Crew Database", "pool"],
      ["cp-dashboard", "CP Dashboard", "pool"], ["cp-travel", "CP Travel ID Documents", "pool"],
      ["cp-training", "CP Training Certificates", "pool"], ["cp-sea", "CP Sea Service", "pool"],
      ["cp-medical", "CP Medical", "pool"], ["terminated", "Terminated", "pool"],
      ["cp-internal-comments", "Internal Comments", "crew"], ["cp-internal-actions", "Internal Actions", "crew"],
    ] as const;
    const catalogue = definitions.map(([muid, name, parentMenu], id) => ({
      id, muid, name, parentMenu, displayName: null,
    }));
    mocks.menus.splice(0, mocks.menus.length, ...catalogue as typeof mocks.menus);
    (mocks.permissions as unknown[]).push({
      id: 1, rauid: "medical-grant", roleId: "reviewer", menuId: "cp-medical",
      canview: view, cancreate: true, canedit: true, candelete: false,
    }, {
      id: 2, rauid: "crew-grant", roleId: "reviewer", menuId: "crew",
      canview: view, cancreate: view, canedit: view, candelete: view,
    });
    try {
      await boot();
      await waitFor(() => expect(screen.getByTestId("toggle-menu-crew")).toBeEnabled());
      fireEvent.click(screen.getByTestId("toggle-menu-crew"));
      fireEvent.click(screen.getByTestId("toggle-menu-cp-medical"));
      fireEvent.click(screen.getByTestId("toggle-menu-display-only:crew-pool:H"));
      await waitFor(() => expect(screen.getByTestId("checkbox-cp-medical-canview")).toBeEnabled());
      expect(screen.getAllByText("F — Medical", { exact: true })).toHaveLength(1);
      expect(screen.queryByTestId("medical-section-heading")).toBeNull();
      const clinical = screen.getByTestId("medical-deny-crew_database.medical.clinical-view");
      expect(clinical).toHaveAttribute("aria-checked", String(view));
      expect(clinical.hasAttribute("disabled")).toBe(!view);
      for (const label of ["B — Personal details"]) {
        const text = screen.getByText(label, { exact: true });
        const row = text.closest('[data-testid^="permission-row-"]');
        // Locate the entire display row independently of its synthetic UI id.
        const controls = row?.querySelectorAll('[role="checkbox"]');
        expect(controls?.length).toBe(5);
        controls?.forEach(control => {
          expect(control.hasAttribute("disabled")).toBe(!view);
          expect(control).toHaveAttribute("aria-checked", String(view));
        });
      }
      expect(screen.queryAllByText("Inherits Crew Database. Independent control coming in a later release.")).toHaveLength(0);
      expect(screen.getByTestId("briefing-permission-view")).toHaveAttribute("aria-checked",String(view));
      expect(screen.getByTestId("briefing-permission-view").hasAttribute("disabled")).toBe(!view);
      expect(screen.getByTestId("checkbox-terminated-cancreate")).toBeDisabled();
      expect(screen.getByTestId("checkbox-terminated-candelete")).toBeDisabled();
      expect(screen.getByTestId("checkbox-cp-medical-candelete")).toBeDisabled();
      expect(screen.getByTestId("checkbox-cp-internal-comments-candelete")).toBeEnabled();
      expect(screen.getByTestId("button-save-access-control")).toBeDisabled();
      fireEvent.click(screen.getByTestId("checkbox-cp-dashboard-canview"));
      fireEvent.click(screen.getByTestId("button-save-access-control"));
      await waitFor(() => expect(mocks.saveMenu).toHaveBeenCalledOnce());
      const payload = mocks.saveMenu.mock.calls[0][0];
      expect(payload.permissions.map((p: { menuId: string }) => p.menuId)).toEqual(catalogue.map(m => m.muid));
      expect(payload.medicalSectionDenials).toEqual([]);
    } finally {
      mocks.menus.splice(0, mocks.menus.length, ...originalMenus);
      mocks.permissions.pop();
    }
  });
  it("greys the vessel-only medical row for Office without clearing its existing grant", async () => {
    const medical = { id: 2,muid: "onboard-medical",name: "Onboard Medical",displayName: "Doctor Visits",parentMenu: null };
    mocks.menus.push(medical);
    const grant = { id: 1,rauid: "existing-medical",roleId: "reviewer",menuId: medical.muid,
      canview: true,cancreate: true,canedit: true,candelete: true };
    (mocks.permissions as unknown[]).push(grant);
    try {
      await boot();
      for (const action of ["cancreate","canedit","candelete"]) {
        expect(screen.getByTestId(`checkbox-onboard-medical-${action}`)).toBeDisabled();
        expect(screen.getByTestId(`checkbox-onboard-medical-${action}`)).toBeChecked();
      }
      expect(screen.getByTestId("checkbox-onboard-medical-canview")).toBeEnabled();
      expect(screen.getByTestId("checkbox-select-all-onboard-medical")).toBeEnabled();
      const row = screen.getByTestId("permission-row-onboard-medical");
      const help = within(row).getByRole("button", { name: "About Doctor Visits permissions" });
      expect(row.firstElementChild?.contains(help)).toBe(true);
      fireEvent.click(help);
      expect(await screen.findByRole("tooltip")).toHaveTextContent(
        "Office roles may view Doctor Visits and open or download attachments. Shows onboard clinical visit records. Create, Edit and Delete remain vessel-only.",
      );
      fireEvent.click(screen.getByTestId("checkbox-select-all-onboard-medical"));
      expect(screen.getByTestId("checkbox-onboard-medical-canview")).not.toBeChecked();
      for (const action of ["cancreate","canedit","candelete"])
        expect(screen.getByTestId(`checkbox-onboard-medical-${action}`)).toBeChecked();
      fireEvent.click(screen.getByTestId("checkbox-onboard-medical-canview"));
      fireEvent.click(screen.getByTestId("checkbox-crew-canview"));
      fireEvent.click(screen.getByTestId("button-save-access-control"));
      await waitFor(() => expect(mocks.saveMenu).toHaveBeenCalled());
      expect(JSON.stringify(mocks.saveMenu.mock.calls)).toContain("onboard-medical");
      expect(screen.getByTestId("checkbox-onboard-medical-canview")).toBeChecked();
    } finally {
      mocks.menus.pop();
      mocks.permissions.pop();
    }
  });
  it("leaves the medical controls available to a Ship-classified role", async () => {
    mocks.roles[0].roletype = "Ship";
    mocks.menus.push({ id: 2,muid: "onboard-medical",name: "Onboard Medical",displayName: "Doctor Visits",parentMenu: null });
    try {
      await boot();
      expect(screen.getByTestId("checkbox-onboard-medical-canview")).toBeEnabled();
      expect(screen.getByTestId("checkbox-select-all-onboard-medical")).toBeEnabled();
    } finally {
      mocks.roles[0].roletype = "Office";
      mocks.menus.pop();
    }
  });
  it("opens on the grid role, keeps popup selection independent, and preserves dirty grid edits", async () => {
    await boot();
    fireEvent.click(screen.getByTestId("checkbox-crew-canview"));
    expect(screen.getByTestId("button-save-access-control")).toBeEnabled();
    fireEvent.click(screen.getByTestId("button-management-grants"));
    await screen.findByRole("checkbox", { name: "Management access granted" });
    expect(screen.getByTestId("management-target-role")).toHaveTextContent("Fixture Reviewer");
    fireEvent.change(screen.getByLabelText("Choose role for management grant"), { target: { value: "manager" } });
    await waitFor(() => expect(screen.getByTestId("management-target-role")).toHaveTextContent("Fixture Manager"));
    expect(screen.queryByTestId("unsaved-role-change-confirmation")).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId("management-grants-dialog")).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByTestId("management-grants-dialog")).not.toBeInTheDocument());
    expect(screen.getByTestId("checkbox-crew-canview")).toBeChecked();
    expect(screen.getByTestId("button-save-access-control")).toBeEnabled();
    fireEvent.click(screen.getByTestId("button-management-grants"));
    expect(screen.getByLabelText("Choose role for management grant")).toHaveValue("reviewer");
    expect(screen.getByTestId("management-target-role")).toHaveTextContent("Fixture Reviewer");
    fireEvent.click(within(screen.getByTestId("management-grants-dialog")).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByTestId("management-grants-dialog")).not.toBeInTheDocument());
    fireEvent.click(screen.getByTestId("role-item-manager"));
    expect(await screen.findByTestId("unsaved-role-change-confirmation")).toBeVisible();
    fireEvent.click(screen.getByTestId("button-cancel-role-change"));
    expect(screen.getByTestId("checkbox-crew-canview")).toBeChecked();
    expect(mocks.saveManagement).not.toHaveBeenCalled();
  });
  it("saves menu, Company Forms, deployment override and KPI target edits through one combined mutation", async () => {
    await boot();
    fireEvent.click(await screen.findByTestId("company-form-permissions-trigger"));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Witness", exact: true }));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("checkbox-crew-canview"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Override deployment block" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Set KPI targets" }));
    fireEvent.click(screen.getByTestId("button-save-access-control"));
    await waitFor(() => expect(mocks.saveMenu).toHaveBeenCalledExactlyOnceWith({
      ruid: "reviewer",
      permissions: [{ menuId: "crew", canview: true, cancreate: false, canedit: false, candelete: false }],
      companyFormGrants: { ...emptyCompanyFormGrants(), witness: true },
      trainingComplianceAllowed: true,
      kpiTargetsAllowed: true,
      recruitmentSectionDenials:[],
      medicalSectionDenials:[],
      briefingSectionDenials:[],
      personalSectionDenials:[],
      appraisalSectionDenials:[],
      promotionSectionDenials:[],
    }));
    expect(mocks.refetchForms).toHaveBeenCalled();
    expect(mocks.refetchMenus).toHaveBeenCalled();
    expect(screen.queryByTestId("save-company-form-permissions")).not.toBeInTheDocument();
    expect(screen.queryByTestId("save-training-compliance-permission")).not.toBeInTheDocument();
  });
  it("keeps all four drafts on combined failure and refuses a silent role switch", async () => {
    mocks.saveMenu.mockRejectedValue(Error("500: Deliberate failure"));
    await boot();
    fireEvent.click(await screen.findByTestId("company-form-permissions-trigger"));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Witness", exact: true }));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("checkbox-crew-canview"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Override deployment block" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Set KPI targets" }));
    fireEvent.click(screen.getByTestId("button-save-access-control"));
    expect(await screen.findByText("None of the permission changes were saved. Please retry.")).toBeVisible();
    expect(screen.getByTestId("checkbox-crew-canview")).toBeChecked();
    expect(screen.getByTestId("company-form-permissions-trigger")).toHaveTextContent("Witness");
    expect(screen.getByRole("checkbox", { name: "Override deployment block" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Set KPI targets" })).toBeChecked();
    expect(screen.getByTestId("button-save-access-control")).toBeEnabled();
    fireEvent.click(screen.getByTestId("role-item-manager"));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "Menu, Company Forms, Override deployment block, KPI target, Recruitment section, and Medical section permission edits are unsaved.",
    );
    fireEvent.click(screen.getByTestId("button-cancel-role-change"));
    expect(screen.getByTestId("company-form-permissions-trigger")).toHaveTextContent("Witness");
    expect(screen.getByRole("checkbox", { name: "Override deployment block" })).toBeChecked();
  });
  it("does not claim rollback when a network failure leaves the save outcome unknown", async () => {
    mocks.saveMenu.mockRejectedValue(Error("Failed to fetch"));
    await boot();
    fireEvent.click(screen.getByRole("checkbox", { name: "Override deployment block" }));
    fireEvent.click(screen.getByTestId("button-save-access-control"));
    expect(await screen.findByText(/Unable to confirm the save/)).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "Override deployment block" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("button-save-access-control")).toBeEnabled();
    expect(screen.queryByText("None of the permission changes were saved. Please retry.")).not.toBeInTheDocument();
  });
  it("does not synthesize form grants when loading fails and offers Retry", async () => {
    mocks.formsError = true;
    await boot();
    expect(screen.getByTestId("button-save-access-control")).toBeDisabled();
    expect(screen.queryByTestId("company-form-permissions-trigger")).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId("company-forms-permissions")).getByRole("button", { name: "Retry" }));
    expect(mocks.refetchForms).toHaveBeenCalled();
  });
  it("blocks combined saving until the training permission loads and offers Retry on failure", async () => {
    mocks.trainingError = true;
    await boot();
    expect(screen.getByTestId("button-save-access-control")).toBeDisabled();
    const row = screen.getByTestId("training-compliance-permissions");
    expect(within(row).queryByRole("checkbox")).not.toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Retry" }));
    expect(mocks.request).not.toHaveBeenCalledWith("PUT", expect.stringContaining("/combined-permissions"), expect.anything());
  });
  it("explains the deployment override on hover and tap and has no separate save control", async () => {
    await boot();
    const help = screen.getByRole("button", { name: "Help: Override deployment block" });
    const row = screen.getByTestId("training-compliance-permissions");
    expect(row.firstElementChild?.contains(help)).toBe(true);
    const explanation = "Lets this role approve a deployment that training rules would otherwise block — for example a seafarer missing a mandatory certificate.";
    fireEvent.pointerMove(help, { pointerType: "mouse" });
    expect(await screen.findByRole("tooltip")).toHaveTextContent(explanation);
    fireEvent.pointerLeave(help, { pointerType: "mouse" });
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(help);
    expect(await screen.findByRole("dialog")).toHaveTextContent(explanation);
    expect(screen.queryByTestId("save-training-compliance-permission")).not.toBeInTheDocument();
  });
  it("keeps all grant controls disabled on a failed KPI permission read and recovers with Retry", async () => {
    mocks.kpiError = true;
    await boot();
    const row = await screen.findByTestId("kpi-targets-permissions");
    await within(row).findByText("Unable to load KPI permission.");
    expect(screen.getByTestId("checkbox-crew-canview")).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Override deployment block" })).toBeDisabled();
    mocks.kpiError = false;
    fireEvent.click(within(row).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Set KPI targets" })).toBeEnabled());
    expect(screen.getByTestId("checkbox-crew-canview")).toBeEnabled();
  });
  it("shows explanations in tooltips rather than inline while preserving accessible descriptions", async () => {
    await boot();
    fireEvent.click(screen.getByTestId("button-training-compliance-policy"));
    await screen.findByTestId("training-expiring-current-effect");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    for (const id of ["training-expiring", "training-missing-expiry"]) {
      const description = document.getElementById(`${id}-description`)!;
      expect(description).toHaveClass("sr-only");
      fireEvent.pointerMove(document.getElementById(`${id}-title`)!, { pointerType: "mouse" });
      expect(await screen.findByRole("tooltip")).toHaveTextContent(description.textContent!);
      fireEvent.pointerLeave(document.getElementById(`${id}-title`)!, { pointerType: "mouse" });
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
    }
  });
  it("places both permission rows in the grid and the policy button before audit, with no inline policy", async () => {
    await boot();
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const grid = screen.getByTestId("access-control-permissions");
    const policyButton = screen.getByTestId("button-training-compliance-policy");
    const companyForms = screen.getByTestId("company-forms-permissions");
    const training = screen.getByTestId("training-compliance-permissions");
    expect(grid.contains(companyForms)).toBe(true);
    expect(grid.contains(training)).toBe(true);
    expect(before(companyForms, training)).toBe(true);
    expect(screen.queryByTestId("management-grants-panel")).not.toBeInTheDocument();
    expect(screen.queryByTestId("training-compliance-policy")).not.toBeInTheDocument();
    expect(before(policyButton, screen.getByRole("button", { name: "Access audit history" }))).toBe(true);
    expect(screen.getByTestId("access-control-top-actions")).toHaveClass("flex-wrap");
    fireEvent.click(policyButton);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("training-compliance-policy")).toHaveTextContent("Blocking Seafarer Deployment Policy");
    expect(screen.getByTestId("access-control-page").contains(dialog)).toBe(false);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByTestId("training-compliance-role-permission")).not.toBeInTheDocument();
    expect(before(screen.getByRole("button", { name: "Access audit history" }), grid)).toBe(true);
    expect(before(screen.getByRole("button", { name: "Company PDF branding" }), grid)).toBe(true);
  });
  it("pairs each checkbox with its own heading and describes saved effects, not unsaved selections", async () => {
    await boot();
    fireEvent.click(screen.getByTestId("button-training-compliance-policy"));
    await screen.findByTestId("training-expiring-current-effect");
    const block = screen.getByTestId("training-expiring-policy-block");
    expect(within(block).getByRole("checkbox")).toHaveAccessibleName("Block seafarer deployment when mandatory courses expiring during contract");
    expect(screen.getByTestId("training-expiring-current-effect")).toHaveTextContent("Warning only");
    fireEvent.click(within(block).getByRole("checkbox"));
    expect(screen.getByTestId("training-expiring-current-effect")).toHaveTextContent("Warning only");
    expect(screen.getByTestId("training-expiring-unsaved")).toBeVisible();
    const missing = screen.getByTestId("training-missing-expiry-policy-block");
    expect(within(missing).getByRole("checkbox")).toHaveAccessibleName("Block seafarer deployment when a mandatory certificate's expiry is not recorded");
    fireEvent.click(screen.getByTestId("save-training-compliance-policy"));
    await waitFor(() => expect(screen.getByTestId("training-expiring-current-effect")).toHaveTextContent("Blocking"));
    expect(mocks.request).toHaveBeenCalledWith("PUT", "/api/v2/admin/training-compliance/settings",
      { blockExpiringDuringContract: true, blockMissingExpiry: false });
    expect(mocks.saveManagement).not.toHaveBeenCalled();
    expect(mocks.saveMenu).not.toHaveBeenCalled();
  });
  it("explains the temporary name route and parent-owned category in plain words", async () => {
    await boot("reviewer", true);
    const strip = screen.getByTestId("management-fallback-warning");
    expect(strip).toHaveTextContent("Admin, Super Admin or Sail Admin");
    expect(strip).toHaveTextContent("temporary setup state");
    expect(strip).toHaveTextContent("parent application");
    expect(screen.queryByRole("list", { name: "Roles with explicit management access" })).not.toBeInTheDocument();
    expect(screen.queryByText("How access is assigned")).not.toBeInTheDocument();
    expect(screen.queryByText("Parent SAIL Admin category")).not.toBeInTheDocument();
  });
  it("lists every explicit holder by name, marks the server-resolved own role, and places the list after controls", async () => {
    Object.assign(mocks.state, { mode: "management", eligibleManagerCount: 1, currentRoleId: "manager",
      explicitManagers: [{ roleId: "manager", roleName: "Fixture Manager" }, { roleId: "unlinked", roleName: "Marine Manager" }] });
    await boot("reviewer", true);
    const list = screen.getByTestId("management-explicit-managers");
    expect(list).toHaveTextContent("Fixture Manager");
    expect(list).toHaveTextContent("Marine Manager");
    expect(within(list).getByText("Your role").parentElement).toHaveTextContent("Fixture Manager");
    expect(screen.queryByTestId("management-fallback-warning")).not.toBeInTheDocument();
    expect(screen.queryByText(/not supplied by the parent/i)).not.toBeInTheDocument();
    expect(Boolean(screen.getByTestId("button-review-management-grant").compareDocumentPosition(list)
      & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });
  it("warns plainly about removing one's own role without preventing the confirmed server request", async () => {
    Object.assign(mocks.state, { mode: "management", currentRoleId: "manager",
      explicitManagers: [{ roleId: "manager", roleName: "Fixture Manager" }] });
    const dialog = await review("manager");
    expect(within(dialog).getByTestId("management-own-role-warning")).toHaveTextContent(/lock you out/i);
    expect(mocks.saveManagement).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByTestId("button-confirm-management-change"));
    await waitFor(() => expect(mocks.saveManagement).toHaveBeenCalledExactlyOnceWith("manager", false));
  });
  it("does not show a self-removal warning for another role", async () => {
    const dialog = await review("manager");
    expect(within(dialog).queryByTestId("management-own-role-warning")).not.toBeInTheDocument();
  });
  it("does not claim bootstrap is empty when an explicit but ineligible holder exists", async () => {
    mocks.state.explicitManagers = [{ roleId: "unlinked", roleName: "Unlinked Manager" }];
    await boot("reviewer", true);
    expect(screen.getByTestId("management-explicit-managers")).toHaveTextContent("Unlinked Manager");
    expect(screen.queryByTestId("management-fallback-warning")).not.toBeInTheDocument();
  });
  it("shows Retry instead of inventing an empty list when the display list is unavailable", async () => {
    delete (mocks.state as { explicitManagers?: unknown }).explicitManagers;
    await boot("reviewer", true);
    expect(screen.queryByTestId("management-fallback-warning")).not.toBeInTheDocument();
    expect(screen.getByTestId("management-grants-panel")).toHaveTextContent(/unable|unavailable|could not/i);
    expect(within(screen.getByTestId("management-grants-panel")).getByRole("button", { name: "Retry" })).toBeVisible();
  });
  it.each([["reviewer", true, "Fixture Reviewer"], ["manager", false, "Fixture Manager"]] as const)(
    "requires confirmation before changing management for %s", async (role, allowed, name) => {
      const dialog = await review(role);
      expect(dialog).toHaveTextContent(name);
      expect(dialog).toHaveTextContent(allowed ? "Grant management access?" : "Remove management access?");
      expect(mocks.saveManagement).not.toHaveBeenCalled();
      fireEvent.click(within(dialog).getByTestId("button-confirm-management-change"));
      await waitFor(() => expect(mocks.saveManagement).toHaveBeenCalledExactlyOnceWith(role, allowed));
      expect(mocks.saveMenu).not.toHaveBeenCalled();
    });
  it.each(["reviewer", "manager"])("Cancel does not save management for %s", async role => {
    const dialog = await review(role);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mocks.saveManagement).not.toHaveBeenCalled();
  });
  it("keeps the confirmation's role and decision if the background selection changes", async () => {
    const dialog = await review();
    fireEvent.change(screen.getByLabelText("Choose role for management grant"), { target: { value: "manager" } });
    fireEvent.click(within(dialog).getByTestId("button-confirm-management-change"));
    await waitFor(() => expect(mocks.saveManagement).toHaveBeenCalledExactlyOnceWith("reviewer", true));
  });
  it("shows the server's last-manager refusal without changing grants locally", async () => {
    mocks.saveManagement.mockRejectedValueOnce(new Error("Cannot remove the last eligible Access Control manager."));
    const dialog = await review("manager");
    fireEvent.click(within(dialog).getByTestId("button-confirm-management-change"));
    expect(await screen.findByText("Cannot remove the last eligible Access Control manager.")).toBeVisible();
    expect(mocks.grants.manager).toBe(true);
  });
  it("does not enable management editing for a denied user", async () => {
    Object.assign(mocks.state, { allowed: false, mode: "denied", eligibleManagerCount: 1 });
    await boot("reviewer", true);
    expect(screen.getByRole("checkbox", { name: "Management access granted" })).toBeDisabled();
    expect(screen.getByTestId("button-review-management-grant")).toBeDisabled();
    expect(screen.getByText("Management grant editing is unavailable in the current server mode.")).toBeVisible();
    expect(mocks.saveManagement).not.toHaveBeenCalled();
  });
  it("describes parent-category recovery as ready, not missing", async () => {
    Object.assign(mocks.state, { mode: "category_recovery", categoryReady: true, recoveryRoute: "parent_sail_admin" });
    await boot("reviewer", true);
    expect(screen.queryByTestId("management-fallback-warning")).not.toBeInTheDocument();
    expect(screen.queryByText(/not supplied by the parent/i)).not.toBeInTheDocument();
  });
  it("relabels Vessel Crew List Appraisal as 'Crew List Appraisal' with the cross-screen info icon", async () => {
    mocks.menus = [
      { id: 1, muid: "vessel", name: "Vessel", displayName: null, route: "/vessel", parentMenu: null } as any,
      { id: 2, muid: "vappr", name: "Appraisal", displayName: null, route: "/vessel/crew-list/appraisal", parentMenu: "vessel" } as any,
    ];
    await boot("reviewer");
    if (!screen.queryByTestId("text-menu-name-vappr")) {
      const expandBtn = screen.queryByTestId("toggle-menu-vessel");
      if (expandBtn) fireEvent.click(expandBtn);
    }
    const labelCell = await screen.findByTestId("text-menu-name-vappr");
    expect(labelCell).toHaveTextContent("Crew List Appraisal");
    const infoBtn = within(labelCell).getByRole("button", { name: /About Crew List Appraisal permissions/i });
    fireEvent.click(infoBtn);
    expect(within(labelCell).getByRole("tooltip")).toHaveTextContent(
      "Controls the Appraisal column on the Vessel Crew List. The Appraisals top menu has its own rows.",
    );
  });
  it("renders the restructured Vessel display tree with unchanged keys, View-only Crew List Archived, greyed Handover Edit, and cascade", async () => {
    mocks.menus = [
      { id: 1, muid: "v-root", name: "Vessel", displayName: "Vessel", route: "/vessel", parentMenu: null, sortOrder: 1 } as any,
      { id: 2, muid: "v-db", name: "Vessel Database", displayName: "Vessel Database", route: "/vessel/vessel-database", parentMenu: "v-root", sortOrder: 1 } as any,
      { id: 3, muid: "v-crew", name: "Crew List", displayName: "Crew List", route: "/vessel/crew-list", parentMenu: "v-root", sortOrder: 2 } as any,
      { id: 4, muid: "v-arch", name: "Crew List archived", displayName: "Crew List archived", route: "/vessel/crew-list/archived", parentMenu: "v-root", sortOrder: 3 } as any,
      { id: 5, muid: "v-train", name: "Training Matrix", displayName: "Training Matrix", route: "/vessel/training-matrix", parentMenu: "v-root", sortOrder: 4 } as any,
      { id: 6, muid: "v-off", name: "Officer Matrix", displayName: "Officer Matrix", route: "/vessel/officer-matrix", parentMenu: "v-root", sortOrder: 5 } as any,
      { id: 7, muid: "v-plan", name: "Planning", displayName: "Planning", route: "/vessel/planning", parentMenu: "v-root", sortOrder: 6 } as any,
      { id: 8, muid: "v-appr", name: "Appraisal", displayName: "Appraisal", route: "/vessel/crew-list/appraisal", parentMenu: "v-root", sortOrder: 7 } as any,
      { id: 9, muid: "v-ho", name: "Handover", displayName: "Handover", route: "/vessel/crew-list/handover", parentMenu: "v-root", sortOrder: 8 } as any,
      { id: 10, muid: "v-med", name: "Onboard Medical", displayName: "Doctor Visits", route: "/vessel/onboard-medical", parentMenu: "v-root", sortOrder: 50 } as any,
    ];
    await boot("reviewer");
    // Expand Vessel -> Vessel Database -> Crew List if collapsed
    for (const id of ["v-root", "v-db", "v-crew"]) {
      const btn = screen.queryByTestId(`toggle-menu-${id}`);
      if (btn && !screen.queryByTestId(id === "v-root" ? "permission-row-v-db" : id === "v-db" ? "permission-row-v-crew" : "permission-row-v-arch")) {
        fireEvent.click(btn);
      }
    }
    const orderedIds = Array.from(document.querySelectorAll('[data-testid^="permission-row-v-"]')).map(el =>
      el.getAttribute("data-testid")!.replace("permission-row-", ""),
    );
    expect(orderedIds).toEqual(["v-root", "v-db", "v-crew", "v-appr", "v-ho", "v-arch", "v-train", "v-off", "v-plan", "v-med"]);

    // Labels and info icons
    expect(screen.getByTestId("text-menu-name-v-appr")).toHaveTextContent("Crew List Appraisal");
    expect(screen.getByTestId("text-menu-name-v-arch")).toHaveTextContent("Crew List Archived");
    const hoLabel = screen.getByTestId("text-menu-name-v-ho");
    expect(hoLabel).toHaveTextContent("Handover");
    fireEvent.click(within(hoLabel).getByRole("button", { name: /About Handover permissions/i }));
    expect(within(hoLabel).getByRole("tooltip")).toHaveTextContent(
      "Controls the Handover column and handover attachments on the Vessel Crew List.",
    );

    // Crew List Archived is View-only; Handover Edit is greyed out
    const archRow = screen.getByTestId("permission-row-v-arch");
    expect(within(archRow).getByTestId("checkbox-v-arch-canview")).not.toBeDisabled();
    expect(within(archRow).getByTestId("checkbox-v-arch-cancreate")).toBeDisabled();
    expect(within(archRow).getByTestId("checkbox-v-arch-canedit")).toBeDisabled();
    expect(within(archRow).getByTestId("checkbox-v-arch-candelete")).toBeDisabled();

    const hoRow = screen.getByTestId("permission-row-v-ho");
    expect(within(hoRow).getByTestId("checkbox-v-ho-canview")).not.toBeDisabled();
    expect(within(hoRow).getByTestId("checkbox-v-ho-cancreate")).not.toBeDisabled();
    expect(within(hoRow).getByTestId("checkbox-v-ho-canedit")).toBeDisabled();
    expect(within(hoRow).getByTestId("checkbox-v-ho-candelete")).not.toBeDisabled();

    // Cascade markers exist on Vessel, Vessel Database, and Crew List
    expect(screen.getByTestId("cascade-marker-v-root")).toHaveTextContent("All sections match");
    expect(screen.getByTestId("cascade-marker-v-db")).toHaveTextContent("All sections match");
    expect(screen.getByTestId("cascade-marker-v-crew")).toHaveTextContent("All sections match");

    // Ticking Select All on Vessel fills available child actions while respecting View-only and greyed cells
    fireEvent.click(screen.getByTestId("checkbox-select-all-v-root"));
    expect(screen.getByTestId("checkbox-v-arch-canview")).toHaveAttribute("data-state", "checked");
    expect(screen.getByTestId("checkbox-v-arch-cancreate")).toHaveAttribute("data-state", "unchecked");
    expect(screen.getByTestId("checkbox-v-ho-canview")).toHaveAttribute("data-state", "checked");
    expect(screen.getByTestId("checkbox-v-ho-cancreate")).toHaveAttribute("data-state", "checked");
    expect(screen.getByTestId("checkbox-v-ho-canedit")).toHaveAttribute("data-state", "unchecked");
    expect(screen.getByTestId("checkbox-v-ho-candelete")).toHaveAttribute("data-state", "checked");
    // Office role: Doctor Visits gets View only
    expect(screen.getByTestId("checkbox-v-med-canview")).toHaveAttribute("data-state", "checked");
    expect(screen.getByTestId("checkbox-v-med-cancreate")).toHaveAttribute("data-state", "unchecked");

    // Unticking Vessel does NOT auto-untick children
    fireEvent.click(screen.getByTestId("checkbox-v-root-canview"));
    expect(screen.getByTestId("checkbox-v-root-canview")).toHaveAttribute("data-state", "unchecked");
    expect(screen.getByTestId("checkbox-v-crew-canview")).toHaveAttribute("data-state", "checked");
  });

  it("collapses Appraisal sections by default with restriction marker visible and preserves expand state across role switches", async () => {
    mocks.menus = [
      { id: 1, muid: "m-appr", name: "Crewing", displayName: "Appraisals", route: "/", parentMenu: null, sortOrder: 1 } as any,
      { id: 2, muid: "m-appr-all", name: "Appraisals All", displayName: "All", route: "/appraisals/all", parentMenu: "m-appr", sortOrder: 1 } as any,
      { id: 3, muid: "m-rh", name: "Rest Hours", displayName: "Rest Hours", route: "/rest-hours", parentMenu: null, sortOrder: 8 } as any,
      { id: 4, muid: "m-rh-rec", name: "Record", displayName: "Record", route: "/rest-hours/record", parentMenu: "m-rh", sortOrder: 2 } as any,
      { id: 5, muid: "m-rh-lock", name: "RH Lock", displayName: "RH Lock", route: "/rest-hours/record/lock", parentMenu: "m-rh-rec", sortOrder: 4 } as any,
    ];
    mocks.permissions = [
      { id: 1, rauid: "r1", roleId: "reviewer", menuId: "m-appr", canview: true, cancreate: false, canedit: false, candelete: false },
      { id: 2, rauid: "r2", roleId: "reviewer", menuId: "m-appr-all", canview: true, cancreate: true, canedit: true, candelete: false },
      { id: 3, rauid: "r3", roleId: "reviewer", menuId: "m-rh", canview: true, cancreate: false, canedit: false, candelete: false },
      { id: 4, rauid: "r4", roleId: "reviewer", menuId: "m-rh-rec", canview: true, cancreate: true, canedit: false, candelete: false },
      { id: 5, rauid: "r5", roleId: "reviewer", menuId: "m-rh-lock", canview: true, cancreate: false, canedit: false, candelete: false },
    ] as any;
    mocks.appraisalDenials = [{ resource: "appraisal.part_c", action: "view" }];
    try {
      await boot("reviewer");

      // Appraisal sections starts collapsed, showing restriction marker on heading row
      expect(screen.queryByTestId("appraisal-section-row-appraisal.part_c")).toBeNull();
      expect(await screen.findByTestId("appraisal-section-restriction-marker")).toHaveTextContent("1 section restricted");

      // Rest Hours -> Record starts collapsed and shows change marker when child differs
      expect(screen.queryByTestId("permission-row-m-rh-lock")).toBeNull();
      expect(screen.getByTestId("group-change-marker-m-rh-rec")).toHaveTextContent("1 of 1 sections changed");

      // Expand Appraisal sections, then switch role and confirm it stays expanded
      fireEvent.click(screen.getByRole("button", { name: /Appraisal sections/i }));
      const partCRow = screen.getByTestId("appraisal-section-row-appraisal.part_c");
      expect(partCRow).toBeInTheDocument();
      // Partial Select All on Appraisal sections uses the same blue indeterminate style as the rest of the grid
      const partCAll = within(partCRow).getByRole("checkbox", { name: /Part C.*all$/i });
      expect(partCAll).toHaveAttribute("data-state", "indeterminate");
      expect(partCAll.className).toContain("data-[state=indeterminate]:bg-[#52baf3]");
      expect(partCAll.className).toContain("data-[state=indeterminate]:border-[#52baf3]");

      fireEvent.click(screen.getByTestId("role-item-manager"));
      await waitFor(() => expect(screen.getByTestId("selected-role-indicator")).toHaveTextContent("Manager"));
      expect(await screen.findByTestId("appraisal-section-row-appraisal.part_c")).toBeInTheDocument();
    } finally {
      mocks.permissions = [];
      mocks.appraisalDenials = [];
    }
  });
});
