import { CrewMobileError } from "../errors";

const REQUEST_TIMEOUT_MS = 10_000;

function sailApiBaseUrl(): string {
  const url = process.env.SAIL_API_BASE_URL || process.env.VITE_API_BASE_URL;
  if (!url) {
    throw new CrewMobileError(503, "not_configured", "The crew service is not configured.");
  }
  return url.replace(/\/+$/, "");
}

/**
 * Employee number of the crew member who owns this login.
 *
 * The SAIL token holds only the login id, so SAIL itself is asked whose token it is. SAIL
 * verifies the token, which keeps this safe even where AUTH_BYPASS skips verification here.
 * A crew login's username is the crew member's empNo (see buildCrewSailUserPayload).
 */
export async function resolveCrewEmpNo(token: string): Promise<string> {
  const baseUrl = sailApiBaseUrl();

  let response: Response;
  let body: { data?: { email?: unknown; userType?: unknown } } | null;
  try {
    response = await fetch(`${baseUrl}/profile`, {
      headers: { accept: "application/json", authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    body = response.ok ? await response.json() : null;
  } catch {
    throw new CrewMobileError(502, "sail_unavailable", "Could not check your login. Please try again.");
  }

  if (response.status === 401 || response.status === 403) {
    throw new CrewMobileError(401, "invalid_token", "Your session has expired. Please log in again.");
  }
  if (!response.ok) {
    throw new CrewMobileError(502, "sail_unavailable", "Could not check your login. Please try again.");
  }

  const profile = body?.data;
  if (String(profile?.userType ?? "").trim().toLowerCase() !== "ship") {
    throw new CrewMobileError(403, "not_crew", "This login is not a crew login.");
  }
  // SAIL returns the login username in "email".
  const empNo = typeof profile?.email === "string" ? profile.email.trim() : "";
  if (!empNo) {
    throw new CrewMobileError(404, "crew_not_found", "No crew record is linked to this login.");
  }
  return empNo;
}
