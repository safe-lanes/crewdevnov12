import { useQuery } from "@tanstack/react-query";
import {apiRequest} from "@/lib/queryClient";
import type { PersonalRights } from "@shared/crew-personal-permissions";

export interface MyPersonalPermissions {
  source: PersonalRights;
  denies: { resource: "crew_database.part_b"; action: keyof PersonalRights }[];
  effective: PersonalRights;
}

export async function fetchMyPersonalPermissions(): Promise<MyPersonalPermissions> {
  const response = await apiRequest("GET","/api/v2/crew-pool/personal-permissions");
  if (!response.ok) throw new Error("Personal section permissions could not be loaded.");
  const data = await response.json();
  if (!data?.effective || !Array.isArray(data.denies)) {
    throw new Error("Personal section permissions could not be loaded.");
  }
  return data;
}

export function useMyPersonalPermissions(enabled = true) {
  return useQuery({
    queryKey: ["/api/v2/crew-pool/personal-permissions"],
    queryFn: fetchMyPersonalPermissions,
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
}
