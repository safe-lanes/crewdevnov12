# Recruitment confidentiality fixes — approved slice only

## Scope and release boundary

This implements only the subsequently approved confidentiality slice of plan
485, against starting commit `ea972bd5bd18cfe73e7b5add58ddcce8e0a81687`.
**Decision recorded 04-Dec-2026: Plan 485 is closed and will not be built.**
The separately approved confidentiality fixes documented here remain in place.
Parked forms stay editable, section rights apply in every status, and no
lifecycle command, reopen control or additional C1 restriction is wanted.
Plan 484's editor-only cascade is approved for Crew Pool and Recruitment only;
it does not revive the closed permission-model proposal.

No permission model, status movement, parked-form editability, C1 decision
authority, fallback, history, reconciliation, grant, override or migration
changed. In particular, no parked form was made read-only. Part H, Crew
Database permissions, the three operational training readers and the
approval-engine copy are untouched. No attachment route was edited.

## Implemented closures

### 1. Recruitment B7 in Training Needs

Only the Recruitment source changes. Its existing exact `status='Recruited'`
predicate remains: candidates in other statuses do not newly enter this feed.
The SQL now also restricts candidates to the requesting role's Recruitment
module/current-tab scope and shared B7 View denial. A B7 View denial produces
an empty allowed-status array, so PostgreSQL rejects every B7 row before
materialisation. Part A View denial masks the candidate name and rank in the
SELECT itself. Other source projections and operational training readers are
unchanged.

A role unable to read Recruitment gets no Recruitment items, rather than losing
its unrelated Appraisal, Promotion, Others or confirmed compliance needs.
Non-permission failures still fail explicitly; database errors are not
converted into empty successful responses.

### 2. Frozen B6 interview reads

Submission list and detail queries now apply an SQL EXISTS against the
submission's stored `rec_can_uuid`, the live non-deleted candidate, permitted
current-tab statuses, Recruitment module View and shared B6 View. No list of
candidates is loaded and checked one at a time. Hidden list entries are omitted;
hidden detail reads are unavailable (404, or an earlier existing menu refusal).

The creation-target read also limits its B6 item/candidate join by that scope.
Detail loads its answers, pinned parts/structure and signature metadata only
after the submission passes the SQL filter. Its live B6 enrichment must belong
to that same candidate. Derived/export consumers of this detail therefore use
the same authority. Stored answers, versions, content and completed-state facts
are never rewritten. Mutation authority and the separately owned signature
file routes are not changed.

### 3. PDF freshness, Parts A/B/C

New `GET /api/v2/recruitment/candidates/:recCanUuid/part-c/export` returns fresh
rights and only permitted section inputs. Candidate status is SHARE-locked
while the rights and section queries run in the same transaction.
Denied C1/C2/C3 content is not loaded. The response is `private, no-store`.

Export now starts from an empty form, not cached/unsaved form content, and uses
fresh A export, B export and C export inputs. Immediately before invoking the
renderer, it fetches A, B and C access again. If any View result differs,
export stops. Denied C subsections (including their headings) are omitted.
Part A and B remain freshly sourced too; their revocation is also rechecked.
This is a point-in-time check, not a claim that permission can be guaranteed
against a later revocation after a PDF was already generated or downloaded.

## Owner action required: B6 signature files remain open

**B6 egress is not fully closed until the attachment-route owner acts.**
This task intentionally does not claim otherwise.

Affected file path:
`GET /api/v2/interviews/signatures/:sigAttUuid/raw`.
Its middleware and service both call
`authorizeStandardSignature(req, "interviews", attachmentUuid)` in
`server/v2/shared/standardSignatureAccess.ts`. That helper verifies active
attachment → signature → section state → interview submission ownership and
Recruitment candidate/module authority, but does not enforce current-tab/B6
View. The raw service remains unchanged.

The owner must retain that exact ownership chain, resolve the actual
submission's `rec_can_uuid`, and additionally require all of:

1. The trusted Office actor and active role already required by the relevant
   Recruitment read boundary; never caller-supplied role or candidate identity.
2. The actual candidate exists and is not deleted.
3. Its current status maps to a permitted Recruitment tab with View.
4. Shared `recruitment.part_b.b6` View is not denied.

Do this before reading bytes, sending a redirect/preview or returning any
attachment metadata. Apply it to every raw/preview/download alias that serves
the same signature, not just a visible button. A known attachment UUID must
not bypass it in any of the four statuses. Keep frozen signature identity,
content and ownership unchanged. Do not make non-interview signatures inherit
B6. No file implementing this owner action was edited here.

## Before/after access assessment — development only

Read-only assessment covers every one of the 61 stored role records (including
inactive duplicates), all existing grants/denials, 9 live candidates, and
2 recruited B7 items. No production query was run. Names below are Access
Control role labels, not personal user identities.

Reproduce with:

```sh
node --import tsx scripts/measure-recruitment-confidentiality.mjs ea972bd5bd18cfe73e7b5add58ddcce8e0a81687
```

The script runs a repeatable-read, read-only development transaction and writes
`generated-artifacts/recruitment-confidentiality/access-and-timings.json`.
It does not modify users, grants, candidates or any fixture.

The table's B6 number is **list authority coverage in candidates**, not a
count of stored interviews. An existing Office user with that role is required
to exercise it. Roles without such a stored user show zero in this observation;
that is not a newly granted ability. Inactive duplicates are retained for the
inventory but are not independently selectable sign-in roles. Detailed JSON
distinguishes their stable role IDs.

| Role | Active | B7 feed rows before → after | B6 list candidate coverage before → after | C1/C2/C3 candidate View coverage (unchanged) |
|---|---|---|---|---|
| Admin | No | 0 → 0 | 0 → 0 | 0/0/0 |
| Admin | Yes | 2 → 2 | 9 → 9 | 9/9/9 |
| Auditors | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Crew OB | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Crew OL | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Crewing Executive | Yes | 2 → 2 | 9 → 9 | 9/9/9 |
| Crewing Manager | Yes | 2 → 2 | 9 → 9 | 9/9/9 |
| Crewing Support | Yes | 0 → 0 | 0 → 0 | 9/9/9 |
| Crewing Support2 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| DPA | Yes | 2 → 2 | 9 → 9 | 9/9/9 |
| External 1 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| External 1 | No | 0 → 0 | 0 → 0 | 0/0/0 |
| External 2 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| External 3 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| External 3 | No | 0 → 0 | 0 → 0 | 0/0/0 |
| External 4 | No | 0 → 0 | 0 → 0 | 0/0/0 |
| External 4 | Yes | 0 → 0 | 9 → 0 | 0/0/0 |
| External 5 | No | 0 → 0 | 0 → 0 | 0/0/0 |
| External 5 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Manager | No | 0 → 0 | 0 → 0 | 0/0/0 |
| Marine Dept - View | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Marine Superintendent | Yes | 2 → 2 | 9 → 9 | 9/9/9 |
| Marine Support Technical Suppport | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Marine Support Technical Suppport Crewing Support | Yes | 0 → 0 | 0 → 0 | 9/9/9 |
| Master | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| PDF Layout Review Vessel | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Sail Admin | Yes | 2 → 2 | 9 → 9 | 9/9/9 |
| Sail Admin | No | 0 → 0 | 0 → 0 | 0/0/0 |
| Super Admin | No | 0 → 0 | 0 → 0 | 0/0/0 |
| Super Admin | Yes | 2 → 2 | 9 → 9 | 9/9/9 |
| TEST ONLY Chief Officer | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| TEST ONLY Crewing Executive | Yes | 0 → 0 | 9 → 0 | 0/0/0 |
| TEST ONLY Crewing Manager | Yes | 0 → 0 | 9 → 9 | 9/9/9 |
| TEST ONLY DPA | Yes | 0 → 0 | 9 → 0 | 0/0/0 |
| TEST ONLY Marine Superintendent | Yes | 0 → 0 | 9 → 0 | 0/0/0 |
| TEST ONLY Master | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| TEST ONLY Onboard Medical Vessel | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| TEST ONLY Sail Admin | Yes | 0 → 0 | 9 → 0 | 0/0/0 |
| Technical Dept - View | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Technical Superintendent | Yes | 2 → 2 | 9 → 9 | 9/9/9 |
| Top Management | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Top Management - View | Yes | 0 → 0 | 0 → 0 | 9/9/9 |
| User | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| User | No | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel Admin | No | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel Admin | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel Management | No | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User | No | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 10 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 2 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 2 | No | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 3 | No | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 3 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 4 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 4 | No | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 5 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 6 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 7 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 8 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |
| Vessel User 9 | Yes | 0 → 0 | 0 → 0 | 0/0/0 |

