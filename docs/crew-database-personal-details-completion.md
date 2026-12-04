# Part B personal-details implementation — closing evidence

## Scope delivered

Independent deny-only **B — Personal details**, inheriting Crew Database.
Operational identity/crewing fields retain their existing authority. Private
structured fields, family existence and newly generated B-derived outputs are
protected. The production tenant-review script and operator checklist name the
read-gap closures, affected roles and stored-user counts.

The field partition, 25-role cohort, unmatched registered fixture explanation,
per-path effects, deployment/rollback limits and tester steps are in
`docs/crew-database-personal-details-release.md`. Files and frozen records owned
by other workflows deliberately retain their own permissions; they are not
redacted by B.

Implementation steps:
1. `10385ec3e`: SQL projections, deny storage/catalogue constraint, atomic audited
   Save, write enforcement, read-only operator report and isolated HTTP tests.
2. `4a949b49c`: grid/cascade, operational/private form split, generated output,
   compliance Restricted rendering, regression tests and release instructions.
3. This documentation-only closing commit records the normal gate results.
   The main backend must start strictly after this final commit.

## Normal, unmodified full run

`npm test` (`vitest run`), started **2026-12-04 13:27:30 UTC**, duration
**887.88 seconds**, with no concurrent TypeScript check or other Agent work.
No retry, timeout increase, serialization change, baseline edit, ceiling
increase or new database-guard bypass was made.

Raw result: **3,539 passed / 161 failed / 67 skipped**, 3,767 total.
`npm test` exits **1** for those known failures; it is not an all-green suite.
The requested name-gated closing checks both exit **0**:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

Commands: `node scripts/verify-named-test-baseline.mjs` and
`node scripts/verify-company-forms-full-run.mjs`, both consuming the normal run,
not a selected-file or modified run.

Read-only TypeScript compiler-host comparison against preflight commit
`763788c5e`:

```json
{"baselineCount":212,"currentCount":211,"introduced":[]}
```

**Zero new diagnostic identities**, including touched files. The count
ratcheted down by one; it was not hidden by a baseline/ceiling change.

## Effective rights and performance

Actual permission resolver comparison in an isolated database/schema:

```text
PASS actual Part B effective actions: 61 roles / 244 actions; 0 gains; 0 inherited-action losses; 0 development writes.
PASS unchanged initial effective actions: 61 roles, 7808 cells, 0 gains, 0 losses, 0 writes.
```

This does **not** claim zero read-gap losses: the AUTH-only private closures are
explicitly listed in the release document. The two already CD-protected path
groups are correctly distinguished from the four actual bypass groups.

Normal-full-run query medians, 10,000 isolated crew, five samples each:

| Query | No B denial | B View denied |
|---|---:|---:|
| Full crew list | 230.4 ms | 215.6 ms |
| Name/ID search | 32.7 ms | 32.4 ms |
| Full profile | 12.0 ms | 10.5 ms |

All measured query/service paths remain under one second. These are not
browser/network response-time claims. No pagination or new index was added.

## Writes and retained evidence

Before restarting the main backend, all **297 development table fingerprints
were unchanged** from the implementation's before snapshot. No development
users, assignments, grants, overrides, crew, private fields or fixtures were
created/changed. All new fixtures were isolated and torn down:
- Each personal integration run: 10,000 crew, 10,000 personal-detail rows,
  10,000 addresses, one family/spouse row, one child and one NOK row;
  three test users/roles, two menu rows and two source grants. The real combined
  HTTP Save creates the B denial and ordinary permission/audit records; tests
  update one test crew name and operational next-availability, then drop their
  entire private schema. Copied isolated master reference rows are also dropped.
- Effective-actions comparison: isolated copies of all 61 development roles,
  source grants and one Crew Database menu; no denial, then schema teardown.
- The normal full run also runs the suites' pre-existing isolated fixtures
  under their existing guards. No guard was weakened or relocated.

The required final main-backend start is expected to apply **migration 0293's
CHECK-constraint change and one `schema_migrations` row**. It does not insert
denials or alter source grants. The post-start comparison and migration ledger
must be checked and any additional development change explicitly reported.

Evidence root: `generated-artifacts/crew-personal-details/`:
- `full-normal.log`, `full-normal-results.json`, `named-baseline.log`,
  `company-manifest.log`, `typescript-comparison.log`.
- `role-actions.json`, `query-times.json`, `search-plan.json`,
  `production-access-check-development.json`.
- `development-before.json`, `development-before-start.json` and post-start
  fingerprints: counts/hashes only, no row contents.
- `runtime-final.json`: final commit/time and actual listening backend PID/
  start time; the latter must be strictly later than the final commit.
- `main-preview.json` and `main-preview-a-h.png` / `main-preview-b-info.png`:
  post-start main proxied preview, A–H row heights and the full B explanation.
  The verification browser refuses every non-read API request and never Saves.

## Changed files — one-line purposes

Paths below are relative to the repository root, since preflight commit
`763788c5e`. No development-team-owned training reader/attachment route,
B6 signature route, Part H authority or approval-engine file was changed.

