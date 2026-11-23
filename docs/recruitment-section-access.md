# Recruitment section access — preflight and implementation record

The current checkbox presentation is documented in
[Recruitment section rows — checkbox presentation](recruitment-section-checkbox-grid.md).
The step-by-step evidence below records the original implementation.

## Step 0: reduced baseline

Commit `c56ff4f7621d99696d5c40c3f0320f6c48de11b8` removed the exact passing
reliever assignment-type/NOT NULL assertion from the reviewed allowance.
The historical five-run results were retained. The current ceiling is
161 failures / 67 pending, and the numeric TypeScript ceiling is 212.
The immutable historical compiler inventory was not regenerated.

Changed files:

- `docs/test-suite-stability-2026-11-17.md`: retired one current allowance.
- `docs/merge-f9340d5b-named-exceptions.json`: reduced numeric ceilings/count.
- `tests/unit/named-baseline-gate.test.ts`: proves that failure is now unknown.

Checks: 12 baseline tests and 44 approvals tests passed; all 15 approval-engine
SHA-256 fingerprints matched; package-firewall lockfile count was zero.

## Step 1: read-only development preflight

Starting product HEAD: `911f9e85443fccf7641c9e2ac6b9796d772f9ce0`.
Before installing any migration or changing any watched server source:

- Raw SQL fingerprint: 293 public tables / 16,316 rows, repeatable-read,
  read-only transaction.
- 53 stored roles, 6 stored live candidate statuses, 9 live candidates:
  Applied 1; In Progress 1; Recruited 2; Rejected 2; Screening 1; Waitlisted 2.
- 318 role/status comparisons; eight sections and 70 mutation routes per
  combination. No default status mapping was invented.
- No lost grant-level write authority and no unexplained widening.
- No current development role/status combination loses an ordinary legacy
  GET/HEAD for lacking current-tab View. That first model did not separately
  count the B8 POST lookup; the completed semantic-read comparison and its
  approved closures are recorded below.
- No active role has current-tab View without Recruitment-module View.
- Existing master-user/role resolution, categories, tenant scoping and deleted
  record boundaries remain additional unchanged constraints; this is a stored
  grants comparison, not an assertion that every dummy role has a usable login.

Evidence is retained outside Git under
`generated-artifacts/recruitment-history-preflight/section-access-preflight.json`
and `section-access-development-before.json`.
The permanent preflight command makes SELECTs only:
`node scripts/recruitment-section-access-preflight.mjs`.
Production was not accessed.

### Exact route inventory

All paths are relative to `/api/v2/recruitment`. N below is an explicit section
number in the listed set, not an arbitrary accepted input.

| Family | Exact path patterns and methods |
|---|---|
| Parent sections, N=1..8 | GET/PUT `/candidates/:recCanUuid/screening/bN` |
| Aggregates, N=1..8 | GET/PUT `/candidates/:recCanUuid/screening/bN/aggregate` |
| Threaded comments, N=1,2,3,4,5,6,8 | GET/POST `/screening/bN/:bNUuid/comments`; PUT/DELETE `/screening/bN/comments/:commentUuid` |
| Attachments, same seven sections | GET/POST `/screening/bN/:bNUuid/attachments`; DELETE `/screening/bN/attachments/:id`; GET/HEAD `/screening/bN/attachments/:attUuid/raw` |
| B2 references | GET/POST `/screening/b2/:b2Uuid/items`; PUT/DELETE `/screening/b2/items/:refUuid` |
| B3 authorities | GET/POST `/screening/b3/:b3Uuid/authorities`; PUT/DELETE `/screening/b3/authorities/:authUuid` |
| B4 certificates | GET/POST `/screening/b4/:b4Uuid/cert-items`; PUT `/screening/b4/cert-items/:certUuid`; DELETE `/screening/b4/certs/:certUuid` |
| B5 tests | GET/POST `/screening/b5/:b5Uuid/test-items`; PUT `/screening/b5/test-items/:testUuid`; DELETE `/screening/b5/tests/:testUuid` |
| B6 interviews | GET/POST `/screening/b6/:b6Uuid/interview-items`; PUT `/screening/b6/interview-items/:intUuid`; DELETE `/screening/b6/interviews/:intUuid` |
| B7 training | GET/POST `/screening/b7/:b7Uuid/training-items`; PUT `/screening/b7/training-items/:trainItemUuid`; DELETE `/screening/b7/training/:trainItemUuid` |
| B8 selected approvers | GET/POST `/screening/b8/:b8Uuid/approvers`; POST `/screening/b8/approver-details` is a read |
| Summary | GET `/candidates/:recCanUuid/screening/summary` |
| History, N=1..8 | GET `/candidates/:recCanUuid/screening/bN/history`; GET that path plus `/:submissionUuid`; GET that path plus `/:submissionUuid/attachments/:attUuid` |

