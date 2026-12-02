# Recruitment list and C3 read measurement — 2 December 2026

## Outcome and scope

Doctor Visits **Step A is closed on the record**, as instructed, on the normal
quiet full run at `b6fbcc9c5b2973ecb8e116b7e9e6b90f2a7357b8`.
The concurrent-compiler run was a deliberately requested stress condition,
not the normal closing run. Its additional failure remains recorded, not
whitelisted. The original ECONNRESET cause is **NOT PROVEN**.
See [the Step A report](doctor-visits-compact-layout.md) and
[task ledger](task-ledger.md).

No product code, tests, assertions, fixtures in the repository, configuration,
schema, indexes, guards, manifest or baseline were changed. The only executable
addition is the standalone diagnostic harness
`scripts/measure-recruitment-endpoints.mjs`. It measures existing routes; it
does not implement a repair.

**On a client tenant with 1,000 candidates, would a crewing executive see this
screen in under two seconds? NOT PROVEN.** All three local instrumented
1,000-candidate page loads were under two seconds, but this does not measure
the client's server, browser, network, parent sign-in or actual record sizes.

## Method

The independently registered target was **sail_automated_tests**, database OID
`11444809`, cluster `7586633721581772821`. The existing guard first compares
database identities, then confines every application connection to that
registered target. No production connection or development business-data
query was made. No database guard was disabled or altered.

The initial candidate count was **zero**, not an assumed development count.
The measured volumes were 0, a supplementary 1-candidate control, exactly 200,
and exactly 1,000. There is no valid C3 record at zero: its request correctly
returns the existing unavailable response, HTTP 403. The supplementary control
provides the first valid populated C3 measurement, not a fabricated zero-row
C3 success.

The harness:

- Mounts the application's real registered routes on an ephemeral, loopback
  isolated HTTP server; it does not import `server/index`, run migrations or
  seed the database.
- Injects a temporary authenticated Office/Crewing Executive actor at the
  harness boundary. Real persisted role resolution, module/tab/section checks,
  ownership checks, database query, C3 SHARE lock/transaction, DTO construction
  and response serialization still run. Parent JWT verification, tenant
  discovery, internet/proxy latency and production middleware are **excluded**.
  “Total endpoint” below means HTTP request start through complete response
  body received on this local harness, not production end-to-end latency.
- Uses one read-only-rights test role: View on Recruitment and its four tabs,
  with no section denials and no mutation rights. Every synthetic candidate
  is In Progress and therefore visible to this actor.
- Creates one personal-details row, vessel-type application, populated C3
  decision and assigned-group row per candidate. Names are explicitly TEST
  ONLY; dates/ranks are synthetic; photos and attachments are absent.
- Makes 11 predetermined sequential GETs per operation/volume. The first
  sample is retained separately; reported medians use the remaining ten
  (upper middle observation). These are measurement samples, not failed-test
  retries. No test timeout, retry or serialization setting changes.
- Times both pg callback and promise forms. Driver query wall time includes
  the database round trip and decoding; separate `EXPLAIN (ANALYZE, BUFFERS,
  FORMAT JSON)` measures PostgreSQL execution itself.
- Loads the existing fixed test frontend in three fresh Chromium contexts per
  volume, with clean storage and the explicit fixture identity. No API
  responses are mocked. List readiness means the row count is visible and
  two animation frames have elapsed. Only GET/HEAD requests are allowed, and
  diagnostic request SQL rejects mutations.

Product source was at `4a67a948d8f59006ef69ce83d85829ee715efcc7`
(Step A documentation commit). The product and browser-build source are
unchanged from the prior normal run. The fixed development-identity test
build is not a production bundle. The main preview backend remained stopped
during these measurements and the closing verification; isolated measurement
and test servers are separate from it.

## Candidate list results

GET `/api/v2/recruitment/candidates`. Milliseconds:

| Visible candidates / returned rows | Main query, driver median | PostgreSQL execution, separate plan | HTTP first | HTTP warm median | HTTP warm maximum | JSON serialization/send median |
|---|---:|---:|---:|---:|---:|---:|
| 0 / 0 — original fixture count | 1.00 | 0.06 | 33.24 | 7.91 | 10.23 | 0.30 |
| 1 / 1 — supplementary control | 1.02 | 0.16 | 9.38 | 5.73 | 6.87 | 0.20 |
| 200 / 200 | 13.83 | 12.05 | 25.32 | 21.70 | 22.71 | 0.72 |
| 1,000 / 1,000 | 256.05 | 251.13 | 272.17 | 276.01 | 323.34 | 2.88 |

