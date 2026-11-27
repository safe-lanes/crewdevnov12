# Recruitment read boundary

## Preflight — 27 November 2026

Starting commit: `f7aba6b4bdd9efb1886b10d2a8e10d07b4d83227`.
The development check used read-only, repeatable-read transactions. All **7 UUID
assignments** retain module View, Office category, current-tab View and C1 View:
approval IDs 25–31 (30 is removed; 6 remain active). No exemption is needed.
No active stored status is unmapped. No current development role with module
access loses tab access, and no access gain was found. Development dummy roles
are not evidence about production grants.

There are **10 unverified legacy identities**, 7 on active records and 3 removed
or belonging to deleted candidates. Every one has a recorded decision. Per the
operator's decision, these are informational, not blockers: legacy identities
cannot authorize a decision; each reader uses their own role's tab View without
an exemption. All ten rows remain exactly as stored, including IDs 15, 22 and 23
which have both a result and `Review Pending`. An active legacy row **without**
a decision must instead be flagged as needing a verified replacement.

The development before-snapshot covers 295 tables / 16,420 rows. Synthetic
benchmark fixtures are confined to the independently identity-verified test
database; they never alter development users, roles or candidates.

## Route inventory and classification

Paths below are relative to `/api/v2/recruitment`; GET also covers Express HEAD.
Existing module View and Office-category restrictions always remain.

| Method | Path | Owner/content | Read rule |
|---|---|---|---|
| GET | `/candidates` | Candidate collection, including browser search source | SQL current-tab eligibility; SQL Part A field projection; search/count predicates before results |
| GET | `/candidates/:recCanUuid` | Candidate core | Current-tab View; SQL Part A projection or routing-only envelope |
| GET | `/candidates/:recCanUuid/part-a/access` | Access booleans only | Current-tab View; no particulars |
| GET | `/candidates/:recCanUuid/vessel-types` | Applied vessel types | Part A View |
| GET | `/candidates/:recCanUuid/personal-details` | Particulars | Part A View |
| GET | `/candidates/:recCanUuid/address` | Address | Part A View |
| GET | `/candidates/:recCanUuid/family-info` | Family | Part A View |
| GET | `/candidates/:recCanUuid/children` | Children | Part A View |
| GET | `/candidates/:recCanUuid/next-of-kin` | Next of kin | Part A View |
| GET | `/candidates/:recCanUuid/documents` | Documents, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/visas` | Visas, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/education` | Education, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/licenses` | Licences, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/training` | Training, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/sea-service` | Sea service, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/additional-info` | Additional information and files | Part A View |
| GET | `/documents/:docUuid/attachments` | Document → candidate | Resolve persisted parent, Part A View |
| GET | `/visas/:visaUuid/attachments` | Visa → candidate | Resolve persisted parent, Part A View |
| GET | `/education/:eduUuid/attachments` | Education → candidate | Resolve persisted parent, Part A View |
| GET | `/licenses/:licUuid/attachments` | Licence → candidate | Resolve persisted parent, Part A View |
| GET | `/training/:trainUuid/attachments` | Training → candidate | Resolve persisted parent, Part A View |
| GET | `/sea-service/:seaUuid/attachments` | Sea service → candidate | Resolve persisted parent, Part A View |
| GET | `/additional-info/:infoUuid/attachments` | Additional information → candidate | Resolve persisted parent, Part A View |
| GET | `/documents/attachments/:attUuid/raw` | Attachment → document → candidate | Part A View before bytes |
| GET | `/visas/attachments/:attUuid/raw` | Attachment → visa → candidate | Part A View before bytes |
| GET | `/education/attachments/:attUuid/raw` | Attachment → education → candidate | Part A View before bytes |
| GET | `/licenses/attachments/:attUuid/raw` | Attachment → licence → candidate | Part A View before bytes |
| GET | `/training/attachments/:attUuid/raw` | Attachment → training → candidate | Part A View before bytes |
| GET | `/sea-service/attachments/:attUuid/raw` | Attachment → sea service → candidate | Part A View before bytes |
| GET | `/additional-info/attachments/:attUuid/raw` | Attachment → information → candidate | Part A View before bytes |
| GET | `/candidates/:recCanUuid/compliance-screening` | Saved screening results with identity matches | Part A View; never trigger a new screen |
| GET | `/import/template` | Blank workbook + master catalogues; no stored candidate | Existing import guard unchanged |
| POST | `/import/validate` | Read-like workbook parse; no existing candidate | Existing Create/import policy unchanged |
| GET | `/candidates/next-file-number` | Proposed global number; no particulars | Existing module/Office restriction unchanged; not a candidate read |
| GET | `/vessel-search` | Master vessels; no candidate content | Existing module/Office restriction unchanged |
| GET | `/fleet-groups` | Master fleet groups | Existing module/Office restriction unchanged |
| Client | Profile `Export PDF` | Part A + permitted B/C | Fresh Part A access/data and candidate shell; never reuse denied cached particulars |
| POST | Reports run/export for `rec-*` reports | Recruitment collections/counts/aggregates | SQL current-tab/Part A scope as well as existing B5/C3 restrictions |