There are 62 original mutations and eight aggregate PUTs: **70**.
The adjacent compliance-screening POST screen and PUT remark are not Part B.
Express HEAD behavior must receive the same read checks as GET.
Submission intent uses existing section/aggregate PUTs, not another route.
All child-ID ownership must be resolved from stored links.

### Other egress and consumers

- Legacy section and child lists must acquire section View, not just module
  View; history and aggregate reads already have the tab-View boundary.
- Raw/list attachments have existing ownership/category checks; extend, never
  replace them. Historical bytes are in `recruitment_screening_submission_files`.
- GET candidate list/detail return candidate/profile fields, not a substitute
  permission to expose screening aggregates; inspect their serializers.
- Mutation responses must be filtered too, including blind writes with tab
  Edit but no tab View.
- PDF is currently browser-generated by `generateRecruitmentPDF`; it draws
  every B section. It needs fresh filtered server-authorized screening data and
  an explicit visible-section list; restricted sections must not print as blanks.
- The medical-pending report derives candidate membership from absence of a B5
  submission. POST `/api/v2/reports/run` with report ID `rec-medical-pending`
  is therefore a B5-derived content exit, including its count/pagination.
- B8 approver-details is a read POST accepting user UUIDs. Require exact
  candidate context, not a bare list that bypasses B8 View.

### Migration specification, published before installation

One new table, no alterations to existing tables, functions or triggers:

```sql
CREATE TABLE IF NOT EXISTS adm_recruitment_section_overrides (
  role_id text NOT NULL,
  resource_key text NOT NULL CHECK (resource_key IN (
    'recruitment.part_b.b1','recruitment.part_b.b2','recruitment.part_b.b3',
    'recruitment.part_b.b4','recruitment.part_b.b5','recruitment.part_b.b6',
    'recruitment.part_b.b7','recruitment.part_b.b8')),
  action text NOT NULL CHECK (action IN ('view','create','edit','delete')),
  decision text NOT NULL DEFAULT 'deny' CHECK (decision='deny'),
  updated_by_uuid text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(role_id,resource_key,action)
);
```

Missing row = inherit; stored row = deny. No allow can be stored. No seed
rows, grant copies, candidate changes or backfill. Role IDs are validated in
the existing managed transaction, avoiding cascading parent-role sync deletes.
Rollback checks the table is empty and refuses if not; it never deletes
overrides to make rollback pass. Once empty it drops only this table.
Existing audit capture/search functions remain untouched. Frozen permission
labels on clearing include “uses inherited permissions,” which the existing
SQL sentence index captures; the popup formats the clear event explicitly.

### Report only: authority outside Part B

The module is mounted at `/api/v2/recruitment` after authentication and tenant
resolution. #454's current-tab Edit check wraps only Part B mutations.
Do not mistake a browser's disabled control for a server grant check.

| Operation outside B1–B8 | Actual route and current server authority |
|---|---|
| Candidate/profile/Part A | POST `/candidates`, PATCH/DELETE `/candidates/:recCanUuid`; PUT personal-details/address/family-info/next-of-kin; child POST/PUT/PATCH/DELETE. Authenticated tenant request; these controllers do not apply the current-tab Edit check. |
| Candidate status | PATCH `/candidates/:recCanUuid` reaches candidate update. No #454 tab Edit requirement; candidate field/file-number validation is not action authorization. |
| Profile documents/visas/education/licences/training/sea service/additional info and file mutations | The non-screening document controller POST/PATCH/DELETE routes have no #454 tab Edit wrapper. Read/download paths separately require Recruitment module View, Office category and existing ownership/deletion checks. |
| Part C1 approvals | GET/POST `/candidates/:recCanUuid/approvals`, PATCH/DELETE `/approvals/:id`; no #454 current-tab Edit wrapper. |
| Part C2 suitability | PUT `/candidates/:recCanUuid/suitability` and POST suitability vessel-types/fleet-groups; no #454 current-tab Edit wrapper. |
| Part C3 decision | PUT `/candidates/:recCanUuid/decision` and POST `/decisions/:decisionUuid/assigned-groups`; no #454 current-tab Edit wrapper. |
| Candidate CV workbook import | Mounted `/import` router; separate creation/import path, not protected by Part B section narrowing. Its own validation remains unchanged. |
| Sanctions/compliance screen and remark | POST candidate `compliance-screening/screen` and PUT `compliance-screening/remark`; not Part B and not wrapped by #454. |
| Reads and export | Recruitment GETs retain module/category checks. Recruitment PDF is a browser action; section filtering is part of this task, not new Part A or Part C permissions. |

