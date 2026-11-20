# Recruitment submission verification

## Step 1: read-only preflight (20-Nov-2026 UTC)

Baseline HEAD: `f9340d5b601c6973cf885038cf15a6f00ae2e5da`.
No migration or watched source was installed before this preflight.

| Section | Parent table | Rows | Legacy stamps | Original whole-row MD5 |
|---|---|---:|---:|---|
| B1 | screening_b1_initial | 14 | 10 | 40cb9894d2d834c6baf35ef089978469 |
| B2 | screening_b2_references | 13 | 10 | 1e20ec0c1d778272e951ecb5b60c9492 |
| B3 | screening_b3_security | 13 | 9 | 3a32c71c6a18f43a2582ffe05d2fa4c9 |
| B4 | screening_b4_certificates | 13 | 8 | 1293b8aaf5397e31a1316681e331683c |
| B5 | screening_b5_tests | 13 | 9 | dda4892a431d1ff9eea882faa168fb1d |
| B6 | screening_b6_interviews | 14 | 8 | f10c3622c1ca8b60692cea9c6dfe41b2 |
| B7 | screening_b7_training | 13 | 6 | 12a92c73fc56ff5db3e923a21ce40d00 |
| B8 | screening_b8_shortlisting | 13 | 9 | f771d92a1c8392b5dabeef289169d8db |

Total: 106 parent records, 69 legacy section stamps. A stamp means a nonblank
old submitter or date, not a distinct candidate. Fingerprints use
`md5(string_agg(to_jsonb(row)::text, '|' ORDER BY id))`; this is a change
detector, not a security fingerprint.

All 26 master users have a nonblank valid UUID; none has a duplicate UUID;
none currently lacks designation. New submissions must still handle missing
designation and refuse invalid/ambiguous identity.

No database view references these columns. Existing parent constraints are
primary keys and unique section UUIDs; none casts or references the legacy
submitter. Repository search found the B1–B8 screen, summary, schema/types,
controller/service/repository and hooks as the active consumers/writers.
The candidate import has no submission-metadata writer. Part C has a separate
submittedByUuid and is deliberately excluded. Other forms' identically named
fields are unrelated and remain untouched.

## Migration specification (prepared outside the watched migration directory)

On exactly the eight parent tables above:

1. Rename text `submitted_by_uuid` to text `legacy_submitted_by`. Do not
   convert, copy, clear, infer, or update any historic value.
2. Retain text `submitted_date` as the unchanged legacy date.
3. Add nullable native UUID `submitted_by_uuid`, text `submitted_by_name`,
   text `submitted_by_designation`, and timestamptz `submitted_at`.
4. Add a CHECK: either all four new fields are null, or all are present with
   nonblank name/designation. No user-master cascading FK; identity remains
   frozen if the master later changes or disappears.
5. Do not alter child records, legacy dates, audit columns, grants or locks.

Preflight passed: the rename preserves old data without UUID conversion;
new columns are null for all existing records. No historic record needs to
be rewritten to pass the new CHECK.

Rollback must refuse if any verified stamp exists. Before verified submissions
exist, it may drop only the new fields/check and rename the original legacy
column back. It must never translate a verified UUID into a legacy display
string or discard captured facts.

## Access baseline (source inspection; not a permission fix)

`server/index.ts:92–97` establishes tenant/authentication before routes.
`server/routes.ts:77` mounts Recruitment without a module grant guard.
`server/routes/v2/recruitment.ts:116–119,213–301` registers the eight PUTs
without per-action authorization. The attachment and aggregate guards return
without processing PUT requests; redaction is a response concern.
`authMiddleware` loads Ship vessel scope but does not enforce a Recruitment
vessel/role allowlist. B1–B8 service upserts have no further role/vessel checks.

Consequently a normally authenticated, correctly tenant-bound user can call
these PUTs regardless of their Access Control CRUD grants; screen visibility
is a separate client restriction. This applies to Office and Ship callers.
Before this correction, even missing master-user resolution was not checked
by these upserts. New explicit submissions must additionally resolve a valid,
unique master-user identity; this does not introduce section authorization.

Current master-user roles: Admin (1), Crewing Executive (1), Crewing Manager
(1), DPA (1), External 4 (2), Marine Superintendent (1), Sail Admin (8),
Super Admin (2), Technical Superintendent (1), TEST ONLY Joining Declaration
Crewing (1), Vessel Admin (2), Vessel User (4), PDF Layout Review Vessel (1).
The last three are Ship users. The test-only joining role has a master-user
entry but no matching role in the current nondeleted role inventory; identity
capture must not invent an Access Control grant or fix that provisioning here.

