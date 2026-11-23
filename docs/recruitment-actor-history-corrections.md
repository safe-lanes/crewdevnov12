# Recruitment actor selections and readable submission history

## Scope and starting point

Starting HEAD: `41551fcc4f410826506ef4edcfec2a7411739880`.

This correction covers B6 interviewer identity, B7 identified-by identity, and
the frozen presentation of B1–B8 submission history. It does not change
Recruitment permissions, comment authorship, submission locking, candidate
creation/import, Approval Workflow, or the approval engine.

## Pre-fix B6 investigation

Before editing product code, two authenticated browser cases were run against
the unchanged product at the starting HEAD, in the isolated test database:

| Action | Visible interviewer labels before the fix | Stored result |
| --- | --- | --- |
| Load two populated interview rows; Save Draft without changes | Both blank | No B6 write; both interviewer UUIDs and row UUIDs retained |
| Change interview date; Save Draft | Both blank | Successful B6 write; both interviewer UUIDs and row UUIDs retained |
| Load two populated interview rows; change date; Submit B6 | Both blank | Successful B6 write; both interviewer UUIDs and row UUIDs retained |

The blank picker was reproduced, but an unchanged/otherwise-edited resave did
**not** reproduce an overwrite of UUIDs with blank values or names. The form
state still contained UUIDs; the option values were names and therefore did not
match it. Evidence:
`generated-artifacts/recruitment-history-preflight/actor-original-head-screen.log`.

Read-only development inspection found:

| Live rows | Total | Blank actor values | Non-UUID values | UUID linked to a current user |
| --- | ---: | ---: | ---: | ---: |
| B6 interview rows | 9 | 0 | 3 | 6 |
| B7 training rows | 13 | 0 | 0 | 12 |

The remaining B7 value is a syntactically valid UUID without a matching user.
The three B6 exceptions predate this work:

* `f42a7ad9-3be8-4334-ab00-858088a6bc4d`: `null, `; last updated 10-Jul-2026.
* `ab51ce4a-c3a9-4fe5-8395-d0d31c145d9c`: `null, `; last updated 10-Jul-2026.
* Registered fixture row `a4200000-0000-4000-8000-000000000046`: `3`;
  last updated 20-Oct-2026.

Both entire actor-item tables had the same content fingerprints as the saved
before-#457, after-storage, and after-full-run evidence from #457. There is no
evidence that #457 changed these stored actor values. None was repaired,
reassigned, or inferred in this task.

## Corrections

### Identity

* Both pickers now use user UUIDs as option values and readable user names as
  labels. Loading or saving a populated selection no longer makes it appear
  blank.
* A previously saved identity missing from the current picker is explicitly
  shown as unavailable. No identity is guessed from a name or numeric value.
* The server rejects names and malformed identities in B6/B7 actor fields,
  including aggregate rows and legacy child-create/update requests. Validation
  occurs after authorization but before the write handler or file staging.
* The old name-to-UUID resolver is removed. An existing unresolved UUID is not
  silently replaced with another person's identity.
* At submission the server freezes selected actors' names and designations in
  snapshot labels. Later user-master changes do not rewrite them.

### History

The operational form and new submissions share the same question definitions.
Each new snapshot freezes question numbers, complete wording, order, table
column labels/order, and answer-code display labels. History uses those frozen
definitions, including B8 selected approvers. B8's approval-recipient prompt
remains unnumbered because it has no question number on the form.

Yes/No/NA answers are displayed as on the form. Literal free text, including
comments that happen to contain `yes` or `na`, is not translated as an answer
code. Dates in row tables use the form's readable date format.

This is a backwards-compatible optional addition to the existing version-1
snapshot format. **No migration or database-constraint change is required.**

### Existing history

Development contains three content snapshots, all B1, none containing the
original question wording. Their recorded JSON and fingerprints are retained.
They use current question definitions for presentation only, with this notice:

> Original question wording was not recorded. Current question labels are
> shown; recorded answers are unchanged.

The fallback is not written into old snapshots and is not represented as
captured historical wording. Existing captured answers and actor labels remain
the source of their recorded content.

## Comment authorship — read-only finding

**Threaded comment author strings in B1–B6 and B8 are supplied by the browser,
not bound to the signed-in actor by the server.** The browser builds `currentUserDisplay` from
`sessionStorage.crewUserName` and `sessionStorage.crewDesignation`
(`RecruitmentApplicationForm_v2.tsx:622–628`). The section serializer sends
`row.user` as `userUuid` (`lib/screeningSections.ts:58`), and the aggregate's
comment-row whitelist accepts `userUuid` (`sectionAggregate.ts:73`).

Consequently a string such as `SAIL, other` is recorded browser-supplied
authorship, not a verified server identity. Submission stamps are separately
server-derived; that does not verify the author of an individual comment.
B7's training-row comments have no separate recorded comment author;
“Identified by” is a selected person, not a comment-authorship stamp.
This task does not fix, relabel, or rewrite comment authors. Existing comment
author strings and free text remain readable as recorded.

## Browser and regression evidence

All browser tests use the real Recruitment screen, an authenticated fixture
office user, normal authorization, the registered isolated test database, and
the dedicated test backend. No authentication bypass or development fixture
write is used. Automated fixtures are removed normally from the test database.

