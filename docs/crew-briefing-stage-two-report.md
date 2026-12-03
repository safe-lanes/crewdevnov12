# Part G implementation and evidence

## Stage 1 — read-only preflight

Migration 0292 is free after 0291. It was prepared outside the watched
directory with the crew_sahil / Crew Database Stage 2 header.

`node --import tsx scripts/verify-crew-briefing-preflight.ts` passed:

```text
PASS G preflight: 61 roles; 0 gains; 0 inherited CRUD losses; only approved live-read closure External 4 (Nilesh, SDSD Team); operational Company Forms unchanged.
```

The staged DDL was applied twice in a disposable schema in the registered
isolated test database; it created zero initial overrides. Development was
queried read-only. No production queries, grant changes or frozen-record
changes occurred.

Per-role source/effective actions and the read-only facts are in
generated-artifacts/crew-g/preflight.json. Runtime reader comparison and
query measurements are recorded below after implementation.

## Approved exception

External 4, stored Office users Nilesh (18) and SDSD Team (19), loses the
Office-only direct-request read bypass on both:

* GET /api/v2/briefings/submissions/crew/:crewUuid
* GET /api/v2/debriefings/submissions/crew/:crewUuid
* GET /api/v2/briefings/submissions/:uuid
* GET /api/v2/debriefings/submissions/:uuid
* GET /api/v2/briefings/resolve-creation
* GET /api/v2/debriefings/resolve-creation

The detail responses include recorded answers/signatures/history as
supported by their existing services. Raw signature bytes already require
Crew Database View. No additional raw-file grant is being removed.

G3 must have a separately enforced Crew Database doorway; the original
operational Company Forms API must retain its existing authority. Never
make an operational route depend on G or Crew Database, and never redact a
frozen original to implement a viewer's denial.

## Development writes

No development business-data writes. Only disposable isolated-test schemas
and registered isolated test setup have been used so far. On final backend
start, the normal migration runner is expected to create the empty G override
table and record migration 0292. Final before/after fingerprints will enumerate
that separately; no user, crew, assignment, source grant or real denial is
created or changed for preview evidence.

## Changed files

* shared/crew-briefing-permissions.ts — stable G identity, inherited-rights
  calculation, four actions and one-sentence scope explanation.
* .local/staged-crew-part-migrations/0292_crew_briefing_overrides.sql —
  staged deny-only storage, with no source-grant changes.
* scripts/verify-crew-briefing-preflight.ts — read-only development facts
  and isolated idempotent DDL/initial-action comparison.
* docs/crew-briefing-stage-two-release.md — inheritance, approved named
  narrowing, operational exception and deployment checks.
* docs/crew-briefing-stage-two-report.md — scope, evidence and file inventory.

## Discuss following point with your Development Team

No unrelated correction is included.

## Stage 2 — implementation and focused verification

- G uses `crew_database.briefing`; an absent override inherits each Crew
  Database action and a stored override can only deny. A View denial also
  prevents mutations of content that cannot be viewed. Existing all-vessel
  mutation prohibition and form responsibility/signature/freeze rules remain.
- The grid has one info icon and the approved operational exception in one
  sentence. Source-unavailable actions are disabled with a reason. Part B's
  placeholder is unchanged. All drafts use the existing single atomic Save.
- G1/G2 direct live-form and legacy record/file reads are refused before
  content queries. The complete crew profile and legacy repository reads
  include SQL predicates before materialisation; denied profile arrays are
  null with `briefingAccess: "Restricted"`, never a fabricated zero count.
- G3 uses a separate Crew Database API doorway, reusing the unchanged Company
  Forms router/services. Its lists, requirements, counts, history, answers,
  signatures, previews and frozen PDF requests use that doorway. The original
  operational namespace retains its independent authority. Only transport
  URLs are scoped: no frozen form answers, originals, signatures or PDF bytes
  are rewritten.