Thus a role configured for “B6 only” is **not** confined to B6 throughout
Recruitment: section denials constrain Part B, not the above operations.
Tab Edit is not a universal server authorization gate for those routes: it
is not checked by the 59 non-Part-B mutation declarations listed below.
In the normal authenticated mode, a valid tenant-bound Office, External or
Ship token can reach these bare mutation handlers; the controllers/services
do not impose an additional role, category or vessel-scope permission test.
Ordinary field/master/reference validation still applies. An unauthenticated
normal-mode request is refused by the global JWT middleware. This is a source
assessment, not a production exercise.

By contrast, **every Recruitment GET/HEAD** passes the existing module-View
and Office-category aggregate guard, with additional subject/attachment
ownership and deletion checks where applicable. That GET-only guard does
not protect POST/PUT/PATCH/DELETE. CV import has a distinct server check:
the signed numeric user ID must resolve in the tenant's user master; its
existing policy deliberately does not require tab rights. Preserve the
accepted manning-agent creation/import flow in any later repair.
No authority outside Part B will be repaired, granted or changed in this task.

#### Exact non-Part-B mutation inventory and UI distinction

Paths below are relative to `/api/v2/recruitment`. Braces enumerate alternatives,
not an additional wildcard route.

| Family | Exact mutation paths | Tab/action checked by the server |
|---|---|---|
| Candidate and status | POST `/candidates`; PATCH/DELETE `/candidates/:recCanUuid` | None. PATCH includes status. Browser list Edit uses current-tab Edit; list Delete uses current-tab Delete. |
| Applied vessel types | POST/PUT `/candidates/:recCanUuid/vessel-types`; DELETE `/candidates/:recCanUuid/vessel-types/:id` | None. |
| Personal details | PUT `/candidates/:recCanUuid/{personal-details,address,family-info,next-of-kin}` | None. |
| Children | POST/PUT `/candidates/:recCanUuid/children`; PATCH/DELETE `/candidates/:recCanUuid/children/:id` | None. |
| Documents | POST `/candidates/:recCanUuid/documents`; PATCH/DELETE `/documents/:id`; POST `/documents/:docUuid/attachments`; DELETE `/documents/attachments/:id` | None. |
| Visas | POST `/candidates/:recCanUuid/visas`; PATCH/DELETE `/visas/:id`; POST `/visas/:visaUuid/attachments`; DELETE `/visas/attachments/:id` | None. |
| Education | POST `/candidates/:recCanUuid/education`; PATCH/DELETE `/education/:id`; POST `/education/:eduUuid/attachments`; DELETE `/education/attachments/:id` | None. |
| Licences | POST `/candidates/:recCanUuid/licenses`; PATCH/DELETE `/licenses/:id`; POST `/licenses/:licUuid/attachments`; DELETE `/licenses/attachments/:id` | None. |
| Training | POST `/candidates/:recCanUuid/training`; PATCH/DELETE `/training/:id`; POST `/training/:trainUuid/attachments`; DELETE `/training/attachments/:id` | None. |
| Sea service | POST `/candidates/:recCanUuid/sea-service`; PATCH/DELETE `/sea-service/:id`; POST `/sea-service/:seaUuid/attachments`; DELETE `/sea-service/attachments/:id` | None. |
| Additional information | POST `/candidates/:recCanUuid/additional-info`; PATCH/DELETE `/additional-info/:id`; POST `/additional-info/:infoUuid/attachments`; DELETE `/additional-info/attachments/:id` | None. |
| Part C1 | POST `/candidates/:recCanUuid/approvals`; PATCH/DELETE `/approvals/:id` | None. These are Recruitment's stored approval-detail rows, not a change to the separate Approval Workflow engine. |
| Part C2 | PUT `/candidates/:recCanUuid/suitability`; POST `/suitability/:suitUuid/{vessel-types,fleet-groups}` | None. Master value resolution is validation, not authorization. |
| Part C3 | PUT `/candidates/:recCanUuid/decision`; POST `/decisions/:decisionUuid/assigned-groups` | None. |
| Sanctions/compliance | POST `/candidates/:recCanUuid/compliance-screening/screen`; PUT `/candidates/:recCanUuid/compliance-screening/remark` | None. |
| CV import, separate mounted router | POST `/import/{validate,execute}` | Signed user ID and tenant-master user existence, not tab Edit/Create/Delete. Browser Add/Import normally uses current-tab Create. Template GET has the same import-actor check and the module/category GET guard. |

