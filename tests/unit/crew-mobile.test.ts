import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

const { getProfile, submit } = vi.hoisted(() => ({ getProfile: vi.fn(), submit: vi.fn() }));
vi.mock("@server/v2/crew-app-review/crewSubmissionService", () => ({ crewSubmissionService: { submit } }));
vi.mock("@server/v2/crew-app-review/crewLists", () => ({}));
vi.mock("@server/v2/crew-mobile/services/crewMobileService", () => ({ crewMobileService: { getProfile } }));
vi.mock("@server/middleware/authMiddleware", () => ({
  extractToken: (req: Request) => req.headers.authorization?.replace("Bearer ", "") ?? null,
}));

import { crewMobileController } from "@server/v2/crew-mobile/controllers/crewMobileController";
import { SubmissionFieldsError } from "@server/v2/crew-mobile/errors";
import { expiryStatus, healthItem, toDay } from "@server/v2/crew-mobile/services/expiryStatus";

const fetchMock = vi.fn();

function sailAnswers(status: number, data?: unknown) {
  fetchMock.mockResolvedValue({ status, ok: status < 400, json: async () => ({ data }) });
}

async function call(handler: "getMe" | "submitChange", authorization: string, extra: object) {
  const res = { status: vi.fn(), set: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.set.mockReturnValue(res);
  await crewMobileController[handler](
    { headers: { authorization }, ...extra } as unknown as Request,
    res as unknown as Response,
  );
  return { status: res.status.mock.calls[0]?.[0] ?? 200, body: res.json.mock.calls[0][0] };
}
const getMe = (authorization = "Bearer token", extra: object = {}) => call("getMe", authorization, extra);

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("SAIL_API_BASE_URL", "http://sail.test/api/v1/");
  getProfile.mockResolvedValue({ crew: { empNo: "A000007" } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("GET /crew-mobile/me", () => {
  it("returns the record of the login that SAIL confirms", async () => {
    sailAnswers(200, { email: " A000007 ", userType: "Ship" });
    const { status, body } = await getMe();
    expect(status).toBe(200);
    expect(body.data.crew.empNo).toBe("A000007");
    expect(fetchMock.mock.calls[0][0]).toBe("http://sail.test/api/v1/profile");
    expect(fetchMock.mock.calls[0][1].headers.authorization).toBe("Bearer token");
    expect(getProfile).toHaveBeenCalledWith("A000007");
  });

  it("ignores any employee number sent by the caller", async () => {
    sailAnswers(200, { email: "A000007", userType: "Ship" });
    await getMe("Bearer token", {
      query: { empNo: "A000001" }, params: { empNo: "A000001" }, body: { empNo: "A000001" },
      user: { id: 1, name: "A000001" },
    });
    expect(getProfile).toHaveBeenCalledExactlyOnceWith("A000007");
  });

  it.each([
    ["a rejected token", 401, undefined, 401],
    ["an office login", 200, { email: "A000007", userType: "Office" }, 403],
    ["a login without a username", 200, { userType: "Ship" }, 404],
    ["a SAIL failure", 500, undefined, 502],
  ])("refuses %s", async (_name, sailStatus, data, expected) => {
    sailAnswers(sailStatus, data);
    expect((await getMe()).status).toBe(expected);
    expect(getProfile).not.toHaveBeenCalled();
  });

  it("refuses a request without a token", async () => {
    expect((await getMe("")).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports SAIL being unreachable", async () => {
    fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));
    expect((await getMe()).status).toBe(502);
  });

  it("hides internal error details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sailAnswers(200, { email: "A000007", userType: "Ship" });
    getProfile.mockRejectedValue(new Error("column secret does not exist"));
    const { status, body } = await getMe();
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("secret");
  });
});

describe("POST /crew-mobile/submissions", () => {
  const change = {
    operationUuid: "5f0c1f5e-6c43-4a5f-9a53-2f6f6f3f9d11", section: "family", action: "update", values: { fatherName: "Test" },
  };
  const send = (body: object) => call("submitChange", "Bearer token", { body });
  beforeEach(() => sailAnswers(200, { email: "A000007", userType: "Ship" }));

  it("submits for the logged-in crew member only", async () => {
    submit.mockResolvedValue({ status: "pending" });
    expect(await send(change)).toEqual({ status: 201, body: { data: { status: "pending" } } });
    expect(submit).toHaveBeenCalledExactlyOnceWith("A000007", { ...change, files: [] });
  });

  it.each([{ crewUuid: "x" }, { empNo: "A000001" }, { status: "approved" }])("refuses a request with %j", async (extra) => {
    expect((await send({ ...change, ...extra })).status).toBe(400);
    expect(submit).not.toHaveBeenCalled();
  });

  it("returns a message for each wrong field", async () => {
    submit.mockRejectedValue(new SubmissionFieldsError({ dob: "Too young" }));
    expect(await send(change)).toEqual({
      status: 400, body: { error: "invalid_fields", message: "Too young", fields: { dob: "Too young" } },
    });
  });
});

describe("expiry rules", () => {
  const now = new Date(2026, 11, 10);

  it.each([
    ["2026-12-09", "expired"],
    ["2026-12-10", "expiring"],
    ["2027-02-10", "expiring"],
    ["2027-02-11", "valid"],
    ["", null],
    [null, null],
    ["not a date", null],
  ])("%s is %s", (expiry, expected) => expect(expiryStatus(expiry, now)).toBe(expected));

  it("keeps plain dates and drops invalid ones", () => {
    expect(toDay("2026-01-31")).toBe("2026-01-31");
    expect(toDay("2026-13-01")).toBeNull();
  });

  it("takes the worst status and shows nothing when no expiry is known", () => {
    expect(healthItem("visas", ["valid", "expiring", "expired"])).toMatchObject({ level: "bad", expired: 1, expiring: 1 });
    expect(healthItem("visas", ["valid", "expiring"]).level).toBe("warn");
    expect(healthItem("visas", ["valid", null]).level).toBe("ok");
    expect(healthItem("visas", ["missing", null]).level).toBe("none");
  });
});
