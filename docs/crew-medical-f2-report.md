# Separate F2 Doctor visits — implementation and evidence

## Scope

F — Medical retains the existing CP Medical controls. F1 — Pre-joining
medicals is a control-free grouping of Fitness & expiry and Clinical details.
F2 — Doctor visits is the third deny-only leaf and inherits CP Medical.
H1/H2 labels become Comments/Actions without changing their permissions.

Migration 0291 was created on crew_sahil, staged outside the watched migration
directory pending preflight. It expands only the deny resource allowlist and
copies every existing Clinical denial to F2, preserving actor and timestamps.
This preserves existing denials as well as inherited grants. No source grant
or historical audit entry is changed.

## Final non-overlapping partition

* **Fitness & expiry:** crew_pre_joining_medicals id, med_uuid, crew_uuid,
  vessel_uuid, vessel_name, examination_date, fit_for_duty, expiry_date,
  sort_order, created_at, updated_at, created_by_uuid, updated_by_uuid,
  is_deleted, is_sync; corresponding approved legacy aliases.
* **Clinical details (F1 only):** attachment_ref, bp, weight,
  any_medication_prescribed, clinic_hospital, and every column of
  crew_medical_attachments; corresponding approved legacy aliases.
* **F2 — Doctor visits:** every column of crew_doctor_visits and
  crew_doctor_visits_attachments, including identity, clinical data,
  provenance and audit columns; the legacy crew doctorVisits JSON column.

Unknown preJoiningMedicals properties continue to fail closed. F2 contains
no pre-joining medical field. F1 contains no visit field or visit count.
Vessel-only Doctor Visits authority is independent of all three leaves.

Complete attachment column sets (the standard audit set is listed explicitly):

* `crew_medical_attachments` (F1 Clinical): id, att_uuid, med_uuid, file_name,
  file_type, file_size, file_path, file_data, uploaded_by_uuid, sort_order,
  created_at, updated_at, created_by_uuid, updated_by_uuid, is_deleted, is_sync.
* `crew_doctor_visits` (F2): id, visit_uuid, crew_uuid, attachment_ref, vessel,
  port, visit_date, doctor_name, clinic_hospital, reason, doctor_comments,
  diagnosis, treatment, follow_up_date, recording_origin, recorded_by_uuid,
  recorded_by_name, recorded_by_designation, recorded_at,
  recorded_assignment_uuid, recorded_vessel_uuid, sort_order, created_at,
  updated_at, created_by_uuid, updated_by_uuid, is_deleted, is_sync.
* `crew_doctor_visits_attachments` (F2): id, att_uuid, visit_uuid, file_name,
  file_type, file_size, file_path, file_data, uploaded_by_uuid, sort_order,
  created_at, updated_at, created_by_uuid, updated_by_uuid, is_deleted, is_sync.

## Verification

* Preflight: **61 roles, zero gains and zero losses**. Existing development
  denials: zero. A separate synthetic check proved all four Clinical denials
  are copied to F2, including an idempotent migration replay.
* Post-build isolated comparison: **61 roles, zero gains, zero losses** across
  all three leaves and the independent Vessel expiry summary.
* Focused permissions, field partition, grid, ownership, attachments, SQL
  legacy filtering and audit tests: **100/100 passed** across seven suites.
* Real isolated browser: **2/2 passed**, including independent F1/F2
  enforcement through Crew Database and the Office Vessel doorway, and the
  existing vessel-recording/provenance journey.
* Both PDF partition cases passed: F1 clinical data allowed/F2 denied, and
  F1 clinical denied/F2 allowed. Denied visit content prints Restricted.
* Normal unmodified `npm test`: **3,453 passed / 161 failed / 67 skipped**,
  301 suite files. The 161 failures and 67 pending tests match the accepted
  named inventory exactly; npm's exit 1 is expected for that inventory.
  No unknown failures, unknown pending tests or unhandled errors.
* Company Forms: **113 files / 828 tests**, all passed.
* TypeScript: **212 baseline / 212 current / zero introduced identities**,
  including zero new diagnostics in touched files.

Normal full run: 03-Dec-2026 **05:09:39–05:24:24 UTC**, implementation commit
`7b3a50969285adf0fd3ad3dff75031ed9e23e336`. No compiler, benchmark, separate
browser helper or other Agent workload was launched alongside it. No retry,
timeout, serialization, named exception, manifest or ceiling was changed.
The standard isolated suites' pre-existing guard setup/teardown was unchanged.

Exact gate output (both verifier processes exited 0):

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

```json
{
  "baselineCount": 212,
  "currentCount": 212,
  "introduced": []
}
```

