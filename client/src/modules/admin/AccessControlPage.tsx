import { CompanyDocumentBranding } from "@/components/admin/CompanyDocumentBranding";
import { useState, useCallback, useEffect, useMemo, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChevronDown, ChevronRight, Info, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AccessAuditHistory } from "./AccessAuditHistory";
import { useToast } from "@/hooks/use-toast";
import { ScrollArea } from "@/components/ui/scroll-area";
import { CompanyFormsPermissionEditor } from "./CompanyFormsPermissionEditor";
import type { CompanyFormGrants } from "@shared/v2/admin/companyFormPermissions";
import { TrainingCompliancePermissionRow, TrainingCompliancePermissionInfo, TrainingCompliancePolicyDialog } from "@/modules/vessel/components/TrainingComplianceAccessEditors";
import { usePermissions } from "@/contexts/PermissionsContext";
import { adminApiV2 } from "./api/adminApiV2";
import { RecruitmentSectionPermissionEditor } from "./RecruitmentSectionPermissionEditor";
import { AppraisalSectionPermissionEditor } from "./AppraisalSectionPermissionEditor";
import { PromotionSectionPermissionEditor } from "./PromotionSectionPermissionEditor";
import { MedicalSectionPermissionEditor } from "./MedicalSectionPermissionEditor";
import { PersonalSectionPermissionEditor } from "./PersonalSectionPermissionEditor";
import {BriefingSectionPermissionEditor} from "./BriefingSectionPermissionEditor";
import {BRIEFING_ACTIONS,type BriefingDenial,type BriefingRights} from "@shared/crew-briefing-permissions";
import { buildMenuTree, orderTopLevelModules, transformCrewPoolDisplayTree, transformVesselDisplayTree } from "./crewPoolPermissionTree";
import { CascadeParentTools } from "./CascadeParentTools";
import {
  CASCADE_ACTIONS, cascadeCell, cascadeForest, cascadeMarker, cascadeResetChanges,
  cascadeValue, editCascade, flattenCascade, type CascadeAction, type CascadeDraft,
} from "./accessControlCascade";
import type { MenuItemApi, MenuTreeItem } from "./crewPoolPermissionTree";
import { TAB_NAMES,type SectionDenial } from "@shared/recruitment-section-permissions";
import { APPRAISAL_LEGACY_SECTION_MENU_NAMES, type AppraisalSectionDenial } from "@shared/appraisal-section-permissions";
import {
  PROMOTION_LEGACY_SECTION_MENU_NAMES,
  PROMOTION_LEGACY_SECTION_ROUTES,
  type PromotionSectionDenial,
} from "@shared/promotion-section-permissions";
import type { MedicalDenial, MedicalRights } from "@shared/crew-medical-permissions";
import { PERSONAL_ACTIONS, type PersonalDenial, type PersonalRights } from "@shared/crew-personal-permissions";
import {
  useAccessControlMenusV2,
  useAccessControlRolesV2,
  useAccessControlPermissionsV2,
  useRoleCompanyFormGrantsV2,
  useRoleTrainingComplianceGrantV2,
  useSaveCombinedAccessControlPermissionsV2,
} from "./hooks/useAdminV2";

interface Permission {
  canview: boolean;
  cancreate: boolean;
  canedit: boolean;
  candelete: boolean;
}

interface RoleApi {
  id: number;
  ruid: string;
  assignedRole: string;
  roletype: string;
  orderby: number | null;
  isActive: boolean;
  sortOrder: number | null;
}

interface AccessControlState {
  allowed: boolean;
  mode: "management" | "name_bootstrap" | "category_recovery" | "denied";
  eligibleManagerCount: number;
  categoryReady: boolean;
  recoveryRoute: "parent_sail_admin" | "interim_names";
  explicitManagers?: { roleId: string; roleName: string }[];
  currentRoleId?: string | null;
}


interface PermissionApi {
  id: number;
  rauid: string;
  canview: boolean;
  cancreate: boolean;
  canedit: boolean;
  candelete: boolean;
  menuId: string;
  roleId: string;
}

const PERMISSION_KEYS: (keyof Permission)[] = ["canview", "cancreate", "canedit", "candelete"];
const PERMISSION_LABELS: Record<keyof Permission, string> = {
  canview: "View",
  cancreate: "Create",
  canedit: "Edit",
  candelete: "Delete",
};

const LOCK_ACTION_MENUS = new Set(["rh lock", "rh unlock", "da lock / unlock"]);
const LOCK_ACTION_DISABLED_KEYS = new Set<keyof Permission>(["canedit", "candelete"]);

const CP_FORM_SECTION_MENUS = new Set([
  "cp dashboard", "cp travel id documents", "cp training certificates",
  "cp sea service", "cp medical"
]);
const CP_FORM_DISABLED_KEYS = new Set<keyof Permission>(["candelete"]);

const VIEW_ONLY_SECTION_MENUS = new Set([
  "pm criteria review", "pm approval", "pm execution",
  "ap seafarer info", "ap start info", "ap competence", "ap behavioural",
  "ap training needs", "ap summary", "ap office review",
  // Phase 1 RBAC additions (view-only until Phase 2 wires Create/Edit/Delete)
  "dashboard",
  "training & ret.", "training", "retention", "kpis",
  "crew list archived"
]);
const VIEW_ONLY_DISABLED_KEYS = new Set<keyof Permission>(["cancreate", "canedit", "candelete"]);

const EMPTY_PERMISSIONS: PermissionApi[] = [];

