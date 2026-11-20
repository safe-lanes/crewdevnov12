# Merge exceptions and proposed remediation

Recorded 20-Nov-2026. **Investigation and planning only: no merge fixes built.**

## Closure and gate policy

The user explicitly accepted closure of Recruitment submission verification with the
exact exceptions introduced by merge
`f9340d5b601c6973cf885038cf15a6f00ae2e5da`. Its own **38 tests passed within
the full run**. The committed, machine-readable
[named-exception record](merge-f9340d5b-named-exceptions.json) is the authority
for the exception identities, classifications and causes.

The baseline remains **162 failed / 67 pending / 222 TypeScript diagnostics**.
It has **not** become 180 / 124 / 223. A closing gate may accept only:

1. A failure named in the existing stable baseline, or one of F01–F18 below.
2. A pending test in the existing frozen 67-name baseline, or the three frozen
   additional groups below. Group counts and SHA-256 fingerprints of the exact
   sorted names are recorded; a group is not a file-wide skip allowance.
3. A baseline compiler diagnostic, or the exact Crew Match diagnostic below.
4. The three exact manifest-discovery discrepancies below, not any other
   missing file, missing test, load failure, skip or unhandled error.

Anything else fails, even if the total is below a numeric ceiling. Corrections
must remove or narrow reviewed exceptions, never silently regenerate a list
from a new run. The raw manifest command still reports **FAIL**; the user has
accepted those three named discovery discrepancies, not changed its output
into an unqualified pass.

## Evidence used

The closing implementation and deliberate registration checkpoint is
`a45a372ef277867811d717c65f692ced5d768ef8`.
The full run was performed on its unchanged implementation parent
`4d228c2f9005e1b48db44b840f278b4c3ef2f802`; the later checkpoint only
recorded evidence and registered the four Recruitment suites.

| Full-run measurement | Result |
| --- | ---: |
| Files selected and reported | 259 |
| Passed tests | 2,752 |
| Failed tests | 180: 162 known + 18 named below |
| Pending/skipped tests | 124: 67 known + 57 named below |
| Total tests | 3,056 |
| Unhandled errors | 0 |
| Recruitment submission tests within that run | 38 passed |
| Committed Company Forms manifest | 109 files / 782 tests, all expected tests passed |
| Additional discovered Company Forms files | 3, listed below |

Raw evidence is retained outside Git in
`generated-artifacts/recruitment-submissions/full-run.json`,
`full-run-summary.json`, `final-typescript-gate.json` and
`merge-advance-diagnosis.json`. No new full run was represented as having
occurred during this documentation-only closure.

## The 18 additional failures, individually classified

Each name below is the full test name, not a filename approximation. The JSON
record also pins the repository-relative suite file for every name.

**F01 — Policy breach**, `tests/unit/accounts-ship-route-inventory.test.ts`:

- `accounts ship-access route inventory every registered accounts route is classified (unclassified = FAIL)`

The merge added `GET /engagements/:uuid/pay-item-options` without classifying
it in the Ship route policy. Ship access currently fails closed with 403; this
does not grant vessel users access. Office actors are not restricted by that
Ship allowlist. Decide and declare the intended route scope, with grant and
vessel tests, rather than weakening the inventory assertion.

**F02 — Policy breach**, `tests/unit/native-dialog-inventory.test.ts`:

- `client native-dialog removal guard contains no native confirm, alert or prompt calls anywhere in the client`

`client/src/modules/accounts/pages/VesselPortagePage.tsx:1582` introduced
`window.confirm` for requesting a revision. Replace it with the existing SAIL
confirmation pattern; do not exempt the file from the inventory.

**F03–F13 — Test setup**, `tests/integration/api/crew-finance.test.ts`:

- F03: `Crew Finance (Prompt 07): allotments, advances, bond creates a 900.00 advance recovered at 400.00/month from 2026-05`
- F04: `Crew Finance (Prompt 07): allotments, advances, bond month 1 (2026-05): recovers 400.00`
- F05: `Crew Finance (Prompt 07): allotments, advances, bond month 2 (2026-06): recovers 400.00`
- F06: `Crew Finance (Prompt 07): allotments, advances, bond month 3 (2026-07): clamps to the 100.00 outstanding`
- F07: `Crew Finance (Prompt 07): allotments, advances, bond re-running month 3 is deterministic — still one line of 100.00`
- F08: `Crew Finance (Prompt 07): allotments, advances, bond month 4 (2026-08): fully recovered — no recovery line; total = 900.00`
- F09: `Crew Finance (Prompt 07): allotments, advances, bond active allotment posts 100.00 in May`
- F10: `Crew Finance (Prompt 07): allotments, advances, bond suspended allotment posts nothing in June`
- F11: `Crew Finance (Prompt 07): allotments, advances, bond reactivated allotment posts 100.00 again in July — May & July only`
- F12: `Crew Finance (Prompt 07): allotments, advances, bond over-allotment drives September net to −600.00 — run completes with a persisted negative_net warning`
- F13: `Crew Finance (Prompt 07): allotments, advances, bond settlement reflects allotment, advance recovery and bond: net payable 5440.00`

