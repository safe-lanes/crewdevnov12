# Remaining Recruitment write authorization

## Step 1: read-only preflight

Starting commit: `87240b761d98d7755409334bdf77e84bafe6123c`.
Development assessment: 24-Nov-2026. No production query was run.
The development snapshot contained 294 tables and 16,345 rows.

There are 15 candidates (9 active, 6 soft-deleted). All stored statuses map to
existing tabs; no mapping was added. Applied, Draft, Screening, In Progress and
For Approval map to In Progress. Recruited, Waitlisted and Rejected map to their
existing tabs.

C1 has **10 legacy non-UUID approver values**, no UUID values and no blanks.
These are legacy display text, not verified assigned identities. No identity is
inferred from them and no existing row is repaired. Assigned-approver enforcement
and the C1 identity correction remain a later task.

The read-only report found 122 remaining-route writer pointers. These are
legacy/unverified pointers, not proof of an authenticated historical caller.
Only one candidate creator could be attributed from a stored pointer: current
role Crewing Manager, with In Progress Create. Other candidate creator pointers
are absent; manual creation versus import cannot be distinguished. Production
may differ and must be assessed by its operator.

Part A's 212 role/tab combinations produce **zero action gains** and 516 denied
action combinations against the previously unguarded mutation boundary. The
complete per-role/action rows are emitted by the operator report; losses are
intended closure of direct-request access, not permission changes. No role is
granted, renamed or reclassified.

## Route ownership and effects inventory

All routes are under `/api/v2/recruitment`. Candidate ownership terminates at
`recruitment_candidates_v2.rec_can_uuid`; active tenant, candidate and child are
required. Reads are listed separately below and remain unchanged.

| Family | Mutation declarations | Storage and effects |
|---|---:|---|
| Applied vessel types | POST, PUT candidate/vessel-types; DELETE candidate/vessel-types/:id (3) | `cand_vessel_types_applied`; add/reconcile/reorder/remove |
| Personal details | PUT candidate/personal-details (1) | `cand_personal_details`; upsert |
| Address | PUT candidate/address (1) | `cand_addresses`; upsert |
| Family | PUT candidate/family-info (1) | `cand_family_info`; upsert |
| Children | POST/PUT candidate/children; PATCH/DELETE candidate/children/:id (4) | `cand_children`; add/reconcile/change/remove |
| Next of kin | PUT candidate/next-of-kin (1) | `cand_next_of_kin`; upsert |
| Lifecycle | POST /candidates; PATCH/DELETE /candidates/:recCanUuid (3) | Candidate fields/status, soft deletion, file numbering on save |
| Documents | POST candidate/documents; PATCH/DELETE /documents/:id; POST /documents/:docUuid/attachments; DELETE /documents/attachments/:id (5) | `cand_documents`, `cand_documents_attachments`, filesystem |
| Visas | Same five paths under visas/:visaUuid (5) | `cand_visas`, `cand_visas_attachments`, filesystem |
| Education | Same five paths under education/:eduUuid (5) | `cand_education`, `cand_education_attachments`, filesystem |
| Licences | Same five paths under licenses/:licUuid (5) | `cand_licenses`, `cand_licenses_attachments`, filesystem |
| Training | Same five paths under training/:trainUuid (5) | `cand_training_courses`, `cand_training_attachments`, filesystem |
| Sea service | Same five paths under sea-service/:seaUuid (5) | `cand_sea_service`, `cand_sea_service_attachments`, filesystem |
| Additional information | Same five paths under additional-info/:infoUuid (5) | `cand_additional_info`, `cand_additional_info_attachments`, filesystem |
| C1 | POST candidate/approvals; PATCH/DELETE /approvals/:id (3) | `cand_approvals`; list administration versus approval-result fields |
| C2 | PUT candidate/suitability; POST /suitability/:suitUuid/vessel-types and /fleet-groups (3) | `cand_suitability`, vessel-type/fleet-group children; reconciliation |
| C3 | PUT candidate/decision; POST /decisions/:decisionUuid/assigned-groups (2) | `cand_recruitment_decision`, `cand_assigned_groups`; reconciliation |
| Compliance | POST candidate/compliance-screening/screen; PUT candidate/compliance-screening/remark (2) | External sanctions call, persisted check and remark |
| Separate import router | POST /import/validate, POST /import/execute (2 additional) | Workbook parsing/preview; atomic candidate/profile creation and numbering |