The list's Edit, Delete and Create controls retain their existing
`permissions.length === 0` UI fallback. The application form is not a new
whole-form authorization boundary: hiding its list Edit button cannot secure
a direct request. Tab Edit alone is neither required by nor a sufficient
description of the server policy of these outside-Part-B routes. It does not
replace their field validation or import-actor requirement.

Source references: `server/index.ts:95–97`; `server/middleware/authMiddleware.ts:133–188`;
`server/routes.ts:76–77`; `server/routes/v2/recruitment.ts:119–199,314–339`;
`server/v2/shared/attachmentAggregateAccess.ts:12–16`;
`server/v2/recruitment/controllers/candidateController.ts:51–141`;
`server/v2/recruitment/controllers/documentsController.ts`;
`server/v2/recruitment/controllers/approvalsController.ts`;
`server/v2/recruitment/import/routes.ts:10–16`;
`server/v2/recruitment/import/access.ts:10–29`;
`client/src/modules/recruitment/RecruitmentModule_v2.tsx:395–396,1085`.

## Step 2: inherited decisions and audited configuration

Installed the preflighted empty deny-only table. No grant copies, business
record changes or override seeds. The existing atomic permission-save request
accepts an optional section-denial group, so older callers preserve it and
new callers save it in the same managed transaction as the other groups.
Only real deny/restore transitions generate audit rows; labels are frozen.

Changed files:

- `migrations/0281_recruitment_section_permissions.sql`: additive empty table.
- `migrations/rollback/0281_recruitment_section_permissions.sql`: refuses nonempty rollback.
- `shared/v2/admin/schema.ts`: matching table model and constrained identities.
- `shared/recruitment-section-permissions.ts`: stable catalog and pure capped resolver.
- `server/v2/recruitment/sectionPermissions.ts`: tenant role/tab/section resolver.
- `server/v2/admin/services/recruitmentSectionGrants.ts`: validated deny/restore and audit.
- `server/v2/admin/services/accessControlWrites.ts`: atomic optional permission group.
- `server/v2/admin/services/accessControlManagement.ts`: optional server-frozen label override.
- `server/v2/admin/controllers/accessControlController.ts`: managed read of section configuration.
- `server/v2/admin/routes.ts`: managed section-configuration read endpoint.
- `shared/v2/admin/accessAuditPresentation.ts`: plain-language deny/restore presentation.
- `tests/unit/recruitment-section-permissions.test.ts`: ten identity/inheritance/narrowing cases.
- `docs/recruitment-section-access.md`: this implementation record.

## Step 3: mutation enforcement

75 integration tests passed across the screening access and section aggregate
suites. A test inventories all 70 current mutation registrations and refuses
each under section denials despite valid tab Edit, proving unchanged row
fingerprints and no file-service calls. Aggregate tests distinguish actual
Create/Edit/Delete deltas from omitted child lists. Prior forgery, stamps,
frozen submission history, cross-tenant and status-lock tests still passed.

Changed files:

- `server/v2/recruitment/screeningWriteAccess.ts`: transaction-scoped action checks, B8 selection deltas, and no-View response filtering.
- `server/v2/recruitment/sectionAggregate.ts`: complete intended-delta authorization before any content or file effects.
- `tests/integration/recruitment-screening-access.test.ts`: 70-route narrowing and actual-delta regression coverage.
- `docs/recruitment-section-access.md`: this verification record.

## Step 6: verification and closing evidence

### Main-preview acceptance and registered fixtures

Reused candidate `a4200000-0000-4000-8000-000000000040`
(**TEST ONLY ATTACHMENT CANDIDATE**). No new candidate, seafarer, vessel,
submission or attachment was created in development.

- Trusted manager: existing master user 1, Sail Admin, for the configuration UI.
- Ordinary office reader/editor: existing master user 3, **Crewing Manager**,
  with ordinary Recruitment module View and all four tabs' View/Edit rights.
  The fixture check verified that this role has only that existing registered
  fixture user before temporarily narrowing it.
