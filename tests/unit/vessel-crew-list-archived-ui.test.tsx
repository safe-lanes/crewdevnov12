import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  permissions: [] as any[],
  userType: "Office" as string,
  planningRows: [] as any[],
}));

vi.mock("@/contexts/PermissionsContext", () => ({
  usePermissions: () => ({
    permissions: mocks.permissions,
    isLoading: false,
    canView: (name: string) =>
      mocks.permissions.some((p) => p.menuName.toLowerCase() === name.toLowerCase() && p.canview),
    canCreate: () => false,
    canEdit: (name: string) =>
      mocks.permissions.some((p) => p.menuName.toLowerCase() === name.toLowerCase() && p.canedit),
    canDelete: () => false,
    userType: mocks.userType,
    myVessels: [{ vesselId: "v-1", vessel: "MV Alpha" }],
  }),
}));

vi.mock("@/hooks/useViewport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useViewport")>();
  return { ...actual, useViewport: () => "desktop" };
});
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/useRankScope", () => ({
  useRankScope: () => ({ allowedRanks: [], shouldRestrictForShipUser: false }),
}));
vi.mock("@/hooks/useVesselLookup", () => ({
  useVessels: () => ({
    data: [{ vesselId: "v-1", name: "MV Alpha", vesselType: "Oil Tanker" }],
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useMasterData", () => ({
  usePorts: () => ({ data: [] }),
  useAvailableRanks: () => ({ data: [] }),
  useVesselRanks: () => ({
    data: [{ id: 1, role: "Master", displayRole: "Master", officer: true, sortOrder: 1 }],
    isLoading: false,
  }),
}));
vi.mock("@/modules/vessel/hooks/useVesselV2", () => ({
  useVesselPlanningV2: () => ({ data: mocks.planningRows, isLoading: false }),
  useCreatePlanningV2: () => ({ mutateAsync: vi.fn() }),
  useUpdatePlanningV2: () => ({ mutateAsync: vi.fn() }),
  useArchivePlanningV2: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/hooks/useAppraisals", () => ({
  useAppraisals: () => ({ data: [] }),
}));
vi.mock("@/modules/vessel/components/OnboardCompanyForms", () => ({
  OnboardCompanyForms: () => null,
  useOnboardFormCounts: () => ({ data: {}, error: null }),
}));

import { VesselModule_v2 } from "@/modules/vessel/VesselModule_v2";

function basePermissions(archivedView: boolean, handoverView = false) {
  return [
    { menuName: "Vessel", route: "/vessel", canview: true, cancreate: false, canedit: false, candelete: false },
    { menuName: "Vessel Database", route: "/vessel/vessel-database", canview: true, cancreate: false, canedit: false, candelete: false },
    { menuName: "Crew List", route: "/vessel/crew-list", canview: true, cancreate: false, canedit: false, candelete: false },
    ...(archivedView
      ? [{ menuName: "Crew List archived", route: "/vessel/crew-list/archived", canview: true, cancreate: false, canedit: false, candelete: false }]
      : []),
    ...(handoverView
      ? [{ menuName: "Handover", route: "/vessel/crew-list/handover", canview: true, cancreate: true, canedit: false, candelete: true }]
      : []),
  ];
}

describe("VesselModule_v2 Show Archived toggle gating", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    mocks.userType = "Ship";
    mocks.planningRows = [
      {
        planUuid: "p-1",
        vesselUuid: "v-1",
        rankId: "R1",
        rank: "Master",
        crewUuid: "c-1",
        crewName: "Active Master",
        crewStatus: "primary",
        signOnDate: "2026-01-01",
        isArchived: false,
        isRelieverArchived: false,
      },
    ];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v2/vessel/list")) {
        return new Response(
          JSON.stringify([{ id: 1, vesselUuid: "v-1", vessel: "MV Alpha", vesselType: "Oil Tanker", imoNumber: "9000001" }]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/api/v2/admin/vessel-revisions/ranks/")) {
        return new Response(
          JSON.stringify([{ id: 1, role: "Master", displayRole: "Master", officer: true, sortOrder: 1 }]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { "content-type": "application/json" } });
    }) as any;
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = origFetch;
  });

  it("hides the Show Archived checkbox when Crew List archived View is absent", async () => {
    mocks.permissions = basePermissions(false);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: async () => [] } } });
    render(
      <QueryClientProvider client={qc}>
        <VesselModule_v2 />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("vessel-name-ship-user")).toHaveTextContent("MV Alpha");
    });
    expect(screen.queryByTestId("checkbox-show-archived-crew")).not.toBeInTheDocument();
  });

  it("shows the Show Archived checkbox when Crew List archived View is granted", async () => {
    mocks.permissions = basePermissions(true);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: async () => [] } } });
    render(
      <QueryClientProvider client={qc}>
        <VesselModule_v2 />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("vessel-name-ship-user")).toHaveTextContent("MV Alpha");
    });
    expect(screen.getByTestId("checkbox-show-archived-crew")).toBeInTheDocument();
  });

  it("hides the Handover column for a Ship role without /vessel/crew-list/handover View (no isShipUser bypass)", async () => {
    mocks.userType = "Ship";
    mocks.permissions = basePermissions(false, false);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: async () => [] } } });
    render(
      <QueryClientProvider client={qc}>
        <VesselModule_v2 />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("vessel-name-ship-user")).toHaveTextContent("MV Alpha");
    });
    expect(screen.queryByTestId("cell-handover-1")).not.toBeInTheDocument();
  });

  it("shows the Handover column for a Ship role with /vessel/crew-list/handover View", async () => {
    mocks.userType = "Ship";
    mocks.permissions = basePermissions(false, true);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: async () => [] } } });
    render(
      <QueryClientProvider client={qc}>
        <VesselModule_v2 />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("cell-handover-1")).toBeInTheDocument();
    });
  });
});