### Exact observed losses and gains

* **Zero gains.** All existing Create/Edit/Delete, personal-decision, tab and
  section rights are unchanged. New read predicates intersect old access.
* B6 list metadata closes for **External 4**, **TEST ONLY Crewing Executive**,
  **TEST ONLY DPA**, **TEST ONLY Marine Superintendent** and
  **TEST ONLY Sail Admin**. Their existing Office identities could previously
  invoke the list directly without Recruitment/current-tab/B6 checks. They
  have no Recruitment View scope in this snapshot. Their detail route was
  already constrained by the existing signature-metadata menu guard.
* No existing development role loses a B7 item in this snapshot; the roles
  reaching the feed already satisfy the new checks and none has a B7 denial.
  A configured B7/Part A denial or removal of current-tab View now also closes
  the alternate feed/identity exposure. The isolated tests configure these
  cases without changing development grants.
* C1–C3 effective rights do not change for any role. Any role whose access is
  revoked after loading a form loses the ability to print stale C content.
  This closes cached-data disclosure, not permission to make decisions.
* Rights without a currently stored Office user (such as Crewing Support or
  Top Management - View) remain rights, not newly created users. This is not
  production clearance: operators must compare their own role/user inventory.

## Query timing

Same development repeatable-read snapshot; seven sequential samples each,
historical repository loaded from the stated baseline without swapping any
watched files. Both versions returned 32 total aggregate rows, including the
same 2 Recruitment rows, from 9 live candidates.

| Measurement | Before (ms) | After (ms) |
|---|---:|---:|
| Median `aggregateAll` time | 5.872 | 10.928 |
| Seven samples | 11.525, 5.872, 6.334, 8.071, 4.767, 5.753, 5.661 | 12.215, 10.928, 10.832, 12.659, 12.697, 9.724, 10.834 |

This measures all four Training Needs aggregation sources and the added
request-scope SQL. It excludes HTTP transport, JSON serialisation and the
unchanged `complianceNeedRows` addition. It is not a large-data benchmark or
production latency claim. Denied rows are filtered by SQL, not per-candidate
permission calls in application code.

## Test coverage and closing evidence

The new isolated integration suite covers B7 feed/detail/export refusal and B6
list/detail/export refusal in Applied (In Progress), Recruited, Waitlisted and
Rejected. It covers current-tab revocation, Part A masking, unchanged frozen
parts, fresh C1/C2/C3 export omission and direct detail refusal, and list/report
projections. There is no standalone B6/B7 report registered in the report
registry; registered reports are tested not to acquire their content, rather
than inventing another report.

The new PDF tests generate real PDFs, extract their text with `pdftotext`,
check each denied C subsection in all four status scenarios, check withheld
B6/B7 content, and check access changes during export. The PDF renderer is
status-independent; live status enforcement is proved by the SQL/API tests.
No guard toggle was added to either new suite.

### Normal unmodified full-run gates

Ran `npm test` once for closing verification, with no concurrent compiler or
other Agent build/benchmark workload. Runtime was 872.47 seconds, starting
04-Dec-2026 09:09:48 UTC. No retry, timeout or serialisation setting changed.
No baseline, exception list, manifest or ceiling was edited.