- Development personas were used for the main UI, not parent sign-in.
  They pass through the same new section, persisted-role and ownership checks;
  the B3 refusal was real. Automated API/browser fixtures use verified JWTs
  with `AUTH_BYPASS=false` on the registered test target.
- Clicked the grid to deny B3 View, saved, opened the candidate and Part B:
  B3 showed a plain refusal while B1 and the other allowed sections remained
  usable. Restored inheritance and saw B3 again.
- Clicked **Export** while B3 was denied. The downloaded PDF contains
  **B1. Initial Screening** and omits **B3. Background Security Checks**,
  confirmed by extracting its text. It used the fresh filtered export endpoint.
- Recorded desktop, 900px, keyboard-focus and differing-tab disclosure
  screenshots. The differing-tab example was unsaved and discarded.
  No browser page errors occurred in the successful final journey.

Evidence: `generated-artifacts/recruitment-section-access-main/evidence.json`,
screenshots `01`–`06`, and `b3-hidden-profile.pdf`. These screenshots were taken
against step 5's HEAD with the step 6 working-tree fixes, not claimed to be
screenshots taken after the final commit.

### Regressions found and corrected before sign-off

Main-preview acceptance caught a real Radix `asChild` composition error
(a single child had become an array), and the old all-eight-loaded condition
left permitted sections behind a loading message when one section was denied.
Both were fixed and covered without increasing test timeouts.

The first full run was **3,033 passed / 177 failed / 67 pending**. Its Company
Forms and named gates failed. Nine provenance tests exposed an over-broad
module-View restriction on **mutation replies**: their actors already held
current-tab View. The fix preserves that existing reply authority while
retaining the existing module-View boundary for ordinary reads. Provenance
assertions and fixture grants were not weakened or changed.

The other seven failures were attachment positive fixtures lacking a
current-tab View grant. Their setup now supplies that grant and an explicit
supported candidate status; all refusal assertions remain. This represents
the approved direct-read gap closure, not a new grant in development.

Additional focused coverage verifies B5 report filtering **before** totals and
pagination; Create-only comments without rewriting untouched null answers;
all-70-route denial fingerprints including submission tables; independent
visible-section loading; real Radix composition; actor/role/status/tab-right
cache separation, including a return to a previously cached actor.

Capabilities are freshly checked on mount. Aggregate keys include the security
context, and legacy/history caches are discarded on context changes. An old
in-flight save cannot hydrate a new context. Export never relies on those
caches. Already downloaded bytes cannot be revoked.

The cold fixture frontend took 16.8 seconds in the initial focused check,
and 18.0 seconds in a later cold check. Readiness is handled in the existing
fixture setup budget and through the normal list's Edit control; case and
operation timeouts were not increased and no retry was added. A foreground
shell's five-minute limit interrupted a longer otherwise-passing browser
check after 18 cases; that is not counted as a completed gate. The guarded
`npm run test:reset` was run afterwards, recreating only the registered
`sail_automated_tests` database, applying 298 migrations and synthetic seeds.
The final full run uses a monitored background shell.

### Development writes and content comparison

The initial public snapshot was **293 tables / 16,316 rows**; the final
comparison was **294 tables / 16,345 rows**:

| Change | Before | After |
|---|---:|---:|
| Access audit | 398 | 412 |
| Audit search index | 36 | 50 |
| Migration ledger | 302 | 303 |
| New section-override table | absent | 0 rows |

**290 existing tables have identical counts and full-content fingerprints**,
including all 15 candidate rows, existing users/roles/menus, submissions,
files and business data. The approved migration created the empty override
table; no grant or business seed was installed.

Six temporary B3 deny/restore changes were audited. The existing combined
Save also created a previously absent all-false Approval Workflow menu row
twice, producing eight additional audit entries. This did not grant access.
Only those provably new empty fixture-configuration rows were removed to
restore the original state; all 14 audit entries and their search records
were retained. Both restorations refused unless excluding the exact new row
reproduced the original whole role/menu fingerprint, and verified the final
fingerprint afterwards: `868ebe6c333cfb40c43b637599cc196b`.

Records: `section-access-config-restoration.json`,
`section-access-config-restoration-final.json`, and
`section-access-development-{before,final}.json` under
`generated-artifacts/recruitment-history-preflight/`.

Thus **no development business records changed**, but **there were development
DDL, migration-ledger, temporary configuration, audit and audit-index writes**.
Do not describe this as “no development-data writes.” The combined Save's
unrelated empty-row/audit behavior was reported, not refactored here.

