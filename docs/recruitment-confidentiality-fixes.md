# Recruitment confidentiality fixes — approved slice only

## Scope and release boundary

This implements only the subsequently approved confidentiality slice of plan
485, against starting commit `ea972bd5bd18cfe73e7b5add58ddcce8e0a81687`.
**Plan 485 as a whole is not approved or completed.**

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

## Discuss following point with your Development Team

Complete the separately owned B6 signature-file gate described above before
claiming full B6 egress closure. It is a release dependency, not a local repair
implemented by this task.