```text
NORMAL_NPM_TEST_EXIT=1
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
Test Files  21 failed | 284 passed (305)
Tests  161 failed | 3512 passed | 67 skipped (3740)
```

The shell command's gate results do not mean `npm test` exited zero: its exit
was 1 because the named baseline failures remain. Both required verifiers
passed against that same normal run, not a filtered or retried run.
The new integration suite passed **27/27**, and the new fresh-export/PDF suite
passed **22/22**, in that full run.

Retained full log and machine-readable full results:
`generated-artifacts/recruitment-confidentiality/full-suite.log` and
`generated-artifacts/recruitment-confidentiality/full-results.json`.

### TypeScript

Read-only compiler-host comparison to starting commit `ea972bd5b`, completed
04-Dec-2026 09:09:25 UTC at tested commit
`178116de54c23a0febaea55dc1877a0a32af7b08`:

```json
{
  "baselineCount": 212,
  "currentCount": 212,
  "introduced": []
}
```

**Zero new diagnostic identities, including in touched files.** The ceiling
remains 212; unrelated baseline diagnostics were not repaired or reclassified.
Only this Markdown report changes after these closing checks.

### Commits and every changed file

**`7e67c9ae5` — B7 SQL closure**

* `server/v2/recruitment/confidentialityReadScope.ts` — resolve one trusted
  Recruitment section read scope and build the interview candidate predicate.
* `server/v2/training-needs/repository.ts` — SQL-scope the Recruitment B7
  source and mask Part A identity.
* `server/v2/training-needs/routes.ts` — pass the actual request to aggregation.
* `tests/integration/recruitment-confidentiality.test.ts` — isolated
  confidentiality fixtures and B7 regressions; extended in later steps.

**`03800a239` — B6 SQL read closure**

* `server/v2/interviews/repository.ts` — filtered submission/list/item reads.
* `server/v2/interviews/service.ts` — use actual-candidate B6 scope for
  read-like entry points, without rewriting frozen content.
* `tests/integration/recruitment-confidentiality.test.ts` — B6 status,
  current-tab and frozen-content regressions.

**`a6a3fd27a` — fresh export inputs and final access checks**

* `server/v2/recruitment/partCExport.ts` — fresh authorised C1–C3 export input.
* `server/routes/v2/recruitment.ts` — register that read-only export endpoint.
* `client/src/modules/recruitment/lib/freshExport.ts` — fresh A/B/C loading,
  final View checks and Part C export mapping.
* `client/src/modules/recruitment/RecruitmentApplicationForm_v2.tsx` —
  remove cached form/query content from PDF input.
* `client/src/lib/generateRecruitmentPDF.ts` — omit denied C subsections.
* `tests/integration/recruitment-confidentiality.test.ts` — C export,
  list/detail and read-like report coverage in all statuses.
* `tests/unit/recruitment-fresh-export.test.ts` — actual PDF-text and
  mid-export access-revocation checks.

**`178116de5` — reproducible assessment and verification coverage**

* `scripts/measure-recruitment-confidentiality.mjs` — development-only
  read-only role comparison and historical/current aggregation timings.
* `tests/unit/recruitment-fresh-export.test.ts` — cover individual C rights
  changes and withheld B6/B7 PDF content.
* `docs/recruitment-confidentiality-fixes.md` — scope, owner action,
  all-role comparison, timings and limitations.

The final documentation-only commit adds the quoted closing results and
this file inventory to this report. Its hash/time, the later actual listening
backend PID/start time, and the post-restart preview check are retained in
`generated-artifacts/recruitment-confidentiality/backend-provenance.json` and
the completion summary. No backend was started by the Agent during the edit
steps; the guarded isolated test backend is not the main preview backend.

## Development-data writes

