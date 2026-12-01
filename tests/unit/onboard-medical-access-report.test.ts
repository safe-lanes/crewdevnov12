// @vitest-environment node
import { expect,it } from "vitest";
import { onboardMedicalAccessReport } from "../../scripts/onboard-medical-access-report.mjs";

it("flags Office grants without counting them as vessel recording authority or issuing writes", async () => {
  const statements: string[] = [];
  const office = { ruid:"office",assigned_role:"Crewing Manager",roletype:"Office",
    rauid:"existing-grant",canview:true,cancreate:true,canedit:true,candelete:true };
  const client = { query: async (sql: string) => {
    statements.push(sql);
    if (sql.includes("current_database()")) return { rows:[{tenant:"TEST ONLY"}] };
    if (sql.includes("SELECT muid,parent_menu")) return { rows:[{muid:"medical"}] };
    if (sql.includes("SELECT r.ruid,r.assigned_role,r.roletype")) return { rows:[office] };
    return { rows:[] };
  }};
  const report = await onboardMedicalAccessReport(client);
  expect(report.officeRoleGrants).toEqual([office]);
  expect(report.rolesAbleToRecord).toBe(0);
  expect(report.readyForOnboardRecording).toBe(false);
  expect(report.resourceLabel).toBe("Vessel → Doctor Visits");
  expect(report.resourceKey).toBe("Onboard Medical");
  expect(report.flags).toContainEqual(expect.stringContaining("OFFICE ROLES HOLD DOCTOR VISITS MUTATION"));
  expect(statements.every(sql => sql.trimStart().startsWith("SELECT"))).toBe(true);
});
