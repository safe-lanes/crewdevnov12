import { useQuery } from "@tanstack/react-query";
import { screeningCandidateRequest } from "../lib/screeningApi";
import { SECTION_ACTIONS,type SectionRights } from "@shared/recruitment-section-permissions";
import {usePermissions} from "@/contexts/PermissionsContext";
export function useScreeningAccess(candidate:string|null|undefined,status?:string|null){
  const {roleId,roleName,userId,userType,permissions}=usePermissions();
  const scope=JSON.stringify([userId,roleId,roleName,userType,status??null,(permissions??[]).map(p=>
    [p.menuName,p.canview,p.canedit]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
  const query=useQuery({
    queryKey:["recruitment-section-access",candidate,scope],enabled:!!candidate,staleTime:0,refetchOnWindowFocus:"always",
    queryFn:async()=>{
      const data=await screeningCandidateRequest<{rights:SectionRights[]}>(candidate!,"access");
      if(data.rights.length!==8||!data.rights.every(r=>SECTION_ACTIONS.every(a=>typeof r[a]==="boolean")))
        throw Error("Screening access could not be checked. Retry before continuing.");
      return data.rights;
    },
  });
  return {...query,scope,data:query.isFetchedAfterMount?query.data:undefined};
}
