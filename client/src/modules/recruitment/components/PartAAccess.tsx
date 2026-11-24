import type {ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {apiRequest} from "@/lib/queryClient";
import {usePermissions} from "@/contexts/PermissionsContext";
import {SECTION_ACTIONS,type SectionRights} from "@shared/recruitment-section-permissions";
import {sectionActionControls} from "./ScreeningSectionAccess";

export function usePartAAccess(candidate?:string|null,status?:string|null){
  const permissions=usePermissions();
  const scope=JSON.stringify([permissions.userId,permissions.roleId,status,permissions.permissions]);
  const query=useQuery({queryKey:["recruitment-part-a-access",candidate,scope],enabled:!!candidate,
    staleTime:0,refetchOnWindowFocus:"always",queryFn:async()=>{
      const response=await apiRequest("GET",`/api/v2/recruitment/candidates/${encodeURIComponent(candidate!)}/part-a/access`);
      if(!response.ok)throw Error("Part A access could not be checked.");
      const data=await response.json();
      if(!SECTION_ACTIONS.every(a=>typeof data[a]==="boolean"))throw Error("Part A access could not be checked.");
      return data as SectionRights;
    }});
  return {...query,data:query.isFetchedAfterMount?query.data:undefined};
}
export function PartAAccess({candidate,access:query,children}:{candidate?:string|null;access:ReturnType<typeof usePartAAccess>;children:ReactNode}){
  // New applications are governed by the independent In Progress Create gate.
  if(!candidate)return <>{children}</>;
  if(query.isError)return <p role="alert">Part A access could not be checked. <button onClick={()=>query.refetch()}>Retry</button></p>;
  if(!query.isFetchedAfterMount||!query.data)return <p role="status">Checking Part A access…</p>;
  if(!query.data.view)return <p>You do not have permission to view Part A — Seafarer’s Particulars.</p>;
  return <section data-testid="part-a-access">{sectionActionControls(children,query.data,false,true)}</section>;
}