Runtime caveat: the Agent stopped the main workflow before implementation and
did not issue a start during the full run. On resuming after completion, a
main development backend was nevertheless observed: PID 3895, start
**05:15:44 UTC**. Its origin is not established by that observation; do not
claim that no main server existed throughout the full run. It was stopped
again. The final explicit main-workflow start and preview checks take place
after the final evidence commit, with exact commit/PID/start/check times saved
in generated-artifacts/medical-f2/final-runtime.json.

Evidence files under generated-artifacts/medical-f2/: full-npm-test.log,
full-run-results.json, full-run-start.txt, full-run-status.txt,
named-baseline.log, company-manifest.log, final-typescript-comparison.log and
typescript-comparison.json. No product or test source changed after the
successful full run; closing commits record documentation and the read-only
screenshot driver only.

### Isolated query measurements

Five measured samples per mode, with 10,000 crew, 10,000 pre-joining records,
1,000 visits and 100 current onboard assignments. Times are medians, in ms.

| Mode | Crew list query | Office Doctor Visits tab query | Crew Database F2 query |
|---|---:|---:|---:|
| Inherited | 104.22 | 50.55 | 8.46 |
| Fitness View denied | 80.17 | 51.81 | 10.00 |
| F1 Clinical View denied | 80.80 | 47.30 | 9.64 |
| F2 View denied | 69.50 | Not executed | 1.41 |

These are query timings, not full HTTP response times. The Office F2 gate
refuses the tab before its query (the measured branch is 0.0015 ms, **not**
a query time). The Crew Database F2 query executes its SQL false predicate
and returns zero rows without materialising visit data. The core Crew list
query contains no visit or F1 clinical data. No per-crew permission loop was
added. Vessel-only tab queries remain independent.

Detailed role matrices and all samples:
generated-artifacts/medical-f2/isolated-comparison-and-projections.json.

The first run of two newly added regression tests identified two test-draft
issues: the narrow BP PDF cell wrapped the long test marker, and the cold
browser assertion started before its profile request completed. The retained
browser bundle shows the profile request started at 04:59:33.250 UTC and took
938 ms, after navigation at 04:59:28.201 UTC; there was no transport failure.
The new test now waits for that named profile response before inspecting its
contents, without a sleep, retry or timeout change. The PDF uses a short marker
that fits the actual BP cell. No product code was changed for either issue.
Evidence: generated-artifacts/browser-failures/2026-12-03T04-59-12-739Z-37157c42/.
The next run passed both PDF cases but exposed a separate new-test navigation
assumption: the Vessel screen consumes its deep-link query. Reload therefore
returned to the vessel list, not the selected vessel's tab (confirmed by the
captured `/vessel` URL and list screenshot). The test now navigates to the
explicit vessel deep link before checking F2 denial. No timeout or product
behaviour was changed. Its evidence is retained at
generated-artifacts/browser-failures/2026-12-03T05-02-54-281Z-dc1346d9/.

## Changed files and purpose

### Step 1 — preflight

* shared/crew-medical-permissions.ts — registers the stable third deny-only leaf.
* scripts/verify-crew-medical-f2-preflight.ts — read-only development snapshot
  and disposable migration/effective-actions comparison.
* .local/staged-medical-migrations/0291_crew_medical_doctor_visits.sql — held
  migration outside the watched directory, then moved after preflight.
* docs/crew-medical-f2-report.md — partition, scope, file inventory and evidence.

### Step 2 — enforced split

* migrations/0291_crew_medical_doctor_visits.sql — three-key constraint and
  preservation of existing Clinical restrictions in F2; no source grants.
* server/v2/crew-pool/medicalPermissions.ts — derives independent F2 actions.
* server/v2/crew-pool/medicalReadScope.ts — F2 state/header, SQL predicate and
  independent legacy doctorVisits projection.
* server/v2/crew-pool/medicalWritePermissions.ts — accepts F2 as a write group.
* server/v2/crew-pool/middleware/writeAccess.ts — matching F2 mutations and files.
* server/v2/crew-pool/controllers/crewMedicalController.ts — Restricted F2 reads
  and write-response projections.
* server/v2/crew-pool/repositories/crewMedicalRepository.ts — filters visits in SQL.
* server/v2/crew-pool/services/crewMembersService.ts — filters profile visits
  before materialisation and exposes separate F2 read state.
* server/v2/crew-pool/controllers/crewImportController.ts — preflights visit
  records and visit-file import with F2 rather than F1 Clinical rights.