**None.** Development access/timing work used a read-only transaction only.
Automated fixtures exist only in the guarded `TEST_DATABASE_URL` database and
are normally removed there: one Office role/user with grants, one candidate,
B7 parent/item, interview form/version/part/submission, C2 suitability and C3
decision, plus temporary section denials/status/View changes restored between
cases. No legacy C1 fixture or database-guard operation was added.

## Follow-up measurement — realistic isolated volumes, 04-Dec-2026

This follow-up changes **only this document**. No application, permission,
migration, grant, stored business record, signature route or guard was changed.
It does not re-run or replace the preceding implementation's test gates.

### Method and limits

The registered `sail_automated_tests` database identity was verified against the
existing allowlist and refused development-target fallback before application
imports. No production query was run. Its current snapshot contained **zero**
candidates, B7 items and interview submissions after normal test cleanup; this
is not the earlier nine-candidate development snapshot.

Measurements compare historical code at `ea972bd5b` with the implemented code
at `1e16801a5`, on the same connection and data at each volume. Each case had
one warm-up pair, followed by nine alternating before/after pairs. Each request
resolved its real, existing authorised isolated user afresh. No user or grant
was created. Before/after result contents and counts matched.

For the two larger cases, four **temporary tables** copied the current
candidate, B7 parent, B7 item and interview-submission tables, including their
existing columns and indexes. Unchanged application reads automatically used
these session-local copies. Synthetic candidates were all Recruited, with
three training needs and three interview submissions each. Temporary-table
statistics were refreshed at each volume. No public-table statistics or index
definitions were changed. Temporary copies do not reproduce write triggers or
foreign keys; this measures reads, not write-guard behaviour. No existing guard
was disabled, bypassed or modified.

“Aggregate” below measures all four Training Needs sources, SQL permission
lookups and application mapping. It is not an isolated PostgreSQL execution
time. “Local HTTP feed” additionally runs the unchanged route and compliance
addition, response JSON serialisation, local HTTP transfer and client JSON
parsing. It excludes an external network, browser rendering and production
load. The unrelated sources were empty in this isolated snapshot.

### Training Needs timings

All values are medians in milliseconds.

| Recruited candidates | B7 items returned | Aggregate before | Aggregate after | Local HTTP feed before | Local HTTP feed after |
|---|---:|---:|---:|---:|---:|
| Current isolated snapshot: 0 | 0 | 4.547 | 9.655 | 13.576 | 15.911 |
| 2,000 | 6,000 | 22.227 | 26.319 | 58.767 | 53.903 |
| 10,000 | 30,000 | 88.626 | 97.615 | 267.235 | 257.264 |

**Does the feed stay below one second at 10,000 recruited candidates? Yes,
in this measured isolated workload.** The slowest of the nine filtered local
HTTP samples was 358.788 ms. This is not a promise about production or a remote
user's browser. The slightly lower after-filter HTTP medians are sample
variation, not evidence that adding the filter improves performance.

The 10,000-candidate response was 12,953,365 JSON bytes: all 30,000 visible
training needs still return. Aggregate SQL statements remained fixed at four
before versus nine after; complete feed requests used eight versus eleven.
There is no extra permission query per candidate. No performance repair is
indicated by these measurements, so no index or join change is proposed or
implemented.

### Interview submission-list timings and candidate resolution

This endpoint lists submissions **for one candidate**, not for the whole fleet.
The volume fixture had three submissions per candidate, so the larger cases
each return three rows while the surrounding tables grow.

| Recruited candidates in database | Total interview submissions | Rows in requested list | List before (ms) | List after (ms) |
|---|---:|---:|---:|---:|
| Current isolated snapshot: 0 | 0 | 0 | 1.402 | 5.290 |
| 2,000 | 6,000 | 3 | 1.305 | 4.945 |
| 10,000 | 30,000 | 3 | 1.219 | 4.984 |

These list measurements include the service's Office check, role/section
permission queries, filtered list SQL and response mapping, but not HTTP.
There were two SQL statements per request before and seven after, independent
of total candidates/submissions. All seven are included in the after median.

