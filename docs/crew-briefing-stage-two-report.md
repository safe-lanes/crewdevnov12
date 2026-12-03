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

Final normal-run medians and gate quotes will be recorded after the full run.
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
