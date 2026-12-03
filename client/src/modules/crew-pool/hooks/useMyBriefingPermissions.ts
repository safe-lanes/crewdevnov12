import {useQuery} from "@tanstack/react-query";
import {apiRequest} from "@/lib/queryClient";
import {BRIEFING_ACTIONS,type BriefingRights,type BriefingDenial} from "@shared/crew-briefing-permissions";
export interface MyBriefingPermissions {source:BriefingRights;effective:BriefingRights;denies:BriefingDenial[]}
export async function fetchMyBriefingPermissions():Promise<MyBriefingPermissions> {
  const response=await apiRequest("GET","/api/v2/crew-pool/briefing-permissions");
  const data=await response.json();
  if(!data?.effective||!Array.isArray(data.denies)||
    !BRIEFING_ACTIONS.every(a=>typeof data.effective[a]==="boolean"))
    throw new Error("Part G access could not be verified.");
  return data;
}
export function useMyBriefingPermissions(enabled:boolean) {
  return useQuery({queryKey:["/api/v2/crew-pool/briefing-permissions"],queryFn:fetchMyBriefingPermissions,
    enabled,staleTime:0,refetchOnMount:"always"});
}
