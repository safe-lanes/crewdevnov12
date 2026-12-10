import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  permissions: [] as any[],
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

vi.mock("@/contexts/PermissionsContext", () => ({
  usePermissions: () => ({
    permissions: mocks.permissions,
    isLoading: false,
    canView: () => true,
    canCreate: () => true,
    canEdit: () => true,
    canDelete: () => true,
    userType: "Ship",
    myVessels: [],
  }),
}));

vi.mock("@/hooks/useViewport", () => ({
  useViewport: () => "desktop",
}));

vi.mock("@/lib/queryClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/queryClient")>();
  return {
    ...actual,
    apiRequest: vi.fn(async (_method: string, url: string) => {
      if (url.includes("/my-section-access")) {
        return new Response(JSON.stringify({
          ok: true,
          isShipUser: true,
          sections: {
            A: { view: true, create: false, edit: false, delete: false },
            B: { view: true, create: false, edit: false, delete: false },
            C: { view: true, create: false, edit: false, delete: false },
            D: { view: true, create: false, edit: false, delete: false },
            E: { view: true, create: false, edit: false, delete: false },
            F: { view: true, create: false, edit: false, delete: false },
            G: { view: false, create: false, edit: false, delete: false },
          },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
    }),
  };
});

import { AppraisalForm } from "@/modules/crewing/AppraisalForm_v2";

describe("AppraisalForm fail-closed load and restricted-section hydration", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    mocks.toast.mockReset();
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = origFetch;
  });

  it("closes the form and shows a permission error when GET /api/v2/appraisals/:id returns 403", async () => {
    const onClose = vi.fn();
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v2/appraisals/17")) {
        return new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { "content-type": "application/json" } });
    }) as any;

    const qc = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          queryFn: async ({ queryKey }) => {
            const res = await fetch(String(queryKey[0]));
            if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
            return res.json();
          },
        },
      },
    });

    const { container } = render(
      <QueryClientProvider client={qc}>
        <AppraisalForm
          appraisalId={17}
          crewMember={{
            id: "crew-1",
            name: { first: "Test", middle: "", last: "Seafarer" },
            rank: "Chief Officer",
            vessel: "vessel 04",
          }}
          onClose={onClose}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Permission Denied",
        variant: "destructive",
      }),
    );
    expect(container.querySelector("form")).toBeNull();
  });

  it("hydrates without throwing when Part G fields are returned as 'Restricted' strings", async () => {
    const onClose = vi.fn();
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v2/appraisals/17")) {
        return new Response(
          JSON.stringify({
            id: 17,
            status: "pending_review",
            formVersionId: 57,
            formVersionUuid: "fv-57",
            appraisalData: JSON.stringify({
              seafarersName: "Test Seafarer",
              seafarersRank: "Chief Officer",
              vessel: "vessel 04",
              appraisalType: "Mid Term",
              trainings: [],
              targets: [],
              competenceAssessments: [],
              behaviouralAssessments: [],
              trainingNeeds: [],
              recommendations: [],
              appraiserComments: [],
              seafarerComments: [],
              officeReviews: "Restricted",
              trainingFollowups: "Restricted",
            }),
            sectionAccess: { A: "Allowed", B: "Allowed", C: "Allowed", D: "Allowed", E: "Allowed", F: "Allowed", G: "Restricted" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/form-versions/57/configuration")) {
        return new Response(
          JSON.stringify({ rankGroupName: "Senior Officers", rankGroupConfig: {}, formVersionId: 57, formVersionUuid: "fv-57" }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { "content-type": "application/json" } });
    }) as any;

    const qc = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          queryFn: async ({ queryKey }) => {
            const res = await fetch(String(queryKey[0]));
            if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
            return res.json();
          },
        },
      },
    });

    render(
      <QueryClientProvider client={qc}>
        <AppraisalForm
          appraisalId={17}
          crewMember={{
            id: "crew-1",
            name: { first: "Test", middle: "", last: "Seafarer" },
            rank: "Chief Officer",
            vessel: "vessel 04",
          }}
          onClose={onClose}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining("/api/v2/appraisals/17"));
    });
    // Give hydration effect a tick to run
    await new Promise((r) => setTimeout(r, 50));
    expect(onClose).not.toHaveBeenCalled();
    expect(mocks.toast).not.toHaveBeenCalledWith(
      expect.objectContaining({ description: "Failed to load appraisal data. Please try again." }),
    );
  });
});
