# Access Control Save repair

## Cause and provenance

Observed main-server error at 03-Dec-2026 05:36:03 UTC:

```text
[AccessControl] AccessControlError: Active eligible parent role not found.
    at writeActionDecisions (.../server/v2/admin/services/accessControlManagement.ts:152:68)
    at async .../server/v2/admin/services/accessControlWrites.ts:78:31
status: 400
```

The failed target, TEST ONLY Crewing Manager, is active, Office-classified and
locally created (`parent_owned=false`). There are eight active local roles
and 38 active parent-owned roles in the 61 stored role records. This proves
the reported local-role failure; it does not prove every parent role fails.

The parent-only action-grant guard originated in
`077bacd67a5fcf9efeef2efc772bf0eb207617b4` (11-Oct-2026).
The combined Save began calling it unconditionally for Company Forms in
`5c8803225c522e1904752e24d076d8c15bd92c38` (30-Oct-2026).
The screen submits all-false optional grant groups even when only a menu or
Medical permission changed. Those unchanged defaults were rejected before
the writer inspected whether any action grant actually changed.
**This Save defect predates F2; F2 did not introduce the guard or its caller.**

The unticked B/G display was introduced by the earlier hierarchy work,
`5201ed7b6ffeefb67c75d39d05d343b1c8864e04`, not by F2.

## Partial-write proof

Read-only raw-precision fingerprints of every public table were compared:
03-Dec-2026 05:33:58.681 UTC, before the failed Save, against
05:40:47.422 UTC, afterwards. **296 tables; zero changed tables.**
This covers all roles' menu/action grants, Medical/Recruitment denials and
audit records, not only the selected role. Nothing persisted and nothing
needed restoring. Evidence:
generated-artifacts/access-control-save-repair/failed-save-data-comparison.json.

## Repair boundary

Keep the same single managed transaction and all authority/parent safeguards.
For a valid active local target in the combined Save only, permit unchanged
effective action decisions to pass without creating stored grant rows.
Absent and false both mean not allowed. Any requested action-authority change
still runs the existing eligibility check and refuses the entire Save if
ineligible. Never silently drop a real requested change.
Standalone and management-grant paths keep their existing strict policy.

B/G must display their actual Crew Database inherited action values, disabled,
including the derived Select All state. Their exact information sentence is:
“Inherits Crew Database. Independent control coming in a later release.”
They remain display-only and never appear in the saved resource list.

## Why earlier tests passed

The 100 focused checks covered Medical leaf writers, read/write/file
enforcement, field ownership, SQL projections, audit and grid presentation.
They did not perform a combined HTTP Save for a local target.
The two PDF cases do not save permissions. The two Doctor Visits browser
journeys exercise visit access/recording, not Admin Save. The existing real
combined-grid browser fixture explicitly uses `parent_owned=true`, so it
does not expose the local-target bug. This was a real coverage gap.

The new regression sends the same combined PUT URL through the real trusted
management middleware, controller and transaction against the isolated
database; it verifies persisted menu/F2 changes and audits. A companion test
proves a genuinely forbidden action grant still rolls everything back.

## Earlier F2 closing gates

Normal full run at implementation commit 7b3a50969, 03-Dec-2026
05:09:39–05:24:24 UTC: 3,453 passed / 161 known failed / 67 pending.

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

TypeScript then: 212 baseline / 212 current / zero introduced identities.

## Repair verification

The new real HTTP regression failed before the fix with the same server error
and HTTP 400 instead of 200. The first draft used happy-dom fetch, which
blocked the test-only ephemeral HTTP origin under its same-origin policy;
the harness now uses Node's HTTP client. No product CORS setting changed.
Both draft results are retained, not presented as a passing product test.

After the fix, the full Access Control authority/transaction integration file
and Admin panels unit file passed: **129/129 tests**, 03-Dec-2026
05:50:20 UTC. This includes the new real HTTP persistence and rollback cases,
the existing parent-only target refusal, manager/recovery safeguards and the
B/G inherited-allowed and inherited-unavailable displays.

Repair code makes no schema or grant migration. It does not change actor
authority, management eligibility, allowed Company Forms actions, Training
readers, attachment routes, Part H behaviour or the approval engine.

## Closing gates for this repair

Normal, unmodified `npm test`, at implementation commit
`09e05b862da8aa72755bd622028f21eee8a5e9b8`:
03-Dec-2026 **05:57:00–06:12:03 UTC**. No other Agent workload ran alongside
it; the main backend remained stopped. No retries, timeout increases,
serialization changes, guard changes, named-baseline edits, manifest edits or
ceiling increases.

**3,455 passed / 161 known failed / 67 pending**, 301 files, 3,683 tests.
The normal npm exit is 1 because the known failing tests remain; both
closing verifiers exited 0:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

TypeScript compared with task-start 63717e34a:

```json
{"baselineCount":212,"currentCount":212,"introduced":[]}
```

Zero new diagnostic identities and zero new errors in touched files.
The closing documentation commit changes no TypeScript source. The F2
implementation is otherwise complete; this full run also contains its
Medical, PDF and Doctor Visits browser coverage.

Evidence is under generated-artifacts/access-control-save-repair/:
full-npm-test.log, full-run-results.json, named-baseline.log,
company-manifest.log, typescript-comparison.log, focused-after-fix.log.
Post-final-commit backend PID/start time and signed-in main-preview check
are recorded in final-runtime.json and main-preview.json in that directory.

Implementation commits, each with its changed files:

1. `31a022d590243e2a7eb3a71eff3bad83605b497c` — reproduced the HTTP failure;
   changed the integration test and added this report.
2. `09e05b862da8aa72755bd622028f21eee8a5e9b8` — repaired Save and inherited
   display; changed the two server writers, AccessControlPage, Admin panels
   unit test and this report.
3. Closing documentation commit — added final full-run results to this report.
   Its actual hash/time are in final-runtime.json, avoiding a self-referential
   commit hash in the file being committed.

## Development-data writes

**Zero development-data writes.** Read-only queries and generated evidence
only. No development role, user, grant, denial, audit, fixture, crew or medical
record changed. No migration was added. After the full run, all **296 public
tables** still matched the pre-repair fingerprints exactly.
All regression fixture mutations ran inside disposable schemas in the
registered isolated test database and were torn down. The new HTTP tests
created local/parent role facts, a trusted test actor, menu changes, an F2
denial and append-only audit rows within that disposable schema; the schema
was dropped. No production query was made.

## Changed files

* tests/integration/access-control-management.test.ts — real combined HTTP
  Save for a local role and whole-transaction refusal regression.
* docs/access-control-save-repair.md — cause, commit attribution, partial-write
  proof, coverage explanation, file inventory and closing evidence.
* server/v2/admin/services/accessControlManagement.ts — permit strictly
  unchanged optional action decisions for active local targets only when the
  combined writer requests it; preserve parent checks on actual changes.
* server/v2/admin/services/accessControlWrites.ts — opt the three submitted
  optional action groups into that no-write handling inside the same atomic
  transaction; no partial Save or independently committed operation.
* client/src/modules/admin/AccessControlPage.tsx — render B/G from Crew
  Database's actual action values, with disabled controls and exact help text.
* tests/unit/access-control-panels.test.tsx — verify all five B/G checkbox
  states match allowed/unavailable Crew Database inheritance and stay disabled.

## Discuss following point with your Development Team

None changed outside this repair.