Covered scenarios:

* Two existing B6 interviewers: names visible, UUIDs retained through unchanged
  Draft, date-edited Draft, section Submit, and reload.
* Change B6 interviewer using the picker: UUID stored and label frozen;
  Submit for Approval and reload retain it.
* B7 identified-by using the picker: UUID stored and label frozen; Save Approval
  and reload retain it. Renaming the synthetic user and changing designation
  leaves the history's original name/designation unchanged.
* Every B1–B8 history popup: populated data, question numbers and full wording
  in form order, row-column order and readable actor labels; B1 includes
  Yes, No and NA; B8 shows its selected approver.
* API rejection of actor display names and malformed identifiers on aggregate
  and legacy writes, without changing existing candidate/section content.
* Frozen wording remains unchanged after the live definition changes.
* Legacy fallback, literal comments, browser-supplied comment authors, keyboard
  access and retained-file access remain covered.

Screenshots are under `generated-artifacts/recruitment-section-browser/`:
`b6-changed-actor-reload.jpg`, `b7-frozen-actor-history.jpg`, and
`numbered-history-b1.jpg` through `numbered-history-b8.jpg`.

## Changed files

| File | Change |
| --- | --- |
| `client/src/modules/recruitment/RecruitmentApplicationForm_v2.tsx` | UUID picker values, explicit unavailable selection, shared question wording |
| `client/src/modules/recruitment/components/RecruitmentSectionHistory.tsx` | Ordered frozen questions/tables/labels and explicit legacy presentation fallback |
| `client/src/modules/recruitment/lib/screeningApi.ts` | Optional frozen questionnaire type |
| `shared/recruitment-screening-questions.ts` | Canonical B1–B8 question, column and display-label definitions |
| `server/v2/recruitment/screeningActorIds.ts` | Strict UUID-format actor validation without name matching |
| `server/v2/recruitment/screeningWriteAccess.ts` | Validate actor fields before the authorized write handler |
| `server/v2/recruitment/sectionHistory.ts` | Freeze questionnaire metadata in new submission snapshots |
| `server/v2/recruitment/services/screeningService.ts` | Remove display-name-to-UUID resolution |
| `tests/integration/recruitment-section-aggregate.test.ts` | Frozen wording/actors and refused malformed actor-write regressions |
| `tests/integration/recruitment-section-browser.test.ts` | Populated actor saves and all-eight-section screen/history evidence |
| `tests/unit/recruitment-section-history.test.tsx` | Frozen wording/order/labels, legacy fallback and literal comment coverage |
| `docs/recruitment-actor-history-corrections.md` | Investigation, scope, evidence, file list and closing results |

## Closing verification

An intermediate full run reported 2,997 passed / 169 failed / 67 pending.
The seven additional failures were the new populated history screen cases:
an undefined fallback formatter on empty table cells caused a rendering
exception. It was corrected, and browser rendering errors are now collected
explicitly. No timeout, retry, serialization or baseline change was used.
Its failed gate output is retained under
`generated-artifacts/recruitment-history-preflight/intermediate-*`; it is not
the closing result.

Focused verification passed **49 tests across 3 suites**, including all
16 browser cases. Approval regression verification passed **44 tests across
6 suites**. The engine integrity check reported:

```text
Engine unchanged: 15 files, identical SHA-256 fingerprints
```

Package-firewall references in `package-lock.json`: **0**.

### Closing full run

`npm test`: **3,004 passed / 162 failed / 67 pending**, 271 suite files;
737.66 seconds. All 49 tests in the three directly affected regression suites
passed in this full run, including all 16 browser cases.

The gate scripts reported, verbatim:

```text
PASS named test baseline: 162 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

The ordinary `npm test` process still exits nonzero for the known failures.
Neither a focused run nor a dedicated Company Forms run substitutes for the
quoted full-run gate results.

Evidence:
`generated-artifacts/recruitment-history-preflight/actor-full-results.json`,
`actor-full.log`, `actor-named-gate.log`, and `actor-manifest-gate.log`.

### TypeScript and final restart

The source comparison against the starting HEAD reported **212 diagnostics
versus 212**, with **no introduced diagnostics**. The ceiling remains **212**.
The final-HEAD recheck and backend start after the final commit are reported in
the closing message; the final compiler output is retained as
`generated-artifacts/recruitment-history-preflight/actor-typescript-at-final-head.log`.

### Every development-data write

**None.** No development record, grant, fixture, submission, or historical
snapshot was created, edited, removed or repaired. No schema migration was
introduced or applied.

Read-only before/after-full-run checks covered **293 public tables and 16,314
rows**. Every table retained both its row count and whole-content fingerprint;
the changed-table list was empty. This includes the three pre-existing
submission snapshots. Files:
`generated-artifacts/recruitment-history-preflight/actor-before.json` and
`actor-after-full.json`.

All automated fixture writes, synthetic user renaming, file writes, snapshot
creation and normal teardown were directed to the registered test database and
test-tenant file paths, not to the main-preview tenant. There were no manual
main-preview acceptance-fixture writes.
