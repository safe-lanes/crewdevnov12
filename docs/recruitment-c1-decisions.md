# C1 — simplified approver decisions

## Later closing verification — 30-Nov-2026

The normal `npm test` run now meets the closing test gates: **3,365 passed /
161 known failures / 67 known pending**, no unknown identities or unhandled
errors, and Company Forms **113 files / 828 expected tests passed**.
The real assigned-approver Submit/Withdraw journey, B7/C3 and all three Part H
browser cases passed within that full run. Failure-only evidence and per-test
storage isolation are now installed without product changes.

See `docs/browser-evidence-c1-closure.md` for the exact gate output, all failed
infrastructure attempts and the changed-file inventory. Final-HEAD compiler,
data-safety and post-commit backend attestations are in the closing response.
The historical B7/C3 cause remains unproven; a passing run is not represented
as a repair of that earlier timeout.

## Scope and behaviour

This delivery changes presentation, server validation of comments, and the one
derived review-status field. It does not change personal decision authority,
identity resolution, frozen actor facts, append-only history, fallback
eligibility, reconciliation, or legacy replacement rules.

The three choices are:

| Decision | Comment | Recorded review status |
| --- | --- | --- |
| Yes | Optional | Review Completed |
| Yes, Conditional | Required condition | Review Completed |
| No | Required reason | Review Completed |
| Explicit withdrawal | Decision and comment cleared | Review Pending |

The common server write boundary derives status from the effective decision.
It does not trust a submitted review status, even on the original PATCH alias.
For compatibility, supported old status values remain accepted input, but
cannot override the derived result. Missing/blank/whitespace-only comments for
Conditional or No are refused before any decision/history write:

```text
Please state the condition
Please state the reason.
```

There is no migration, backfill or read-time normalization. Legacy rows remain
read-only and keep their stored review status, including historical cases whose
decision and stored review status disagree.

## Screen

- The assigned approver has **Submit**, not “Save my decision”.
- Their row displays recorded review status, not an editable status dropdown.
- **Withdraw decision** opens an accessible confirmation naming the recorded
  decision and approver; Cancel makes no request. Confirmation explains that
  the prior decision/comment remain in history and review becomes pending.
- Pending Status displays **Awaiting decision** once. The recorded Decision
  displays a dash; the assigned person's existing choice controls remain.
- Withdrawing changes the displayed decided count, but does **not** restore
  administrative removal/reassignment or nomination-removal eligibility.
  Those checks still use retained decision history as before.
- The administrator fallback dialog also displays derived status rather than
  offering an independent choice the server would ignore. Its eligibility,
  identity, assignment creation and authorization rules are unchanged.

## Commits and changed files

Implementation: `802e420aa2c73dd0ffaa5258f78617b3d202263a`.

| File | Change |
| --- | --- |
| `client/src/modules/recruitment/components/C1Approvals.tsx` | Submit/confirmed Withdraw controls; recorded status and pending display; no independently submitted status. |
| `server/v2/recruitment/c1DecisionService.ts` | Require Conditional/No comments and derive status before the existing transactional update/history append. |
| `tests/unit/recruitment-c1-approvals.test.tsx` | Update control assertions; prove withdrawal confirmation/cancellation and one pending label in Status. |
| `tests/integration/recruitment-part-c-access.test.ts` | Prove derived status through both PATCH spellings, rejected blank comments, retained values and history. |
| `tests/integration/recruitment-section-browser.test.ts` | Update existing selectors; exercise all choices and withdrawal after a real developer-person switch; retain a legacy discrepancy unchanged. |

Follow-on presentation consistency:
`49e15d6f3888798d36761e384c54f8da5b9036a0`.

| File | Change |
| --- | --- |
| `client/src/modules/recruitment/components/C1Approvals.tsx` | Make fallback status read-only and remove independent status from client drafts/payloads. |
| `tests/unit/recruitment-c1-approvals.test.tsx` | Assert the fallback displays derived pending/completed status without a status selector. |

The final documentation-only commit adds this report and marks
`docs/recruitment-c1-presentation.md` as historical presentation evidence.
It changes no product/test source after the measured implementation.

## Verification

Focused service/unit verification before the fallback display-only follow-on:
**53 passed**, zero failed.