The router also mounts Part B parents/children, comments, aggregates, histories,
history-file reads, B8's read-like POST `approver-details`, screening access/export
and summary, and C1–C3 reads/access/history/eligible-users/nomination-preview.
These keep their existing section rules, not a new Part A guard. Their use from
the profile PDF does not confer Part A access. Screening execution, compliance
remark changes and every mutation remain outside this change.

Other mounts inspected: Reports uses its own entrypoint and is included above.
Crew Interview submissions use a separate mount. Its existing Office-identity
and signature/submission guards and snapshots are unchanged by this task; do
not mistake that for new current-tab/B6 enforcement on that mount. Review that
separate boundary in a follow-up before claiming all Interview reads are scoped.
Training-needs references B7, and Crew Pool transfer consumes recruited data as a
write; neither is reclassified as a remaining Part A read.
Protected attachment delivery remains owner-resolved; no public filesystem route
is introduced and existing URL redaction remains in place.

## Collection and envelope contract

Use database predicates/projections, never fetch-and-authorize per candidate.
The routing-only envelope is `id`, `recCanUuid`, `status`, `partAView`; no name,
photo, rank, nationality, dates, audit facts or profile data is required to route
to independently permitted B/C. A denied Part A candidate stays navigable by its
non-personal identifier. Search/sort must not inspect denied particulars; reports
must not group by a denied personal field. Counts use the same SQL scope.
Document-pending counts also require Part A View: even a count would otherwise
disclose private document existence. Status and C3 operational dates remain
subject to their existing independent section rules.

## Performance protocol

Run `node --import tsx scripts/benchmark-recruitment-reads.ts before` before
enforcement and `... after` afterwards, with no other test runner active.
The manual tool checks actual database identities before any synthetic write,
leaves its fixture teardown record under ignored generated artifacts, and removes
its 10,000 synthetic candidates and three roles/users on the after run.

Each dataset/actor/operation uses 21 HTTP requests through the actual Express
Recruitment router, tenant database and persisted-role guards: first request
reported separately, then 20 warm samples, median/p95/max and result counts.
Development uses its existing Office user and unchanged 9 active candidates;
isolated data uses 10,000 candidates distributed equally across the four tabs,
with broad, In-Progress-only and Part-A-denied roles. Timings include HTTP
serialization and response reading, not only SQL.

The old endpoint ignores `search`: before-search timings therefore honestly
represent its full collection response, not a pre-existing server-side search.
Report that result-count difference instead of claiming equivalent filtering.
Before/after raw evidence is under
`generated-artifacts/recruitment-read-performance/`.

## Measured performance

Milliseconds; each cell is warm median / p95 / maximum over all 21 requests,
including the first request in the maximum. These are real Express-router HTTP
measurements against PostgreSQL, not SQL-only timings or a WAN load test.

