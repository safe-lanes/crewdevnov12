/** Creation facts never come from a request payload and never change on edit. */
export function withoutVisitProvenance<T extends object>(data: T): T {
  const copy = { ...data };
  for (const key of ["recordingOrigin", "recordedByUuid", "recordedByName",
    "recordedByDesignation", "recordedAt", "recordedAssignmentUuid", "recordedVesselUuid"])
    delete (copy as Record<string, unknown>)[key];
  return copy;
}