### Completed semantic-read preflight

The closing comparison explicitly distinguishes the B8 approver-details POST
from GETs, and mutation response content from mutation authority. The old
lookup accepted arbitrary supplied user UUIDs after authentication without a
candidate/tab check; it was not protected by the GET-only module guard.

The final read-only comparison found **252 approved potential closures**:
the 42 role IDs below, each across all six stored status/count combinations.
Every closure concerns **POST `/screening/b8/approver-details`** without
current-tab View. This is potential direct-request access, **not a claim that
these roles previously invoked the route**, or that an inactive/unassigned role
currently has a signed-in user. Duplicate display names are kept separate by ID.
There were **zero losses for a current-tab View holder, zero mutation-authority
losses, zero ordinary GET/history losses, and zero blockers**. No role was
granted or reclassified.

| Stored status | Current tab | Live candidates |
|---|---|---:|
| Applied | In Progress | 1 |
| In Progress | In Progress | 1 |
| Screening | In Progress | 1 |
| Recruited | Recruited | 2 |
| Rejected | Rejected | 2 |
| Waitlisted | Waitlist | 2 |

Each role below applies to **every** row of that status table:

| Role ID | Recorded role name | Recorded parent category |
|---|---|---|
| 93dea77c-6389-49f3-9ad9-6d68225f9640 | Admin | Office |
| 408d5d06-1d0f-11f1-925d-5419ffd80f01 | Auditors | Office |
| crewob00-0000-0000-0000-000000000002 | Crew OB | Ship |
| crewol00-0000-0000-0000-000000000001 | Crew OL | Ship |
| 408da043-1d0f-11f1-925d-5419ffd80f01 | Crewing Support2 | Office |
| 5f06d995-832d-42ba-96bd-7928ab9f099g | External 1 | Office |
| 6809fb30-c419-4820-a91d-499fc9c83701 | External 1 | Office |
| 85d2d204-c2b8-4d02-812f-af7bf41c3367 | External 2 | Office |
| 5f06d995-832d-42ba-96bd-7928ab9f099u | External 3 | Office |
| 65b7376f-2e3f-4885-9a4d-f4b15092bf2c | External 3 | Office |
| 0d323122-912e-40fb-98ec-3f039f46e5b2 | External 4 | Office |
| 5f06d995-832d-42ba-96bd-7928ab9f09io | External 4 | Office |
| 14da2c90-f6ea-448d-94ce-538ecee82426 | External 5 | Office |
| 5f06d995-832d-42ba-96bd-7928ab9f098o | External 5 | Office |
| 81a0de26-bf19-4c83-96e8-9b7aaf73c388 | Manager | Office |
| 40893011-1d0f-11f1-925d-5419ffd80f01 | Marine Dept - View | Office |
| 408d5b1d-1d0f-11f1-925d-5419ffd80f01 | Marine Support Technical Suppport | Office |
| 73fa5c3c-0d65-486d-a493-e82eebaaa11e | Master | Ship |
| a4120000-0000-4000-8000-000000000052 | PDF Layout Review Vessel | Ship |
| 883dda80-5f25-4ae9-8d04-a87583ee42cf | Sail Admin | Office |
| 277e6550-fea0-4b13-875e-dbbead3e5ab6 | Super Admin | Office |
| 408ce5d7-1d0f-11f1-925d-5419ffd80f01 | Technical Dept - View | Office |
| 408d5cb3-1d0f-11f1-925d-5419ffd80f01 | Top Management | Office |
| 5f06d995-832d-42ba-96bd-7928ab9f099b | User | Office |
| dd6b733f-3edc-4795-8582-f7fee10d4ec6 | User | Office |
| 18e536c7-e0df-40fc-a867-1c367e1a1f67 | Vessel Admin | Ship |
| 5f06d995-832d-42ba-96bd-7928ab9f099e | Vessel Admin | Ship |
| 102d9bb7-cd0f-4514-b6c7-09b5b5a99912 | Vessel Management | Ship |
| 34299522-df6b-42e8-8b39-2319e0bc1404 | Vessel User | Ship |
| 5f06d995-832d-42ba-96bd-7928ab9f099f | Vessel User | Ship |
| 4561735c-1d0f-11f1-925d-5419ffd80f01 | Vessel User 10 | Ship |
| b1dcced3-0c2a-11ee-b5dc-0ab7f96323de | Vessel User 2 | Ship |
| f2d5bf0b-75a0-40d3-8a4d-2efa3a823048 | Vessel User 2 | Ship |
| 74bedef1-2e0c-4964-8dd1-2c585165f9fa | Vessel User 3 | Ship |
| b1de8a10-0c2a-11ee-b5dc-0ab7f96323de | Vessel User 3 | Ship |
| b1df5bd7-0c2a-11ee-b5dc-0ab7f96323de | Vessel User 4 | Ship |
| d7adc27e-9e05-49e5-b8d4-a44f919840db | Vessel User 4 | Ship |
| 45613edf-1d0f-11f1-925d-5419ffd80f01 | Vessel User 5 | Ship |
| 45616cde-1d0f-11f1-925d-5419ffd80f01 | Vessel User 6 | Ship |
| 456170a3-1d0f-11f1-925d-5419ffd80f01 | Vessel User 7 | Ship |
| 456171b3-1d0f-11f1-925d-5419ffd80f01 | Vessel User 8 | Ship |
| 4561728b-1d0f-11f1-925d-5419ffd80f01 | Vessel User 9 | Ship |