Here `candidate/` abbreviates `/candidates/:recCanUuid/`, not another route.
Totals: 59 main-router mutations plus two import POSTs. Child-ID routes must
resolve the stored parent; caller ownership fields cannot redirect an update.
List replacement and upsert permissions follow actual additions/changes/removals,
not just the verb. Mixed requests must be refused before any effect.

## Approved authority

- Part A and all seven profile/file families: matching current-tab action,
  narrowed by `recruitment.part_a` denial. Single grid row above Part B.
- Creation/import: In Progress Create. Other supported initial tab needs its
  Create too. Candidate removal: current-tab Delete.
- Status change: Edit on both stored-current and destination tabs.
- C2/C3 and C1 list administration: matching current-tab actions.
- C1 results: Office actor under existing rules, with accepted named-admin
  no-assignee fallback preserved; no assigned-identity inference.
- Sanctions check/remark: current-tab Edit before external or stored effects.
- Approval engine files are immutable; no new engine flow or Part C rows.

## Reads: recommendation only

Non-Part-B reads currently use module View and Office category, not a complete
current-status-tab View boundary. File reads additionally check ownership and
liveness. Import template GET checks its existing actor boundary. No read
authorization is changed by this task. The Part A View denial's UI affordances
are not represented as server confidentiality enforcement.

Later work should apply current-tab View and Part A denial to candidate/profile/
file reads and lists, and define a precise C1 reviewer-read rule after identity
repair. Child-ID and collection routes both need coverage. Do not silently add
these read changes to the write-hardening task.

## Production operator release requirement

Run `node scripts/recruitment-production-access-check.mjs` with the tenant
database connection, per production tenant, before deployment. It uses a
REPEATABLE READ READ ONLY transaction and needs no app startup or configuration
besides the connection. Review all flagged roles/users, especially External/Ship
creators/importers, to determine whether agents submit CVs directly. Missing
writer evidence is not clearance. Exit 2 means review required; exit 1 means
incomplete/error. The Agent must not run this against production.

## Recorded development action losses

The final read-only report still found 122 legacy writer pointers, one
identifiable creator/importer, ten C1 legacy text values, no unmapped status
and **zero gained Part A actions**. The 516 lost combinations are 43 role
records × four tabs × three mutation actions. All lose direct-request
Create/Edit/Delete that the old non-Part-B routes failed to check.

This is not a change to stored grants. Inactive duplicates are listed
separately: an inactive duplicate called Sail Admin is not the active
administrator's role. The operator JSON includes each role UUID and each tab.
View is not counted as a lost server right here because its existing GET
enforcement remains out of scope.

| Stored role name | Stored category | Active records losing actions | Inactive records losing actions |
|---|---|---:|---:|
| Top Management - View | Office | 1 | 0 |
| Marine Dept - View | Office | 1 | 0 |
| Technical Dept - View | Office | 1 | 0 |
| Vessel Management | Ship | 0 | 1 |
| User | Office | 1 | 1 |
| Vessel Admin | Ship | 1 | 1 |
| Vessel User | Ship | 1 | 1 |
| External 1 | Office | 1 | 1 |
| External 3 | Office | 1 | 1 |
| External 4 | Office | 1 | 1 |
| External 5 | Office | 1 | 1 |
| Vessel User 2 | Ship | 1 | 1 |
| Vessel User 3 | Ship | 1 | 1 |
| Vessel User 4 | Ship | 1 | 1 |
| Crew OL | Ship | 1 | 0 |
| Crew OB | Ship | 1 | 0 |
| Marine Support Technical Suppport | Office | 1 | 0 |
| Top Management | Office | 1 | 0 |
| Auditors | Office | 1 | 0 |
| Crewing Support2 | Office | 1 | 0 |
| Vessel User 5 | Ship | 1 | 0 |
| Vessel User 6 | Ship | 1 | 0 |
| Vessel User 7 | Ship | 1 | 0 |
| Vessel User 8 | Ship | 1 | 0 |
| Vessel User 9 | Ship | 1 | 0 |
| Vessel User 10 | Ship | 1 | 0 |
| PDF Layout Review Vessel | Ship | 1 | 0 |
| Manager | Office | 0 | 1 |
| External 2 | Office | 1 | 0 |
| Admin | Office | 0 | 1 |
| Sail Admin | Office | 0 | 1 |
| Super Admin | Office | 0 | 1 |
| Master | Ship | 1 | 0 |