| Data / actor / operation | Before | After | After rows |
|---|---:|---:|---:|
| Development, existing Office actor, list | 64.14 / 148.45 / 154.91 | 99.04 / 174.81 / 481.36 | 9 |
| Development, existing Office actor, search | 58.11 / 81.82 / 90.84 | 13.08 / 15.71 / 153.80 | 0 |
| 10,000 synthetic, all tabs, list | 382.57 / 514.33 / 533.36 | 625.70 / 666.43 / 669.98 | 10,000 |
| 10,000 synthetic, all tabs, search | 374.05 / 467.71 / 498.58 | 18.87 / 23.11 / 33.11 | 11 |
| 10,000 synthetic, In Progress only, list | 366.12 / 462.66 / 500.50 | 155.08 / 176.65 / 217.45 | 2,500 |
| 10,000 synthetic, In Progress only, search | 354.44 / 445.66 / 447.32 | 14.43 / 17.85 / 18.66 | 2 |
| 10,000 synthetic, Part A denied, list | 357.66 / 420.40 / 457.26 | 67.13 / 92.48 / 93.10 | 10,000 routing envelopes |
| 10,000 synthetic, Part A denied, search | 349.76 / 412.65 / 426.88 | 10.96 / 13.27 / 16.02 | 0 |

Every measured request finished below one second. The unrestricted full
10,000-row list is **slower**, not faster, after enforcement: about 243 ms more
at the warm median, including SQL projection and response construction. It
remains below 670 ms in this sample; pagination would be a separate future
improvement, not a reason to remove authorization. Restricted lists and server
search improve substantially. Before-search returned the whole list (9 or
10,000 rows) because the old endpoint ignored the query parameter.

The after benchmark removed its synthetic candidates, roles and users from the
isolated database and recorded teardown under ignored generated artifacts.

A separate read-only HTTP/logger check on the development dataset returned
9 rows, 1 row and 0 rows through the same list/search endpoint. Each request
performed **7 SQL queries**, exactly **1** of which was the candidate collection
statement; none was a write. The implementation resolves role scope once,
then executes one projected collection SELECT, with no per-candidate permission
call. The 10,000-row measurements above exercise that same constant-query
path. Query-count evidence is
`generated-artifacts/recruitment-read-query-counts.json`.

## Reviewable commits and changed files

### Step 1 — `f32121ea48f9f0a91b35b411a1e723c01d58c5d6`

- `docs/recruitment-read-boundary.md` — route inventory, role/assignment
  preflight and before/after measurement protocol.
- `scripts/benchmark-recruitment-reads.ts` — actual-router HTTP measurements
  and identity-guarded 10,000-candidate isolated fixture with teardown.

### Step 2 — `d4f7d8905eacd021d8784f327d73c171bd030eb8`

- `scripts/recruitment-read-access-check.mjs` — standalone, database-only,
  read-only role/status and UUID/legacy assignment impact report.
- `scripts/recruitment-production-access-check.mjs` — includes the new read
  report alongside the existing write-impact output.
- `docs/production-checklist.md` — requires operator review on every
  production tenant; records the production parent-login build requirement.
- `docs/recruitment-part-c-next-release.md` — next-release operator checks.

### Step 3 — `572409567f99acb6d0600d5fe158af62c51b09b1`

- `server/v2/recruitment/remainingReadAccess.ts` — persisted-role read scope,
  SQL collection predicates/projection, locked owner-resolved read wrappers
  and fresh Part A export bundle.
- `server/routes/v2/recruitment.ts` — applies guards to remaining candidate,
  profile, compliance-result and file reads; adds the export-bundle route.
- `server/v2/reports/routes.ts` — supplies the Recruitment SQL read scope.
- `server/v2/reports/types.ts` — types the report read-scope context.
- `server/v2/reports/handlers/recruitment.ts` — SQL-scoped list/count/grouping
  and denied-personal-field projection.
- `tests/integration/recruitment-read-boundary.test.ts` — 29 isolated tests
  for collections, owner resolution, seven file families, exports and reports.

### Step 4 — `cd0b94b935fc695ef895bfc8e1066f232b942a83`

