import { afterEach, expect, it, vi } from "vitest";
import { PDFPage } from "pdf-lib";
import { generateCrewInfoPDF, type CrewInfoFormData } from "../../client/src/lib/generateCrewInfoPDF";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each([
  ["Allowed","Restricted"],
  ["Restricted","Allowed"],
] as const)("keeps PDF F1 Clinical %s and F2 %s independent", async (clinical,doctorVisits) => {
  const text = vi.spyOn(PDFPage.prototype,"drawText").mockImplementation(() => {});
  vi.stubGlobal("URL",{createObjectURL:vi.fn(() => "blob:fixture"),revokeObjectURL:vi.fn()});
  vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(() => {});
  await generateCrewInfoPDF({
    medicalAccess:{fitness:"Allowed",clinical,doctorVisits},
    preJoiningMedicals:[{bp:"F1BP"}],
    doctorVisits:[{doctorComments:"F2VISIT"}],
  } as CrewInfoFormData,"TEST ONLY");
  const output = text.mock.calls.map(call => call[0]).join("\n");
  expect(output.includes("F1BP")).toBe(clinical === "Allowed");
  expect(output.includes("F2VISIT")).toBe(doctorVisits === "Allowed");
  if (doctorVisits === "Restricted") expect(output).toContain("Doctor visits: Restricted");
  if (clinical === "Restricted") expect(output).toContain("Clinical details: Restricted");
});
