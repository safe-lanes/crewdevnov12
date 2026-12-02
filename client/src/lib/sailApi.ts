/**
 * SAIL Web (NestJS) API client.
 *
 * All calls from Crew to the parent SAIL Web backend (API_BASE_URL) live here
 * so the Common Login integration has a single place to evolve.
 */
import { API_BASE_URL } from "@/config/api";
import { getAuthToken } from "@/lib/authToken";
import type {
  CreateSailUserPayload,
  CrewLoginStatus,
  SailUser,
  SendTemporaryPasswordResult,
} from "@/types/sail";

/**
 * TEMPORARY – local testing only. Paste a real SAIL token here (copy it from the
 * Authorization header of any localhost:3000 request in the Angular app).
 * When non-empty it overrides getAuthToken(). Clear it before committing.
 */
const SAIL_TEST_TOKEN = "";

function buildHeaders(hasBody: boolean): Record<string, string> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (hasBody) headers["Content-Type"] = "application/json";

  const token = SAIL_TEST_TOKEN || getAuthToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;

  return headers;
}

/** NestJS errors come back as { message: string | string[], error, statusCode }. */
async function toSailError(
  response: Response,
  fallback: string,
): Promise<Error> {
  const body = await response.json().catch(() => null);
  const message = Array.isArray(body?.message)
    ? body.message.join(", ")
    : body?.message || body?.error || response.statusText;
  return new Error(message || fallback);
}

async function sailRequest<T>(
  method: string,
  path: string,
  data?: unknown,
  fallbackError = "SAIL request failed",
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: buildHeaders(data !== undefined),
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });

  if (!response.ok) throw await toSailError(response, fallbackError);
  if (response.status === 204) return undefined as T;
  return response.json();
}

/**
 * Builds the SAIL user payload for a crew member created in Crew.
 * - empNo becomes the SAIL username.
 * - rankName (the Present Rank label, e.g. "Master") is resolved by SAIL to the
 *   rolemaster role and the designation with the same name.
 * - No password: SAIL generates a temporary one, emails it, and forces a
 *   change on first login.
 */
export interface CrewSailUserInput {
  empNo: string;
  firstName: string;
  lastName?: string | null;
  email: string;
  rankName: string;
}

export function buildCrewSailUserPayload({
  empNo,
  firstName,
  lastName,
  email,
  rankName,
}: CrewSailUserInput): CreateSailUserPayload {
  return {
    username: empNo,
    email: email.trim(),
    isCrew: true,
    crewID: empNo,
    rankName: rankName.trim(),
    firstname: firstName.trim(),
    lastname: (lastName ?? "").trim(),
    // Crew logins are always Vessel users ("Ship" in the SAIL API).
    type: "Ship",
    userStatus: "Active",
  };
}