- Existing crew PDF/reports do not contain a G section; no new export format
  was added. Any consumer using the full-profile response receives the same
  SQL-filtered G projection. Direct G3 frozen-artifact downloads are refused
  as a whole when G View is denied, not redacted.
- Legacy record/attachment writes and live-form mutations have G action
  checks before writes/file effects. Import preflights include G Create and
  attachment replacement's matching actions. Live-form controls use the
  renderer's existing action-rights/locking inputs, without changing its
  responsibility or signing logic.
- Real HTTP regression saved a G View denial for a local role through the
  screen's combined-permissions path, observed allowed content before and
  **403 Restricted** after, and checked the stored deny/audit. A later forbidden
  parent-only request rolls back the G denial and its audit together. Existing
  labels stay frozen after a role rename.

### Before/after rights

The post-build check uses the **actual runtime reader** against a disposable
schema populated from read-only development facts: 61 roles, zero gains,
zero inherited CRUD losses. It separately reports the existing vessel write
cap rather than treating raw source flags as executable vessel writes.
`generated-artifacts/crew-g/role-actions.csv` lists every role's source and
effective Crew Database actions before/after and live-form View before/after.

Only the approved External 4 live-read closure applies. The 13/14 Ship Company
Forms configurations keep operational authority. One pre-existing test-only
Office user refers to a role name with no active role definition; it is not a
usable trusted developer persona and is reported as an unresolved identity,
not silently mapped to a different role. No existing identity or grant is fixed
as part of this task.

### Query measurements

The isolated fixture has 10,000 crew, 50,000 briefing records and 10,000
debriefing records (five briefings and one debriefing per crew member). The
benchmark calls the actual complete-profile service and briefing repository,
discards one warm-up, and records five samples per state. These are database/
service query timings, not browser or full HTTP latency. Denied HTTP content
requests return 403 before executing those content queries; the denied-list
SQL measurement separately exercises its false predicate.

Final normal-run medians:

| G state | Complete crew profile | Briefing list SQL |
| --- | ---: | ---: |
| Inherited / allowed | 16.61 ms | 2.25 ms |
| View denied | 9.94 ms | 1.16 ms |

All are well below one second. Raw five-sample sets and dataset counts are in
`generated-artifacts/crew-g/query-times.json`. Actual denied content endpoints
return **403 Restricted**, not an empty successful list.

Early focused measurements were under 15 ms for the complete profile and
under 3 ms for the briefing list in both states, including a concurrent
compiler check; they are not substituted for the final normal-run evidence.

### Verification record

Focused Save, rollback, deny, SQL projection, source-cap, attachment and
operational-boundary checks passed. Initial new-fixture setup mistakes
(a field name and a parameterised multi-command query) were corrected only
in the new isolated test. A Company-Forms-only helper invocation exceeded
the shell's five-minute execution limit; it is **not** closing evidence.
Closing gates use only the normal, unmodified `npm test`, with no parallel
Agent workload. No baseline, ceiling, timeout, retry, serialisation or
database guard setting was changed.

### Final normal-run gates — 03-Dec-2026

The normal, unmodified `npm test` ran alone from **08:10:30 to 08:25:54 UTC**,
after implementation commit `a51543ecc36916d0f9d0d505d366d6a9e760f253`.
It reported **3,463 passed, 161 failed and 67 pending** across 303 files.
Its exit code is 1 because the accepted baseline still contains failures;
this is not a claim that every test is green.

Exact closing output:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

TypeScript comparison against the established 212-diagnostic source baseline:

```json
{
  "baselineCount": 212,
  "currentCount": 212,
  "introduced": []
}
```

The comparison checked implementation commit `a51543ecc`; it used a read-only
compiler host, not watched-source swaps. The changed-file/error-file
intersection contains three files with **pre-existing** diagnostics:
`client/src/modules/admin/hooks/useAdminV2.ts`,
`client/src/modules/crew-pool/CrewInfoForm_v2.tsx`, and
`server/v2/crew-pool/services/crewMembersService.ts`.
New diagnostic identities in touched files: **0**. No ceiling or named
baseline was changed. Raw full-run results and quoted gate logs are retained
under `generated-artifacts/crew-g/`.