First/control values and every raw sample remain in the machine-readable
results; the separate EXPLAIN observation is not presented as a median.

**There is no server-side pagination.** The query returns every non-deleted
candidate whose current tab is visible to the role, in ID order. Optional
search narrows this set; the screen's selected tab and other grid filters
further filter the downloaded array in the browser.

Uncompressed UTF-8 JSON was:

| Rows | Response bytes | Mean bytes per row, including array punctuation |
|---|---:|---:|
| 0 | 2 | Not applicable |
| 1 | 654 | 654.00 |
| 200 | 131,181 | 655.91 |
| 1,000 | 656,565 | 656.57 |

This is the measured synthetic record size, **not** a maximum or a production
average. The core DTO includes `uploadedPhoto`; populated photos/longer real
fields can make rows larger. The response is not merely names and IDs.

## C3 results

GET `/api/v2/recruitment/candidates/{id}/decision`, same sampling method:

| Candidate volume | Result | Decision query, driver median | PostgreSQL execution, separate plan | HTTP first | HTTP warm median | HTTP warm maximum | JSON median |
|---|---|---:|---:|---:|---:|---:|---:|
| 0 | Missing candidate, HTTP 403; no C3 query | N/A | N/A | 8.59 | 5.36 | 9.71 | 0.25 |
| 1 | Populated decision + one group, HTTP 200 | 0.59 | 0.01 | 7.86 | 8.66 | 15.91 | 0.22 |
| 200 | Same populated decision, HTTP 200 | 0.39 | 0.06 | 6.55 | 7.47 | 8.49 | 0.19 |
| 1,000 | Same populated decision, HTTP 200 | 0.53 | 0.09 | 9.94 | 8.33 | 9.41 | 0.24 |

Successful C3 payloads were 695 bytes at every volume; the missing-candidate
message was 141 bytes. The full successful path includes 12 SQL operations,
including transaction/permissions, decision lookup and assigned groups. No
transport reset or page error occurred in these measurements. This does not
prove the earlier reset harmless or resolved, and does not time opening the
entire candidate form.

## Browser rendering and what dominates

Navigation-to-list-ready times, fresh storage/local fixed frontend:

| Candidates | Run 1 ms | Run 2 ms | Run 3 ms | Median ms | Rendered centre-column rows |
|---|---:|---:|---:|---:|---:|
| 0 | 1,026 | 1,003 | 989 | 1,003 | 0 |
| 1 | 961 | 1,006 | 754 | 961 | 1 |
| 200 | 1,178 | 1,101 | 1,151 | 1,151 | 22 |
| 1,000 | 1,393 | 1,406 | 1,420 | 1,406 | 22 |

The screen does **not** issue one state update, GET or whole-list rerender per
candidate. `useV2Candidates` resolves one array; `filteredData` uses one memoized
filter/map per data/dependency update, then supplies that array as AG Grid
`rowData`. Permissions/master-data/filter changes can cause normal additional
React renders; this is not a claim of exactly one React commit. At 1,000 rows,
the screen receives 1,000 records but renders only 22 centre-column DOM rows,
consistent with viewport virtualization, not 1,000 DOM rows.

Source references:
`client/src/modules/recruitment/hooks/useRecruitmentV2.ts`,
`client/src/modules/recruitment/RecruitmentModule_v2.tsx` and
`client/src/components/AgGrid/AgGridTable.tsx` (the actual imported wrapper,
not the similarly named older component). Its lines 285–318 also reapply the
whole row array on grid-ready and when `rowData` changes; these are whole-array
updates, not one React state update per candidate. No render profiler was
installed, so an exact React commit count is not claimed.

**The database dominates the list endpoint**, not serialization: about
256 ms of a 276 ms warm response is the main query, versus 2.88 ms in
`res.json` serialization/send work. That JSON timer includes synchronous
send overhead; it is not a claim about pure CPU serialization alone.

**Browser/application bootstrap and list display dominate local whole-page
readiness.** At 1,000 candidates the list request starts approximately
708–720 ms into navigation, completes around 981–1,004 ms, and the row-count/
two-frame readiness point is 1,393–1,420 ms. This includes asset evaluation,
permission/master-data reads, React/AG Grid work and paint scheduling. It
is not a CPU-profile attribution of every millisecond exclusively to React.
C3 itself stays near 8 ms and shows no corresponding volume slowdown here.