Categories above are what the parent supplied, not inferred from role names.
For example, the development roles named External are categorized Office.
Neither their names nor their categories were changed. C1's approved interim
decision boundary uses the resolved Office category, not a role-name blacklist
or the legacy text in its approver column.

## Implementation commits and review map

| Step | Commit | Outcome |
|---|---|---|
| 1 | `51db37d49ed7e4ac967c4d46909ae2aaabcf0b49` | Read-only preflight, writer/creator report and production release requirement. |
| 2 | `e9157806e5b901ca57c692829900459224a647b3` | Single Part A row, denial validation, resource constraint and shared transaction boundary. |
| 2 correction | `b25bdf52fc8c42191d06c07d5a134cbcc34e19e7` | Align the separate Drizzle-named constraint in a new migration; do not rewrite the already applied migration. |
| 3 | `6096b31fb5d81f45a896b12e97227659ea3f0092` | Candidate lifecycle and both import POSTs. |
| 4 | `e18a4579df2f6dfe717862ac9194c035e6ec5c3c` | Part A, seven profile families and their files. |
| 5 | `66abed6126f3549774d73250e08a2f745970ab1f` | Interim Part C authority, without engine or assigned-identity changes. |
| 6 | `42fe984ae2ab4f9c6ade5c12d825d4ab5e29aa11` | Compliance checks before invocation and before result commit. |
| 7 implementation | `0019f2f0d3b0e5250b378e3dcd81d82653a7992d` | Actual-change/no-op handling, complete refusal matrix and registered-screen verification. |
| 7 test contract | `a590c863ccf95e7b8a3673035efd03b9c0885166` | Explicit parent-liveness coverage and import tests aligned to matching Create, without bypassing the new authorization. |

Each step's changed-file list was reported in chat. The following is the
file-by-file review map for Step 7:

| File | Change |
|---|---|
| `client/src/modules/recruitment/RecruitmentApplicationForm_v2.tsx` | New-row and file-dialog controls use matching Part A rights. |
| `client/src/modules/recruitment/components/PartAAccess.tsx` | Fetch rights and present loading, retry, denied and permitted states. |
| `client/src/modules/recruitment/components/ScreeningSectionAccess.tsx` | Reuse control traversal with opt-in Part A file-manager behaviour; existing Part B defaults unchanged. |
| `server/v2/recruitment/lifecycleWritePolicy.ts` | Distinguish status-only changes, particulars changes and unchanged payloads. |
| `server/v2/recruitment/partAWritePolicy.ts` | Compare actual additions/changes/removals and preserve checked parent UUIDs. |
| `server/v2/recruitment/partCWritePolicy.ts` | Classify relation changes/reordering and preserve the separate Office decision rule. |
| `server/v2/recruitment/remainingWriteAccess.ts` | Return success only after commit; support genuinely unchanged replies without writes. |
| `server/v2/recruitment/unchangedWrite.ts` | Require the existing Office/module read boundary for an unchanged reply. |
| `scripts/lib/recruitment-remaining-access-report.mjs` | Include compliance check/remark writer pointers. |
| `scripts/verify-recruitment-section-access-main.mjs` | Nine-row grid and registered Part A screens; discard local changes without saving. |
| `tests/integration/recruitment-remaining-write-access.test.ts` | Authenticated route matrix, actual actions, atomic refusal, provider boundary, stale status and upload rollback. |
| `tests/unit/recruitment-part-a-affordances.test.tsx` | New-row Create, existing Edit/Delete, denied View and Retry. |
| `migrations/rollback/0283_recruitment_part_a_schema_check.sql` | Refuse rollback while Part A denials exist. |
| `tests/fixtures/recruitment-import-access-db.ts` | Persisted actor/role/grant unit model; real authorization and its transaction wrapper still execute. |
| `tests/integration/recruitment-write-parent-liveness.test.ts` | 24 live-edit, deleted/orphaned-parent, deleted-candidate and mismatched-owner checks. |
| `tests/unit/recruitment-import-errors.test.ts` | Authenticated setup, unchanged workbook/error assertions and refusal before malformed-file processing. |
| `tests/unit/recruitment-import-parent-id.test.ts` | Transaction/grant-aware fixture, stronger refusals without Create/role, preserved signed identity and nullable audit UUID coverage. |

