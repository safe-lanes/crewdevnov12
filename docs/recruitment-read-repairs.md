# Recruitment read-boundary closing repairs

The three repairs below were approved after the diagnosis of the blocked #473
closing run. They are separate commits. The original read-enforcement changes,
preflight and historical failed runs remain documented in
[recruitment-read-boundary.md](recruitment-read-boundary.md).

## 1. Developer identity uses the trusted resolver

Commit: `3536779deb511fae4648bdd83ee1bba04d648ea9`

Changed files:

| File | Change |
| --- | --- |
| `server/development/personas.ts` | Both listing and selection delegate to `resolveRequestRole`, using the selected master user's persisted ID and type. Removed both independent role-name lookups. |
| `tests/unit/development-persona-server.test.ts` | Updated query fixtures for the real trusted-resolver call chain; retained production, signed-auth and bypass-boundary assertions. |
| `tests/integration/development-persona-role.test.ts` | Real isolated-database regressions: an inactive same-named role inserted first does not displace the unique active role; two active matches refuse selection and exclude the ambiguous user from the picker. |

The existing trusted resolver selects active, non-deleted roles and requires
exactly one match. Browser role claims do not choose the role. The resolver
itself, production sign-in/authentication, bypass guards and accepted named-admin
recovery policy are unchanged. Focused verification: **19/19 passed**.

## 2. Browser tests use a completed frontend build

Commit: `f11989ba63b321c8e1d275b7261529584ff9ccee`

Changed files:

| File | Change |
| --- | --- |
| `tests/helpers/build-browser-client.ts` | Builds an immutable test frontend in ignored generated output, without an optimizer, HMR client or cartographer. Its development identity flags apply only to that guarded test build. |
| `tests/global-setup.ts` | Awaits the build before starting the isolated backend or any test. |
| `server/index.ts` | The guarded test backend serves the completed bundle; the normal preview and production branches are unchanged. |
| `server/vite.ts` | Static serving accepts an explicit directory; its existing default and retired-route handling are unchanged. |
| `tests/integration/company-form-combined-grid-browser.test.ts` | Uses the isolated frontend instead of main-preview assets; asserts exactly the initial navigation and explicit recovery reload in the recovery case. |
| `tests/integration/recruitment-submission-browser.test.ts` | Uses the same isolated frontend rather than main-preview assets. |

The bundle cannot initiate Vite dependency-optimization reloads because the test
backend does not run Vite. The bundle is not written to production's build
directory, and generated output is ignored by Git/deployment.

Focused browser verification: **3/3 passed**, including both combined-grid
cases. No test names, assertion budgets, timeouts, retry settings, manifest
entries or file-parallelism settings were relaxed.

### Does this explain older readiness races?

The diagnostic trace proved that cold optimization could reload an already
visible grid during a click. It explains that class of reload-driven race.
It does **not** prove that all previously fixed readiness failures had that
cause. DOMContentLoaded preceding mounted/query-backed content, background
requests preventing network-idle, and in-flight fetch/fulfill operations
outliving navigation or context closure have independent causes.

The semantic readiness waits and owned-request drain logic remain in place.
There is no historical trace establishing optimizer reloads as the cause of
every earlier failure, so this repair does not claim that retroactively.

## 3. Remove the candidate-by-candidate full crew scan

Commit: `ad0620dbee4a2e882fd0acfde83ad4bd94352550`

Changed files:

| File | Change |
| --- | --- |
| `server/v2/recruitment/remainingReadAccess.ts` | Replaces the correlated crew lookup with a set-based, one-row-per-source-candidate join, preserving the earliest eligible personal-details ID. |
| `tests/integration/recruitment-read-boundary.test.ts` | Proves earliest eligible crew-pool selection, one result per candidate, deleted/null flag behavior, detail/list consistency and withholding when Part A View is denied. |

No index, migration or schema change was needed. Other projections, the
independent C3 View check, SQL current-tab predicates and search restrictions
remain unchanged. Focused route/mapping verification: **36/36 passed**.

### Repeated growth measurements

Guarded isolated database; same 25%-per-status synthetic distribution and broad
permission profile. Each size used 21 full Express/Supertest responses: one
first request and 20 warm requests. All candidates at that size were returned.
No concurrent test runner was active. The measured source hash was checked
against the committed source.