### Commit and runtime record

1. `0d4ec12d80d03b143e64be7ce48d6c848fe8779e` — 03-Dec-2026
   **07:23:23 UTC** — staged migration and approved compatibility preflight.
2. `a51543ecc36916d0f9d0d505d366d6a9e760f253` — 03-Dec-2026
   **08:09:14 UTC** — complete implementation and regression tests; the
   49-file implementation inventory is below.
3. The closing evidence commit changes this report only. Its final hash/time,
   the actual listening backend PID/start time and signed-in main-preview
   check time are captured **after that commit** in
   `generated-artifacts/crew-g/final-runtime.json`.

The main workflow stayed stopped throughout implementation and all gates.
Closing requires the listening backend's actual UTC start to be strictly
later than the closing evidence commit, not merely the implementation commit.
No further commit is made after that runtime check.

### Development write inventory and preview evidence

- Read-only snapshots before activation and after the normal full run cover
  **296 tables / 17,511 rows**: **zero changed table fingerprints**.
- No development user, crew member, vessel, assignment, existing source grant,
  real G denial, frozen form, signature or business attachment was created,
  changed or removed for this task or its main-preview check.
- The authorised startup writes are migration **0292**: a new empty
  `adm_crew_section_overrides` table (with its sequence, indexes and checks)
  and its migration-ledger entry. No denial is seeded. The final runtime
  record enumerates the actual before/after table differences.
- Test setup/data writes, including 10,000 crew and 60,000 G records, were
  confined to the registered isolated test database and disposable schemas,
  which were dropped. Normal suites retained only their pre-existing fixture
  setup/teardown operations. No production database was queried.
- Signed-in main-preview evidence is read-only: the real G row, its one
  scope sentence, its inherited source status and the untouched Part B
  placeholder. Real denial persistence/enforcement is proven by the isolated
  HTTP test, not by changing a development role.
- Runtime JSON, the post-start development comparison and preview screenshot
  are retained under `generated-artifacts/crew-g/`. They are generated after
  the final commit so checking them does not require another commit/restart.

### Implementation file inventory

The following list covers the implementation step; Stage 1's five files and
the staged-to-final migration move are also listed above.