**Is advance creation actually broken for users? No, not on the current UI
request contract tested here.** This is not merely an inference from a failed
test: an isolated functional harness mounted the actual Accounts router,
cash-period guard, controller and services against the identity-verified
`sail_automated_tests` database:

| Request | Result |
| --- | --- |
| Old test's advance body, no selected vessel/period query context | **400**, “A selected vessel and valid period are required” |
| Current UI-shaped body with its engagement UUID, plus selected vessel and period | **201**, stored amount **900.00**, status **open** |

The harness injected an Office actor to test functionality; it was **not** an
authentication or browser demonstration. Its synthetic crew, engagement and
advance were removed from the isolated test database afterwards.

The UI already supplies both the query context and engagement identifier:
`client/src/modules/accounts/api/accountsApiV2.ts:6–17,245–257` and
`client/src/modules/accounts/pages/CashBondPage.tsx:307–319`.
The old fixture helper sends none of the query context. F03 consequently never
creates its advance; F04–F08 fail downstream. F09 independently fails to create
an allotment for the same missing-context reason; F10–F11 then have no valid
allotment to suspend/reactivate and also omit context. F12 and F13 make their
own outdated cash-write requests. These are **not eleven independent product
calculation defects**. Update the fixtures to the supported request contract
and preserve every existing financial assertion, including 400/400/100
recovery, negative-net warning and 5,440.00 settlement.

This diagnosis does not certify every advance edit/cancel/close flow or every
screen; those need explicit regression coverage in the approved repair.

**F14–F18 — Test setup**,
`tests/unit/modules/vessel/onboard-duration-dialog.test.tsx`:

- F14: `onboard duration in the real dialog updates after manual date input and never saves on editing`
- F15: `onboard duration in the real dialog resets for another crew and when reopened without planning data`
- F16: `onboard duration in the real dialog preserves the exact sign-off request without sending duration`
- F17: `onboard duration in the real dialog preserves existing regular update payload keys`
- F18: `onboard duration in the real dialog keeps sign-off reason validation and future-date clearing`

All five fail before useful rendering because the test mounts the real
`OnBoardStatusEditDialog_v2` without the `PermissionsProvider` required by its
`usePermissions` call. Supply the proper test provider; do not remove the
product permission check.

## The 57 additional pending tests

All are **Test setup**, not an accepted new permanent skip baseline.

| Exact suite | Count | Cause and proposed correction |
| --- | ---: | --- |
| `tests/contract-pay-items/integration.test.ts` | 18 | Starts its own PostgreSQL cluster on port 55441. The registered-test-database identity check correctly rejects it during setup: “Connection does not reach the verified test database.” Use isolated fixtures/schemas inside the registered test database. |
| `tests/wage-revisions/backend.test.ts` | 32 | Same defect, separate disposable cluster on port 55440; setup is refused before assertions run. Use the registered database, not another newly allowed cluster. |
| `tests/integration/training-attachment-reference.test.ts` | 7 | Explicitly selects `describe.skip` when `TRAINING_REF_PG_BIN` is absent. Its opt-in path also creates a separate cluster, so setting that variable alone is not an acceptable repair. Move it to the registered database and normal discovery. |

The 18 + 32 tests were discovered but did not execute their assertions after
their setup hooks failed. The seven were deliberately skipped by their file.
They must not be described as passing. The existing 67 pending tests are
separately frozen in the exception record, not folded into these 57.

## The three manifest discrepancies

| Discovered file | Current result | Classification |
| --- | --- | --- |
| `tests/unit/crew-reactivation.test.ts` | 8 passed | **Manifest housekeeping** |
| `tests/unit/forms-version-effectiveness.test.ts` | 8 passed | **Manifest housekeeping** |
| `tests/unit/modules/vessel/onboard-duration-dialog.test.tsx` | 5 failed | **Test setup**, then deliberate manifest registration |