The closing route matrix and direct-request evidence follow below. No
authentication bypass counts as normal parent sign-in evidence.

## Development-write ledger

- Step 1: SELECT-only development queries; no DDL or DML.
- Migration `0278_recruitment_verified_submissions.sql` was applied by the
  main backend on **20-Nov-2026 04:16:27.866383 UTC**, as recorded by
  `schema_migrations`. This renamed the eight legacy columns, added the four
  verified fields and CHECK constraints, and recorded the migration. It did
  not backfill or update business values.
- Post-migration raw SQL reconstructed the original row shape by replacing
  the new fields with the unchanged legacy submitter. All eight counts and
  MD5 fingerprints in the preflight table matched exactly. All 106 existing
  rows still have null verified UUIDs; the 69 legacy stamps remain unchanged.
- No development candidate, master user, role or grant was created or edited
  for acceptance. Automated fixtures were created and cleaned up in the
  identity-guarded test database only. The browser used main-preview frontend
  assets but intercepted **every `/api/` request** to the dedicated test
  backend. This is not a claim that verified submissions were written to the
  main development database or that parent SSO was exercised.

## Implemented behavior and focused evidence

| Step | Commit |
|---|---|
| 1 — Preflight | `6e4ada32fc5d45aa13a95cb2dc9e4444cfa5387d` |
| 2 — Storage | `ab08bf5ad27f5e6c884da998ee3b59be31f57b00` |
| 3 — Server capture | `424bf7cb6c1d2bba4d7f36ae54393daa6773b772` |
| 4 — Client display | `7ec86ed4c4118fb4d9773a344062d87763000e07` |
| 5 — Regression tests | `4d228c2f9005e1b48db44b840f278b4c3ef2f802` |

The shared eight-request parent save remains. Only the selected section sends
explicit submission intent. B1–B8 hooks no longer inject browser audit fields;
unrelated child and Part C writers were not redesigned. Every protected or
unknown property on an affected parent PUT is refused before a write, including
on ordinary saves.

The server uses the authenticated numeric master-user ID, validates a unique
UUID and matching user type, and freezes the master name, designation and
server timestamp. Missing designation is exactly **designation not recorded**,
never an Access Control role. Ordinary saves preserve the stamp. Legacy display
text/date are not interpreted as verified identity.

Focused verification: **38 passed, 0 failed, 0 skipped in four files**:

- `tests/integration/recruitment-submission-migration.test.ts` — 1 test:
  all eight constraints, idempotence, exact legacy bytes and refusing rollback
  once verified data exists.
- `tests/integration/recruitment-submission-provenance.test.ts` — 33 tests:
  capture, later master edits, ordinary fan-out, explicit resubmission,
  protected-field refusals without a write, legacy preservation, missing
  designation, invalid/ambiguous identity, Office/Ship access and missing/bad
  token refusals. This harness uses actual JWT signature verification and the
  actual Recruitment router with `AUTH_BYPASS=false`; it is not live parent SSO.
- `tests/unit/recruitment-submission-line.test.tsx` — 3 tests: exact line,
  legacy-only information, hover/tap/focus/Escape behavior and no icon for
  verified or empty stamps.
- `tests/integration/recruitment-submission-browser.test.ts` — 1 Chromium
  test: deep-link to a synthetic candidate, keyboard-focus and tap the legacy
  icon, submit B1, verify the returned frozen line and raw SQL. All APIs use
  the test backend. Captures are in the ignored
  `generated-artifacts/recruitment-submissions/` directory:
  `legacy-keyboard.jpg` and `verified.jpg`.

The exact legacy explanation is:
**Recorded before submissions were verified by sign-in.**
The existing Submitted by line is not reworded; verified records have no icon.

### Explicit resubmission: what is lost

Explicit resubmission replaces the current row's previous verified **user
UUID, frozen name, frozen designation and submission timestamp**. The previous
four-value stamp is no longer available from that row or its Submitted by
display. There is no dedicated append-only B1–B8 submission history; operational
logs or backups are not a substitute for one. Original legacy fields remain
retained even after verified resubmission. No history or locking is added here.

## Read-only role-access matrix: B1–B8

These are the eight real routes, each prefixed by
`PUT /api/v2/recruitment/candidates/:recCanUuid/screening/`:

| Column | Route suffix | Parent table |
|---|---|---|
| B1 | `b1` | `screening_b1_initial` |
| B2 | `b2` | `screening_b2_references` |
| B3 | `b3` | `screening_b3_security` |
| B4 | `b4` | `screening_b4_certificates` |
| B5 | `b5` | `screening_b5_tests` |
| B6 | `b6` | `screening_b6_interviews` |
| B7 | `b7` | `screening_b7_training` |
| B8 | `b8` | `screening_b8_shortlisting` |

Raw SQL on the current master yielded these 26 users in 13 role/type groups.
**Yes means the server permits a direct, otherwise valid authenticated write;
it does not mean the screen is visible or an Access Control grant exists.**

| Current master role | Type | Users | B1 | B2 | B3 | B4 | B5 | B6 | B7 | B8 |
|---|---|---:|---|---|---|---|---|---|---|---|
| Admin | Office | 1 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Crewing Executive | Office | 1 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Crewing Manager | Office | 1 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| DPA | Office | 1 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| External 4 | Office | 2 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Marine Superintendent | Office | 1 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Sail Admin | Office | 8 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Super Admin | Office | 2 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| TEST ONLY Joining Declaration Crewing | Office | 1 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Technical Superintendent | Office | 1 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| PDF Layout Review Vessel | Ship | 1 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Vessel Admin | Ship | 2 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Vessel User | Ship | 4 | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |

No role-name whitelist limits these routes. Other roles would have the same
server access when provisioned to a valid authenticated tenant user. Normal
JWT authentication and tenant binding still apply, as do candidate existence
and valid payload requirements. Explicit Submit additionally requires the
valid, unique matching-type master identity described above. Missing or
invalid tokens are refused in normal authenticated mode.

The matrix is a source-based assessment of these current roles, supported by
all-eight-route direct tests with valid signed Office and Ship tokens whose
synthetic master roles have **no action grants**: both returned 200 on each
route; missing and bad tokens returned 401 on each. It is not a claim that
13 real parent accounts were used to modify development records.

The attachment guards do not authorize these PUTs; the master vessel lookup
does not impose vessel restrictions on them. Neither per-action grant nor
vessel ownership checks were introduced by this task. Client screen visibility
must not be treated as server enforcement.

## Read-only diagnosis: what merge f9340d5b introduced

Merge `f9340d5b601c6973cf885038cf15a6f00ae2e5da`
(19-Nov-2026 04:43:38 UTC) merged **origin/crew_ghazi into crew_sahil**.
Its parents are the menu-label commit
`fd567998d5b7fdb1c281be93d8dcfcd62841cc44` and branch tip
`ffc0a106cb06e4436663bf642e9964d1e5f9ded6`.
Relative to the first parent, it changes **289 files**. It is not a #450 change.

The merge includes Accounts/payroll and date-input changes, crew
reactivation/numbering/import and attachment-conversion changes, assistant
pilot/live-query work, My Files integration, form-editor/appraisal work,
approval-engine/host/admin/notification integration, email SES support,
dependencies, migrations, documentation and tests. This is a mixed branch
merge, not a single Crew Match task. No project-task number is recorded on
the originating Crew Match commit, so none is inferred.

Complete read-only file/status and source-commit exports are in:
`generated-artifacts/recruitment-submissions/merge-f9340d5b-files.txt` and
`merge-f9340d5b-sources.txt`. They can be reproduced exactly with:

```sh
git diff --name-status fd567998 f9340d5b6
git log --no-merges --format='%H %cI %s' fd567998..f9340d5b6
```

### Crew Match source and files

The originating commit is
`d5e928850d083a0ea4e9c0b10392e6d96b3b39f9`,
**crew search feature**, 02-Nov-2026 08:23:07 UTC. Its 11 changed files are:

1. `client/src/modules/admin/AdminModule.tsx`
2. `client/src/modules/crew-pool/CrewNameMatchDialog.tsx`
3. `docs/crew-name-match.md`
4. `server/v2/crew-pool/controllers/crewNameMatchController.ts`
5. `server/v2/crew-pool/routes.ts`
6. `server/v2/crew-pool/services/crew-name-match/matcher.ts`
7. `server/v2/crew-pool/services/crew-name-match/workbook.ts`
8. `tests/unit/crew-name-match-controller.test.ts`
9. `tests/unit/crew-name-match-dialog.test.tsx`
10. `tests/unit/crew-name-match-workbook.test.ts`
11. `tests/unit/crew-name-match.test.ts`

Crew Match downloads a names-only Excel template, inspects an uploaded XLSX,
matches normalized full-name variants against nondeleted crew in the current
tenant, and exports an Excel report with Active, Terminated, Not Found, Review
Required and Ambiguous results plus supporting detail. It uses employee
numbers for identifying matched records. It is read-only: it does not import,
reactivate, rename or alter crew, and does not retain the uploaded workbook.