| File | Purpose |
|---|---|
| `shared/crew-personal-permissions.ts` | Define the private/operational partition, B key, help text and deny-only actions. |
| `shared/crew-mapping.ts` | Preserve Restricted when deriving age from DOB. |
| `migrations/0293_crew_personal_details.sql` | Admit B in the existing deny table without changing grants or rows. |
| `server/routes.ts` | Establish tenant/auth-resolved personal scope before public reads. |
| `server/database.ts` | Project legacy private columns in SQL while preserving Medical projection. |
| `server/v2/crew-pool/personalPermissions.ts` | Resolve effective B rights using the trusted production role identity. |
| `server/v2/crew-pool/personalReadScope.ts` | Provide request-scoped SQL projections and fixed Restricted state. |
| `server/v2/crew-pool/personalWritePolicy.ts` | Detect private mutations without a guessed-value/existence oracle. |
| `server/v2/crew-pool/middleware/writeAccess.ts` | Enforce the matching B write action before existing handlers. |
| `server/v2/crew-pool/routes.ts` | Expose effective personal permissions to the form. |
| `server/v2/crew-pool/controllers/crewPersonalController.ts` | Return fixed Restricted addresses before querying private rows. |
| `server/v2/crew-pool/controllers/crewFamilyController.ts` | Hide spouse/children/NOK values and row existence consistently. |
| `server/v2/crew-pool/controllers/crewImportController.ts` | Refuse private-copy import without B Create before import writes. |
| `server/v2/crew-pool/controllers/crewTransferController.ts` | Require B Create before a full private-particulars transfer. |
| `server/v2/crew-pool/controllers/crewReactivationController.ts` | Keep operational reactivation responses from returning hidden core fields. |
| `server/v2/crew-pool/repositories/crewMembersRepository.ts` | Project core private fields and filter operational search in SQL. |
| `server/v2/crew-pool/repositories/crewPersonalRepository.ts` | Separate private detail projection from operational agent/pool data. |
| `server/v2/crew-pool/services/crewMembersService.ts` | Cover list/profile aliases, resolved labels and private dependent rows. |
| `server/v2/crew-pool/services/dashboardService.ts` | Protect emergency-contact existence while preserving operational summaries. |
| `server/v2/admin/services/personalSectionGrants.ts` | Persist only B denials with frozen plain-sentence audit entries. |
| `server/v2/admin/services/accessControlWrites.ts` | Include B in the existing one-transaction combined Save. |
| `server/v2/admin/controllers/accessControlController.ts` | Return a role's B source, denials and effective actions. |
| `server/v2/admin/routes.ts` | Guard the B permissions read with trusted Access Control authority. |
| `server/v2/vessel/services/vesselPlanningService.ts` | Protect crew-list export particulars and live English proficiency. |
| `server/v2/vessel/services/vesselCrewListWorkbookService.ts` | Avoid loading hidden DOB/gender for crew workbook matching. |
| `server/v2/vessel/services/vesselCrewListImportService.ts` | Project private fields out of the import's operational crew lookup. |
| `server/v2/vessel/controllers/complianceController.ts` | Make private English values and derived compliance outcomes Restricted. |
| `server/v2/rotation/controllers/rotationController.ts` | Refuse an English-dependent private filter rather than leak membership. |
| `server/v2/reports/handlers/crewPool.ts` | Mask contact report SQL and avoid sorting by hidden contact values. |
| `client/src/modules/admin/AccessControlPage.tsx` | Load/save/reset B independently using current draft source rights. |
| `client/src/modules/admin/PersonalSectionPermissionEditor.tsx` | Render the compact B checkbox row and its one information icon. |
| `client/src/modules/admin/accessControlCascade.ts` | Support B inheritance, protected denials and parent cascade/reset. |
| `client/src/modules/admin/crewPoolPermissionTree.ts` | Rename and classify the independent B row without moving other parts. |
| `client/src/modules/admin/api/adminApiV2.ts` | Add typed B reads and the combined Save's optional B payload. |
| `client/src/modules/admin/hooks/useAdminV2.ts` | Invalidate personal rights after permission changes. |
| `client/src/modules/crew-pool/hooks/useMyPersonalPermissions.ts` | Load effective B rights through the tenant-aware request client. |
| `client/src/modules/crew-pool/CrewInfoForm_v2.tsx` | Preserve operational editing and render private groups Restricted. |
| `client/src/modules/crew-pool/CrewPoolModule_v2.tsx` | Render list/export DOB and age without converting Restricted to blanks. |
| `client/src/lib/generateCrewInfoPDF.ts` | Recheck B rights for fresh PDFs and render fixed private groups. |
| `client/src/lib/generateUSCrewList.ts` | Preserve Restricted instead of formatting it as an invalid date. |
| `client/src/modules/vessel/ComplianceMatrixDialog_v2.tsx` | Render Restricted actual values, summaries and statuses honestly. |
| `scripts/crew-personal-access-report.mjs` | Describe the six private-reader groups and affected per-tenant roles. |
| `scripts/crew-database-production-access-check.mjs` | Include the B source-gap/identity review in the tenant operator report. |
| `scripts/verify-crew-personal-actions.ts` | Compare actual before/after rights in isolated storage for every role. |
| `scripts/verify-access-control-cascade.ts` | Compare B as a real child while keeping G and B denials separate. |
| `tests/integration/crew-personal-details-access.test.ts` | Exercise real HTTP persistence, privacy, operational edits and 10,000-crew timing. |
| `tests/unit/crew-personal-permissions.test.tsx` | Prove deny-only combinations, checkbox behavior and report distinctions. |
| `tests/unit/access-control-panels.test.tsx` | Include B in the grid fixture/Save and assert its approved independent controls. |
| `tests/unit/crew-pool-permission-tree.test.ts` | Assert the approved B label in the unchanged A–H order. |
| `docs/crew-database-personal-details-preflight.md` | Record the later approved live-versus-frozen file boundary. |
| `docs/crew-database-personal-details-release.md` | Document fields, named losses, rollout, rollback and tester walkthrough. |
| `docs/production-checklist.md` | Require per-tenant review of private-read closures before deployment. |
| `docs/crew-database-personal-details-completion.md` | Record closing gates, evidence locations and this per-file explanation. |

## Discuss following point with your Development Team

No unrelated change was made or additional repair proposed.
