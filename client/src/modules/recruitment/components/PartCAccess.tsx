import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { usePermissions } from "@/contexts/PermissionsContext";
import { SECTION_ACTIONS, type SectionRights } from "@shared/recruitment-section-permissions";

export type PartCAccessData = {
  rights: [SectionRights, SectionRights, SectionRights];
  actorUuid: string | null;
  canUseNoAssigneeFallback: boolean;
};

export function usePartCAccess(candidate?: string | null, status?: string | null) {
  const permissions = usePermissions();
  const scope = JSON.stringify([permissions.userId, permissions.roleId, status, permissions.permissions]);
  const query = useQuery({
    queryKey: ["recruitment-part-c-access", candidate, scope],
    enabled: Boolean(candidate),
    staleTime: 0,
    refetchOnWindowFocus: "always",
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/v2/recruitment/candidates/${encodeURIComponent(candidate!)}/part-c/access`);
      if (!response.ok) throw new Error("Part C access could not be checked.");
      const data = await response.json();
      if (!Array.isArray(data.rights) || data.rights.length !== 3
        || !data.rights.every((rights: unknown) => rights && typeof rights === "object"
          && SECTION_ACTIONS.every(action => typeof (rights as SectionRights)[action] === "boolean"))
        || !(typeof data.actorUuid === "string" || data.actorUuid === null)
        || typeof data.canUseNoAssigneeFallback !== "boolean") {
        throw new Error("Part C access could not be checked.");
      }
      return data as PartCAccessData;
    },
  });
  return { ...query, scope, data: query.isFetchedAfterMount ? query.data : undefined };
}