The first two should be registered with their full names, not excluded from
the discovery classifier. Repair the five provider failures before registering
the third as a clean suite. Registration alone must never hide its failures.

Actual manifest output at the closing checkpoint:

```text
FAIL Company Forms full-run manifest: 782/782 expected tests passed across 109 expected suite files.
- Discovered Company Forms file not in manifest: tests/unit/crew-reactivation.test.ts
- Discovered Company Forms file not in manifest: tests/unit/forms-version-effectiveness.test.ts
- Discovered Company Forms file not in manifest: tests/unit/modules/vessel/onboard-duration-dialog.test.tsx
```

## The one compiler exception is also a product defect

```text
server/v2/crew-pool/controllers/crewNameMatchController.ts:39:73
TS2345: Argument of type 'undefined' is not assignable to parameter of type 'string'.
```

The unchanged line passes `undefined` instead of the parent role UUID to
`accessControlService.getMyPermissions(undefined, user.role)`.
The intended check requires Crew Database View **and** Terminated View.
The actual permission lookup cannot resolve the role and its Company Forms
grant SQL fails with PostgreSQL 42601 near `AND`; the controller responds 500.
A read-only lookup against the isolated test database reproduced this.

This is **less permissive**, not more: otherwise-authorized signed-in Office
and Ship users cannot use Crew Match. Unauthenticated production callers are
refused by the global authentication middleware. The later repair must resolve
the trusted role UUID, enforce both grants, and apply the required vessel
boundary; simply casting `undefined` away would not fix the defect.

The immutable pre-merge compiler baseline at `fd567998d5b7fdb1c281be93d8dcfcd62841cc44`
produced 222 diagnostics under the current toolchain. The merge produced 223.
The added diagnostic is exactly the exception above; 222 remains the numeric
baseline.

## Anonymous local-development bypass: direct answer

`server/v2/crew-pool/controllers/crewNameMatchController.ts:20–33` permits
anonymous Crew Match only when **all** of these hold:

- `NODE_ENV === "development"`;
- `AUTH_BYPASS === "true"`;
- `JWT_SECRET` is absent;
- the request has **no** `req.user`.

It then skips Crew Match's role lookup and uses the current database context.
A development persona with a `req.user` does not take this anonymous branch.

**What prevents it in production? The environment guards, provided production
actually runs with `NODE_ENV=production`.** Both this branch and the global
authentication middleware require development mode; the global middleware
also refuses startup without a signing secret outside its explicit
development bypass. Setting `AUTH_BYPASS=true` alone in production does not
activate it.

**There is no independent “this is a published deployment” check in this
branch.** If somebody incorrectly runs the development entrypoint in a
published environment with all three development conditions, this source does
not make that impossible. The published runtime's environment was not verified
in this investigation. Do not claim an unconditional production guarantee.
The proposed security step adds a fail-closed production-startup/configuration
check and tests without treating anonymous development success as signed-in
permission evidence.

## Other merge code and server Access Control

**Yes: the merge contains other routes without the relevant per-action
Access Control checks.** Authentication, tenant selection, vessel scope and
module grants are separate checks; having the first is not a replacement for
the last. This is a source-level route-boundary assessment, not a claim to have
performed a penetration test of every helper.