### What the authorization check actually does

`server/v2/crew-pool/controllers/crewNameMatchController.ts:39:73` calls:

```ts
accessControlService.getMyPermissions(undefined, user.role)
```

The service at `server/v2/admin/services/accessControlService.ts:65–68`
requires the **role UUID** as argument one. Argument two is only a returned
display name; it is not resolved into a UUID. The permission repository
at `server/v2/admin/repositories/accessControlRepository.ts:127–163` queries
`role_id = $1` with an undefined parameter (PostgreSQL receives null), so no
grant matches and the mapped menus have false rights. Next,
`readCompanyFormGrants` in `actionPermissionsService.ts:6–18` interpolates
the undefined value into raw SQL, yielding `WHERE g.role_id= AND ...`.

A read-only call to the actual service in the identity-guarded test database
confirmed PostgreSQL **42601: syntax error at or near "AND"**. The controller
catches it and returns **500**, with the plain generic Crew Match failure
message. It does not reach the later, intended 403 check or perform a match.

The evident intention, supported by the controller predicate and feature
documentation, is to allow users whose resolved tenant role holds **View
for both Crew Database and Terminated**, denying partial access so the report
cannot misleadingly say a hidden crew member was not found.

**Direct answer: currently less permissive than intended for authenticated
users, not more permissive.** A properly granted user is also blocked.

| Caller | Can reach the guard? | Current outcome |
|---|---|---|
| Authenticated Office user with a valid stored role | Yes | 500 before feature handler, regardless of grants |
| Authenticated Ship/vessel user with a valid stored role | Yes; no separate vessel-type exclusion here | Same 500; the auth vessel lookup is not this feature's permission check |
| Authenticated user without a usable ID/master role | Reaches identity checks | 401 for unusable ID, or 403 for unresolved stored role |
| Unauthenticated caller in normal JWT mode | No feature access | Global auth refuses missing/invalid token with 401 |
| Anonymous caller in explicit local development mode only | Yes, through the documented early return | Allowed only when `NODE_ENV=development`, `AUTH_BYPASS=true`, no `JWT_SECRET`, and no supplied user; tenant resolution still applies |

Supplying a development persona/user prevents that anonymous early return and
re-enters the broken role check. The local-only bypass is a separate,
deliberately documented exception, not evidence that authenticated users have
working authorization. No Crew Match source, permissions, bypass or diagnostic
was changed in #450.

## TypeScript diagnosis and exact exception

Read-only compiler-host snapshots with the installed compiler found:

| Source commit | Diagnostics |
|---|---:|
| `fd567998d5b7fdb1c281be93d8dcfcd62841cc44` — menu-label task | 222 |
| `f9340d5b601c6973cf885038cf15a6f00ae2e5da` — next mainline/ancestry commit and #450 start | 223 |

Only that merge lies on the ancestry path between the two. The extra diagnostic
is **TS2345**, exactly:
`server/v2/crew-pool/controllers/crewNameMatchController.ts(39,73):
Argument of type 'undefined' is not assignable to parameter of type 'string'.`

The numeric ceiling remains **222**, with exactly this named, unchanged
exception accepted for #450. All other new diagnostics or any change to the
exception fail the gate. No type cast, type widening or authorization change
was made to conceal it.

## Step 6: full-run gate results — NOT COMPLETE

Command: **`npm test`**, unchanged `fileParallelism: false`.
Measured implementation/test HEAD:
`4d228c2f9005e1b48db44b840f278b4c3ef2f802`.
The subsequent checkpoint changes only this report and the explicit test
manifest registration, not application or test execution code.

| Result | Actual |
|---|---:|
| Suite files discovered and selected | 259 / 259 |
| Passed assertions | 2,752 |
| Failed assertions | **180** |
| Pending/skipped assertions | **124** |
| Total assertions | 3,056 |
| File results | 231 passed, 27 failed, 1 skipped |
| Full-run unhandled errors | 0 |
| Duration | 667.26 seconds |
| Failures in the documented 162-name stable set | 162 |
| Failing identities outside that set | **18** |
| #450 tests within this full run | **38 passed, 0 failed, 0 skipped** |

The full suite **fails** both numeric ceilings and the known-name gate. No
failures were accepted into or removed from the known set. The parser used
only the stable-set section of `docs/test-suite-stability-2026-11-17.md`;
its exact inventory has 162 names, not the unrelated bullet lists elsewhere
in that document.

### The 18 additional failed assertions