function DisplayOnlyInfo({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const tooltipId = `display-only-info-${id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;

  return (
    <span className="group/display-info relative inline-flex shrink-0">
      <button
        type="button"
        aria-label="Why this section is not configurable"
        aria-describedby={tooltipId}
        aria-expanded={open}
        aria-controls={tooltipId}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => {
          if (event.key === "Escape") setOpen(false);
        }}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-gray-500 outline-none transition-colors hover:bg-sky-100 hover:text-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600"
      >
        <Info aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        className={`absolute left-0 top-full z-30 mt-1 w-[min(22rem,85vw)] rounded border border-gray-300 bg-white px-3 py-2 text-left text-[11px] font-normal leading-4 text-gray-700 shadow-lg ${
          open ? "block" : "hidden group-hover/display-info:block group-focus-within/display-info:block"
        }`}
      >
        Inherits Crew Database. Independent control coming in a later release.
      </span>
    </span>
  );
}

function GridRowInfo({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const tooltipId = `grid-row-info-${id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;

  return (
    <span className="group/grid-row-info relative inline-flex shrink-0">
      <button
        type="button"
        aria-label={`About ${label} permissions`}
        aria-describedby={tooltipId}
        aria-expanded={open}
        aria-controls={tooltipId}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => {
          if (event.key === "Escape") setOpen(false);
        }}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-gray-500 outline-none transition-colors hover:bg-sky-100 hover:text-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600"
      >
        <Info aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        className={`absolute left-0 top-full z-30 mt-1 w-[min(22rem,85vw)] rounded border border-gray-300 bg-white px-3 py-2 text-left text-[11px] font-normal leading-4 text-gray-700 shadow-lg ${
          open ? "block" : "hidden group-hover/grid-row-info:block group-focus-within/grid-row-info:block"
        }`}
      >
        {children}
      </span>
    </span>
  );
}

export default function AccessControlPage() {
  const { toast, dismiss } = useToast();
  const { accessControlManagement } = usePermissions();
  const queryClient = useQueryClient();
  const [selectedRoleUuid, setSelectedRoleUuid] = useState<string | null>(null);
  const [managementOpen, setManagementOpen] = useState(false);
  const [managementRoleUuid, setManagementRoleUuid] = useState<string | null>(null);
  const [managementDraft, setManagementDraft] = useState(false);
  const [managementError, setManagementError] = useState("");
  const [managementConfirmation, setManagementConfirmation] = useState<{
    roleUuid: string;
    roleName: string;
    allowed: boolean;
  } | null>(null);
  const [localPermissions, setLocalPermissions] = useState<Record<string, Permission>>({});
  const [menuPermissionsRoleUuid, setMenuPermissionsRoleUuid] = useState<string | null>(null);
  const [companyFormGrants, setCompanyFormGrants] = useState<CompanyFormGrants | null>(null);
  const [companyFormGrantsRoleUuid, setCompanyFormGrantsRoleUuid] = useState<string | null>(null);
  const [trainingComplianceAllowed, setTrainingComplianceAllowed] = useState(false);
  const [trainingComplianceRoleUuid, setTrainingComplianceRoleUuid] = useState<string | null>(null);
  const [kpiTargetsAllowed, setKpiTargetsAllowed] = useState(false);
  const [kpiTargetsRoleUuid, setKpiTargetsRoleUuid] = useState<string | null>(null);
  const [expandedMenus, setExpandedMenus] = useState<Set<string> | null>(null);
  const [expandedSectionGroups, setExpandedSectionGroups] = useState<Set<string>>(() => new Set());
  const toggleSectionGroup = useCallback((groupKey: string) => {
    setExpandedSectionGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  }, []);
  const [isDirty, setIsDirty] = useState(false);
  const [roleChangeRequest, setRoleChangeRequest] = useState<string | null>(null);
  const [combinedSaveError, setCombinedSaveError] = useState("");
  const [sectionDenials,setSectionDenials]=useState<SectionDenial[]|null>(null);
  const [sectionRole,setSectionRole]=useState<string|null>(null);
  const [medicalSectionDenials,setMedicalSectionDenials]=useState<MedicalDenial[]|null>(null);
  const [medicalRole,setMedicalRole]=useState<string|null>(null);
  const [briefingDenials,setBriefingDenials]=useState<BriefingDenial[]|null>(null);
  const [briefingRole,setBriefingRole]=useState<string|null>(null);
  const [personalSectionDenials,setPersonalSectionDenials]=useState<PersonalDenial[]|null>(null);
  const [personalRole,setPersonalRole]=useState<string|null>(null);
  const [appraisalSectionDenials, setAppraisalSectionDenials] = useState<AppraisalSectionDenial[] | null>(null);
  const [appraisalRole, setAppraisalRole] = useState<string | null>(null);
  const [promotionSectionDenials, setPromotionSectionDenials] = useState<PromotionSectionDenial[] | null>(null);
  const [promotionRole, setPromotionRole] = useState<string | null>(null);
  const [protectedCascadeCells, setProtectedCascadeCells] = useState<Set<string>>(new Set());
  const [resetCascadeId, setResetCascadeId] = useState<string | null>(null);

  const { data: menusData = [], isLoading: menusLoading } = useAccessControlMenusV2();
  const { data: rolesData = [], isLoading: rolesLoading } = useAccessControlRolesV2();
  const permissionsQuery = useAccessControlPermissionsV2(selectedRoleUuid);
  const { data: permissionsData = EMPTY_PERMISSIONS, isLoading: permissionsLoading } = permissionsQuery;
  const companyFormsQuery = useRoleCompanyFormGrantsV2(selectedRoleUuid);
  const saveCombinedMutation = useSaveCombinedAccessControlPermissionsV2();
  const stateQuery = useQuery<AccessControlState>({
    queryKey: ["/api/v2/admin/access-control/state"],
    queryFn: () => adminApiV2.getAccessControlState(),
  });
  const sectionQuery=useQuery({
    queryKey:[`/api/v2/admin/access-control/roles/${selectedRoleUuid}/recruitment-sections`],
    enabled:!!selectedRoleUuid&&!!stateQuery.data?.allowed,
    queryFn:()=>adminApiV2.getRecruitmentSections(selectedRoleUuid!),
  });
  const briefingQuery=useQuery({
    queryKey:[`/api/v2/admin/access-control/roles/${encodeURIComponent(selectedRoleUuid??"")}/briefing-section`],
    enabled:!!selectedRoleUuid&&!!stateQuery.data?.allowed,
    queryFn:()=>adminApiV2.getBriefingSection(selectedRoleUuid!),
  });
  const personalSectionQuery = useQuery({
    queryKey: [`/api/v2/admin/access-control/roles/${encodeURIComponent(selectedRoleUuid ?? "")}/personal-section`],
    enabled: !!selectedRoleUuid && !!stateQuery.data?.allowed,
    queryFn: () => adminApiV2.getPersonalSection(selectedRoleUuid!),
  });
  const appraisalSectionsQuery = useQuery({
    queryKey: [`/api/v2/admin/access-control/roles/${encodeURIComponent(selectedRoleUuid ?? "")}/appraisal-sections`],
    enabled: !!selectedRoleUuid && !!stateQuery.data?.allowed,
    queryFn: () => adminApiV2.getAppraisalSections(selectedRoleUuid!),
  });
  const promotionSectionsQuery = useQuery({
    queryKey: [`/api/v2/admin/access-control/roles/${encodeURIComponent(selectedRoleUuid ?? "")}/promotion-sections`],
    enabled: !!selectedRoleUuid && !!stateQuery.data?.allowed,
    queryFn: () => adminApiV2.getPromotionSections(selectedRoleUuid!),
  });
  useEffect(() => {
    if (!isDirty && promotionSectionsQuery.data && selectedRoleUuid && promotionRole !== selectedRoleUuid) {
      setPromotionSectionDenials(promotionSectionsQuery.data.denies);
      setPromotionRole(selectedRoleUuid);
    }
  }, [isDirty, promotionSectionsQuery.data, selectedRoleUuid, promotionRole]);
  useEffect(() => {
    if (!isDirty && appraisalSectionsQuery.data && selectedRoleUuid && appraisalRole !== selectedRoleUuid) {
      setAppraisalSectionDenials(appraisalSectionsQuery.data.denies);
      setAppraisalRole(selectedRoleUuid);
    }
  }, [isDirty, appraisalSectionsQuery.data, selectedRoleUuid, appraisalRole]);
  useEffect(() => {
    if (!isDirty && personalSectionQuery.data && selectedRoleUuid && personalRole !== selectedRoleUuid) {
      setPersonalSectionDenials(personalSectionQuery.data.denies);
      setPersonalRole(selectedRoleUuid);
    }
  }, [isDirty, personalSectionQuery.data, selectedRoleUuid, personalRole]);
  useEffect(()=>{
    if(!isDirty&&briefingQuery.data&&selectedRoleUuid&&briefingRole!==selectedRoleUuid){
      setBriefingDenials(briefingQuery.data.denies);setBriefingRole(selectedRoleUuid);
    }
  },[isDirty,briefingQuery.data,selectedRoleUuid,briefingRole]);
  const medicalSectionsQuery = useQuery<{
    source: MedicalRights;
    denies: MedicalDenial[];
    fitness: MedicalRights;
    clinical: MedicalRights;
    doctorVisits: MedicalRights;
    operationalFitnessSource: boolean;
  }>({
    queryKey: [`/api/v2/admin/access-control/roles/${encodeURIComponent(selectedRoleUuid ?? "")}/medical-sections`],
    enabled: !!selectedRoleUuid && !!stateQuery.data?.allowed,
    queryFn: () => adminApiV2.getMedicalSections(selectedRoleUuid!),
  });
  useEffect(()=>{
    if(!isDirty&&sectionQuery.data&&selectedRoleUuid){
      setSectionDenials(sectionQuery.data.denies);setSectionRole(selectedRoleUuid);
    }
  },[sectionQuery.data,selectedRoleUuid,isDirty]);
  useEffect(() => {
    if (!isDirty && medicalSectionsQuery.data && selectedRoleUuid && medicalRole !== selectedRoleUuid) {
      setMedicalSectionDenials(medicalSectionsQuery.data.denies);
      setMedicalRole(selectedRoleUuid);
    }
  }, [medicalSectionsQuery.data, selectedRoleUuid, medicalRole, isDirty]);
  const trainingComplianceQuery = useRoleTrainingComplianceGrantV2(selectedRoleUuid, {
    enabled: !!stateQuery.data?.allowed,
  });
  const kpiTargetsQuery = useQuery<{ allowed: boolean }>({
    queryKey: [`/api/v2/admin/access-control/roles/${selectedRoleUuid}/kpi-targets`],
    queryFn: async () => {
      const response = await fetch(`/api/v2/admin/access-control/roles/${encodeURIComponent(selectedRoleUuid!)}/kpi-targets`);
      if (!response.ok) throw new Error("Unable to load KPI permission.");
      return response.json();
    },
    enabled: !!selectedRoleUuid && !!stateQuery.data?.allowed,
  });
  const roleManagementUrl = managementRoleUuid
    ? `/api/v2/admin/access-control/roles/${encodeURIComponent(managementRoleUuid)}/management`
    : "";
  const managementQuery = useQuery<{ allowed: boolean }>({
    queryKey: [roleManagementUrl],
    queryFn: () => adminApiV2.getRoleManagementGrant(managementRoleUuid!),
    enabled: managementOpen && !!managementRoleUuid,
  });
  const saveManagementMutation = useMutation({
    mutationFn: ({ roleUuid, allowed }: { roleUuid: string; roleName: string; allowed: boolean }) =>
      adminApiV2.saveRoleManagementGrant(roleUuid, allowed),
    onSuccess: async (_data, variables) => {
      setManagementError("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [`/api/v2/admin/access-control/roles/${encodeURIComponent(variables.roleUuid)}/management`] }),
        queryClient.invalidateQueries({ queryKey: ["/api/v2/admin/access-control/state"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/v2/admin/access-control/audit"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/v2/admin/access-control/my-permissions"] }),
      ]);
      toast({ title: "Management grant saved", description: `Updated management access for “${variables.roleName}”.` });
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : "Unable to save management access.";
      setManagementError(message);
    },
  });

  useEffect(() => {
    if (rolesData.length > 0 && !selectedRoleUuid) {
      setSelectedRoleUuid(rolesData[0].ruid);
    }
  }, [rolesData, selectedRoleUuid]);

  useEffect(() => {
    if (menusData.length > 0 && expandedMenus === null) {
      // Keep top-level module rows and Vessel screen rows expanded by default,
      // while form-breakdown groups (Crew Database parts, F, H, Rest Hours -> Record)
      // start collapsed until the user expands them.
      const expanded = new Set<string>(
        (menusData as MenuItemApi[])
          .filter(m => !m.parentMenu)
          .filter(m => (menusData as MenuItemApi[]).some(c => c.parentMenu === m.muid))
          .map(m => m.muid)
      );
      for (const m of menusData as MenuItemApi[]) {
        const route = m.route?.trim().toLowerCase() ?? "";
        const name = m.name.trim().toLowerCase();
        if (
          route === "/vessel/vessel-database" ||
          route === "/vessel/crew-list" ||
          name === "vessel database" ||
          name === "crew list"
        ) {
          expanded.add(m.muid);
        }
      }
      setExpandedMenus(expanded);
    }
  }, [menusData, expandedMenus]);

  useEffect(() => {
    if (!isDirty && !permissionsLoading && !permissionsQuery.isError && selectedRoleUuid && permissionsQuery.data && Array.isArray(permissionsData)) {
      const permMap: Record<string, Permission> = {};
      for (const p of permissionsData as PermissionApi[]) {
        permMap[p.menuId] = {
          canview: p.canview,
          cancreate: p.cancreate,
          canedit: p.canedit,
          candelete: p.candelete,
        };
      }
      setLocalPermissions(permMap);
      setMenuPermissionsRoleUuid(selectedRoleUuid);
    }
  }, [permissionsData, isDirty, permissionsLoading, permissionsQuery.isError, selectedRoleUuid]);

  useEffect(() => {
    if (!isDirty && companyFormsQuery.data?.grants) {
      setCompanyFormGrants(companyFormsQuery.data.grants);
      setCompanyFormGrantsRoleUuid(selectedRoleUuid);
    }
  }, [companyFormsQuery.data, isDirty, selectedRoleUuid]);

  useEffect(() => {
    if (!isDirty && trainingComplianceQuery.data && selectedRoleUuid) {
      setTrainingComplianceAllowed(trainingComplianceQuery.data.allowed);
      setTrainingComplianceRoleUuid(selectedRoleUuid);
    }
  }, [trainingComplianceQuery.data, isDirty, selectedRoleUuid]);

  useEffect(() => {
    if (managementQuery.data) setManagementDraft(managementQuery.data.allowed);
  }, [managementQuery.data]);
  useEffect(() => {
    if (!isDirty && kpiTargetsQuery.data && selectedRoleUuid) {
      setKpiTargetsAllowed(kpiTargetsQuery.data.allowed);
      setKpiTargetsRoleUuid(selectedRoleUuid);
    }
  }, [kpiTargetsQuery.data, isDirty, selectedRoleUuid]);

  const menuTree = useMemo(
    () => orderTopLevelModules(transformVesselDisplayTree(transformCrewPoolDisplayTree(buildMenuTree(menusData as MenuItemApi[])))),
    [menusData],
  );
  const allMenuMuids = useMemo(() => (menusData as MenuItemApi[]).map(m => m.muid), [menusData]);
  const crewDatabaseMenuId = useMemo(() => (menusData as MenuItemApi[])
    .find(menu => menu.name.trim().toLowerCase() === "crew database")?.muid, [menusData]);

  const selectedRole = useMemo(
    () => (rolesData as RoleApi[]).find(r => r.ruid === selectedRoleUuid),
    [rolesData, selectedRoleUuid]
  );
  const isVesselClassifiedRole = selectedRole?.roletype.trim().toLowerCase() === "ship" ||
    selectedRole?.roletype.trim().toLowerCase() === "vessel";
  const cascadeRoots = useMemo(() => cascadeForest(menuTree), [menuTree]);
  const cascadeNodes = useMemo(() => flattenCascade(cascadeRoots), [cascadeRoots]);
  const cascadeOptions = {
    vessel: !!isVesselClassifiedRole,
    operationalFitness: !!medicalSectionsQuery.data?.operationalFitnessSource,
  };
  const cascadeDraft: CascadeDraft = {
    menus: localPermissions, recruitment: sectionDenials ?? [],
    medical: medicalSectionDenials ?? [], briefing: briefingDenials ?? [], personal: personalSectionDenials ?? [],
  };
  const applyCascadeDraft = (result: ReturnType<typeof editCascade>) => {
    setLocalPermissions(result.draft.menus);
    setSectionDenials(result.draft.recruitment);
    setMedicalSectionDenials(result.draft.medical as MedicalDenial[]);
    setBriefingDenials(result.draft.briefing as BriefingDenial[]);
    setPersonalSectionDenials((result.draft.personal ?? []) as PersonalDenial[]);
    setProtectedCascadeCells(result.protectedCells);
    setIsDirty(true);
    setCombinedSaveError("");
  };
  const editScopedMenu = (id: string, actions: readonly CascadeAction[], checked: boolean) =>
    applyCascadeDraft(editCascade(cascadeRoots, cascadeDraft, cascadeOptions, id, actions, checked, protectedCascadeCells));
  const protectSectionEdits = (before: { resource: string; action: CascadeAction }[],
    after: { resource: string; action: CascadeAction }[]) => {
    const cells = new Set(protectedCascadeCells);
    for (const row of [...before, ...after]) {
      const matches = (item: typeof row) => item.resource === row.resource && item.action === row.action;
      if (before.some(matches) !== after.some(matches)) cells.add(cascadeCell(row.resource, row.action));
    }
    setProtectedCascadeCells(cells);
  };
  const resetPreview = resetCascadeId
    ? editCascade(cascadeRoots, cascadeDraft, cascadeOptions, resetCascadeId, CASCADE_ACTIONS, false, protectedCascadeCells, true)
    : null;
  const resetChanges = resetPreview ? cascadeResetChanges(cascadeRoots, cascadeDraft, resetPreview.draft) : [];
  const recruitmentNode = cascadeNodes.find(node => node.menuName === "recruitment");
  const databaseNode = cascadeNodes.find(node => node.menuName === "crew database");
  const poolNode = cascadeNodes.find(node => node.menuName === "crew pool");
  const recruitmentEmpty = recruitmentNode && localPermissions[recruitmentNode.id]?.canview &&
    !flattenCascade(recruitmentNode.children).some(node => node.kind === "menu" &&
      TAB_NAMES.some(tab => tab.toLowerCase() === node.menuName) && localPermissions[node.id]?.canview);
  const databaseEmpty = databaseNode && poolNode && localPermissions[poolNode.id]?.canview &&
    localPermissions[databaseNode.id]?.canview && !flattenCascade(databaseNode.children).some(node =>
      node.children.length === 0 && node.kind !== "heading" && node.kind !== "mirror" &&
      (node.kind !== "medical" || !!localPermissions[node.source ?? ""]?.canview) &&
      cascadeValue(node, "view", cascadeDraft, cascadeRoots, cascadeOptions));
  const medicalSourceRights = useMemo(() => {
    const cpMenu = (menusData as MenuItemApi[]).find(menu =>
      menu.name.trim().toLowerCase() === "cp medical" ||
      menu.displayName?.trim().toLowerCase() === "cp medical"
    );
    const fallback = medicalSectionsQuery.data?.source;
    if (cpMenu && menuPermissionsRoleUuid === selectedRoleUuid) {
      const grant = localPermissions[cpMenu.muid];
      return {
        view: !!grant?.canview,
        create: !!grant?.cancreate,
        edit: !!grant?.canedit,
        delete: !!grant?.candelete,
      };
    }
    return fallback ?? { view: false, create: false, edit: false, delete: false };
  }, [menusData, medicalSectionsQuery.data, menuPermissionsRoleUuid, selectedRoleUuid, localPermissions]);
  const vesselSummarySource = useMemo(() => {
    const menus = menusData as MenuItemApi[];
    const viewMenu = menus.find(menu => /^(vessel|vessel view)$/.test(menu.name.trim().toLowerCase()) ||
      /^(vessel|vessel view)$/.test((menu.displayName ?? "").trim().toLowerCase()));
    const databaseMenu = menus.find(menu => /vessel database/.test(menu.name.trim().toLowerCase()) ||
      /vessel database/.test((menu.displayName ?? "").trim().toLowerCase()));
    return !!viewMenu && !!databaseMenu && menuPermissionsRoleUuid === selectedRoleUuid &&
      !!localPermissions[viewMenu.muid]?.canview && !!localPermissions[databaseMenu.muid]?.canview;
  }, [menusData, menuPermissionsRoleUuid, selectedRoleUuid, localPermissions]);
  const managementRole = (rolesData as RoleApi[]).find(r => r.ruid === managementRoleUuid);
  const openManagement = () => {
    setManagementRoleUuid(selectedRoleUuid);
    setManagementDraft(false);
    setManagementError("");
    setManagementOpen(true);
    if (selectedRoleUuid) {
      const cached = queryClient.getQueryData<{ allowed: boolean }>([
        `/api/v2/admin/access-control/roles/${encodeURIComponent(selectedRoleUuid)}/management`,
      ]);
      if (cached) setManagementDraft(cached.allowed);
    }
  };
  const explicitManagers = Array.isArray(stateQuery.data?.explicitManagers)
    ? stateQuery.data.explicitManagers
    : undefined;

  const applyRoleSelection = useCallback((ruid: string) => {
    setSelectedRoleUuid(ruid);
    setIsDirty(false);
    setCompanyFormGrants(null);
    setCompanyFormGrantsRoleUuid(null);
    setTrainingComplianceAllowed(false);
    setTrainingComplianceRoleUuid(null);
    setKpiTargetsAllowed(false);
    setKpiTargetsRoleUuid(null);
    setCombinedSaveError("");
    setRoleChangeRequest(null);
    setMedicalSectionDenials(null);
    setMedicalRole(null);
    setBriefingRole(null);
    setBriefingDenials(null);
    setPersonalSectionDenials(null);
    setPersonalRole(null);
    setAppraisalSectionDenials(null);
    setAppraisalRole(null);
    setPromotionSectionDenials(null);
    setPromotionRole(null);
    setProtectedCascadeCells(new Set());
    setResetCascadeId(null);
  }, []);

  const handleRoleSelect = useCallback((ruid: string) => {
    if (ruid === selectedRoleUuid || saveCombinedMutation.isPending) return;
    if (isDirty) {
      setRoleChangeRequest(ruid);
      return;
    }
    applyRoleSelection(ruid);
  }, [selectedRoleUuid, saveCombinedMutation.isPending, isDirty, applyRoleSelection]);

  const toggleExpand = useCallback((menuId: string) => {
    setExpandedMenus((prev) => {
      const next = new Set(prev ?? []);
      if (next.has(menuId)) {
        next.delete(menuId);
      } else {
        next.add(menuId);
      }
      return next;
    });
  }, []);

  const handlePermissionChange = useCallback(
    (menuMuid: string, permKey: keyof Permission, checked: boolean) => {
      if (cascadeNodes.some(node => node.id === menuMuid)) {
        editScopedMenu(menuMuid, [permKey.slice(3) as CascadeAction], checked);
        return;
      }
      setLocalPermissions((prev) => ({
        ...prev,
        [menuMuid]: {
          ...(prev[menuMuid] ?? { canview: false, cancreate: false, canedit: false, candelete: false }),
          [permKey]: checked,
        },
      }));
      setIsDirty(true);
      setCombinedSaveError("");
    },
    [cascadeNodes, cascadeRoots, cascadeDraft, cascadeOptions, protectedCascadeCells]
  );

  const handleSelectAll = useCallback(
    (menuMuid: string, checked: boolean, restricted = false, noDelete = false, viewOnly = false, viewAndEditOnly = false, noEdit = false) => {
      if (cascadeNodes.some(node => node.id === menuMuid)) {
        editScopedMenu(menuMuid, CASCADE_ACTIONS, checked);
        return;
      }
      setLocalPermissions((prev) => ({
        ...prev,
        [menuMuid]: {
          canview: checked,
          cancreate: (viewOnly || viewAndEditOnly) ? false : checked,
          canedit: (restricted || viewOnly || noEdit) ? false : checked,
          candelete: (restricted || noDelete || viewOnly || viewAndEditOnly) ? false : checked,
        },
      }));
      setIsDirty(true);
      setCombinedSaveError("");
    },
    [cascadeNodes, cascadeRoots, cascadeDraft, cascadeOptions, protectedCascadeCells]
  );

  const handleSave = useCallback(async () => {
    if(sectionRole!==selectedRoleUuid||!sectionDenials||sectionQuery.isFetching||sectionQuery.isError)return;
    if (medicalRole !== selectedRoleUuid || !medicalSectionDenials || medicalSectionsQuery.isFetching || medicalSectionsQuery.isError) return;
    if(briefingRole!==selectedRoleUuid||!briefingDenials||briefingQuery.isFetching||briefingQuery.isError)return;
    if (personalRole !== selectedRoleUuid || !personalSectionDenials || personalSectionQuery.isFetching || personalSectionQuery.isError) return;
    if (kpiTargetsRoleUuid !== selectedRoleUuid || !kpiTargetsQuery.data || kpiTargetsQuery.isFetching || kpiTargetsQuery.isError) return;
    if (!selectedRoleUuid || menuPermissionsRoleUuid !== selectedRoleUuid || !companyFormGrants || companyFormGrantsRoleUuid !== selectedRoleUuid ||
      trainingComplianceRoleUuid !== selectedRoleUuid || !trainingComplianceQuery.data ||
      permissionsLoading || permissionsQuery.isFetching || permissionsQuery.isError ||
      companyFormsQuery.isLoading || companyFormsQuery.isFetching || companyFormsQuery.isError ||
      trainingComplianceQuery.isLoading || trainingComplianceQuery.isFetching || trainingComplianceQuery.isError ||
      saveCombinedMutation.isPending) return;

    const permissions = allMenuMuids.map((muid) => ({
      menuId: muid,
      canview: localPermissions[muid]?.canview ?? false,
      cancreate: localPermissions[muid]?.cancreate ?? false,
      canedit: localPermissions[muid]?.canedit ?? false,
      candelete: localPermissions[muid]?.candelete ?? false,
    }));

    setCombinedSaveError("");
    dismiss();
    try {
      await saveCombinedMutation.mutateAsync({
        ruid: selectedRoleUuid,
        permissions,
        companyFormGrants,
        trainingComplianceAllowed,
        kpiTargetsAllowed,
        recruitmentSectionDenials:sectionDenials,
        medicalSectionDenials,
        briefingSectionDenials:briefingDenials,
        personalSectionDenials,
        appraisalSectionDenials: appraisalSectionDenials ?? undefined,
        promotionSectionDenials: promotionSectionDenials ?? undefined,
      });
    } catch (error) {
      // A transport failure can lose a successful response after commit.
      setCombinedSaveError(error instanceof Error && /^[45]\d\d:/.test(error.message)
        ? "None of the permission changes were saved. Please retry."
        : "Unable to confirm the save. Your edits are kept; retry. All permission groups are saved together, never partly.");
      return;
    }
    setProtectedCascadeCells(new Set());
    setIsDirty(false);
    await briefingQuery.refetch();
    await personalSectionQuery.refetch();
    await sectionQuery.refetch();
    await appraisalSectionsQuery.refetch();
    await promotionSectionsQuery.refetch();
    await Promise.all([permissionsQuery.refetch(), companyFormsQuery.refetch(), trainingComplianceQuery.refetch(), kpiTargetsQuery.refetch(), medicalSectionsQuery.refetch()]);
    toast({
      title: "Changes Saved",
      description: `Permissions for "${selectedRole?.assignedRole}" have been saved successfully.`,
    });
  }, [briefingRole,briefingDenials,briefingQuery,personalRole,personalSectionDenials,personalSectionQuery,appraisalRole,appraisalSectionDenials,appraisalSectionsQuery,promotionRole,promotionSectionDenials,promotionSectionsQuery,sectionRole,sectionDenials,sectionQuery,medicalRole,medicalSectionDenials,medicalSectionsQuery,selectedRoleUuid, menuPermissionsRoleUuid, companyFormGrants, companyFormGrantsRoleUuid, trainingComplianceRoleUuid,
    trainingComplianceAllowed, trainingComplianceQuery, permissionsLoading, permissionsQuery,
    companyFormsQuery, saveCombinedMutation, allMenuMuids, localPermissions, toast, dismiss, selectedRole,
    kpiTargetsRoleUuid, kpiTargetsQuery, kpiTargetsAllowed]);

  const renderMenuRow = (item: MenuTreeItem, depth: number = 0) => {
    const cascadeNode = cascadeNodes.find(node => node.id === item.muid && node.kind === "menu" && node.children.length > 0);
    const isCrewPoolMedical = item.name.trim().toLowerCase() === "cp medical";
    const hasChildren = item.children.length > 0 || isCrewPoolMedical;
    if(item.displayOnly==="briefing")return <div key={item.muid}>
      {briefingQuery.isError&&<div role="alert">Unable to verify G permissions. <button onClick={()=>briefingQuery.refetch()}>Retry</button></div>}
      <BriefingSectionPermissionEditor
        depth={depth}
        source={Object.fromEntries(BRIEFING_ACTIONS.map(a=>[a,!!localPermissions[crewDatabaseMenuId??""]?.[`can${a}` as keyof Permission]])) as BriefingRights}
        denies={briefingDenials??[]} ready={briefingRole===selectedRoleUuid&&briefingDenials!==null&&!briefingQuery.isFetching&&!briefingQuery.isError}
        disabled={grantControlsDisabled} vessel={["ship","vessel"].includes(selectedRole?.roletype.trim().toLowerCase()??"")}
        onChange={next=>{protectSectionEdits(briefingDenials??[],next);setBriefingDenials(next);setIsDirty(true);setCombinedSaveError("");}}/>
    </div>;
    if (item.displayOnly === "personal") return <div key={item.muid}>
      {personalSectionQuery.isError ? (
        <div className="border-b border-gray-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert" data-testid="personal-sections-load-error">
          <span>Personal section permissions could not be loaded. Existing denials are being preserved; saving is unavailable until they load.</span>
          <button className="ml-2 underline" onClick={() => personalSectionQuery.refetch()}>Retry</button>
        </div>
      ) : personalRole !== selectedRoleUuid || !personalSectionDenials || personalSectionQuery.isLoading || personalSectionQuery.isFetching ? (
        <div className="space-y-2 border-b border-gray-200 px-4 py-3" role="status" aria-label="Loading Personal section permissions" data-testid="personal-sections-loading">
          <div className="h-3 w-32 animate-pulse rounded bg-gray-100" />
          <div className="h-8 animate-pulse rounded bg-gray-100" />
        </div>
      ) : (
        <PersonalSectionPermissionEditor
          depth={depth}
          source={Object.fromEntries(PERSONAL_ACTIONS.map(action => [
            action,!!localPermissions[crewDatabaseMenuId??""]?.[`can${action}` as keyof Permission],
          ])) as PersonalRights}
          denies={personalSectionDenials}
          ready={personalRole === selectedRoleUuid && !personalSectionQuery.isFetching && !personalSectionQuery.isError}
          disabled={grantControlsDisabled}
          vessel={!!isVesselClassifiedRole}
          onChange={next => {
            protectSectionEdits(personalSectionDenials ?? [], next);
            setPersonalSectionDenials(next);
            setIsDirty(true);
            setCombinedSaveError("");
          }}
        />
      )}
    </div>;
    const isDisplayPlaceholder = item.displayOnly === "placeholder";
    const isDisplayGroup = item.displayOnly === "group";
    const isExpanded = expandedMenus?.has(item.muid) ?? false;
    const selectedRoleType = selectedRole?.roletype.trim().toLowerCase();
    const isOnboardMedical = item.name.trim().toLowerCase() === "onboard medical" ||
      item.displayName?.trim().toLowerCase() === "onboard medical";
    const isOfficeOnlyMedical = isOnboardMedical &&
      selectedRoleType !== "ship" && selectedRoleType !== "vessel";
    const isLockMenu = LOCK_ACTION_MENUS.has(item.name.toLowerCase());
    const isCpFormMenu = CP_FORM_SECTION_MENUS.has(item.name.toLowerCase());
    const isViewOnlyMenu = VIEW_ONLY_SECTION_MENUS.has(item.name.toLowerCase());
    const isTerminatedMenu = item.name.toLowerCase() === "terminated";
    const cpCrossScreenInfo: Record<string, string> = {
      "cp dashboard": "Also shown in Promotions (review/checklist) and Management Dashboard (rank history). Those screens have their own rows.",
      "cp travel id documents": "Also shown in Vessel → Crew List and Vessel → Planning (expiry). Those screens have their own rows.",
      "cp training certificates": "Also shown in Vessel → Crew List (expiry), Training Matrix, Officer Matrix and Planning. Controlled by those screens' rows.",
      "cp sea service": "Also shown in Vessel → Officer Matrix and Planning. Controlled by those screens' rows.",
    };
    const menuRoute = (menusData as MenuItemApi[]).find((m) => m.muid === item.muid)?.route?.trim().toLowerCase();
    const isVesselCrewListAppraisal = menuRoute === "/vessel/crew-list/appraisal";
    const isVesselCrewListArchived = menuRoute === "/vessel/crew-list/archived";
    const isVesselHandover = menuRoute === "/vessel/crew-list/handover";
    const rowDisplayLabel = isVesselCrewListAppraisal
      ? "Crew List Appraisal"
      : isVesselCrewListArchived
        ? "Crew List Archived"
        : (item.displayName || item.name);
    const crossScreenHelp = isVesselCrewListAppraisal
      ? "Controls the Appraisal column on the Vessel Crew List. The Appraisals top menu has its own rows."
      : isVesselCrewListArchived
        ? "Controls the Show Archived toggle and archived crew rows on the Vessel Crew List."
        : isVesselHandover
          ? "Controls the Handover column and handover attachments on the Vessel Crew List."
          : cpCrossScreenInfo[item.name.trim().toLowerCase()];
    const perms = localPermissions[isDisplayPlaceholder ? crewDatabaseMenuId ?? "" : item.muid] || {
      canview: false,
      cancreate: false,
      canedit: false,
      candelete: false,
    };
    const allSelected = isDisplayGroup ? false : isOfficeOnlyMedical ? perms.canview : isTerminatedMenu ? perms.canview && perms.canedit : isViewOnlyMenu
      ? perms.canview
      : isVesselHandover
        ? perms.canview && perms.cancreate && perms.candelete
        : isLockMenu
          ? perms.canview && perms.cancreate
          : isCpFormMenu
            ? perms.canview && perms.cancreate && perms.canedit
            : perms.canview && perms.cancreate && perms.canedit && perms.candelete;
    const someSelected = isDisplayGroup || isOfficeOnlyMedical ? false : isTerminatedMenu ? !allSelected && (perms.canview || perms.canedit) : isVesselHandover ? !allSelected && (perms.canview || perms.cancreate || perms.candelete) : !allSelected && (perms.canview || (!isViewOnlyMenu && (perms.cancreate || (!isLockMenu && (perms.canedit || (!isCpFormMenu && perms.candelete))))));

    // Compact change marker for collapsible sub-groups (depth > 0) that do not have
    // CascadeParentTools (e.g., Crew Database H — Internal comments, and Rest Hours -> Record).
    let collapsedGroupChangeMarker: string | null = null;
    if (!cascadeNode && depth > 0 && hasChildren && item.children.length > 0) {
      const parentGrant = isDisplayGroup
        ? localPermissions[crewDatabaseMenuId ?? ""]
        : localPermissions[item.muid];
      const changedChildren = item.children.filter((child) => {
        const childGrant = localPermissions[child.muid];
        const childIsLock = LOCK_ACTION_MENUS.has(child.name.trim().toLowerCase());
        const keys: (keyof Permission)[] = childIsLock ? ["canview", "cancreate"] : PERMISSION_KEYS;
        return keys.some((k) => Boolean(childGrant?.[k]) !== Boolean(parentGrant?.[k]));
      }).length;
      if (changedChildren > 0) {
        collapsedGroupChangeMarker = `${changedChildren} of ${item.children.length} sections changed`;
      }
    }

    return (
      <div key={item.muid}>
        <div
          className={`grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200 ${
                isOfficeOnlyMedical ? "bg-gray-50" : (
            depth > 0 ? "bg-gray-50/50" : "bg-white"
            )
          } ${isOfficeOnlyMedical ? "" : "hover:bg-blue-50/30"} transition-colors`}
          style={{ paddingLeft: depth > 0 ? `min(${depth * 24 + 16}px, 12vw)` : "8px" }}
          data-testid={`permission-row-${item.muid}`}
        >
          <div className={`flex min-w-0 items-center gap-1 py-2.5 pr-1 sm:gap-2 sm:pr-2 ${isDisplayGroup ? "col-span-6" : ""}`}>
            {hasChildren ? (
              <button
                onClick={() => toggleExpand(item.muid)}
                disabled={grantControlsDisabled}
                className="p-0.5 rounded hover:bg-gray-200 transition-colors"
                data-testid={`toggle-menu-${item.muid}`}
              >
                {isExpanded ? (
                  <ChevronDown size={16} className="text-gray-500" />
                ) : (
                  <ChevronRight size={16} className="text-gray-500" />
                )}
              </button>
            ) : (
              <span className="w-4 shrink-0 sm:w-[20px]" />
            )}
            <span className={`min-w-0 text-xs text-gray-800 font-medium sm:text-sm ${cascadeNode || collapsedGroupChangeMarker ? "inline-flex items-center whitespace-nowrap overflow-x-auto" : "break-words"} ${isDisplayPlaceholder || isOfficeOnlyMedical || crossScreenHelp ? "inline-flex items-center" : ""}`} data-testid={`text-menu-name-${item.muid}`}>
              {rowDisplayLabel}
              {isDisplayPlaceholder && <>{" "}<DisplayOnlyInfo id={item.muid} /></>}
              {isOfficeOnlyMedical && <>{" "}<GridRowInfo id={item.muid} label={rowDisplayLabel}>
                Office roles may view Doctor Visits and open or download attachments. Shows onboard clinical visit records. Create, Edit and Delete remain vessel-only.
              </GridRowInfo></>}
              {crossScreenHelp && <>{" "}<GridRowInfo id={item.muid} label={rowDisplayLabel}>
                {crossScreenHelp}
              </GridRowInfo></>}
              {cascadeNode && <CascadeParentTools id={item.muid} label={rowDisplayLabel}
                recruitment={item.name.trim().toLowerCase() === "recruitment"}
                marker={cascadeMarker(cascadeNode, cascadeRoots, cascadeDraft, cascadeOptions, protectedCascadeCells)}
                disabled={grantControlsDisabled} onReset={() => setResetCascadeId(item.muid)} />}
              {collapsedGroupChangeMarker && (
                <span className="ml-2 shrink-0 text-[10px] font-normal text-gray-600" data-testid={`group-change-marker-${item.muid}`}>
                  {collapsedGroupChangeMarker}
                </span>
              )}
            </span>
          </div>
          {!isDisplayGroup && <div className="flex items-center justify-center py-2.5">
            <Checkbox
              checked={allSelected ? true : someSelected ? "indeterminate" : false}
              disabled={isDisplayPlaceholder || grantControlsDisabled}
                onCheckedChange={isDisplayPlaceholder ? undefined : () => {
                  if (isOfficeOnlyMedical) {
                    handlePermissionChange(item.muid, "canview", !perms.canview);
                  } else {
                    handleSelectAll(item.muid, !allSelected, isLockMenu, isCpFormMenu, isViewOnlyMenu, isTerminatedMenu, isVesselHandover);
                  }
                }}
              className={`h-[18px] w-[18px] border-gray-300 data-[state=checked]:bg-[#52baf3] data-[state=checked]:border-[#52baf3] data-[state=indeterminate]:bg-[#52baf3] data-[state=indeterminate]:border-[#52baf3] ${isDisplayPlaceholder ? "disabled:opacity-100" : ""}`}
              data-testid={`checkbox-select-all-${item.muid}`}
            />
          </div>}
          {!isDisplayGroup && PERMISSION_KEYS.map((key) => {
            const isDisabledKey = (isOfficeOnlyMedical && key !== "canview") || (isTerminatedMenu && (key === "cancreate" || key === "candelete")) || (isVesselHandover && key === "canedit") || (isLockMenu && LOCK_ACTION_DISABLED_KEYS.has(key)) || (isCpFormMenu && CP_FORM_DISABLED_KEYS.has(key)) || (isViewOnlyMenu && VIEW_ONLY_DISABLED_KEYS.has(key));
            return (
              <div
                key={key}
                className={`flex items-center justify-center py-2.5 ${isDisabledKey ? "opacity-40 cursor-not-allowed" : ""}`}
              >
                <Checkbox
                  checked={perms[key]}
                  disabled={isDisplayPlaceholder || isDisabledKey || grantControlsDisabled}
                  onCheckedChange={isDisplayPlaceholder || isDisabledKey ? undefined : (checked) =>
                    handlePermissionChange(item.muid, key, !!checked)
                  }
                  className={`h-[18px] w-[18px] border-gray-300 data-[state=checked]:bg-[#52baf3] data-[state=checked]:border-[#52baf3] ${isDisplayPlaceholder ? "disabled:opacity-100" : ""}`}
                  data-testid={`checkbox-${item.muid}-${key}`}
                />
              </div>
            );
          })}
        </div>
        {hasChildren && isExpanded && (
          <div>
            {item.name.trim().toLowerCase() === "recruitment" && (
              <div className="flex min-h-10 items-center border-b border-gray-200 pl-9 text-sm font-medium"
                data-testid="recruitment-list-group-heading">
                Candidate lists this role can open
              </div>
            )}
            {item.children
              .filter((child) => !(item.name.trim().toLowerCase() === "crewing" && APPRAISAL_LEGACY_SECTION_MENU_NAMES.has(child.name.trim().toLowerCase())))
              .filter((child) => {
                const isPromotionsParent =
                  item.route?.trim().toLowerCase() === "/promotions" ||
                  item.name.trim().toLowerCase() === "promotions";
                if (!isPromotionsParent) return true;
                const childRoute = child.route?.trim().toLowerCase() ?? "";
                const childName = child.name.trim().toLowerCase();
                return !PROMOTION_LEGACY_SECTION_ROUTES.has(childRoute) && !PROMOTION_LEGACY_SECTION_MENU_NAMES.has(childName);
              })
              .map((child) => renderMenuRow(child, depth + 1))}
            {(item.route?.trim().toLowerCase() === "/promotions" || item.name.trim().toLowerCase() === "promotions") &&
              selectedRoleUuid &&
              stateQuery.data?.allowed && (
                promotionSectionsQuery.isError ? (
                  <p role="alert" className="p-3 text-sm">
                    Promotion section permissions could not be loaded.{" "}
                    <button onClick={() => promotionSectionsQuery.refetch()} className="underline">Retry</button>
                  </p>
                ) : promotionRole !== selectedRoleUuid || !promotionSectionDenials ? (
                  <p className="p-3 text-sm">Loading promotion section permissions…</p>
                ) : (() => {
                  const allMenu = (menusData as MenuItemApi[]).find(
                    (m) =>
                      m.route?.trim().toLowerCase() === "/promotions/all" &&
                      m.parentMenu === item.muid,
                  );
                  const allGrant = allMenu ? localPermissions[allMenu.muid] : undefined;
                  const moduleView = !!localPermissions[item.muid]?.canview;
                  const reviewSource = {
                    view: moduleView,
                    create: moduleView && !!allGrant?.cancreate,
                    edit: moduleView && !!allGrant?.canedit,
                    delete: moduleView && !!allGrant?.candelete,
                  };
                  return (
                    <PromotionSectionPermissionEditor
                      reviewSource={reviewSource}
                      checklistModuleView={moduleView}
                      denies={promotionSectionDenials}
                      disabled={grantControlsDisabled}
                      isShipRole={selectedRoleType === "ship" || selectedRoleType === "vessel"}
                      reviewOpen={expandedSectionGroups.has("promotion:review")}
                      onReviewOpenChange={() => toggleSectionGroup("promotion:review")}
                      checklistOpen={expandedSectionGroups.has("promotion:checklist")}
                      onChecklistOpenChange={() => toggleSectionGroup("promotion:checklist")}
                      onChange={(next) => {
                        setPromotionSectionDenials(next);
                        setIsDirty(true);
                        setCombinedSaveError("");
                      }}
                    />
                  );
                })()
              )}
            {item.name.trim().toLowerCase() === "crewing" && selectedRoleUuid && stateQuery.data?.allowed && (
              appraisalSectionsQuery.isError ? (
                <p role="alert" className="p-3 text-sm">Appraisal section permissions could not be loaded. <button onClick={() => appraisalSectionsQuery.refetch()} className="underline">Retry</button></p>
              ) : appraisalRole !== selectedRoleUuid || !appraisalSectionDenials ? (
                <p className="p-3 text-sm">Loading appraisal section permissions…</p>
              ) : (() => {
                const allMenu = (menusData as MenuItemApi[]).find(
                  (m) => m.name.trim().toLowerCase() === "appraisals all" && m.parentMenu === item.muid,
                );
                const allGrant = allMenu ? localPermissions[allMenu.muid] : undefined;
                const moduleView = !!localPermissions[item.muid]?.canview;
                const source = {
                  view: moduleView && !!allGrant?.canview,
                  create: moduleView && !!allGrant?.cancreate,
                  edit: moduleView && !!allGrant?.canedit,
                  delete: moduleView && !!allGrant?.candelete,
                };
                return (
                  <AppraisalSectionPermissionEditor
                    source={source}
                    denies={appraisalSectionDenials}
                    disabled={grantControlsDisabled}
                    isShipRole={selectedRoleType === "ship" || selectedRoleType === "vessel"}
                    open={expandedSectionGroups.has("appraisal:sections")}
                    onOpenChange={() => toggleSectionGroup("appraisal:sections")}
                    onChange={(next) => {
                      setAppraisalSectionDenials(next);
                      setIsDirty(true);
                      setCombinedSaveError("");
                    }}
                  />
                );
              })()
            )}
            {isCrewPoolMedical && selectedRoleUuid && stateQuery.data?.allowed && (
              medicalSectionsQuery.isError ? (
                <div className="border-b border-gray-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert" data-testid="medical-sections-load-error">
                  <span>Medical section permissions could not be loaded. Existing denials are being preserved; saving is unavailable until they load.</span>
                  <button className="ml-2 underline" onClick={() => medicalSectionsQuery.refetch()}>Retry</button>
                </div>
              ) : medicalRole !== selectedRoleUuid || !medicalSectionDenials || medicalSectionsQuery.isLoading || medicalSectionsQuery.isFetching ? (
                <div className="space-y-2 border-b border-gray-200 px-4 py-3" role="status" aria-label="Loading Medical section permissions" data-testid="medical-sections-loading">
                  <div className="h-3 w-32 animate-pulse rounded bg-gray-100" />
                  <div className="h-8 animate-pulse rounded bg-gray-100" />
                </div>
              ) : (
                <MedicalSectionPermissionEditor
                  source={medicalSourceRights}
                  denies={medicalSectionDenials}
                  operationalFitnessSource={!!medicalSectionsQuery.data?.operationalFitnessSource}
                  vesselSummarySource={vesselSummarySource}
                  disabled={grantControlsDisabled}
                  vesselClassifiedRole={!!isVesselClassifiedRole}
                  onChange={next => {
                    protectSectionEdits(medicalSectionDenials ?? [], next);
                    setMedicalSectionDenials(next);
                    setIsDirty(true);
                    setCombinedSaveError("");
                  }}
                />
              )
            )}
            {item.name==="Recruitment"&&selectedRoleUuid&&stateQuery.data?.allowed&&(
              sectionQuery.isError?<p role="alert" className="p-3 text-sm">Section permissions could not be loaded. <button onClick={()=>sectionQuery.refetch()} className="underline">Retry</button></p>:
              sectionRole!==selectedRoleUuid||!sectionDenials?<p className="p-3 text-sm">Loading section permissions…</p>:
              <RecruitmentSectionPermissionEditor denies={sectionDenials} disabled={grantControlsDisabled}
                expandedGroups={expandedSectionGroups}
                onToggleGroup={toggleSectionGroup}
                tabs={Object.fromEntries(TAB_NAMES.map(tab=>{
                  const menu=(menusData as MenuItemApi[]).find(m=>m.name===tab&&m.parentMenu===item.muid);
                  const grant=menu?localPermissions[menu.muid]:undefined;
                  return [tab,{view:!!grant?.canview,create:!!grant?.cancreate,edit:!!grant?.canedit,delete:!!grant?.candelete}];
                }))}
                onChange={next=>{protectSectionEdits(sectionDenials??[],next);setSectionDenials(next);setIsDirty(true);setCombinedSaveError("");}}/>
            )}
          </div>
        )}
      </div>
    );
  };

  const isLoading = menusLoading || rolesLoading;
  const combinedSavePending = saveCombinedMutation.isPending;
  // No group can become dirty before all role-bound drafts are loaded.
  // Otherwise a late response could never initialize the remaining draft.
  const grantControlsDisabled = sectionRole!==selectedRoleUuid||sectionQuery.isFetching||sectionQuery.isError||combinedSavePending || !selectedRoleUuid ||
    briefingRole!==selectedRoleUuid||!briefingDenials||briefingQuery.isFetching||briefingQuery.isError||
    personalRole!==selectedRoleUuid||!personalSectionDenials||personalSectionQuery.isFetching||personalSectionQuery.isError||
    appraisalRole !== selectedRoleUuid || !appraisalSectionDenials || appraisalSectionsQuery.isFetching || appraisalSectionsQuery.isError ||
    promotionRole !== selectedRoleUuid || !promotionSectionDenials || promotionSectionsQuery.isFetching || promotionSectionsQuery.isError ||
    medicalRole !== selectedRoleUuid || !medicalSectionDenials || medicalSectionsQuery.isFetching || medicalSectionsQuery.isError ||
    kpiTargetsRoleUuid !== selectedRoleUuid || kpiTargetsQuery.isFetching || kpiTargetsQuery.isError ||
    menuPermissionsRoleUuid !== selectedRoleUuid || companyFormGrantsRoleUuid !== selectedRoleUuid ||
    trainingComplianceRoleUuid !== selectedRoleUuid || permissionsLoading ||
    permissionsQuery.isFetching || permissionsQuery.isError ||
    companyFormsQuery.isLoading || companyFormsQuery.isFetching || companyFormsQuery.isError ||
    trainingComplianceQuery.isLoading || trainingComplianceQuery.isFetching || trainingComplianceQuery.isError;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-140px)]" data-testid="access-control-loading">
        <Loader2 className="h-8 w-8 animate-spin text-[#52baf3]" />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 max-w-full overflow-hidden pb-2" data-testid="access-control-page"
      data-section-permissions-ready={sectionRole===selectedRoleUuid&&sectionDenials!==null}>
      <div className="flex flex-wrap items-center justify-end gap-3" data-testid="access-control-top-actions">
        <Button variant="outline" onClick={openManagement} data-testid="button-management-grants">
          <ShieldCheck aria-hidden="true" className="mr-2 h-4 w-4" />Management grants
        </Button>
        {accessControlManagement && <TrainingCompliancePolicyDialog />}
        <AccessAuditHistory roles={rolesData as RoleApi[]} /><CompanyDocumentBranding />
      </div>
      <div className="min-h-0 min-w-0 max-w-full flex-1 overflow-hidden" data-testid="access-control-grid-scroll">
      <div className="flex h-full min-h-0 min-w-0 gap-0" data-testid="access-control-permissions">
      <div className="flex w-[112px] min-w-[112px] flex-col overflow-hidden rounded-l-lg border border-gray-200 bg-white sm:w-[160px] sm:min-w-[160px] lg:w-[200px] lg:min-w-[200px]">
        <div className="bg-[#52baf3] text-white text-sm font-semibold px-4 py-2.5" data-testid="text-roles-header">
          Roles
        </div>
        {selectedRole && (
          <div
            className="shrink-0 border-b border-sky-200 bg-sky-50 px-3 py-2 text-xs text-gray-600"
            aria-live="polite"
            data-testid="selected-role-indicator"
          >
            Selected role
            <div className="truncate text-sm font-semibold text-[#16569e]" title={selectedRole.assignedRole}>
              {selectedRole.assignedRole}
            </div>
          </div>
        )}
        <ScrollArea className="flex-1">
          {(rolesData as RoleApi[]).map((role) => (
            <div
              key={role.ruid}
              onClick={() => handleRoleSelect(role.ruid)}
              aria-disabled={combinedSavePending}
              className={`px-4 py-2.5 text-sm border-b border-gray-100 transition-colors ${
                combinedSavePending ? "cursor-not-allowed opacity-60" : "cursor-pointer"
              } ${
                selectedRoleUuid === role.ruid
                  ? "bg-[#52baf3] text-white font-medium"
                  : "text-gray-700 hover:bg-gray-50"
              }`}
              data-testid={`role-item-${role.ruid}`}
            >
              {role.assignedRole}
            </div>
          ))}
          {rolesData.length === 0 && (
            <div className="px-4 py-6 text-sm text-gray-400 text-center" data-testid="text-no-roles">
              No roles configured
            </div>
          )}
        </ScrollArea>
      </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-r-lg border border-l-0 border-gray-200 bg-white">
        <div className="flex h-full min-h-0 min-w-0 flex-col">
        <div className="grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] bg-[#52baf3] text-white text-[9px] font-semibold leading-tight sm:text-sm" data-testid="text-permissions-header">
          <div className="px-1 py-2.5 sm:px-4" data-testid="text-header-menu-name">Menu Name</div>
          <div className="px-0.5 py-2.5 text-center" data-testid="text-header-select-all"><span className="sm:hidden">Select<br />All</span><span className="hidden sm:inline">Select All</span></div>
          <div className="px-0.5 py-2.5 text-center" data-testid="text-header-view">View</div>
          <div className="px-0.5 py-2.5 text-center" data-testid="text-header-create">Create</div>
          <div className="px-0.5 py-2.5 text-center" data-testid="text-header-edit">Edit</div>
          <div className="px-0.5 py-2.5 text-center" data-testid="text-header-delete">Delete</div>
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <div className="min-w-0">
          {permissionsLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-[#52baf3]" />
            </div>
          ) : menuTree.length > 0 ? (
            menuTree.map((item) => renderMenuRow(item))
          ) : (
            <div className="flex items-center justify-center py-12 text-sm text-gray-400" data-testid="text-no-menus">
              No menu items configured. Add menu items to set up access control.
            </div>
          )}
          {selectedRoleUuid && stateQuery.data?.allowed && <div
            className="grid min-h-[58px] grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200 bg-sky-50/70"
            data-testid="company-forms-permissions"
          >
            <div className="px-4 py-2.5 text-sm font-semibold text-gray-800">Company Forms</div>
            <div aria-hidden="true" />
            {companyFormsQuery.isLoading || companyFormGrantsRoleUuid !== selectedRoleUuid && !companyFormsQuery.isError ? (
              <div className="col-span-4 px-3 py-2.5">
                <div className="h-9 animate-pulse rounded-md bg-gray-100" aria-label="Loading Company Forms permissions" />
              </div>
            ) : companyFormsQuery.isError || !companyFormGrants ? (
              <div className="col-span-4 flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm text-red-700" role="alert">
                <span>Unable to load Company Forms permissions.</span>
                <button className="underline" onClick={() => companyFormsQuery.refetch()}>Retry</button>
              </div>
            ) : (
              <CompanyFormsPermissionEditor
                grants={companyFormGrants}
                disabled={grantControlsDisabled}
                onChange={nextGrants => {
                  setCompanyFormGrants(nextGrants);
                  setIsDirty(true);
                  setCombinedSaveError("");
                }}
              />
            )}
          </div>}
          {selectedRoleUuid && stateQuery.data?.allowed && <div
            className="grid min-h-[58px] grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200 bg-sky-50/70"
            data-testid="training-compliance-permissions"
          >
            <div className="flex items-center px-4 py-2.5 text-sm font-semibold text-gray-800">
              Override deployment block{" "}<TrainingCompliancePermissionInfo />
            </div>
            <div aria-hidden="true" />
            {trainingComplianceQuery.isLoading ||
              (trainingComplianceRoleUuid !== selectedRoleUuid &&
                (trainingComplianceQuery.isFetching || !trainingComplianceQuery.isError)) ? (
              <div className="col-span-4 px-3 py-2.5">
                <div className="h-9 animate-pulse rounded-md bg-gray-100" aria-label="Loading deployment override permission" />
              </div>
            ) : trainingComplianceQuery.isError || trainingComplianceRoleUuid !== selectedRoleUuid || !trainingComplianceQuery.data ? (
              <div className="col-span-4 flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm text-red-700" role="alert">
                <span>Unable to load deployment override permission.</span>
                <button className="underline" onClick={() => trainingComplianceQuery.refetch()}>Retry</button>
              </div>
            ) : (
              <TrainingCompliancePermissionRow
                allowed={trainingComplianceAllowed}
                disabled={grantControlsDisabled}
                onChange={nextAllowed => {
                  setTrainingComplianceAllowed(nextAllowed);
                  setIsDirty(true);
                  setCombinedSaveError("");
                }}
              />
            )}
          </div>}
          {selectedRoleUuid && stateQuery.data?.allowed && <div
            className="grid min-h-[58px] grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200 bg-sky-50/70"
            data-testid="kpi-targets-permissions"
          >
            <div className="px-4 py-2.5 text-sm font-semibold text-gray-800">Set KPI targets</div>
            <div aria-hidden="true" />
            <div className="col-span-4 px-3 py-2.5">
              {kpiTargetsQuery.isError ? <div role="alert" className="text-sm text-red-700">
                Unable to load KPI permission. <button className="underline" onClick={() => kpiTargetsQuery.refetch()}>Retry</button>
              </div> : kpiTargetsRoleUuid !== selectedRoleUuid ? <span className="text-sm">Loading permission…</span> :
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={kpiTargetsAllowed} disabled={grantControlsDisabled}
                    data-testid="checkbox-kpi-targets-set"
                    onCheckedChange={checked => {
                      setKpiTargetsAllowed(checked === true); setIsDirty(true); setCombinedSaveError("");
                    }} />
                  Set KPI targets
                </label>}
            </div>
          </div>}
          </div>
        </ScrollArea>
        </div>
        {(databaseEmpty || recruitmentEmpty) && <div role="status" className="px-3 py-2 text-xs text-amber-800" data-testid="cascade-empty-warning">
          {databaseEmpty && <p>No independently selectable sections are selected. Seafarer's particulars still follow Crew Database View.</p>}
          {recruitmentEmpty && <p>No recruitment tabs are selected. This role can open Recruitment but cannot open a candidate tab.</p>}
        </div>}
        {combinedSaveError && (
          <p role="alert" className="border-t border-red-200 bg-red-50 px-4 py-2 text-right text-sm text-red-800 sm:text-left">
            {combinedSaveError}
          </p>
        )}
        <div className="flex justify-end p-3 border-t border-gray-200 bg-gray-50">
          <Button
            onClick={handleSave}
            disabled={
              !isDirty || grantControlsDisabled || !selectedRoleUuid ||
              medicalRole !== selectedRoleUuid || !medicalSectionDenials || medicalSectionsQuery.isLoading || medicalSectionsQuery.isFetching || medicalSectionsQuery.isError ||
              !companyFormGrants || companyFormGrantsRoleUuid !== selectedRoleUuid || companyFormsQuery.isLoading || companyFormsQuery.isFetching || companyFormsQuery.isError ||
              trainingComplianceRoleUuid !== selectedRoleUuid || !trainingComplianceQuery.data || trainingComplianceQuery.isLoading || trainingComplianceQuery.isFetching || trainingComplianceQuery.isError ||
              permissionsLoading || permissionsQuery.isFetching || permissionsQuery.isError
            }
            className="bg-[#16569e] hover:bg-[#0f4078] text-white px-6"
            data-testid="button-save-access-control"
          >
            {combinedSavePending ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </div>
      </div>
      </div>
      <AlertDialog open={!!resetCascadeId} onOpenChange={open => { if (!open) setResetCascadeId(null); }}>
        <AlertDialogContent data-testid="cascade-reset-confirmation">
          <AlertDialogHeader>
            <AlertDialogTitle>Reset sections to match?</AlertDialogTitle>
            <AlertDialogDescription>
              The parent's own actions remain unchanged. The following customised cells will be overwritten.
              Individual choices in these descendants will no longer be protected.
              Recruitment section View denials apply in every status and output.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-[45vh] overflow-y-auto text-xs" aria-label="Permission changes to confirm">
            {resetChanges.map(change => <li key={change} className="py-1">{change}</li>)}
            {resetChanges.length === 0 && <li>No stored permission cells change; session protection will be reset.</li>}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="cascade-reset-cancel">Keep editing</AlertDialogCancel>
            <AlertDialogAction data-testid="cascade-reset-confirm" onClick={() => {
              if (resetPreview) applyCascadeDraft(resetPreview);
              setResetCascadeId(null);
            }}>Reset sections to match</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!roleChangeRequest} onOpenChange={open => { if (!open) setRoleChangeRequest(null); }}>
        <AlertDialogContent data-testid="unsaved-role-change-confirmation">
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved permission changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Menu, Company Forms, Override deployment block, KPI target, Recruitment section, and Medical section permission edits are unsaved. Changing roles will discard these edits.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-role-change">Keep editing</AlertDialogCancel>
            <AlertDialogAction
              data-testid="button-confirm-role-change"
              onClick={event => {
                event.preventDefault();
                if (roleChangeRequest) applyRoleSelection(roleChangeRequest);
              }}
              disabled={combinedSavePending}
            >
              Discard and change role
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={managementOpen} onOpenChange={setManagementOpen}>
      <DialogContent aria-describedby={undefined} className="max-h-[92vh] w-[min(960px,96vw)] max-w-none overflow-y-auto border-slate-200 bg-[#fbfcfd] p-0" data-testid="management-grants-dialog">
      <DialogHeader className="border-b px-6 py-4 pr-12">
        <DialogTitle>Management grants</DialogTitle>
      </DialogHeader>
      <div className="px-6 pb-5">
      <section className="rounded-lg border border-gray-200 bg-white overflow-hidden" aria-labelledby="management-grants-heading" data-testid="management-grants-panel">
        <div className="flex items-center gap-2 bg-[#16569e] px-4 py-3 text-white">
          <ShieldCheck size={18} aria-hidden="true" />
          <h2 id="management-grants-heading" className="font-semibold">Management grants</h2>
        </div>
        <p className="border-b border-gray-200 px-4 py-3 text-sm text-gray-700">This controls which roles may administer Access Control itself, including granting permissions to other roles.</p>
        <p className="border-b border-blue-200 bg-blue-50 px-4 py-3 text-sm font-semibold text-[#16569e]" data-testid="management-target-role">
          Management access applies to: {managementRole?.assignedRole || "Choose a role"}
        </p>
        {stateQuery.isLoading ? (
          <div className="p-4 space-y-3" aria-label="Loading access control state">
            <div className="h-4 w-1/3 rounded bg-gray-100 animate-pulse" />
            <div className="h-10 rounded bg-gray-100 animate-pulse" />
          </div>
        ) : stateQuery.isError ? (
          <div className="flex items-center justify-between gap-3 p-4" role="alert">
            <p className="text-sm text-red-700">Unable to load management access state.</p>
            <Button variant="outline" size="sm" onClick={() => stateQuery.refetch()}><RefreshCw className="mr-2 h-4 w-4" />Retry</Button>
          </div>
        ) : (
          <div className="p-4">
            <div className="grid gap-4 md:grid-cols-[minmax(180px,0.8fr)_minmax(250px,1.2fr)_auto] md:items-end">
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600" htmlFor="management-role-select">Role</label>
                <select
                  id="management-role-select"
                  value={managementRoleUuid ?? ""}
                  onChange={event => {
                    setManagementRoleUuid(event.target.value);
                    setManagementDraft(false);
                    setManagementError("");
                  }}
                  disabled={saveManagementMutation.isPending}
                  className="h-10 w-full rounded-md border border-gray-300 bg-white px-3 text-sm"
                  aria-label="Choose role for management grant"
                >
                  {(rolesData as RoleApi[]).map(role => <option key={role.ruid} value={role.ruid}>{role.assignedRole}</option>)}
                </select>
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold text-gray-600">Parent category <span className="font-normal">(read-only)</span></div>
                <div className="flex h-10 items-center rounded-md border border-gray-200 bg-gray-50 px-3 text-sm text-gray-700">
                  {managementRole?.roletype || "Not assigned"}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {managementQuery.isLoading ? <div className="h-10 w-40 animate-pulse rounded bg-gray-100" /> : (
                  <label className={`flex min-h-10 items-center gap-2 text-sm ${stateQuery.data?.allowed ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}>
                    <Checkbox
                      checked={managementDraft}
                      disabled={!stateQuery.data?.allowed || saveManagementMutation.isPending || managementQuery.isFetching || managementQuery.isError}
                      onCheckedChange={value => setManagementDraft(value === true)}
                      aria-label="Management access granted"
                    />
                    Management access
                  </label>
                )}
                <Button
                  onClick={() => {
                    setManagementError("");
                    if (managementRoleUuid && managementRole) {
                      setManagementConfirmation({ roleUuid: managementRoleUuid, roleName: managementRole.assignedRole, allowed: managementDraft });
                    }
                  }}
                  disabled={!stateQuery.data?.allowed || !managementRoleUuid || managementQuery.isLoading || managementQuery.isFetching || managementQuery.isError || managementDraft === managementQuery.data?.allowed || saveManagementMutation.isPending}
                  className="bg-[#16569e] text-white hover:bg-[#0f4078]"
                  data-testid="button-review-management-grant"
                >
                  {saveManagementMutation.isPending ? "Saving…" : "Save grant"}
                </Button>
              </div>
            </div>
            {!stateQuery.data?.allowed && <p className="mt-3 text-sm text-gray-600" role="status">Management grant editing is unavailable in the current server mode.</p>}
            {managementQuery.isError && <p className="mt-3 text-sm text-red-700" role="alert">Unable to load this role’s management grant. <button className="underline" onClick={() => managementQuery.refetch()}>Retry</button></p>}
            {managementError && <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{managementError}</p>}
            <div className="mt-5 border-t border-gray-200 pt-4" data-testid="management-explicit-managers">
              <h3 className="text-sm font-semibold text-gray-800">Roles with management access</h3>
              {explicitManagers === undefined ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-md border border-gray-200 bg-gray-50 px-3 py-3" role="status">
                  <p className="text-sm text-gray-600">Management role list is unavailable.</p>
                  <Button variant="outline" size="sm" onClick={() => stateQuery.refetch()}>
                    <RefreshCw className="mr-2 h-4 w-4" />Retry
                  </Button>
                </div>
              ) : stateQuery.data?.mode === "name_bootstrap" && explicitManagers.length === 0 ? (
                <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-950" role="status" data-testid="management-fallback-warning">
                  <p>
                    Management access is currently granted by role name — Admin, Super Admin or Sail Admin — because no role holds an explicit grant.
                  </p>
                  <p className="mt-1">
                    This is a temporary setup state. Granting an explicit manager closes it, and the name-based route then stops working.
                  </p>
                  {!stateQuery.data.categoryReady && (
                    <p className="mt-1">
                      The parent SAIL Admin category has not been supplied. This is resolved in the parent application, not here.
                    </p>
                  )}
                </div>
              ) : explicitManagers.length > 0 ? (
                <ul className="mt-2 divide-y divide-gray-100 rounded-md border border-gray-200" aria-label="Roles with explicit management access">
                  {explicitManagers.map(manager => (
                    <li key={manager.roleId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                      <span className="font-medium text-gray-800">{manager.roleName}</span>
                      {manager.roleId === stateQuery.data?.currentRoleId && (
                        <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800">Your role</span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-600" role="status">
                  No explicit management grants are recorded.
                </p>
              )}
            </div>
          </div>
        )}
      </section>
      </div>
      </DialogContent>
      </Dialog>
      <AlertDialog open={!!managementConfirmation} onOpenChange={open => { if (!open) setManagementConfirmation(null); }}>
        <AlertDialogContent data-testid="management-grant-confirmation">
          <AlertDialogHeader>
            <AlertDialogTitle>{managementConfirmation?.allowed ? "Grant management access?" : "Remove management access?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {managementConfirmation?.allowed
                ? `Granting “${managementConfirmation.roleName}” management access lets this role administer Access Control and grant permissions to other roles.`
                : `Removing management access from “${managementConfirmation?.roleName ?? "this role"}” revokes its explicit permission to administer Access Control and grant permissions to other roles. The server still prevents removal of the last eligible manager, and recovery rules remain unchanged.`}
            </AlertDialogDescription>
            {!managementConfirmation?.allowed && managementConfirmation?.roleUuid === stateQuery.data?.currentRoleId && (
              <div className="mt-3 rounded-md border-2 border-amber-500 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950" role="alert" data-testid="management-own-role-warning">
                This is your own role. Removing its management access may lock you out of Access Control, even if other manager roles remain. The server will decide whether this change is allowed.
              </div>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-management-confirmation">Cancel</AlertDialogCancel>
            <AlertDialogAction
              data-testid="button-confirm-management-change"
              onClick={event => {
                event.preventDefault();
                const confirmation = managementConfirmation;
                if (!confirmation) return;
                setManagementConfirmation(null);
                saveManagementMutation.mutate({
                  roleUuid: confirmation.roleUuid,
                  roleName: confirmation.roleName,
                  allowed: confirmation.allowed,
                });
              }}
              disabled={saveManagementMutation.isPending}
            >
              Confirm {managementConfirmation?.allowed ? "grant" : "removal"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