Focused real-browser journey: **1 passed**, with 26 other cases intentionally
filtered out; that filtered result is not a full-run gate.
The journey uses the actual developer user switcher, then the real C1 screen
against the isolated backend:

1. Select the assigned second Office person using the switcher.
2. Submit Yes with no comment.
3. Refuse Conditional without a comment, then accept a condition.
4. Refuse No without a comment, then accept a reason.
5. Cancel withdrawal without a write; confirm withdrawal and verify pending.
6. Read all four history events, exact previous/new chaining and frozen actor
   UUID/name/designation. Verify the legacy row's entire stored record is
   unchanged and it has no invented history.

Screenshots from that journey are retained under ignored generated artifacts.
The completed full-run checks and exact script output are recorded below;
focused passes never override the full run.

### Original full-run gate — blocked on 27-Nov-2026

**NOT MET — the task remains open.**

Normal `npm test` at implementation commit
`49e15d6f3888798d36761e384c54f8da5b9036a0` started at
14:10:12 UTC on 27 November 2026 and completed in 763.26 seconds.
Result: **3,362 passed / 162 failed / 67 pending**, 3,591 tests in 289 files.

Actual checker output from that full-run JSON:

```text
FAIL named test baseline: 3362 passed, 162 failed, 67 pending.
- Unknown failing test: tests/integration/recruitment-section-browser.test.ts :: B7 identified-by remains a UUID through section Submit and independent Save C3; history retains the original actor name and designation
- Failure ceiling exceeded: 162 > 161
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

All 38 Part C route cases and all 15 C1 component cases passed within the full
run. The new C1 developer-switcher journey also passed there. The Recruitment
browser file had 26 passes and the one B7 failure named above. No exception was
added for it; the ceiling remains **161 failed / 67 pending**.

### Blocking B7 diagnostic evidence

The full-run failure was an unchanged B7 journey waiting for
`input[name="recruitment-status"][value="Waitlist"]` after clicking Part C.
Playwright's existing 5,000 ms locator budget expired; the case lasted 8,344 ms.
There was no assertion failure about a C1 decision or review status.

This same B7 case passed in the prior #473 full-run evidence at the starting
code, taking 5,559 ms. That is historical evidence, not a controlled new
baseline reproduction.

Without changing product code or that test's steps/assertions, two diagnostic
runs on the current implementation were performed with additional tracing:

- B7 alone: **1 passed / 26 intentionally filtered out**.
- Entire Recruitment browser file: **27 passed / 0 failed / 0 skipped**.

The diagnostic instrumentation and traces are ignored verification artifacts;
they were not added to normal test setup or committed. Timeouts, retries and
suite scheduling were unchanged. These runs did not reproduce the failure and
do **not** prove its cause or that C1 changes cannot affect its timing.
The named-baseline failure from the full run remains authoritative. A passing
standalone/file run is not a substitute for a passing full suite.

Further work should capture the failing full-sequence DOM/request evidence and
compare against the pre-change implementation before deciding whether to fix a
test harness issue or product behaviour. No B7/C3 product repair was made here.
The remaining unknown failure requires resolution or the user's explicit
decision; it is not silently treated as a known baseline failure.

The actual final-documentation-HEAD compiler result and backend start time
are reported in the completion response after that commit. No earlier count
is carried forward as a measured result.

## Data safety

All fixtures, real-screen submissions and trigger-controlled historical fixture
setup use the identity-guarded isolated test database, not development.
Historical guards are restored in the fixture transaction before the browser
starts. Test teardown waits for requests before removing its own records.

Two isolated-database resets were necessary: a foreground verification exceeded
the shell execution window before teardown, and an initial full run was stopped
to finish the fallback's read-only display. Neither is reported as a completed
closing run. No test timeout/retry, suite parallelism setting, gate ceiling,
known-failure identity or manifest entry was changed.

Read-only snapshots before implementation and after all tests/diagnostics match:
**295 development tables / 16,420 rows, zero changed tables**.
Agent-issued development data writes were **0 inserts, 0 updates, 0 deletes**;
there was no development table/schema DDL. The two isolated test-database resets
used the guarded maintenance script and did not reset the development database.
The final fingerprint comparison is repeated after the final backend restart.
There are no new product migrations, production queries or deployment in this
task. Final compiler/runtime attestations are in the closing response.
