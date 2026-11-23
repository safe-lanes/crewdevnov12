export class ScreeningActorIdError extends Error {
  readonly status = 400;
}
/** Identity values are never interpreted as names, numeric IDs or designations.
 * Existing unresolved UUIDs remain UUIDs; never guess a replacement identity.
 */
export function screeningActorId(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
    throw new ScreeningActorIdError("Choose the interviewer or identified-by user from the user list before saving. Names cannot be saved as user identifiers.");
  return value;
}
export function validateScreeningActorRequest(section: number, body: any) {
  const field = section === 6 ? "interviewerUuid" : section === 7 ? "identifiedByUuid" : null;
  if (!field) return;
  screeningActorId(body?.[field]);
  if (Array.isArray(body?.rows))
    for (const row of body.rows) screeningActorId(row?.values?.[field]);
}