## Query plan and smallest recommended repair — NOT IMPLEMENTED

The measured 1,000-row list plan executes in 251.133 ms. Condensed:

```text
Nested Loop — 1,000 result rows
  Index Scan recruitment_candidates_v2_pkey — 1,000 rows
  Memoize -> nationality UUID Index Scan
  Limit -> Sort -> Seq Scan cand_personal_details
    loops=1,000; rows removed by filter=999 per loop
  Materialize crew-pool subquery — evaluated once, not a full scan per candidate
  Limit -> Sort -> Seq Scan cand_vessel_types_applied
    loops=1,000; rows removed by filter=999 per loop
  Limit -> Sort -> Seq Scan cand_recruitment_decision
    loops=1,000; rows removed by filter=999 per loop
```

Three correlated lookups each scan their whole related table per candidate:
roughly three million row checks at 1,000 fully populated synthetic
candidates. List query time grows from 13.83 ms at 200 to 256.05 ms at 1,000,
about 18.5 times for five times as many candidates. The prior crew-pool scan
repair remains set-based; these are different lookup tables.

**Recommend the smallest targeted database repair:** one reviewed forward
migration adding non-unique lookup/order indexes for
`cand_personal_details(rec_can_uuid, id)`,
`cand_vessel_types_applied(rec_can_uuid, sort_order, id)` and
`cand_recruitment_decision(rec_can_uuid, id DESC)`, with active-row predicates
matching the query's actual `NOT coalesce(is_deleted,false)` expression.
Validate the resulting plans and repeat these same fixed-volume measurements
before claiming the improvement. No index or migration was created/applied
here. Do not use a predicate that the actual query cannot imply.

This removes the evidenced repeated full scans; it cannot make an
unpaginated list constant-time. Returning/decoding/filtering all visible
records still grows with count. Server-side pagination and a bounded list
DTO are a separate recommendation, not work performed or approval assumed.
There is no evidence here justifying a C3 product repair.

Slow list readiness under contention, followed by teardown while reads
remain in flight, is a **suspected shared cause** of the previous timeout/
reset incidents, not an established ECONNRESET diagnosis. No socket-closing
peer was proved. These quiet measurements do not reproduce that stress.

## Every diagnostic data write

All rows below were in **sail_automated_tests only**, with matching cleanup.
No development or production data writes occurred. No existing role grants,
users or clinical/candidate records were changed.

Two preliminary harness setups and two completed volume sets were retained:

1. Initial setup stopped before measurement because Playwright's bundled
   browser was absent. The existing system Chromium was then selected,
   matching repository browser tests. It inserted/deleted one role, one user
   and five View grants; no candidates.
2. Second setup stopped on the zero-candidate C3 response: the harness had
   expected 404 but the existing policy correctly returned 403. It inserted/
   deleted one role, one user and five View grants; no candidates.
3. The first complete volume set retained valid HTTP/browser timings, but its
   initial instrumentation missed callback-form query timings. It inserted/
   deleted one role, one user, five View grants and 1,000 rows in **each** of
   the five candidate-related tables below.
4. The final instrumented volume set measured both driver forms and repeated
   the fixed-volume measurement, preserving the earlier outputs. It made the
   same insert/delete counts as set 3. No failed repository test was retried.

| Table | Total inserted across all diagnostic setups/sets | Total deleted |
|---|---:|---:|
| `adm_rolemaster_ac` | 4 | 4 |
| `master_users` | 4 | 4 |
| `adm_roleaccess_ac` | 20 | 20 |
| `recruitment_candidates_v2` | 2,000 | 2,000 |
| `cand_personal_details` | 2,000 | 2,000 |
| `cand_vessel_types_applied` | 2,000 | 2,000 |
| `cand_recruitment_decision` | 2,000 | 2,000 |
| `cand_assigned_groups` | 2,000 | 2,000 |

Serial sequences advanced normally and were not reset. No UPDATE, schema
change, ANALYZE command, trigger toggle or guard change was made by the
diagnostic harness. PostgreSQL EXPLAIN ANALYZE only executed the selected
reads. Each set checked that these eight table counts returned to their
starting values and that every non-internal trigger's enabled state was
unchanged. This does not claim byte-for-byte snapshots of every test table.

Exact role/user/candidate UUIDs and timestamped affected-row counts are in
the four write inventories below. Fixture user IDs were 990516, 990517,
990518 and 990519. These were test users, not alterations to existing people.

## Evidence and verification

All generated evidence is under
`generated-artifacts/recruitment-list-measurement/` (ignored by Git):

