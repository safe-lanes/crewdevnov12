# Medical-only Stage 2 implementation and verification record

Starting product baseline: `b78d1bf4f5dcaa11bca8e34dcda040c6eda1d1de`.
The main backend remained stopped during implementation and validation.
No production database was queried.

## Compatibility and authority

- Compared all **61 stored roles** in the registered isolated database using
  the implemented permission reader: **zero CP-derived action gains, zero
  CP-derived action losses, zero independent Vessel-summary differences**
  with no denial configured.
- The six previously identified operational readers retain Vessel View plus
  Vessel Database View as their summary source. CP Medical is not added.
- Explicit Fitness View denial changes that summary to **Restricted**.
- Vessel Doctor Visits remains independent; the Office doorway additionally
  requires Clinical details View.
- This is not a promise to preserve old direct-request bypasses. Medical reads,
  files and exports now check their CP source. In the development snapshot,
  Master and PDF Layout Review Vessel have Crew Database View but no CP Medical
  View: their direct Medical read gap is closed, without changing either grant.
  The Medical tab already followed CP Medical. The operator report exposes this
  separately as `medicalDirectReadGapClosed`; claimed legitimate dependencies
  require review, not a compensating grant.
- Both new rows are deny-only. A source-unavailable cell cannot grant. The
  Fitness View cell separately explains its operational-summary effect.
- Clinical-only F1 editing uses a derived opaque reference, not the withheld
  Fitness UUID. Existing action, ownership and parent-lock guards still apply.

## Query measurements

Registered isolated database; disposable synthetic data: 10,000 crew,
10,000 F1 records, 100 onboard assignments and 1,000 doctor visits.
Five measurements per mode; medians:

| Mode | Crew list query | Actual Doctor Visits query function |
|---|---:|---:|
| No denial | 90.8 ms | 50.8 ms |
| Fitness View denied | 83.0 ms | 49.4 ms |
| Clinical View denied | 71.8 ms | Office query not executed — Restricted |

These are query-function times, **not full HTTP or browser latency**. They
exclude authentication/permission-read latency. Different warm-cache timings
are not claimed as a performance improvement. The Office Clinical denial
prevents the tab's data query; vessel authority is independent.

Evidence:
`generated-artifacts/medical-stage-two-checks/isolated-comparison-and-projections.json`.
SQL checks cover the exact F1 partition, Clinical-only files/reference,
Fitness-only absence of clinical/files, and refusal of unknown legacy keys.

## Step commits and changed files

### 1 — Foundation — `14fcf63f780b4c67df3a78190787d530352f23a4`

| File | One-line purpose |
|---|---|
| `.local/staged-medical-migrations/0289_crew_medical_overrides.sql` | Initially staged deny-only storage outside the watched directory |
| `.local/staged-medical-migrations/0290_crew_medical_override_check.sql` | Initially staged compatibility verification outside the watched directory |
| `shared/crew-medical-permissions.ts` | Stable resources/actions and non-overlapping field partition |
| `server/v2/crew-pool/medicalPermissions.ts` | Read existing source grants and deny-only overrides |
| `server/v2/admin/services/medicalSectionGrants.ts` | Validate and audit Medical denial changes inside the combined transaction |
| `server/v2/admin/services/accessControlWrites.ts` | Add optional Medical denials to the existing atomic Save |
| `server/v2/admin/controllers/accessControlController.ts` | Expose administrator-only Medical permission reads |
| `server/v2/admin/routes.ts` | Register the protected Medical permission endpoint |
| `docs/crew-medical-stage-two-preflight.md` | Record the operator-approved independent-summary decision |
| `tests/unit/crew-medical-permissions.test.ts` | Check deny-only inheritance and disjoint fields |

The new field-count test initially expected 21 instead of 20. The partition
itself was correct; the expectation was corrected in step 2.

### 2 — Permission grid — `e9b9b41a53408339a5e08485d1557720ba77ab2e`

| File | One-line purpose |
|---|---|
| `client/src/modules/admin/AccessControlPage.tsx` | Role-bound Medical loading, source display, discard guards and atomic Save |
| `client/src/modules/admin/MedicalSectionPermissionEditor.tsx` | Only two Medical rows, text outcomes and the distinct Vessel source |
| `client/src/modules/admin/api/adminApiV2.ts` | Medical read client and combined-save payload |
| `client/src/modules/admin/hooks/useAdminV2.ts` | Save typing and permission-query invalidation |
| `tests/unit/modules/admin/medical-section-permission-editor.test.tsx` | Test source differences, unavailable controls and no-gain behavior |
| `tests/unit/crew-medical-permissions.test.ts` | Correct the expected field count to 20 |

### 3 — Enforcement — `01a7bfc0baa6f3344792ff3a149c57140824efed`