The complete reproducible matrix is
`generated-artifacts/recruitment-history-preflight/section-access-preflight-final.json`.
Null, empty and unknown status probes all remain unmapped; no fallback was added.

### Final full-run gates

Command: unchanged `npm test`, normal `fileParallelism:false`, followed by
the two gate scripts against **that same saved full-run JSON**.
**3,055 passed / 161 failed / 67 pending**, 274 files, 736.53 seconds.
All 19 Recruitment section browser cases and all 44 screening-access API cases
passed within this full run.

Exact script output:

```text
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
```

Evidence files use the `section-access-full-final` and
`section-access-*-final-gate` names under
`generated-artifacts/recruitment-history-preflight/`.
The actual final-HEAD compiler comparison is captured separately in
`.local/verification/signoff-typescript-comparison.json`, and the closing
response reports its actual count and the backend's post-commit PID/start time;
neither is inferred from this test result.

### Step 6 changed files

- `client/src/modules/admin/RecruitmentSectionPermissionEditor.tsx`: fit the native inherited/denied selectors at narrow grid widths.
- `client/src/modules/admin/hooks/useAdminV2.ts`: invalidate screening capabilities after the combined managed save.
- `client/src/modules/recruitment/RecruitmentApplicationForm_v2.tsx`: independent section readiness and actor/status-scoped capability integration.
- `client/src/modules/recruitment/components/ScreeningSectionAccess.tsx`: preserve real Radix single-child composition.
- `client/src/modules/recruitment/hooks/useScreeningAccess.ts`: separate capability caches by actor, role, status and tab rights; require a fresh check on mount.
- `client/src/modules/recruitment/hooks/useScreeningSections.ts`: scope/evict content caches, reject old-context hydration, and omit unchanged default answers from child-only saves.
- `server/v2/recruitment/screeningWriteAccess.ts`: distinguish existing mutation-reply authority from normal read guards.
- `server/v2/recruitment/sectionPermissions.ts`: preserve tab-View mutation replies without weakening ordinary module-guarded reads.
- `server/v2/recruitment/sectionReportAccess.ts`: map visible tabs to stored statuses correctly before report pagination.
- `scripts/recruitment-section-access-preflight.mjs`: separately inventory the semantic POST read and mutation replies.
- `scripts/verify-recruitment-section-access-main.mjs`: guarded registered-fixture UI, keyboard, disclosure and filtered-PDF evidence.
- `tests/integration/api/attachment-security.test.ts`: give authorized attachment readers explicit current-tab View; retain refusal tests.
- `tests/integration/recruitment-screening-access.test.ts`: cover response compatibility, complete denial fingerprints and pre-pagination B5 filtering.
- `tests/integration/recruitment-section-browser.test.ts`: normal-entry readiness, hidden-section independence and Create-only child saves.
- `tests/unit/recruitment-section-grid.test.tsx`: real Radix composition regression.
- `tests/unit/recruitment-section-cache.test.tsx`: actor/role/status/tab-right and return-to-old-actor cache regressions.
- `docs/recruitment-section-access.md`: route assessment, full-run gates, changed files and exact development-write record.
- `docs/company-form-regression-fixtures.md`: register fixture reuse, temporary denials and restoration.
- `docs/production-checklist.md`: preflight, rollout, residual outside-Part-B authority and parent-login checks.

## Step 5: permission-aware screens

