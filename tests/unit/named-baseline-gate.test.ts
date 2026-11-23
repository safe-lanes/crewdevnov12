// @vitest-environment node
import { describe, expect, it } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import { checkNamedTestBaseline, checkDiagnosticBaseline, parseStableFailures } from "../../scripts/verify-named-test-baseline.mjs";

const root = process.cwd(), file = "tests/known.test.ts";
const hash = (names: string[]) => crypto.createHash("sha256").update(JSON.stringify([...names].sort())).digest("hex");
const record = {
  policy: { numericBaseline: { failed: 162, pending: 67, typescript: 222 } },
  knownBaseline: { failures: { count: 1 }, pendingGroups: [{ file, count: 1, namesSha256: hash(["known pending"]) }] },
  failingTestExceptions: [], additionalPendingExceptions: [],
};
const pair = [[file, "known failure"]];
function report(tests = [{ fullName: "known failure", status: "failed" }, { fullName: "known pending", status: "pending" }]) {
  return { fullRun: { version: 1, root, full: true, discoveredFiles: [file], selectedFiles: [file], reason: "failed", unhandledErrors: [] },
    testResults: [{ name: `${root}/${file}`, status: "failed", assertionResults: tests }],
    numFailedTests: tests.filter(t => t.status === "failed").length,
    numPendingTests: tests.filter(t => t.status === "pending").length,
    numPassedTests: tests.filter(t => t.status === "passed").length };
}
describe("named full-run baseline gate", () => {
  it("keeps the reviewed allowance at 161 and refuses the retired reliever failure", () => {
    const reviewed = JSON.parse(fs.readFileSync("docs/merge-f9340d5b-named-exceptions.json", "utf8"));
    const pairs = parseStableFailures(fs.readFileSync(reviewed.knownBaseline.failures.document, "utf8"));
    expect(pairs).toHaveLength(161);
    expect(reviewed.policy.numericBaseline).toEqual({ failed: 161, pending: 67, typescript: 212 });
    const name = "reliever assignment cancellation on planning unassign enforces supported assignment types and NOT NULL in the database";
    expect(pairs.some(([, fullName]: string[]) => fullName === name)).toBe(false);
    const r = report([{ fullName: name, status: "failed" }]);
    r.testResults[0].name = `${root}/tests/integration/api/reliever-unassign-assignment.test.ts`;
    r.fullRun.discoveredFiles = r.fullRun.selectedFiles = ["tests/integration/api/reliever-unassign-assignment.test.ts"];
    expect(checkNamedTestBaseline(r, reviewed, pairs).errors.join()).toContain("Unknown failing test");
  });
  it("parses the reviewed section without including other report bullets", () => {
    expect(parseStableFailures(`- ignored\n## Stable failing set by name\n### \`${file}\` — 1\n- known failure\n## Other\n- ignored`)).toEqual(pair);
  });
  it("accepts only the named baseline, not a numerical approximation", () => {
    expect(checkNamedTestBaseline(report(), record, pair).errors).toEqual([]);
  });
  it("refuses a new failure even below the numerical ceiling", () => {
    expect(checkNamedTestBaseline(report([{ fullName: "new regression", status: "failed" }]), record, pair).errors.join()).toContain("Unknown failing test");
  });
  it("refuses an extra occurrence of a known failing name", () => {
    expect(checkNamedTestBaseline(report([{ fullName: "known failure", status: "failed" }, { fullName: "known failure", status: "failed" }]), record, pair).errors.join()).toContain("Unknown failing test");
  });
  it("refuses a different pending name with exactly the same count", () => {
    expect(checkNamedTestBaseline(report([{ fullName: "different pending", status: "pending" }]), record, pair).errors.join()).toContain("Unknown or changed pending");
  });
  it("refuses an empty or failed-to-load suite", () => {
    expect(checkNamedTestBaseline(report([]), record, pair).errors.join()).toContain("Empty or failed-to-load");
  });
  it("refuses unhandled errors", () => {
    const r: any = report(); r.fullRun.unhandledErrors.push({ name: "Leaked background rejection" });
    expect(checkNamedTestBaseline(r, record, pair).errors.join()).toContain("Unhandled run error");
  });
  it("refuses filtered evidence", () => {
    const r = report(); r.fullRun.full = false;
    expect(checkNamedTestBaseline(r, record, pair).errors.join()).toContain("unfiltered full npm test");
  });
  it("refuses missing suites and misleading result totals", () => {
    const r = report(); r.fullRun.discoveredFiles.push("tests/missing.test.ts"); r.fullRun.selectedFiles.push("tests/missing.test.ts");
    r.numFailedTests = 0;
    expect(checkNamedTestBaseline(r, record, pair).errors.join()).toContain("Missing suite");
    expect(checkNamedTestBaseline(r, record, pair).errors.join()).toContain("count does not match");
  });
  it("refuses an unknown diagnostic even when the total is unchanged", () => {
    const d = { file: "known.ts", code: 1234, source: "known source", line: 1, message: "known" };
    const input = { startingHead: "approved", baseline: [d], current: [{ ...d, source: "new source" }] };
    expect(checkDiagnosticBaseline(input, { sourceCommit: "approved", count: 1 }).join()).toContain("Unknown diagnostic");
  });
  it("permits line shifts, not duplicate diagnostic occurrences", () => {
    const d = { file: "known.ts", code: 1234, source: "known source", line: 1, message: "known" };
    const input = { startingHead: "approved", baseline: [d], current: [{ ...d, line: 9 }] };
    expect(checkDiagnosticBaseline(input, { sourceCommit: "approved", count: 1 })).toEqual([]);
    input.current.push(d);
    expect(checkDiagnosticBaseline(input, { sourceCommit: "approved", count: 1 }).join()).toContain("Unknown diagnostic");
  });
});