| Suite | Extra failures | Observed cause |
|---|---:|---|
| `tests/unit/accounts-ship-route-inventory.test.ts` | 1 | `GET /engagements/:uuid/pay-item-options` is not classified in the Accounts ship-access policy. |
| `tests/unit/native-dialog-inventory.test.ts` | 1 | Native `window.confirm` at `client/src/modules/accounts/pages/VesselPortagePage.tsx:1582`. |
| `tests/integration/api/crew-finance.test.ts` | 11 | Old advance and allotment fixture requests omit the selected vessel/period query context; dependent recovery and settlement assertions then lack their fixtures. A current UI-shaped advance request was subsequently proved to return 201 in the isolated test database; see the merge assessment. |
| `tests/unit/modules/vessel/onboard-duration-dialog.test.tsx` | 5 | Rendering the dialog throws **usePermissions must be used within a PermissionsProvider**. |

These failing routes/components/tests are unchanged by #450; relevant
Accounts/Vessel changes were already present in merge `f9340d5b`. This is not
a claim that a full suite was separately executed at that merge. No product
or old-test correction was made to these unrelated failures.

### The 57 additional pending assertions

These are in files newly added by that merge:

| Suite | Additional pending | Why |
|---|---:|---|
| `tests/contract-pay-items/integration.test.ts` | 18 | Its setup starts an unregistered disposable PostgreSQL cluster on a temporary Unix socket/port 55441. The existing connection-identity guard refuses it: **Connection does not reach the verified test database.** Assertions do not run. |
| `tests/wage-revisions/backend.test.ts` | 32 | Same setup incompatibility on port 55440; the registered-test-database guard correctly refuses the other cluster. Assertions do not run. |
| `tests/integration/training-attachment-reference.test.ts` | 7 | Explicit `describe.skip` when its opt-in `TRAINING_REF_PG_BIN` is absent. Its intended setup also uses a disposable separate cluster. |

The prior 67 pending assertions remain in contract-detail (15),
vessel-initiated-workflow (17), and wage-engine (35). No skip, retry, timeout,
allowlist relaxation or serialization change was added in #450.

### Company Forms manifest gate: FAIL, not a pass

All four new #450 suites were deliberately added, with their **38 exact full
test names**, to `tests/manifests/company-forms.json`; the original 105 suites
and 744 names were not removed or weakened. Discovery treats these as shared
Company Forms consumers because of their import dependencies.

After that registration, the actual command
`npm run test:company-forms-gate -- test-results/results.json` prints:

```text
FAIL Company Forms full-run manifest: 782/782 expected tests passed across 109 expected suite files.
- Discovered Company Forms file not in manifest: tests/unit/crew-reactivation.test.ts
- Discovered Company Forms file not in manifest: tests/unit/forms-version-effectiveness.test.ts
- Discovered Company Forms file not in manifest: tests/unit/modules/vessel/onboard-duration-dialog.test.tsx
```

All three unregistered files were introduced by merge `f9340d5b`, not #450.
The last has the five failures above. They are not silently excluded, and
the successful 782 expected assertions **do not override the failing gate**.

Raw results and exact unexpected failure identities are retained outside Git:
`generated-artifacts/recruitment-submissions/full-run.json` and
`full-run-summary.json`. No dedicated run was used to replace these results.

### Closure approved with exact named merge exceptions — 20-Nov-2026

The prior checkpoint was not closed because the raw full-suite and manifest
gates failed as reported above. The user subsequently **explicitly approved
closing #450**: its own 38 assertions pass within the full run, and the remaining
regressions are attributed to merge `f9340d5b`, not this implementation.

The approved exceptions are individually recorded in
[the named-exception record](merge-f9340d5b-named-exceptions.json): 18 exact
failing names; 57 additional pending names frozen in three file groups; three
manifest discovery discrepancies; and the one unchanged Crew Match compiler
diagnostic. The [read-only assessment and proposed repair order](merge-f9340d5b-remediation-assessment.md)
classifies every exception and reports the other authorization findings.

This is **not** a raised baseline and **not** a claim that the raw manifest
command passed. The baseline remains 162 failed / 67 pending / 222 diagnostics;
every result outside that known baseline and the exact named record fails,
whatever its count. The completion ledger now records the user-approved
closure. No merge remediation was built; the proposed repair requires separate
approval.

Explicit resubmission still replaces the previous verified UUID, frozen name,
designation and timestamp in the current row, with no retained stamp history.
The B1–B8 route authorization gap and its Office/Ship role-access assessment
remain unchanged. Neither issue is represented as fixed by this closure.