- `instrumented/results.json` — final timings, every request/query sample,
  page resource timings, browser errors, before/after counts and trigger states.
- `instrumented/{volume}-{list,c3}-plan.json` — full actual plans.
- `instrumented/{volume}-{list,c3}-response.json` — exact response bodies.
- `writes.json`, `measured/writes.json`, `complete/writes.json`,
  `instrumented/writes.json` — every diagnostic insert/delete and identity.
- `measurement.log`, `measurement-with-system-chromium.log`, `complete.log`,
  `instrumented.log` — preliminary limitations and both complete datasets.

## Closing verification — one normal unmodified run

Verified HEAD: `28256db10c2706dc17ebd127007e12247760010e`.
The subsequent closing commit changes this report only; no executable source
changes invalidate these checks.

The actual compiler comparison ran from **02:32:57 to 02:35:43 UTC** on
2 December 2026:

```sh
node scripts/compare-signoff-typescript.mjs fd567998d5b7fdb1c281be93d8dcfcd62841cc44
```

The existing name-based diagnostic checker and unchanged numeric limit gave:

```text
PASS TypeScript named baseline: 212 diagnostics, 0 unknown/errors; limit 212.
```

After the compiler exited, the normal unmodified command **`npm test`** ran
from **02:35:43 to 02:49:05 UTC**. No compiler, measurement harness, main
preview backend or other Agent-started workload ran concurrently. Ordinary
platform/editor services remained; this is not a claim of an exclusive
physical machine. The process snapshot is retained.

Actual outcome: **3,418 passed / 161 failed / 67 pending**;
**296 discovered files**, 275 passed / 21 failed. The raw reporter's larger
`numTotalTestSuites` also includes nested describe suites; 296 is the file
count, not that nested-suite count. The full-run metadata confirms a full
unfiltered run, with zero unhandled errors.

Exact output from the requested scripts against that same normal full JSON:

```sh
node scripts/verify-named-test-baseline.mjs generated-artifacts/recruitment-list-measurement/full.json
node scripts/verify-company-forms-full-run.mjs generated-artifacts/recruitment-list-measurement/full.json
```

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

`npm test` itself exits 1 because the named baseline contains existing failed
tests; the closing gates above accept only those exact names and limits.
All 27 tests in `recruitment-section-browser.test.ts` passed, including its
suite teardown. No ECONNRESET appeared in the full log. This does **not**
prove the earlier reset resolved or establish its cause.

No ceiling or named set was widened. One full run was performed for this
task, without retries, timeout increases or serialization changes.
The full suite's existing setup/teardown and existing guard toggles ran only
in the independently verified isolated test database; none was added,
widened or relocated.

Additional evidence in the same generated directory:
`full.json`, `full.log`, `full-junit.xml`, `full-backend.log`,
`named-gate.txt`, `manifest-gate.txt`, `typescript.json`,
`typescript-gate.txt`, `before-full-processes.txt`, compiler/full start and
finish timestamps, and command exit codes.

## Commits and every changed file

### Step 1 — closure record

HEAD: `4a67a948d8f59006ef69ce83d85829ee715efcc7`.

| File | Purpose |
|---|---|
| `docs/doctor-visits-compact-layout.md` | Closes Step A on the user-accepted normal run, links stress evidence and preserves the unproven reset diagnosis. |
| `docs/task-ledger.md` | Records that closure and its exact normal-run provenance without treating the stress run as passing. |

### Step 2 — measurement and recommendation

HEAD: `28256db10c2706dc17ebd127007e12247760010e`.

| File | Purpose |
|---|---|
| `scripts/measure-recruitment-endpoints.mjs` | Adds the isolated-only diagnostic harness, driver/HTTP/browser timing, explicit temporary-write inventory and cleanup. |
| `docs/recruitment-candidate-list-measurement.md` | Reports timings, payloads, rendering, plans, limitations, every diagnostic write and an unimplemented repair recommendation. |

### Step 3 — closing verification record

The final documentation-only commit's HEAD is reported in the closing
message and generated runtime evidence.

| File | Purpose |
|---|---|
| `docs/recruitment-candidate-list-measurement.md` | Records the actual sequential compiler/full-run gate outputs and this per-step file inventory. |

The main backend must start **after that final commit**. Its actual start
time/HEAD and preview check will be reported in the closing message and
`generated-artifacts/recruitment-list-measurement/runtime.json`; no earlier
start is being substituted. No product repair was made or authorized.
