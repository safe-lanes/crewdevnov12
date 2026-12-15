/**
 * Merge regressions (crew_main -> crew_sahil) in Crew Pool:
 * - crew_main's profile validation must not reject crew_sahil's "Restricted" placeholders,
 *   or users without Personal (Part B) view could never save the crew form.
 * - crew_main's next-of-kin/children writer must respect crew_sahil's Part B actions.
 * - crew_main's crew export endpoint must pass crew_sahil's write guard (it is a read)
 *   and must not leak Part B particulars.
 */
import { describe, expect, it, vi } from "vitest";
import {
  validateCrewProfile,
  withoutRestrictedPlaceholders,
} from "../../shared/v2/crew-pool/profileValidation";
import { saveProfileDependents } from "../../client/src/modules/crew-pool/saveProfileDependents";
import { crewReadOnlyRequest } from "../../shared/crew-write-policy.mjs";

const restrictedProfile = {
  firstName: "Anna", recruitmentDate: "2020-01-01",
  dateOfBirth: "Restricted", email: "Restricted", mobile: "Restricted",
  nokEmail: "Restricted", maritalStatus: "Restricted", spouseDateOfBirth: "Restricted",
  countryOfResidence: "Restricted",
};

describe("profile validation with Part B restricted", () => {
  it("rejects the raw Restricted placeholder (the regression this merge fixes)", () => {
    const errors = validateCrewProfile(restrictedProfile, ["B1", "B2", "B3"]);
    expect(errors.dateOfBirth).toBeTruthy();
    expect(errors.email).toBeTruthy();
  });

  it("accepts a restricted profile once placeholders are treated as blank", () => {
    const mobileValidator = vi.fn((_country: string, mobile: string) => (mobile ? "bad mobile" : null));
    const errors = validateCrewProfile(withoutRestrictedPlaceholders(restrictedProfile), ["B1", "B2", "B3"], {
      requireRecruitmentDate: true, mobileValidator,
    });
    expect(errors).toEqual({});
    expect(mobileValidator).toHaveBeenCalledWith("Restricted", "");
  });

  it("still validates values the user can see and edit", () => {
    const errors = validateCrewProfile(withoutRestrictedPlaceholders({
      ...restrictedProfile, firstName: "", email: "not-an-email", dateOfBirth: "2999-01-01",
    }), ["B1", "B2"]);
    expect(errors.firstName).toBeTruthy();
    expect(errors.email).toBeTruthy();
    expect(errors.dateOfBirth).toBeTruthy();
  });

  it("does not mutate the form snapshot", () => {
    const snapshot = { ...restrictedProfile };
    withoutRestrictedPlaceholders(snapshot);
    expect(snapshot.dateOfBirth).toBe("Restricted");
  });
});

function dependentsFixture() {
  const data: any = {
    nokFirstName: "Kin",
    children: [
      { id: "saved", childUuid: "child-saved", firstName: "Saved" },
      { id: "new", firstName: "New" },
      { id: "blank", childUuid: "child-blank", firstName: "" },
    ],
  };
  const api = {
    saveNextOfKin: vi.fn(async () => ({})),
    deleteChild: vi.fn(async () => ({})),
    createChild: vi.fn(async () => ({ childUuid: "child-created" })),
    updateChild: vi.fn(async () => ({})),
  };
  const run = (allow?: Record<string, boolean>) => saveProfileDependents({
    crewUuid: "crew", data, deleted: ["child-removed"], api, uncertainCreates: new Set(),
    acknowledgeChild: vi.fn(), acknowledgeDelete: vi.fn(), ...(allow ? { allow } : {}),
  });
  return { api, run };
}

describe("next of kin / children writer honours Part B actions", () => {
  it("writes everything when no restriction is given (crew_main behaviour)", async () => {
    const f = dependentsFixture();
    await f.run();
    expect(f.api.saveNextOfKin).toHaveBeenCalledOnce();
    expect(f.api.updateChild).toHaveBeenCalledOnce();
    expect(f.api.createChild).toHaveBeenCalledOnce();
    expect(f.api.deleteChild).toHaveBeenCalledTimes(2);
  });

  it("makes no request at all for a user without any Part B write action", async () => {
    const f = dependentsFixture();
    await expect(f.run({ nextOfKin: false, create: false, edit: false, delete: false })).resolves.toBeUndefined();
    expect(f.api.saveNextOfKin).not.toHaveBeenCalled();
    expect(f.api.updateChild).not.toHaveBeenCalled();
    expect(f.api.createChild).not.toHaveBeenCalled();
    expect(f.api.deleteChild).not.toHaveBeenCalled();
  });

  it("applies each action independently", async () => {
    const f = dependentsFixture();
    await f.run({ nextOfKin: false, create: true, edit: false, delete: true });
    expect(f.api.saveNextOfKin).not.toHaveBeenCalled();
    expect(f.api.updateChild).not.toHaveBeenCalled();
    expect(f.api.createChild).toHaveBeenCalledOnce();
    expect(f.api.deleteChild).toHaveBeenCalledTimes(2);
  });
});

describe("crew export passes the crew write guard", () => {
  it("classifies POST /crew-export-details as a read", () => {
    expect(crewReadOnlyRequest("POST", "/crew-export-details")).toBe(true);
  });
  it("keeps other unclassified POSTs as writes", () => {
    expect(crewReadOnlyRequest("POST", "/crew-export")).toBe(false);
    expect(crewReadOnlyRequest("POST", "/crew")).toBe(false);
  });
});