- `client/src/modules/admin/RecruitmentSectionPermissionEditor.tsx` — enables
  Part A View and makes restoring inheritance clear its denial too.
- `client/src/modules/recruitment/RecruitmentApplicationForm_v2.tsx` — gates
  profile queries, clears withheld cached fields/dialogs and refreshes export
  access/data; suppresses cached names and unavailable-record content.
- `client/src/modules/recruitment/RecruitmentModule_v2.tsx` — passes search to
  the server and labels denied Part A rows without a name.
- `client/src/modules/recruitment/hooks/useRecruitmentV2.ts` — scopes
  candidate query caches to identity/permissions and refetches on focus.
- `client/src/modules/recruitment/lib/partAExport.ts` — clears cached Part A
  and maps only the freshly retrieved permitted bundle.
- `client/src/modules/recruitment/types/formTypes.ts` — types the routing-only
  envelope's `partAView` marker.
- `client/src/lib/generateRecruitmentPDF.ts` — omits Part A entirely when denied.
- `tests/unit/recruitment-part-a-export.test.ts` — cache-clearing/fresh mapping.
- `tests/unit/recruitment-section-grid.test.tsx` — enabled View and inheritance.
- `tests/integration/recruitment-section-grid-browser.test.ts` — browser
  expectation for the newly enabled checkbox.
- `tests/integration/recruitment-section-browser.test.ts` — parses real PDF
  downloads before/after revocation and checks denied UI with B/C still usable.
- `scripts/verify-recruitment-section-access-main.mjs` — updates the existing
  optional verification script's obsolete disabled-View assertion; it was not
  run against development for this task.

### Verification correction — `d2ee641c8346438bbb00374558eb9f8ed1da6a93`

- `server/v2/reports/handlers/recruitment.ts` — prevents document-pending
  counts from leaking document existence when Part A is denied.
- `server/v2/reports/routes.ts` — returns the intended forbidden response,
  rather than a report-processing error, on a rejected read.
- `tests/integration/recruitment-read-boundary.test.ts` — checks denied
  document counts and genuine matching Ship/External identities on reports.
- `docs/production-checklist.md` — keeps the existing C1 explanatory text
  attached to the right checklist item.
- `docs/recruitment-read-boundary.md` — clarifies the separate Interview
  boundary and document-count handling.

### Mapping and evidence — `cde5b514631fd8ad517597135259aee823c5626c`

- `client/src/modules/recruitment/lib/partAExport.ts` — retains the stored visa
  type in the fresh export mapping.
- `tests/unit/recruitment-part-a-export.test.ts` — asserts that mapping.
- `docs/recruitment-read-boundary.md` — measured timings and per-commit file
  descriptions.

### Final verification coverage — `8a9868fe3f8d0584d21bb18ff6190321512475d9`

- `tests/integration/recruitment-screening-access.test.ts` — gives its direct
  B5 report-handler fixture the real persisted-role read scope, matching the
  production report entrypoint instead of bypassing the new contract.
- `tests/integration/recruitment-read-boundary.test.ts` — adds module-denial,
  persisted status-change and missing/deleted-owner cases (32 tests total).
- `tests/integration/recruitment-section-browser.test.ts` — additionally
  records the assigned user's own C1 decision and reads its history while
  Part A is denied; drains routed reads before ending navigation handling.
- `client/src/modules/recruitment/RecruitmentModule_v2.tsx` — removes one
  trailing space; no additional behavior change.

## Closing verification

Final full-run results are recorded below only after the normal suite has
finished against the final product/test changes. A focused run is not a full
run or a substitute for the Company Forms manifest gate.

The superseded exploratory full run returned **3,347 passed / 162 failed /
67 pending** and Company Forms **828/828**. Its extra failure was
`tests/integration/recruitment-screening-access.test.ts :: filters B5-derived report rows and totals before pagination using section and current-tab View`:
the fixture called the handler directly without its new read-scope context,
so the fail-closed handler returned zero rows rather than two. The fixture now
calls the actual scope resolver. That run also overlapped final corrections,
so it is not used as the closing gate. The final run starts at the final
product/test commit above; subsequent changes are verification documentation.

