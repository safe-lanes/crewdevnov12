# Recruitment section access — preflight and implementation record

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
- No current development role/status combination loses a legacy read for
  lacking current-tab View. The approved no-tab-View gap closure is still
  required and will be proved using synthetic actors in the test database.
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
Tab Edit is not a universal server authorization gate for those routes; on
several it is not required at all. External/vessel reachability additionally
depends on existing authentication, tenant and category guards; do not infer
office-only write protection from the GET-only attachment guard.
No authority outside Part B will be repaired, granted or changed in this task.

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