| File | One-line purpose |
|---|---|
| `.local/staged-medical-migrations/0289_crew_medical_overrides.sql` | Remove the staging copy after the preflight passed |
| `.local/staged-medical-migrations/0290_crew_medical_override_check.sql` | Move verification out of staging after the preflight passed |
| `migrations/0289_crew_medical_overrides.sql` | Install deny-only storage and strict database-side legacy projection |
| `migrations/0290_crew_medical_override_check.sql` | Verify storage/function compatibility without grants |
| `server/database.ts` | Project legacy Medical JSON in SQL before storage results materialize |
| `server/routes.ts` | Establish the Medical boundary for both production and development entry points |
| `server/v2/crew-pool/medicalPermissions.ts` | Keep the reusable reader free of application bootstrap side effects |
| `server/v2/crew-pool/medicalReadScope.ts` | Per-request rights, SQL projection, restricted metadata and independent summary denial |
| `server/v2/crew-pool/medicalClinicalReference.ts` | Resolve scoped Clinical-only editing handles before existing guards |
| `server/v2/crew-pool/medicalWritePermissions.ts` | Classify changed fields and require every affected Medical action |
| `server/v2/crew-pool/middleware/writeAccess.ts` | Enforce Medical groups before record/file effects |
| `server/v2/crew-pool/repositories/crewMedicalRepository.ts` | Database-side field/file projection and safe mutation replies |
| `server/v2/crew-pool/services/crewMembersService.ts` | Project Medical data in aggregate profiles with explicit restriction state |
| `server/v2/crew-pool/services/crewMedicalService.ts` | Restrict fitness results and omit complete latest-Medical objects for Fitness-only readers |
| `server/v2/crew-pool/controllers/crewMedicalController.ts` | Restricted direct reads and mutation replies |
| `server/v2/crew-pool/controllers/crewImportController.ts` | Authorize affected Medical groups before bulk/file import |
| `server/v2/crew-pool/controllers/crewTransferController.ts` | Require Medical actions before copied Medical data is written |
| `server/v2/crew-pool/routes.ts` | Register the current-user permission read and scoped handle resolver |
| `server/v2/shared/attachmentAccess.ts` | Add Clinical View only to Medical/doctor-visit file owners |
| `server/v2/vessel/onboardMedical.ts` | Narrow Office reads without changing vessel authority |
| `server/v2/vessel/onboardMedicalRead.ts` | Extract the unchanged tab SQL for direct query measurement |
| `server/v2/vessel/services/vesselPlanningService.ts` | Suppress denied medical expiry in SQL and return Restricted |
| `scripts/verify-crew-medical-stage-two.ts` | Isolated all-role comparison, SQL projection checks and query timings |
| `scripts/crew-medical-access-report.mjs` | Operator-run read-only Medical source/denial report |
| `scripts/crew-database-production-access-check.mjs` | Include the Medical report in the existing tenant assessment |
| `tests/integration/crew-medical-parts.test.ts` | Exercise projection, files, mixed writes, ownership, references and audit rollback |
| `tests/integration/crew-write-access.test.ts` | Clone new override storage into existing isolated write fixtures |
| `tests/integration/onboard-medical-access.test.ts` | Add the Office Clinical source to isolated fixtures |
| `docs/crew-medical-stage-two-preflight.md` | Record implemented-reader comparison before migration promotion |
| `docs/crew-medical-stage-two-release.md` | Medical rollout, review, source exceptions and rollback limitations |
| `docs/production-checklist.md` | Required tenant checks and client Clinical-access review |

### 4 — Medical screens and PDF — `83553092d57035f8f0cbf35bd24f361723cb1678`

| File | One-line purpose |
|---|---|
| `client/src/modules/crew-pool/CrewInfoForm_v2.tsx` | Split F1/F2 controls, sparse writes, restricted states and fresh export authorization |
| `client/src/modules/crew-pool/hooks/useMyMedicalPermissions.ts` | Fetch and validate fresh Medical permissions/profile projections |
| `client/src/lib/generateCrewInfoPDF.ts` | Print only authorised Medical groups and explicit Restricted labels |
| `client/src/modules/vessel/VesselModule_v2.tsx` | Render Restricted expiry neutrally rather than as a date/state colour |
| `client/src/modules/vessel/components/OnboardMedical.tsx` | Restrict Office content without coupling vessel viewers to CP Medical |

### 5 — Fixture ordering — `6fb85ad477251703be710dcf74e032c08d6bf4d2`

| File | One-line purpose |
|---|---|
| `tests/integration/onboard-medical-access.test.ts` | Preserve the default-off assertion and prove vessel independence under denials |

The first focused run had nine cascading failures because its initial
no-grants assertion encountered the newly added CP fixture grant and stopped
before creating later fixture grants. The grant was moved to its proper setup
point, without weakening that assertion. The corrected suite passed **13/13**.

