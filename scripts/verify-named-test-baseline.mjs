import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const key = (file, name) => JSON.stringify([file, name]);
const hashNames = names => crypto.createHash("sha256").update(JSON.stringify([...names].sort())).digest("hex");
export function parseStableFailures(markdown) {
  const section = markdown.split("## Stable failing set by name")[1]?.split(/^## /m)[0];
  if (!section) throw new Error("Stable named baseline section is missing");
  let file;
  const pairs = [];
  for (const line of section.split("\n")) {
    const heading = /^### `([^`]+)`/.exec(line);
    if (heading) file = heading[1];
    else if (file && line.startsWith("- ")) pairs.push([file, line.slice(2)]);
  }
  return pairs;
}

/** A count below the ceiling can never excuse a new test identity. */
export function checkNamedTestBaseline(report, record, baselinePairs) {
  const errors = [], counts = { passed: 0, failed: 0, pending: 0 };
  const run = report?.fullRun;
  if (!run?.full || run.version !== 1 || !path.isAbsolute(run.root ?? "") ||
      !["passed", "failed"].includes(run.reason) || !Array.isArray(run.discoveredFiles) ||
      !run.discoveredFiles.length || !Array.isArray(run.selectedFiles) ||
      JSON.stringify([...run.discoveredFiles].sort()) !== JSON.stringify([...run.selectedFiles].sort()) ||
      !Array.isArray(run.unhandledErrors) || !Array.isArray(report.testResults)) {
    return { errors: ["Completed unfiltered full npm test metadata is required"], counts };
  }
  if (baselinePairs.length !== record.knownBaseline.failures.count)
    errors.push("Stable failure inventory does not match its reviewed count");
  const allowed = new Map();
  for (const [file, name] of [...baselinePairs, ...record.failingTestExceptions.map(e => [e.file, e.fullName])])
    allowed.set(key(file, name), (allowed.get(key(file, name)) ?? 0) + 1);
  const pending = new Map(), seen = new Set(), failedSeen = new Map();
  for (const row of report.testResults) {
    const file = path.relative(run.root, row.name).replaceAll("\\", "/");
    if (seen.has(file)) errors.push(`Duplicate suite result: ${file}`);
    seen.add(file);
    if (!run.discoveredFiles.includes(file)) errors.push(`Undiscovered suite result: ${file}`);
    if (!row.assertionResults?.length) errors.push(`Empty or failed-to-load suite: ${file}`);
    let problems = 0;
    for (const test of row.assertionResults ?? []) {
      if (test.status === "passed") counts.passed++;
      else if (test.status === "failed") {
        counts.failed++; problems++;
        const id = key(file, test.fullName), n = (failedSeen.get(id) ?? 0) + 1;
        failedSeen.set(id, n);
        if (n > (allowed.get(id) ?? 0)) errors.push(`Unknown failing test: ${file} :: ${test.fullName}`);
      } else if (["pending", "skipped", "todo"].includes(test.status)) {
        counts.pending++; problems++;
        if (!pending.has(file)) pending.set(file, []);
        pending.get(file).push(test.fullName);
      } else errors.push(`Unknown test status: ${file} :: ${test.fullName}`);
    }
    if (row.status === "failed" && !problems) errors.push(`Unexplained suite failure: ${file}`);
  }
  for (const file of run.discoveredFiles) if (!seen.has(file)) errors.push(`Missing suite: ${file}`);
  const groups = [...record.knownBaseline.pendingGroups, ...record.additionalPendingExceptions];
  for (const [file, names] of pending) {
    const group = groups.find(g => g.file === file);
    if (!group || names.length !== group.count || hashNames(names) !== group.namesSha256)
      errors.push(`Unknown or changed pending tests: ${file} (${names.length}): ${names.join(" | ")}`);
  }
  for (const error of run.unhandledErrors) errors.push(`Unhandled run error: ${error.name ?? String(error)}`);
  for (const [field, value] of Object.entries(counts)) {
    const reported = report[{passed:"numPassedTests",failed:"numFailedTests",pending:"numPendingTests"}[field]];
    if (reported !== value) errors.push(`Reported ${field} count does not match assertion inventory`);
  }
  const ceiling = record.policy.numericBaseline;
  if (counts.failed > ceiling.failed) errors.push(`Failure ceiling exceeded: ${counts.failed} > ${ceiling.failed}`);
  if (counts.pending > ceiling.pending) errors.push(`Pending ceiling exceeded: ${counts.pending} > ${ceiling.pending}`);
  return { errors, counts };
}

/** Stable source anchors permit line shifts, not new diagnostic occurrences. */
export function checkDiagnosticBaseline(comparison, expected) {
  const errors = [], known = new Map();
  if (comparison.startingHead !== expected.sourceCommit || comparison.baseline.length !== expected.count)
    errors.push("Compiler baseline source or count differs from the approved baseline");
  const diagnosticKey = d => JSON.stringify([d.file, d.code, d.source]);
  for (const d of comparison.baseline) known.set(diagnosticKey(d), (known.get(diagnosticKey(d)) ?? 0) + 1);
  for (const d of comparison.current) {
    const id = diagnosticKey(d), remaining = known.get(id) ?? 0;
    if (!remaining) errors.push(`Unknown diagnostic: ${d.file}:${d.line} TS${d.code}: ${d.message}`);
    else known.set(id, remaining - 1);
  }
  if (comparison.current.length > expected.count) errors.push(`Diagnostic ceiling exceeded: ${comparison.current.length} > ${expected.count}`);
  return errors;
}

async function main() {
  const record = JSON.parse(await fs.readFile("docs/merge-f9340d5b-named-exceptions.json", "utf8"));
  const pairs = parseStableFailures(await fs.readFile(record.knownBaseline.failures.document, "utf8"));
  const report = JSON.parse(await fs.readFile(process.argv[2] ?? "test-results/results.json", "utf8"));
  const { errors, counts } = checkNamedTestBaseline(report, record, pairs);
  for (const evidence of report.fullRun?.browserFailureEvidence ?? [])
    console.error(`BROWSER FAILURE EVIDENCE: ${evidence.test}: ${evidence.directory}`);
  if (errors.length) {
    console.error(`FAIL named test baseline: ${counts.passed} passed, ${counts.failed} failed, ${counts.pending} pending.`);
    errors.forEach(e => console.error(`- ${e}`)); process.exitCode = 1;
  } else console.log(`PASS named test baseline: ${counts.failed} known failures, ${counts.pending} known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main().catch(error => { console.error(`FAIL named test baseline: ${error.message}`); process.exitCode = 1; });