### Save and transaction details

- There are still 59 inventoried main mutations and two import POSTs. No
  additional mutation route was discovered. The new Part A access endpoint
  returns permission metadata only.
- Unchanged values resent by the screen do not require Edit and do not rewrite
  timestamps. Their reply requires the existing Office/module read boundary.
  Actual additions, changes and removals still require their own actions.
- Existing upsert parent UUIDs are pinned. Legacy services seed a new UUID
  before spreading their data; allowing that UUID to replace a checked
  existing parent could detach its children.
- All nested repository calls use the checked transaction. Newly created files
  are removed on rollback; existing-file deletion waits for commit. Retained
  submission files remain in their append-only byte archive.
- The compliance provider is authorized before invocation. Its candidate stays
  locked, and Edit is reread before committing the result. A grant loss rolls
  back the result instead of returning the handler's earlier success body.
- No Approval Workflow engine, host card, accepted named-admin fallback,
  ship/office sync, role grant, role name or role category was changed.
- C1's ten existing text values were not converted into identities. Assigned
  approver enforcement remains deferred, as approved.

## Main-preview and development-write evidence

The presentation-only verifier reused the registered attachment candidate in
`docs/company-form-regression-fixtures.md`; it created no development fixture.
It used the existing Sail Admin and Crewing Manager development personas for
UI checks only. Server authorization evidence uses signed JWTs with bypass off
in the isolated test database, not those personas.

The browser verified the Part A row above Part B, inherited and locally denied
states, desktop/narrow controls, keyboard navigation, and the fixture's Part A
particulars/profile screens. The Part A access request returned HTTP 200 with
the ordinary manager's stored rights. No browser page errors or write requests
were recorded. Local checkbox edits were discarded by reload, not saved.

Evidence is retained outside Git under
`generated-artifacts/recruitment-checkbox-grid/main-preview/`, including
`02-nine-rows-laptop.jpg`, `06-narrow-grid.jpg`,
`11-part-a-denied-unsaved.jpg`, `12-part-a-screen.jpg`,
`13-part-a-profile-controls.jpg` and `evidence.json`.

Fresh read-only content fingerprints covered all 294 development tables.
Exactly one table differed: `schema_migrations`, from 303 to 305 rows for
migrations 0282 and 0283. Total rows went from 16,345 to 16,347. The other
293 tables had identical counts and complete row-content fingerprints.
The migrations changed resource CHECK constraints, not business data.
There were **no development candidate, profile, file, audit or grant writes**.
No production database was queried.

Automated fixture creation/cleanup and the guarded database reset occurred
only in the independently registered `sail_automated_tests` database. The reset
was used before the final normal run because an exploratory run had been
interrupted; that interrupted run is not presented as a completed gate.

## Closing validation record

The first completed normal full run at implementation `0019f2f0d` discovered
279 files and 3,412 tests: 3,164 passed, 181 failed and 67 pending.
Company Forms passed its 113-file/828-test manifest, but the overall named gate
correctly **failed** on 20 unknown failures. It was not accepted as closure.

All 20 were in the two existing import unit files:

| Cause | Tests | Correction |
|---|---:|---|
| Error-format harness supplied no authenticated actor. | 5 | Supply a synthetic actor with a persisted Create-granted role; retain all parser, error-message and no-persistence assertions. |
| Parent-ID harness had no transaction or actual role/grant query model; one agency case also mismatched JWT and master user types. | 8 | Model the checked database interface and use a coherent, synthetic Create-granted agent. Actual authorization remains in the request path. |
| Old assertions expected imports without Create or without a resolvable role. | 7 | Assert 403 and no catalog/persistence calls, as the approved policy now requires. Template GET access stays unchanged. |

