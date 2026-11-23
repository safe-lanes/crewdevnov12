import { useQuery } from "@tanstack/react-query";
import { screeningCandidateRequest } from "../lib/screeningApi";
import { SECTION_ACTIONS,type SectionRights } from "@shared/recruitment-section-permissions";
export function useScreeningAccess(candidate:string|null|undefined){
  return useQuery({
    queryKey:["recruitment-section-access",candidate],enabled:!!candidate,staleTime:0,refetchOnWindowFocus:"always",
    queryFn:async()=>{
      const data=await screeningCandidateRequest<{rights:SectionRights[]}>(candidate!,"access");
      if(data.rights.length!==8||!data.rights.every(r=>SECTION_ACTIONS.every(a=>typeof r[a]==="boolean")))
        throw Error("Screening access could not be checked. Retry before continuing.");
      return data.rights;
    },
  });
}