The existing role grid now nests Recruitment Application → Part B → B1–B8.
Uniform inheritance is shown once per action; differing tab values are in a
keyboard-accessible disclosure. “Denied” is explicit text; there is no Allow
override. Restoration clears the row's denials through the atomic Save Changes.

Recruitment waits for server-effective rights and complete aggregate data,
does not request hidden section parents, hides inaccessible contents, clears
hidden draft/cache data, and gates controls using the relevant action. New
child fields use Create; persisted fields/Submit use Edit. View-only history
and attachment access remain usable. The attachment dialog has optional
independent add/delete controls, defaulting to its previous behavior elsewhere.
Part C fields, decisions, notifications and server handlers were not changed.
Its shared save prelude preserves all eight saves with inherited access and
does not send hidden or unchanged noneditable Part B sections.

Changed files:

- `client/src/modules/admin/RecruitmentSectionPermissionEditor.tsx`: nested, deny-only inherited-state editor.
- `client/src/modules/admin/AccessControlPage.tsx`: role-bound load/dirty/save and grid placement.
- `client/src/modules/admin/api/adminApiV2.ts`: section configuration read and combined payload.
- `client/src/modules/admin/hooks/useAdminV2.ts`: forward the optional atomic decision group.
- `client/src/modules/recruitment/components/ScreeningSectionAccess.tsx`: hidden/loading/read-only/action presentation boundary.
- `client/src/modules/recruitment/hooks/useScreeningAccess.ts`: validated fresh server-effective rights.
- `client/src/modules/recruitment/hooks/useScreeningSections.ts`: visible-only hydration and access-change handling.
- `client/src/modules/recruitment/RecruitmentApplicationForm_v2.tsx`: per-section boundaries, new-row context and safe shared saves.
- `client/src/components/FileAttachmentDialog.tsx`: optional add/delete controls; defaults unchanged.
- `server/v2/recruitment/sectionAggregate.ts`: retain narrowed array type across the delta callback.
- `server/v2/recruitment/sectionReportAccess.ts`: explicitly type the fixed imported status map.
- `tests/unit/recruitment-section-grid.test.tsx`: four compact-grid, keyboard, read-only and new-child cases.
- `tests/unit/access-control-panels.test.tsx`: model the new role-bound read and expanded combined contract.
- `tests/integration/access-control-management.test.ts`: real migration, no-op/atomic audit and rollback protection tests.
- `docs/recruitment-section-access.md`: this implementation record.

## Step 4: reads and egress

Section View now protects the legacy reads/read POST, aggregate/history and
retained-file routes, including HEAD. Summary indicators and export payloads
contain only visible sections. Blind writes return an acknowledgement, not
screening contents. PDF generation fetches fresh authorized aggregates and
omits inaccessible sections rather than printing cached facts or blank sections.
Only the B5-derived medical-pending report gets the new status predicate, before
its count/pagination; other Reports handlers are unchanged.

The read tests preserve existing missing/deleted/other-tenant history 404s.
The direct-request read gap without tab View is explicitly tested as refused.

Changed files:

- `server/v2/recruitment/screeningWriteAccess.ts`: common View gate for legacy reads, HEAD and read POST.
- `server/v2/recruitment/sectionPermissions.ts`: preserve module/category boundary for responses and capabilities.
- `server/v2/recruitment/sectionReadAccess.ts`: fresh capability and filtered export endpoints.
- `server/routes/v2/recruitment.ts`: register the two endpoints.
- `server/v2/recruitment/controllers/screeningController.ts`: filter summary indicators.
- `server/v2/recruitment/sectionReportAccess.ts`: derive visible B5 statuses from persisted rights.
- `server/v2/reports/types.ts`: optional B5-specific filter context.
- `server/v2/reports/routes.ts`: resolve that context only for the B5-derived report.
- `server/v2/reports/handlers/recruitment.ts`: restrict medical-pending rows and total before pagination.
- `client/src/lib/generateRecruitmentPDF.ts`: explicit visible-section rendering.
- `client/src/modules/recruitment/RecruitmentApplicationForm_v2.tsx`: discard cached Part B values before fresh export.
- `client/src/modules/recruitment/lib/screeningApi.ts`: fresh candidate-scoped access/export request.
- `client/src/modules/recruitment/hooks/useRecruitmentV2.ts`: candidate-scoped approver read POST/cache key.
- `tests/integration/recruitment-screening-access.test.ts`: egress, HEAD, blind-write and approved-gap coverage.
- `docs/recruitment-section-access.md`: this verification record.