No baseline or exception list was enlarged. The corrected import files passed
67/67 in a focused run; the separate parent-liveness file passed 24/24.
Its orphan rows are actually inserted in the test database, and each denial
asserts that the metadata remains and the stored path was not unlinked.
Every created fixture belongs only to the test database and is normally removed.

The pre-review normal `npm test` run measured implementation
`a590c863ccf95e7b8a3673035efd03b9c0885166`: **280 files, 3,440 tests;
3,212 passed, 161 failed, 67 pending**. Duration: 772.62 seconds.
All 199 tests across the seven affected verification files passed in that
full run; the failures and pending tests were exclusively the unchanged named
baseline. Vitest itself still exits 1 for that accepted, non-green baseline.

Exact closing classifiers, reading that full run (not a dedicated substitute):

```text
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
```

The compiler comparison on completed implementation reported baseline 212,
current 212 and zero introduced diagnostic identities. The closing protocol
also reruns the compiler at the final documentation HEAD rather than carrying
that figure forward. Approval-host verification passed 44/44, with all 15
engine files byte-identical and zero forbidden package-firewall references.

Raw results and classifier outputs are outside Git under
`generated-artifacts/recruitment-remaining-writes/`:
`full-results-final.json`, `full-suite-final.log`, `manifest-final.log` and
`named-baseline-final.log`. Final-HEAD compiler evidence and the newer-backend
PID/start/commit attestation are recorded there at closure. No test execution
configuration, failure ceiling, pending baseline or named exception was widened.

### Completion review correction

The completion review blocked closure of that revision. The old attachment
builder could forward an empty upload alias with a foreign stored path, and
the no-op comparison ignored supported master-data aliases. The completion
ledger row was withdrawn pending fresh verification of both corrections.

Attachment inserts now require actual valid upload bytes and construct an
explicit persistence payload. Caller paths, attachment identities and
untrusted size/MIME metadata are never spread into that payload. All seven
families test empty/false/null/zero/object/array aliases with a foreign path:
400, zero new metadata, zero file writes and zero unlinks. Valid bytes alongside
foreign metadata produce only a new server-owned path and detected MIME/size.

Candidate, personal-details and address comparison now resolves the four
supported aliases through the service's existing master resolver, using the
locked transaction. Invalid resolution cannot become a successful no-op.
Each alias tests persisted changes with Edit, refusal without tab Edit or
under a Part A Edit denial, and a genuine no-write reply for an unchanged
resolved value. A status change carrying an unchanged nationality alias does
not incorrectly demand Part A Edit.

The focused correction run passed 186/186 across the authenticated write,
parent-liveness and import-contract files. Synthetic lookup masters and a
separate alias-test candidate are created/removed only in the test database.
The fresh normal full run on correction commit
`853adb3756e72eb8c419d73a112a4724a69d7e39` finished on 24-Nov-2026 at
06:48 UTC: **280 files, 3,445 tests; 3,217 passed, 161 known failures,
67 known pending**. The seven task-specific verification files passed all
204 tests within that run. Both full-run classifiers printed exactly:

```text
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
```

The correction compiler run measured 212 diagnostics, baseline 212, zero
introduced identities. The final documentation HEAD is compiled again and
the backend is restarted afterwards; their machine-readable final attestations
are retained with the other generated evidence. No source changed after this
full run.

Correction commit changed these files:

| File | Change |
| --- | --- |
| `server/v2/recruitment/controllers/documentsController.ts` | Require valid upload bytes and explicitly construct server-owned attachment metadata. |
| `server/v2/recruitment/services/candidateService.ts` | Reuse master resolution with an explicit checked transaction for canonical comparison. |
| `server/v2/recruitment/partAWritePolicy.ts` | Normalize supported aliases before classifying Part A changes. |
| `server/v2/recruitment/lifecycleWritePolicy.ts` | Normalize candidate aliases and distinguish actual particulars changes from status-only changes. |
| `tests/integration/recruitment-remaining-write-access.test.ts` | Cover all seven upload families, four aliases and status changes carrying unchanged particulars. |
| `docs/recruitment-remaining-write-access.md` | Record the review findings, correction and fresh verification. |
| `docs/task-ledger.md` | Withdraw premature closure until the correction passed fresh gates. |

The final documentation commit updates only this report and the completion
ledger; it makes no product changes.