**Candidate resolution happens once per request in the measured volume plans,
not once per returned submission.** Role/section scope is resolved once in
application code; a single SQL EXISTS relates submissions to their candidate.
Although the SQL expression is correlated, PostgreSQL uses the requested
candidate UUID to look up that candidate once in the measured plan:

```text
10,000 candidates / 30,000 submissions — filtered list:
Nested Loop                         actual rows=3 loops=1
  Index Scan candidate UUID         actual rows=1 loops=1
  Index Scan submission candidate   actual rows=3 loops=1
Planning Time: 0.055 ms
Execution Time: 0.017 ms
```

The 2,000-candidate plan has the same shape and one candidate lookup. Candidate
lookup uses the existing unique `rec_can_uuid` index; submission lookup uses the
existing `rec_can_uuid` index. Temporary copies have locally generated index
names but the same indexed columns. This is not a guarantee about every future
planner choice, nor a benchmark of one candidate holding 30,000 interviews.
No list repair is proposed or implemented.

### Every volume-data write and cleanup

All writes were session-local in the isolated database, inside one transaction:

| Temporary table | Snapshot rows copied | Added for 2,000 case | Further added for 10,000 case | Total synthetic rows |
|---|---:|---:|---:|---:|
| `pg_temp.recruitment_candidates_v2` | 0 | 2,000 | 8,000 | 10,000 |
| `pg_temp.screening_b7_training` | 0 | 2,000 | 8,000 | 10,000 |
| `pg_temp.screening_b7_training_items` | 0 | 6,000 | 24,000 | 30,000 |
| `pg_temp.crew_interview_submissions` | 0 | 6,000 | 24,000 | 30,000 |

Additional temporary operations: four `CREATE TEMP TABLE ... LIKE ... INCLUDING
ALL` statements (recreating the twelve existing indexes locally), four empty
snapshot-copy inserts, and eight `ANALYZE pg_temp...` statements (one per table
per larger volume). Explicit negative numeric IDs avoided advancing public
sequences. All business identifiers were unique synthetic values; candidate
names, training names and comments were clearly marked TEST ONLY. Submissions
referenced an existing isolated form/version; none was created or edited.

The transaction was **rolled back**, not committed. A second defensive rollback
at cleanup made no further change. Verification after rollback confirmed:

* All four public-table counts matched their starting counts.
* Public sequences, users, roles, grants and Recruitment denials matched their
  starting values/fingerprints.
* Zero temporary tables or indexes remained in the session.
* **Development/production writes: none. Persistent fixture writes: none.**

Detailed samples, captured Interview SQL/plans and the full write inventory:
`generated-artifacts/recruitment-confidentiality/volume-results.json`.
The one-off harness and its log are `volume-measurement.mjs` and
`volume-measurement.log` in that same ignored directory. No application or
suite script was changed. No new TypeScript diagnostics can be introduced by
this Markdown-only source change; the compiler and full suite were not re-run.
The previous verified compiler count remains 212, not a fresh measurement.

## Tester walkthrough — confidentiality on screen

### Have these ready before starting

Ask the test coordinator for existing test accounts: one with **B7 View denied**,
one with **B6 View denied**, and accounts with **C1, C2 and C3 View denied**
separately. Each needs normal Recruitment and all four tab View rights; keep
Part A visible so you can find the candidates. The B7 account also needs
Training access, and the accounts need Reports access for the report checks.
An Edit denial is not a View denial.

Ask for four existing test candidates, one each in **In Progress, Recruited,
Waitlist and Rejected**, with distinctive saved training, interview and Part C
details. Have an allowed reader confirm those details first and give you a
short phrase to search for in each section. Otherwise an empty result proves
nothing. Do not use real crew information.

Do not create candidates, change statuses, edit grants or submit decisions
during this walkthrough. If an account, candidate or saved detail is missing,
record that check as **not tested** and ask the coordinator. Sign out fully
between accounts; do not leave an allowed user's form open in the same session.

### 1. Sign in with B7 View denied