* server/v2/shared/attachmentAccess.ts — changes only the two Medical table
  branches; visit files use F2 and F1 files retain Clinical, with no training
  or other attachment route change.
* server/v2/vessel/onboardMedical.ts — Office F2 View check; vessel path unchanged.
* server/v2/admin/services/medicalSectionGrants.ts — validates all 12 leaf/action
  pairs; reuses the existing atomic Save and frozen plain-sentence audit.
* client/src/modules/admin/AccessControlPage.tsx — types the third leaf response.
* client/src/modules/admin/api/adminApiV2.ts — validates the F2 response state.
* client/src/modules/admin/MedicalSectionPermissionEditor.tsx — control-free
  F1 group, sibling F2 and one field/source information icon per leaf.
* client/src/modules/admin/crewPoolPermissionTree.ts — H1/H2 display labels only.
* client/src/modules/crew-pool/hooks/useMyMedicalPermissions.ts — validates and
  types independent F2 rights/profile state.
* client/src/modules/crew-pool/CrewInfoForm_v2.tsx — independent F2 controls,
  files, Restricted rendering and fresh export authorisation.
* client/src/modules/vessel/components/OnboardMedical.tsx — Office uses F2
  instead of F1 Clinical; vessel rights stay independent.
* client/src/lib/generateCrewInfoPDF.ts — independent F2 export projection.
* scripts/crew-medical-access-report.mjs — reports three leaves and Office F2.
* scripts/verify-crew-medical-stage-two.ts — all-role compatibility and timed
  SQL projections including F2 denial.
* scripts/capture-medical-f2.mjs — read-only main-preview grid/info evidence.
* tests/integration/crew-medical-parts.test.ts — independent read/write/file,
  legacy SQL and all-leaf atomic audit regressions.
* tests/integration/onboard-medical-access.test.ts — F2 Office restriction
  and independent vessel-authority fixture.
* tests/integration/onboard-medical-browser.test.ts — both real Office screens
  with independent F1/F2 denials; preserves existing onboard journey.
* tests/integration/crew-internal-browser.test.ts — requested H1/H2 labels only.
* tests/unit/access-control-panels.test.tsx — third-leaf response fixture.
* tests/unit/crew-medical-permissions.test.ts — exhaustive disjoint schema partition.
* tests/unit/crew-medical-pdf-partition.test.ts — independent PDF visibility.
* tests/unit/crew-pool-permission-tree.test.ts — H1/H2 display label expectations.
* tests/unit/modules/admin/medical-section-permission-editor.test.tsx — three
  leaf controls, F1 grouping and independent F2 denial.
* docs/crew-medical-stage-two-release.md — supersedes the two-row policy and
  gives migration, Office doorway and deployment checks for three leaves.

## Development-data writes

No development users, crew, visits, files, assignments, source grants or deny
settings were written by the implementation or its evidence scripts.
The observed backend startup applied 0291 at **05:15:49.642474 UTC**:
constraint DDL and one schema_migrations ledger entry (id 335).
The override table remains empty, so zero denial rows were copied.
There is no development visit or fixture creation to remove.
The exact pre-start business-data fingerprints for that unexpected startup
were not captured, so do not claim a whole-task table-by-table proof for it.
Read-only fingerprints of all 296 public tables were captured before the
final controlled restart; the corresponding after-start comparison and exact
runtime facts are retained with the final generated evidence.
The retained main-preview browser only reads and changes local display state;
it never clicks Save. No production database was queried.

Isolated writes: disposable schemas copied 61 role facts and 126 source-grant
facts; benchmark rows were 10,000 crew, 10,000 medicals, 1,000 visits, 100
assignments and one medical attachment. The preflight also seeded four
synthetic old denials and proved their F2 copies. Schemas were dropped.
Normal test suites use only their registered isolated fixture setup/teardown;
the additional browser test's denials and identities are cleaned there.

## Commits

* `5f5aec653` — staged migration, stable resource, preflight and initial report.
* `7b3a50969` — enforced split, migration promotion, grid, exports, tests,
  compatibility measurements and release instructions.
* Closing evidence commit — this report's final full-run/TypeScript results
  and explicit runtime/data-write caveat; no product or test change.
* Final capture-driver commit — uses keyboard activation to avoid a
  hover/focus tooltip overlapping the next information icon; no product or
  automated-test change. The main backend is restarted again after this commit.

## Discuss following point with your Development Team

The existing hover/focus information tooltip can overlap the following row's
icon until focus/pointer leaves it. Keyboard activation works; main-preview
field explanations are captured using that path. Consider a later tooltip
dismissal improvement. No product change for this was included.