### 6 — Existing fixture integration — `54ae4dce825a6df8e472c628d3e4c7e1d1d83e75`

| File | One-line purpose |
|---|---|
| `tests/unit/access-control-panels.test.tsx` | Mock Medical reads, expect the atomic payload and its truthful discard copy |
| `tests/integration/api/attachment-security.test.ts` | Supply the newly enforced CP Medical source for existing permitted fixture actors |
| `scripts/crew-medical-access-report.mjs` | Flag old direct-read gaps separately from Office doorway source review |
| `scripts/crew-database-production-access-check.mjs` | Include Medical source-review flags in operator stop/review output |
| `docs/crew-medical-stage-two-release.md` | Explain direct-request gap closure without claiming grants were unchanged at every old route |

The first normal full run (09:00–09:14 UTC on 2 December 2026) reported
**3421 passed / 172 failed / 67 pending**, with zero unhandled errors:
seven old Access Control tests lacked the Medical read mock; four raw Medical
attachment tests lacked CP Medical source grants. Its Company Forms result
was **824/828 across 113 files**. No names or ceilings were changed.
The updated-fixture run passed **127/128**; the remaining assertion expected
the old “all four sets” copy despite six permission groups. Its expectation
was updated to the exact truthful discard message, not weakened.

## Final gates

Normal **unmodified `npm test`**, 09:26:25–09:41:15 UTC on 2 December 2026,
with no concurrent Agent compiler, benchmark, helper or main backend:
**3432 passed / 161 failed / 67 pending**, zero unhandled errors. The command's
exit status is 1 because the accepted named failures remain; both gates below
returned 0.

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

Logs and the complete normal-run JSON are retained under
`generated-artifacts/medical-stage-two-checks/final-*`.

The earlier read-only compiler-host comparison at
`6fb85ad477251703be710dcf74e032c08d6bf4d2` reported:

```text
baselineCount: 212
currentCount: 212
introduced: []
```

The final-HEAD comparison is recorded separately in
`generated-artifacts/medical-stage-two-checks/final-typescript-identity-comparison.log`
after the documentation commit, before main-backend startup. No product source
changed after the full run.

No named-test record, Company Forms manifest, timeout, retry setting,
serialization setting or database guard has been changed.

### 7 — Final source check and report — `f78af87277a529b45d2eeeb0070399d64e0d2896`

The final review also made the Vessel summary's existing Vessel View plus
Vessel Database View source explicit in the SQL disclosure condition. It
still does not require CP Medical. A missing operational source or explicit
Fitness denial yields Restricted rather than a medical state.
The implemented helper was rechecked against all 61 roles at 09:25 UTC:
zero gains, zero losses, zero differences. The query measurements above
are from that final isolated comparison.

| File | One-line purpose |
|---|---|
| `server/v2/crew-pool/medicalReadScope.ts` | Combine existing operational source with the deny-only narrowing |
| `server/v2/vessel/services/vesselPlanningService.ts` | Apply that exact visibility condition before Medical results materialize |
| `scripts/verify-crew-medical-stage-two.ts` | Compare the actual operational visibility helper for every stored role |
| `tests/integration/crew-medical-parts.test.ts` | Verify a missing operational source cannot disclose expiry |
| `docs/crew-medical-stage-two-implementation-report.md` | Record each commit/file, measurements, gate outcomes and write inventory |

### 8 — Closing documentation

| File | One-line purpose |
|---|---|
| `docs/crew-medical-stage-two-preflight.md` | Mark the original stopped-state statements as historical |
| `docs/crew-medical-stage-two-implementation-report.md` | Quote final normal-run gates and identify post-commit attestations |

The closing commit's HEAD and subsequent backend start time are reported in
the completion message. Runtime and before/after startup fingerprints are
retained under `generated-artifacts/medical-stage-two-checks/`. The main
backend must not start until after that commit.

## Development and isolated writes

Before main-backend startup: **zero development-data writes**. No user, role,
source grant, vessel assignment, crew, Medical record, visit or file was
created/changed in development. Production was not queried.

The main startup will apply only missing migrations 0289/0290: new empty
override storage, a strict SQL projection function, verification and tenant
migration-ledger entries. No denial or CP grant is seeded.

Isolated verification copied only role/menu/grant facts to disposable schemas;
each was dropped. Synthetic benchmark records were confined to the registered
automated-test database and removed with their schema. The final exact-tab
benchmark created 10,000 crew, 10,000 Medical rows, 1,000 visits, 100 assignments
and one attachment. No on-disk fixture Medical file was created by that script.
Earlier script checks used the same disposable approach; failed script setups
were cleaned in `finally`. The normal suites used their existing registered
isolated setup/teardown, plus the new private Medical test schema.

## Discuss following point with your Development Team

No unrelated repair was made. The operational training readers, their
development-team-owned attachment routes, Part H and
`server/v2/approval-engine` remain outside this slice.