The focused server/grid/mapping checks passed **99/99**. The isolated browser
journey passed as well: it fetched a stored name changed after hydration,
omitted it from a subsequent PDF after Part A denial, displayed the denied
Part A state, retained B/C access, and recorded/read the assigned actor's own
C1 decision/history. Parsed PDF evidence and screenshots are under
`generated-artifacts/recruitment-section-browser/`.

The main-preview screenshot checks only the application shell: that fresh
browser has no selected signed-in identity and its protected API calls return
403. The authenticated interaction evidence is from the isolated test backend,
not a claim that those journeys were verified on the main preview. No
development fixture, grant, identity guard or trigger was changed to obtain it.

No migrations, write permissions, role definitions, C1 decision/history policy,
Part B/C authorization or immutable approval-engine files were changed.
Production was not queried. Development dummy grants are not production
clearance: an operator must run and review the production read-access report
on every tenant before release.

### Accepted final full run

Command: normal `npm test`, unchanged `fileParallelism: false`, at product/test
HEAD `8a9868fe3f8d0584d21bb18ff6190321512475d9`.
Started 27 November 2026 at 11:40:04 UTC; duration 761.16 seconds.

**3,351 passed / 161 failed / 67 pending; 3,579 tests across 288 files.**
`npm test` exits 1 because the accepted known failures still exist. This is
not described as a zero-failure suite. The same full-run JSON was passed to
both named gate scripts; no dedicated Company Forms run substitutes for it.

Actual checker output:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

The 35 newly added cases (32 route cases, 2 mapping cases and 1 browser journey)
all passed within that full run. Relevant file results from its JSON:

| File under `tests/` | Passed | Failed | Skipped |
|---|---:|---:|---:|
| `integration/recruitment-read-boundary.test.ts` | 32 | 0 | 0 |
| `unit/recruitment-part-a-export.test.ts` | 2 | 0 | 0 |
| `integration/recruitment-section-browser.test.ts` | 26 | 0 | 0 |
| `integration/recruitment-section-grid-browser.test.ts` | 1 | 0 | 0 |
| `unit/recruitment-section-grid.test.tsx` | 14 | 0 | 0 |
| `integration/recruitment-screening-access.test.ts` | 51 | 0 | 0 |

Evidence: `generated-artifacts/recruitment-read-full.json`,
`recruitment-read-full.log`, `recruitment-read-named.log` and
`recruitment-read-manifest.log` in the same directory.
No baseline, ceiling, exception list or Company Forms manifest was widened.

### Development-data verification

**Development-data writes: zero.** Before and post-full-run read-only
repeatable-read fingerprints match for all **295 public tables / 16,420 rows**,
including the migration ledger, grants, users, candidates and approval rows.
There are zero changed table fingerprints and no added migrations.
Benchmark/query-count development connections enforce PostgreSQL read-only
mode. Main-preview work made no mutation requests. All fixture creation,
temporary trigger handling and cleanup were confined to the independently
identity-verified isolated test database, including cleanup after an early
focused browser invocation was interrupted by its shell limit.

Before/post-full evidence:
`generated-artifacts/recruitment-read-development-before.json` and
`generated-artifacts/recruitment-read-development-after-full.json`.

### Post-documentation checks and final identifiers

The last pre-close actual compiler comparison measured **212 baseline / 212
current / zero introduced diagnostics**. The final-HEAD compiler comparison
is run after committing this document:

```sh
node scripts/compare-signoff-typescript.mjs f7aba6b4bdd9efb1886b10d2a8e10d07b4d83227
```

Its actual output, the final documentation HEAD, and the subsequent backend
process start time are supplied in the closing message after those checks
have happened. This final documentation commit changes only
`docs/recruitment-read-boundary.md` — accepted full-run results, fingerprints,
timings and complete per-commit file descriptions. No product or test source
changes follow the accepted full run.
