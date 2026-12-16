import { describe, expect, it } from "vitest";
import { changedSince, pickPrevious, readChanges, toFormValues } from "../../server/v2/crew-app-review/submissionValues";
import { CREW_SECTIONS } from "../../shared/v2/crew-app/sections";
import { submitCrewChangeSchema } from "../../shared/v2/crew-app/types";

const TODAY = "2026-12-10";
const read = (section: keyof typeof CREW_SECTIONS, input: Record<string, string | null>, current = {}, creating = false) =>
  readChanges(section, input, current, creating, TODAY);

describe("crew submissions: values", () => {
  it("takes only the editable fields of a saved row", () => {
    const row = { firstName: " Arjun ", familyName: "", dob: "1988-03-14T00:00:00", presentRank: "Master", empNo: "A1" };
    expect(toFormValues("children", row)).toEqual({
      firstName: "Arjun", middleName: null, familyName: null, gender: null, dob: "1988-03-14",
    });
  });

  it("keeps only what changed", () => {
    const current = { firstName: "Arjun", middleName: null };
    expect(read("children", { firstName: "Arjun ", middleName: "Test", familyName: "" }, current)).toEqual({
      changes: { middleName: "Test" }, errors: {},
    });
  });

  it.each(["presentRank", "empNo", "status", "crewUuid", "isDeleted", "__proto__x"])("refuses %s", (name) => {
    const { changes, errors } = read("children", { [name]: "x" });
    expect(changes).toEqual({});
    expect(errors[name]).toBeTruthy();
  });

  it("never offers office-controlled fields in any section", () => {
    const names = Object.values(CREW_SECTIONS).flatMap((section) => section.fields.map((field) => field.name));
    for (const name of ["presentRank", "empNo", "status", "isActive", "manningAgent", "crewPool", "recruitmentDate"]) {
      expect(names).not.toContain(name);
    }
  });

  it("needs the required fields of a new record, and does not let them be emptied", () => {
    expect(Object.keys(read("documents", { number: "P1" }, {}, true).errors)).toEqual(["documentId"]);
    expect(read("children", { firstName: "" }, { firstName: "Arjun" }).errors.firstName).toBe("First Name is required.");
  });

  it("does not let an existing record become another document", () => {
    expect(read("documents", { documentId: "B" }, { documentId: "A" }).errors.documentId).toContain("cannot be changed");
  });

  it.each([
    ["children", { dob: "2026-12-11" }, "dob"],
    ["children", { dob: "1988-02-30" }, "dob"],
    ["children", { gender: "X" }, "gender"],
    ["availability", { nextAvailability: "2026-12-09" }, "nextAvailability"],
    ["medicals", { weight: "heavy" }, "weight"],
    ["contact", { nearestAirport: "x".repeat(201) }, "nearestAirport"],
  ] as const)("%s %j is refused", (section, input, field) => {
    expect(read(section, { ...input }).errors[field]).toBeTruthy();
  });

  it("compares the new expiry with the saved issue date", () => {
    expect(read("visas", { expiry: "2024-01-01" }, { issued: "2025-01-01" }).errors.expiry).toContain("after the issue date");
    expect(read("visas", { expiry: "2026-01-01" }, { issued: "2025-01-01" }).errors).toEqual({});
    // An old mistake does not block correcting another field.
    expect(read("visas", { serialNo: "9" }, { issued: "2025-01-01", expiry: "2020-01-01" }).errors).toEqual({});
  });

  it("notices that the office changed the record in the meantime", () => {
    const previous = pickPrevious({ heightCm: "180", weightKg: "81" }, { heightCm: "175", bmi: "20" });
    expect(previous).toEqual({ heightCm: "175", weightKg: null });
    expect(changedSince(previous, { heightCm: "175", weightKg: null })).toEqual([]);
    expect(changedSince(previous, { heightCm: "170", weightKg: null })).toEqual(["heightCm"]);
  });

  it("does not let crew change General Particulars (B1)", () => {
    expect(CREW_SECTIONS.particulars.actions).toEqual([]);
    const editable = Object.values(CREW_SECTIONS).filter((section) => section.kind === "single" && section.actions.length);
    const names = editable.flatMap((section) => section.fields.map((field) => field.name));
    for (const name of ["gender", "dob", "nationalityUuid", "heightCm", "weightKg", "nativeLanguageUuid", "englishProficiency"]) {
      expect(names).not.toContain(name);
    }
  });

  it("accepts no extra request fields such as a crew id", () => {
    const request = { operationUuid: "5f0c1f5e-6c43-4a5f-9a53-2f6f6f3f9d11", section: "contact", action: "update", values: {} };
    expect(submitCrewChangeSchema.safeParse(request).success).toBe(true);
    expect(submitCrewChangeSchema.safeParse({ ...request, crewUuid: "x" }).success).toBe(false);
    expect(submitCrewChangeSchema.safeParse({ ...request, files: Array(4).fill({ fileName: "a", data: "b" }) }).success).toBe(false);
  });
});