| Candidate count | Before repair, diagnosis median | After repair median | After p95 | After maximum |
| ---: | ---: | ---: | ---: | ---: |
| 1,000 | 83.80 ms | 48.46 ms | 55.78 ms | 76.72 ms |
| 2,500 | 192.59 ms | 95.28 ms | 103.80 ms | 104.21 ms |
| 5,000 | 368.25 ms | 175.63 ms | 192.06 ms | 197.96 ms |
| 10,000 | 736.20 ms | **340.83 ms** | 361.53 ms | 400.34 ms |

The separately recorded original closing comparison was **382.57 ms before
#473 versus 703.96 ms after #473**. The repaired **340.83 ms** median is about
10.9% faster than the pre-#473 figure and 51.6% faster than 703.96 ms.
These are complete local HTTP response timings, not public-WAN measurements.

### New query plan

Captured with the exact generated SQL and bindings, `EXPLAIN (ANALYZE, BUFFERS)`,
with 10,000 candidates and 395 existing crew rows:

```text
Set-based source-candidate enrichment
  Sort / Unique by source_rec_can_uuid, personal-details id
    Seq Scan on crew_members_v2 m
      actual time=0.047..0.047 rows=0 loops=1
      Rows Removed by Filter: 395
...
10,000 candidate rows returned
Execution Time: 121.602 ms
```

The old plan performed that crew scan **10,000 times**, rejecting approximately
3.95 million rows, with a PostgreSQL execution time of **451.520 ms**. The new
plan scans those crew records **once**. Full plans, bindings and all timing
samples are retained in `generated-artifacts/473-repairs-performance/`.

**No pagination was added.** The list still returns every candidate visible to
the actor, and its total work/response size grows with the matching candidate
count. Bounded server pagination remains a recommendation for a separate task.

## Closing gates

Normal `npm test`, unchanged `fileParallelism: false`, at implementation HEAD
`ad0620dbee4a2e882fd0acfde83ad4bd94352550`.
Started 27 November 2026 at 13:14:09 UTC; duration 779.87 seconds.

**3,355 passed / 161 failed / 67 pending**, 3,583 tests across 289 files.
The known failures and pending names are the approved baseline, not new
exceptions. The combined-grid test was not added to that baseline.

Actual script output from that same full-run JSON:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

Both combined-grid browser cases passed within this full run. The new real
persona-role file passed 2/2 and the read-boundary file passed 34/34.
Neither focused browser verification nor a dedicated Company Forms run
substituted for full-run evidence.

The TypeScript ceiling remains **212**, with no new diagnostic identities.
The actual compiler output at the final documentation HEAD is supplied in
the completion response, not carried forward from the earlier blocked run.
The backend is restarted after that final commit; its actual PID/start time
and the final HEAD are likewise recorded in the completion response.

## Development-data writes and unchanged boundaries

Development snapshots before the repairs and after the full run cover
**295 tables / 16,420 rows**. Their table contents match. The final comparison
is repeated after the final backend restart.

Development-data write inventory:

| Operation | Agent-issued development writes |
| --- | ---: |
| Inserts / fixture creation | 0 |
| Updates / grant or role changes | 0 |
| Deletes / fixture cleanup | 0 |
| DDL / new migrations | 0 |

All automated fixture writers use the identity-guarded isolated test database.
That database contains the normal test-created roles, users, candidates,
crew/profile and application records; normal teardown removes operational
fixtures and retains append-only test audit history where its policy requires.
The benchmark's 10,000 candidates and three actors were cleaned up.
Development measurements/snapshots used read-only connections; there were no
main-preview fixture or mutation requests. No production queries were made.

No file inside `server/v2/approval-engine` changed. No persistent development or
production grants/roles, migration files, authorization exceptions, test ceilings,
Company Forms manifest entries, retry settings or test timeouts were changed.
Production access-check/operator
release prerequisites from the original read-boundary task still apply.

The final documentation-only commit changes this report and
`docs/recruitment-read-boundary.md`, to record the three repairs, per-commit
file lists and actual full-run gate results. It makes no product/test changes
after the measured implementation HEAD.