export const sailApi = {
  async createUser(payload: CreateSailUserPayload): Promise<SailUser> {
    return sailRequest<SailUser>(
      "POST",
      "/user",
      payload,
      "Failed to create SAIL user",
    );
  },

  /**
   * Crew termination: soft-deletes the SAIL user linked to this employee number
   * (isDeleted = 1, login inactive) and ends its sessions. Safe to retry.
   */
  async deleteCrewUser(crewID: string): Promise<SailUser> {
    return sailRequest<SailUser>(
      "DELETE",
      `/user/crew/${encodeURIComponent(crewID)}`,
      undefined,
      "Failed to delete SAIL user",
    );
  },

  /**
   * Vessel sign-on / sign-off: replaces the vessels assigned to the crew user
   * (user.vesselIds + vesseluser). [vesselUuid] on sign-on, [] on sign-off.
   */
  async setCrewVessels(
    crewID: string,
    vesselUuids: string[],
  ): Promise<SailUser> {
    return sailRequest<SailUser>(
      "PUT",
      `/user/crew/${encodeURIComponent(crewID)}/vessels`,
      { vesselUuids },
      "Failed to update SAIL user vessels",
    );
  },

  /**
   * Profile edit: updates name / email of the crew user and, when rankName is
   * sent, the role / designation / crewing rank with that name (only fields sent).
   */
  async updateCrewProfile(
    crewID: string,
    data: { firstname?: string; lastname?: string; email?: string; rankName?: string },
  ): Promise<SailUser> {
    return sailRequest<SailUser>(
      "PATCH",
      `/user/crew/${encodeURIComponent(crewID)}`,
      data,
      "Failed to update SAIL user profile",
    );
  },

  /**
   * Admin > Crew Login: SAIL sets a new temporary password, emails it to the
   * crew member and forces a change on next login. The password is never returned.
   */
  async sendCrewTemporaryPassword(
    crewID: string,
  ): Promise<SendTemporaryPasswordResult> {
    return sailRequest<SendTemporaryPasswordResult>(
      "POST",
      `/user/crew/${encodeURIComponent(crewID)}/temporary-password`,
      undefined,
      "Failed to send temporary password",
    );
  },

  /**
   * Bulk crew login creation (max 200 per call). Email optional. SAIL reports
   * each crew member as created / exists / failed and never fails the whole call
   * for one bad row.
   */
  async createCrewUsersBulk(
    users: Array<{
      crewID: string;
      firstname: string;
      lastname?: string;
      email?: string;
      rankName: string;
    }>,
  ): Promise<{ results: CrewLoginBulkItemResult[] }> {
    return sailRequest<{ results: CrewLoginBulkItemResult[] }>(
      "POST",
      "/user/crew/bulk",
      { users },
      "Failed to create SAIL logins",
    );
  },

  /** Admin > Crew Login: SAIL login state of every crew user. */
  async getCrewLoginStatuses(): Promise<CrewLoginStatus[]> {
    const response = await sailRequest<{ data?: CrewLoginStatus[] }>(
      "GET",
      "/user/crew/login-status",
      undefined,
      "Failed to load crew login status",
    );
    return response?.data ?? [];
  },
};

// ---------------------------------------------------------------------------
// Bulk crew login creation (Crew import, Admin > Crew Login).
// ---------------------------------------------------------------------------

export interface CrewLoginBulkItemResult {
  crewID: string;
  status: "created" | "exists" | "failed";
  reason?: string;
}

export interface CrewLoginCandidate {
  empNo: string;
  firstName: string;
  familyName?: string | null;
  email?: string | null;
  /** Present Rank label (resolved by SAIL to role / designation / crewing rank). */
  rankName: string;
  /** Crew status; "Terminated" crew never get a login. */
  status?: string | null;
}

export type CrewLoginOutcome =
  | CrewLoginBulkItemResult
  | { crewID: string; status: "skipped"; reason: string };

export interface CrewLoginBulkSummary {
  created: number;
  exists: number;
  skipped: number;
  failed: number;
  outcomes: CrewLoginOutcome[];
}

const BULK_CHUNK_SIZE = 100;

/**
 * Creates SAIL logins for many crew members, BULK_CHUNK_SIZE per request, and
 * reports every crew member. Terminated crew are skipped; crew without Emp No,
 * first name or rank are reported as failed without calling SAIL. If a whole
 * request fails (network, expired session) the remaining crew are reported as
 * failed with that error instead of sending more requests. Never throws.
 */
export async function createCrewLoginsInBulk(
  candidates: CrewLoginCandidate[],
  onProgress?: (done: number, total: number) => void,
): Promise<CrewLoginBulkSummary> {
  const outcomes: CrewLoginOutcome[] = [];
  const toSend: CrewLoginCandidate[] = [];

  for (const c of candidates) {
    const crewID = (c.empNo || "").trim();
    if ((c.status || "").trim().toLowerCase() === "terminated") {
      outcomes.push({
        crewID,
        status: "skipped",
        reason: "Terminated crew - no login created.",
      });
    } else if (!crewID) {
      outcomes.push({
        crewID,
        status: "failed",
        reason: "Employee number is missing.",
      });
    } else if (!(c.firstName || "").trim()) {
      outcomes.push({
        crewID,
        status: "failed",
        reason: "First name is missing.",
      });
    } else if (!(c.rankName || "").trim()) {
      outcomes.push({
        crewID,
        status: "failed",
        reason: "Present rank is missing.",
      });
    } else {
      toSend.push(c);
    }
  }

  const total = candidates.length;
  onProgress?.(outcomes.length, total);

  for (let i = 0; i < toSend.length; i += BULK_CHUNK_SIZE) {
    const chunk = toSend.slice(i, i + BULK_CHUNK_SIZE);
    try {
      const response = await sailApi.createCrewUsersBulk(
        chunk.map((c) => ({
          crewID: c.empNo.trim(),
          firstname: c.firstName.trim(),
          lastname: (c.familyName || "").trim(),
          email: (c.email || "").trim() || undefined,
          rankName: c.rankName.trim(),
        })),
      );
      const byId = new Map(
        (response?.results ?? []).map((r) => [
          r.crewID.trim().toUpperCase(),
          r,
        ]),
      );
      for (const c of chunk) {
        const r = byId.get(c.empNo.trim().toUpperCase());
        outcomes.push(
          r ?? {
            crewID: c.empNo,
            status: "failed",
            reason: "No result returned by SAIL.",
          },
        );
      }
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "SAIL request failed";
      for (const c of toSend.slice(i)) {
        outcomes.push({
          crewID: c.empNo,
          status: "failed",
          reason: `Not created: ${reason}`,
        });
      }
      break;
    }
    onProgress?.(outcomes.length, total);
  }

  onProgress?.(total, total);
  const count = (s: CrewLoginOutcome["status"]) =>
    outcomes.filter((o) => o.status === s).length;
  return {
    created: count("created"),
    exists: count("exists"),
    skipped: count("skipped"),
    failed: count("failed"),
    outcomes,
  };
}