1. Open **Recruitment → In Progress**, find the supplied candidate and open
   their form. Select **Part B**, then find **B7 — Training Needs**.
2. Expect a permission message, with none of its training rows, comments or
   saved details visible. The candidate's name and other allowed sections may
   remain visible; that is not a failure.
3. Click **Export** at the top of the form. Open the newly downloaded PDF and
   search for the supplied B7 phrase. It must not appear.
4. Repeat steps 1–3 from **Recruited**, **Waitlist** and **Rejected**.
5. Open **Training & Ret. → Training**. In **Training Needs**, choose
   **Recruitment** in the source filter if offered, or search for the supplied
   recruited candidate/training phrase. None of their Recruitment B7 items
   should appear. The Recruitment source choice may disappear when it has no
   visible rows. Other training sources may remain.
6. Use the table's export control and search the new downloaded spreadsheet
   for the B7 phrase; it must be absent. This feed normally contains only
   recruited candidates, so absence of In Progress/Waitlist/Rejected training
   here is expected even without a denial; use their forms/PDFs for those checks.

### 2. Sign out, then sign in with B6 View denied

1. In each of the four Recruitment tabs, open the supplied candidate's form,
   select **Part B**, and find **B6 — Interview(s)**.
2. Expect a permission message. Interview rows, results, comments and the
   control for opening a Crew Interview must not reveal the saved interview.
3. If the coordinator supplied an already-open interview page or a supported
   saved link, reload it under this denied account. It must not show the
   interview answers or signature metadata; an unavailable/access message is
   acceptable. If there is no such page/link, record this extra detail-page
   check as not tested, not as passed.
4. From each candidate form, click **Export**, open the new PDF and search for
   the supplied interview phrase. It must be absent.
5. Do not use raw signature-file links to claim this check passed: those links
   remain the separate attachment owner's unresolved work described above.

### 3. Sign out, then sign in with a Part C View denial

1. Open the supplied **In Progress** candidate and select **Part C**.
2. For a **C1** denial, confirm the approval rows, decisions, comments and
   decision history cannot be read. For **C2**, confirm suitable vessel/fleet
   details cannot be read. For **C3**, confirm recruitment decision, assigned
   groups, date and submission details cannot be read. Expect a permission
   message for that section, not a claim that its stored data is empty.
3. Click **Export** and search the new PDF for that section's supplied phrase.
   Both the denied C subsection and its saved contents must be absent. Other
   permitted C sections should still appear.
4. Repeat in **Recruited**, **Waitlist** and **Rejected**. Repeat the whole
   check for the other supplied C-denied accounts; a C1 check does not prove
   C2 or C3.

### 4. Reports and recording the result

1. For each account, open **Reports → Recruitment** and check **Recruited**,
   **Waitlist** and **Rejected**, using filters that include the supplied
   candidates. Use each result table's export control and inspect the new file.
2. With **C3 View denied**, the corresponding candidates must be absent from
   these C3-dependent reports and their exports. With only B6, B7, C1 or C2
   denied, an allowed candidate name may remain, but none of the denied
   section's saved details may appear.
3. There is currently no separate B6, B7, C1 or C2 report, and no visible
   In Progress report in this Reports menu. Mark those specific report checks
   **not applicable**, rather than inventing a menu or counting an unrelated
   empty report as proof.
4. Record account/role, candidate, status, denied section, screen result and
   new export/PDF filename. Search only freshly generated files: previously
   downloaded documents are not erased when access is denied. Record a failure
   if any new screen or file reveals a supplied denied phrase; stop and report
   it without changing permissions or data to make it pass.

## Discuss following point with your Development Team

Complete the separately owned B6 signature-file gate described above before
claiming full B6 egress closure. It is a release dependency, not a local repair
implemented by this task.

The measured 10,000-candidate Training Needs response is approximately 13 MB.
It met this local timing check, but response transfer and browser display over
a ship's connection have not been measured. No pagination, index, narrower
join, attachment change or other repair was built by this follow-up.
