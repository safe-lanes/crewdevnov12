import { useQuery } from "@tanstack/react-query";
import type { MedicalDenial, MedicalRights } from "@shared/crew-medical-permissions";
import { getAuthToken } from "@/lib/authToken";
import { getTenantId } from "@/lib/tenantStorage";

export interface MyMedicalPermissions {
  source: MedicalRights;
  fitness: MedicalRights;
  clinical: MedicalRights;
  doctorVisits: MedicalRights;
  denies: MedicalDenial[];
  operationalFitnessSource: boolean;
}

function medicalRequestHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const token = getAuthToken();
  const tenantId = getTenantId();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (tenantId) headers["x-tenant-id"] = tenantId;
  return headers;
}

export async function fetchMyMedicalPermissions(): Promise<MyMedicalPermissions> {
  const response = await fetch("/api/v2/crew-pool/medical-permissions", {
    credentials: "include",
    cache: "no-store",
    headers: medicalRequestHeaders(),
  });
  if (!response.ok) throw new Error("Unable to verify Medical permissions.");
  const data = await response.json();
  const validRights = (rights: any) => rights &&
    ["view", "create", "edit", "delete"].every(action => typeof rights[action] === "boolean");
  if (!validRights(data?.source) || !validRights(data?.fitness) || !validRights(data?.clinical) || !validRights(data?.doctorVisits) ||
      !Array.isArray(data?.denies) || typeof data?.operationalFitnessSource !== "boolean") {
    throw new Error("Medical permissions response is incomplete.");
  }
  return data as MyMedicalPermissions;
}

export interface CrewMedicalProjection {
  briefingAccess?: "Allowed" | "Restricted";
  travelIdAccess?: "Allowed" | "Restricted";
  trainingCertAccess?: "Allowed" | "Restricted";
  seaServiceAccess?: "Allowed" | "Restricted";
  medicalAccess: { fitness: "Allowed" | "Restricted"; clinical: "Allowed" | "Restricted"; doctorVisits: "Allowed" | "Restricted" };
  medicals: any[];
  doctorVisits: any[] | null;
}

export async function fetchCrewMedicalProjection(crewUuid: string): Promise<CrewMedicalProjection> {
  const response = await fetch(`/api/v2/crew-pool/crew/${encodeURIComponent(crewUuid)}/profile`, {
    credentials: "include",
    cache: "no-store",
    headers: medicalRequestHeaders(),
  });
  if (!response.ok) throw new Error("Unable to verify Medical data access.");
  const profile = await response.json();
  if (!profile?.medicalAccess ||
      !["Allowed", "Restricted"].includes(profile.medicalAccess.fitness) ||
      !["Allowed", "Restricted"].includes(profile.medicalAccess.clinical) ||
      !["Allowed", "Restricted"].includes(profile.medicalAccess.doctorVisits) ||
      !Array.isArray(profile.medicals) ||
      !(Array.isArray(profile.doctorVisits) || profile.doctorVisits === null)) {
    throw new Error("Medical profile projection is incomplete.");
  }
  return profile as CrewMedicalProjection;
}

export function useMyMedicalPermissions(enabled: boolean) {
  return useQuery({
    queryKey: ["/api/v2/crew-pool/medical-permissions"],
    queryFn: fetchMyMedicalPermissions,
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
  });
}