| File | Purpose |
| --- | --- |
| `migrations/0292_crew_briefing_overrides.sql` | Promoted preflighted empty deny-only storage. |
| `shared/crew-briefing-permissions.ts` | Stable G identity, rights and one-sentence scope. |
| `shared/v2/admin/schema.ts` | G override model, audit columns, insert schema and types. |
| `shared/v2/admin/accessAuditPresentation.ts` | Plain frozen-label G deny/restoration sentences. |
| `server/v2/crew-pool/briefingPermissions.ts` | Tenant-bound source/override resolution. |
| `server/v2/crew-pool/briefingReadScope.ts` | Request-local G state and pre-query doorway rejection. |
| `server/routes.ts` | Install G scope and independently gated G3 namespace. |
| `server/v2/crew-pool/routes.ts` | Own effective-G-permissions endpoint. |
| `server/v2/crew-pool/middleware/writeAccess.ts` | Enforce matching G write action before side effects. |
| `server/v2/crew-pool/repositories/crewBriefingRepository.ts` | SQL-filter legacy G records and attachments. |
| `server/v2/crew-pool/services/crewMembersService.ts` | Filter full-profile G queries and mark Restricted. |
| `server/v2/crew-pool/controllers/crewImportController.ts` | Preflight G imports and attachment replacements. |
| `server/v2/briefings/service.ts` | Narrow Office-only live-read authority by G View. |
| `server/v2/debriefings/service.ts` | Apply the same approved live-read closure to G2. |
| `server/v2/shared/attachmentAccess.ts` | Deny G-owned files only; other attachment owners unchanged. |
| `server/v2/admin/services/briefingSectionGrants.ts` | Validate and atomically audit G denials/restoration. |
| `server/v2/admin/services/accessControlWrites.ts` | Include G in the existing atomic combined Save. |
| `server/v2/admin/controllers/accessControlController.ts` | Read a selected role's G state. |
| `server/v2/admin/routes.ts` | Trusted-admin selected-role G endpoint. |
| `client/src/modules/admin/BriefingSectionPermissionEditor.tsx` | Real G checkboxes, source/status text and one info icon. |
| `client/src/modules/admin/crewPoolPermissionTree.ts` | Replace only the G placeholder with its real editor marker. |
| `client/src/modules/admin/AccessControlPage.tsx` | Bind G drafts to role selection and the single Save. |
| `client/src/modules/admin/api/adminApiV2.ts` | Typed G read and combined-save payload. |
| `client/src/modules/admin/hooks/useAdminV2.ts` | Carry G denials through the existing save mutation. |
| `client/src/modules/crew-pool/hooks/useMyBriefingPermissions.ts` | Fresh, fail-closed own G access query. |
| `client/src/modules/crew-pool/hooks/useMyMedicalPermissions.ts` | Type the full-profile G restriction marker without changing Medical access. |
| `client/src/modules/crew-pool/CrewInfoForm_v2.tsx` | Restricted G display and matching G controls/live-host rights. |
| `client/src/modules/crew-pool/components/BriefingLiveSubmissionHost.tsx` | Feed narrowed G rights into existing renderer and fixed-part locks. |
| `client/src/modules/crew-pool/components/DebriefingLiveSubmissionHost.tsx` | Apply the same existing renderer controls to G2. |
| `client/src/components/configured-form/CompanyFormsApiBoundary.tsx` | Scope only the Crew Database G3 transport namespace. |
| `client/src/modules/crew-pool/components/CrewCompanyFormsHistory.tsx` | Enter the G3 namespace for profile history/rendering. |
| `client/src/modules/crew-pool/components/CrewCompanyFormsHome.tsx` | Scope G3 home/count/eligible-form requests and caches. |
| `client/src/modules/crew-pool/components/assignmentFormRequirementsQuery.ts` | Scope G3 requirements without changing operational defaults. |
| `client/src/modules/crew-pool/components/AssignmentFormRequirements.tsx` | Keep G3 start/retry actions inside its gated doorway. |
| `client/src/modules/crew-pool/components/AssignmentDimensionInspector.tsx` | Scope G3 context reads and cache identity. |
| `client/src/components/configured-form/RequiredFormDetails.tsx` | Scope G3 pinned-definition reads and caches. |
| `client/src/components/configured-form/companySubmissionContract.ts` | Scope G3 live/render/history/signature requests and raw links. |
| `client/src/components/configured-form/CompanyPdfActions.tsx` | Scope G3 original-PDF status/download/handover requests. |
| `scripts/verify-crew-briefing-preflight.ts` | Staged DDL, actual-reader role comparison and all-role CSV. |
| `scripts/crew-database-production-access-check.mjs` | Read-only per-tenant Office live-read bypass review. |
| `tests/integration/access-control-management.test.ts` | Real local-role G Save, enforcement, rollback and frozen audit regression. |
| `tests/integration/crew-briefing-access.test.ts` | Isolated G projection, file/boundary checks and realistic query timings. |
| `tests/unit/crew-briefing-grid.test.tsx` | Deny-only G checkbox/status/source behavior. |
| `tests/unit/access-control-panels.test.tsx` | Bind the existing grid/save tests to real G state; retain Part B checks. |
| `tests/unit/crew-company-forms-home.test.tsx` | Verify G3 uses its namespace while operational defaults stay unchanged. |
| `docs/crew-database-part-access-scope.md` | Record the approved named External 4 closure. |
| `docs/production-checklist.md` | Require per-tenant Office bypass review before deployment. |
| `docs/crew-briefing-stage-two-release.md` | Migration rollout, rollback limits and operational exception. |
| `docs/crew-briefing-stage-two-report.md` | Commit, validation, measurement and write evidence. |