// ---------------------------------------------------------------------------
// Common Login sync helpers – called after a Crew change succeeds.
// They never throw: the Crew change is already saved, so a SAIL failure is
// only logged. They take the Crew crewUuid and look up the employee number
// (the SAIL crewID / username).
// ---------------------------------------------------------------------------

async function getCrewEmpNo(crewUuid: string): Promise<string | null> {
  const response = await fetch(
    `/api/v2/crew-pool/crew/${encodeURIComponent(crewUuid)}`,
  );
  if (!response.ok) return null;
  const crew = await response.json().catch(() => null);
  return crew?.empNo || crew?.employeeId || null;
}

async function runSailSync(
  label: string,
  task: () => Promise<unknown>,
): Promise<void> {
  try {
    const result = await task();
    console.log(`[Common Login] ${label}`, result);
  } catch (error) {
    console.error(`[Common Login] ${label} failed:`, error);
  }
}

/** After sign-on: give the crew member's SAIL login access to the vessel. */
export function syncSailVesselSignOn(
  crewUuid: string | null | undefined,
  vesselUuid: string | null | undefined,
): Promise<void> {
  if (!crewUuid || !vesselUuid) return Promise.resolve();
  return runSailSync(`vessel sign-on ${vesselUuid}`, async () => {
    const empNo = await getCrewEmpNo(crewUuid);
    return empNo ? sailApi.setCrewVessels(empNo, [vesselUuid]) : "no empNo";
  });
}

/** After sign-off: remove all vessel access from the crew member's SAIL login. */
export function syncSailVesselSignOff(
  crewUuid: string | null | undefined,
): Promise<void> {
  if (!crewUuid) return Promise.resolve();
  return runSailSync("vessel sign-off", async () => {
    const empNo = await getCrewEmpNo(crewUuid);
    return empNo ? sailApi.setCrewVessels(empNo, []) : "no empNo";
  });
}

/**
 * After a profile save: push name / email / rank changes to the crew member's
 * SAIL login. A rank change updates the SAIL role, designation and crewing rank.
 */
export function syncSailProfile(
  crewUuid: string | null | undefined,
  changes: {
    firstName?: string | null;
    familyName?: string | null;
    email?: string | null;
    presentRank?: string | null;
  },
): Promise<void> {
  if (!crewUuid) return Promise.resolve();
  const data: { firstname?: string; lastname?: string; email?: string; rankName?: string } = {};
  if (typeof changes.firstName === "string" && changes.firstName.trim())
    data.firstname = changes.firstName.trim();
  if (typeof changes.familyName === "string")
    data.lastname = changes.familyName.trim();
  if (typeof changes.email === "string" && changes.email.trim())
    data.email = changes.email.trim();
  if (typeof changes.presentRank === "string" && changes.presentRank.trim())
    data.rankName = changes.presentRank.trim();
  if (Object.keys(data).length === 0) return Promise.resolve();
  return runSailSync("profile sync", async () => {
    const empNo = await getCrewEmpNo(crewUuid);
    return empNo ? sailApi.updateCrewProfile(empNo, data) : "no empNo";
  });
}