| Area and evidence | Actual server boundary / concern |
| --- | --- |
| **New attachment converter**, `server/v2/crew-pool/routes.ts:251–261`, `controllers/attachmentConverterController.ts`, `services/attachment-converter/resolvers.ts:55–100,118–134` | Profiles/analyze/convert have no per-action grant check. The database resolver accepts no actor and searches nondeleted crew and training attachment references without vessel narrowing. The existing attachment read guards do not cover these POSTs. An authenticated Office **or Ship** caller reaches these handlers irrespective of Crew Database/Training grants. This is a genuine authorization/data-exposure defect and the first repair priority. It is not proof that the converter itself writes crew records. |
| **New Accounts reads**, `server/v2/accounts/routes.ts` and `controllers/engagementsController.ts`, `controllers/vesselPortageController.ts` | The Ship allowlist and controller vessel checks do not enforce Office users' module View rights. The added pay-item-options and wage-values reads do not add per-action role-grant checks. Office users can reach them without an Accounts View grant. The pay-item-options route is additionally unclassified for Ship callers (F01). |
| **Changed Accounts cash writes**, `server/v2/accounts/middleware/cashPeriodLock.ts`, `routes.ts:111–132` | The new guard verifies selected vessel/period, record-vessel consistency and financial locks. It does not verify role Create/Edit/Delete rights. The Office per-action grant gap is inherited from the existing route design, not newly created by the period-lock guard. Do not mistake the guard for complete authorization. |
| **Approval configuration reads**, `server/v2/approvals/mount.ts:60–82`, `server/v2/approval-engine/http/router.ts:87–109` | The host resolves a signed-in actor; workflow writes are explicitly guarded by Approval Workflow Edit. Generic registry/roles/workflows GETs do not receive Approval Workflow View. The resolver accepts both Office and Ship actors. Separate public-to-authorized-participants operational metadata from administrative configuration before assigning read rights; do not describe these reads as grant-protected today. |
| **Approval special authority**, `server/v2/approvals/actor.ts:30,59–64` | `isAdmin` is derived from the names “Sail Admin” / “Super Admin”, not an Access Control management grant. The engine's narrow no-assigned-approver decision fallback uses that flag. It is not a blanket configuration-write bypass, but is a separate name-based privilege that needs an explicit policy decision and tests. |
| **Crew reactivation**, `controllers/crewReactivationController.ts:16–34` | Unlike Recruitment B1–B8, it does resolve the parent role UUID and require Terminated View, plus Edit for reactivation. Its downstream service is not evidence that all crew routes are protected. Vessel-scope coverage must still be verified separately. |
| **Assistant service routes**, `server/index.ts:90–101`, `server/production.ts:86–91`, `serviceIdentity.ts`, `services/assistantDataService.ts:52–80,162–189` | Mounted before browser JWT authentication intentionally, but not anonymous: the manifest requires a service secret; execution requires that secret plus a valid signed/dated/issuer-checked identity, tenant binding, server-resolved allowed Office role and View for each requested data area. This is alternate service authentication, not the same missing-grant bypass. |
| **Existing crew import and attachment import**, `controllers/crewImportController.ts:92–119,140–168` | The modified import implementation retains its existing route-level grant gap: no per-action authorization in those handlers. Attachment import can write/replace crew attachments; it is not protected by the GET-only attachment-view guard. This inherited exposure must be addressed explicitly rather than credited as fixed by the converter's eventual guard. |

Recruitment B1–B8 remain as reported in the Recruitment verification document:
any tenant-bound authenticated Office or Ship role can currently reach the
eight upserts without per-action server grant checks. The verified Submit stamp
requires a resolvable signed-in master identity but is **not** authorization
to write that section. Closing identity provenance did not fix that gap.

## Proposed repair order — approval required

1. **Authorization exposure first.** Close the converter's missing grants and
   vessel narrowing; protect new Accounts reads and explicitly classify the
   missing route. Include the changed import paths in a denied-grant/vessel
   assessment, and separate approval configuration reads from legitimate
   participant reads before tightening them. Preserve identity-checked
   assistant service access. Record the name-based approval exception for an
   explicit policy decision rather than silently changing who may approve.
2. **Restore authenticated Crew Match.** Resolve the trusted role UUID and
   enforce both intended View rights and vessel scope; remove the exact
   compiler exception. Test production-mode refusal of anonymous bypass.
3. **Repair isolated database and component setup.** Put the 50 failed-setup
   cases and seven opt-in cases inside the registered database using isolated
   schemas/fixtures; provide the missing component permissions context. Keep
   identity checks and production permission checks intact.
4. **Repair the eleven financial test requests.** Supply real selected
   vessel/period context and engagement identifiers, preserving every
   monetary assertion. Add positive UI-contract and negative lock/scope
   coverage rather than loosening the product guard.
5. **Remove the native confirmation.** Use SAIL's confirmation dialog for the
   revision action, retaining cancel/confirm behavior and keyboard access.
6. **Register the three manifest files deliberately.** Add all exact test
   names in the same reviewed change; no classifier exclusions.
7. **Ratchet and verify.** Remove each repaired exception, exercise exact-name
   acceptance/rejection, and run the full suite three times in the existing
   configuration. Require no unknown failure, pending test, diagnostic or
   manifest discrepancy; restore at most 162 / 67 / 222 with all Company Forms
   expected tests passing. Commit after each step and restart after the final
   commit, recording backend start time.

No repair, grant change, schema change or production setting was made during
this investigation. No development data was written. The only diagnostic
database writes were temporary, cleaned-up fixtures in the identity-verified
automated-test database.
