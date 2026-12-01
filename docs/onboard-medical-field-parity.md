# Doctor Visits field parity and test pack

The screen is now **Vessel → Doctor Visits**. See
`docs/doctor-visits-compact-layout.md` for the subsequent compact-row change.
Historical screenshots and internal permission keys may still use the former
label; the stable permission key is intentionally unchanged.

## Scope

Both doorways use the **same doctor-visit records**, not a copy. No migration,
production sign-in change, approval-engine change or new Medical section
permission is required. Existing users, vessel assignments and role grants
are not changed. The earlier acceptance pack remains available.

## Field inventory: before and after

The actual source is `shared/v2/crew-pool/schema.ts`, `crewDoctorVisits` and
`crewDoctorVisitsAttachments`. “Editable” below always means subject to the
screen's existing matching action, record ownership and origin restrictions.

| Stored field | F2 before | Onboard before | Both screens now |
|---|---|---|---|
| `vessel` | Shown, editable | Shown, assigned by server | Shown; F2 editable, onboard still server-assigned |
| `port` | Shown, editable | Shown, editable | Shown, editable |
| `visitDate` | Shown, editable | Shown, editable | Shown, editable, standard date format |
| `reason` (F2 `complaint`) | Shown, editable | Shown, editable | Complaint / Illness / Injury, editable |
| `doctorComments` | Shown, editable | Shown, editable | Doctor Comments, editable |
| `doctorName` | Not displayed, already mapped | Shown, editable | Expanded details, editable |
| `clinicHospital` | Not displayed, already mapped | Shown, editable | Expanded details, editable |
| `diagnosis` | Not displayed, already mapped | Shown, editable | Expanded details, editable |
| `treatment` | Not displayed, already mapped | Shown, editable | Expanded details, editable |
| `followUpDate` | Not displayed, already mapped | Shown, editable | Expanded details, editable, standard date format |
| `recordingOrigin` | Shown, never editable | Shown, never editable | Shown, never editable |
| `recordedByName`, `recordedByDesignation`, `recordedAt` | Shown, never editable | Shown, never editable | Recorded by, frozen identity and standard date/time with time zone |
| Attachments | Available with existing F2 controls | Open/upload/remove by matching rights | Available through both doorways, existing restrictions retained |

Full remaining visit fields are `id`, `visitUuid`, `crewUuid`, `attachmentRef`,
`recordedByUuid`, `recordedAssignmentUuid`, `recordedVesselUuid`, `sortOrder`,
`createdAt`, `updatedAt`, `createdByUuid`, `updatedByUuid`, `isDeleted`, `isSync`.
These are identifiers, references, ordering, synchronisation and audit metadata,
not user-editable clinical fields. The UI exposes their meaning through the
crew/vessel, provenance and attachment controls rather than editable raw IDs.
`attachmentRef` is a retained legacy reference, not a new clinical input.

Attachment records contain `id`, `attUuid`, `visitUuid`, `fileName`, `fileType`,
`fileSize`, `filePath`, `fileData`, `uploadedByUuid`, `sortOrder` and the six
standard audit fields above. Users see file names/open controls; storage bytes,
paths and audit UUIDs are not editable text fields.

## Presentation and permissions

* Doctor Visits has one table, one header and expandable details, rather
  than visit cards. It retains the crew filter.
* F2's table now includes Recorded by and expandable clinical fields. A new,
  unsaved row says **Not yet recorded**. Persisted legacy rows retain their
  unverified-origin description; none are relabelled as verified.
* Date-only values use `dd-MMM-yyyy`. Recorded timestamps include the displayed
  time zone. Date-only storage and frozen recorded instants are unchanged.
* Office reads require a verified Office identity, explicit **Vessel View**
  and explicit **Doctor Visits View**, and an existing vessel. Office vessel
  selection currently covers active, non-deleted master vessels; no new
  assignment requirement is imposed on office staff. Ship reads still use
  genuine persisted vessel assignments. The same assignment-period, child
  ownership, visit and attachment read filters remain in place.
* Office Create/Edit/Delete through Doctor Visits are refused even if stale
  mutation grants exist. The grid allows Office View while greying mutation
  controls. Its bulk checkbox changes only View and preserves existing
  disabled mutation-grant values.
* No role receives production grants by default. Office roles that already
  hold Doctor Visits View can now use it; the older Crewing Manager and
  Crewing Executive development grants are preserved, not removed.
  A read-only development operator-report run confirmed those two roles still
  hold all four stored grants: View now enables reading; their mutation
  grants remain ineffective in the Vessel tab and are flagged for review.
* Stage 2 must additionally require **F — Clinical details View** for Office
  viewers, as recorded in the Stage 2 outline. Not implemented here.

## Standard test pack and development writes

See the one-page [testing guide](testing-guide.md) and exact registered IDs in
`docs/onboard-medical-persona-fixtures.json`.

The deliberate provisioning journal records **59 inserts**:
seven new `master_users`, seven exclusive `adm_rolemaster_ac` test roles and
45 `adm_roleaccess_ac` grants. Office grants: seven each for Crewing Manager,
Crewing Executive, DPA and Marine Superintendent; nine for TEST ONLY Sail
Admin. Vessel grants: four each for Master and Chief Officer. The two Ship
people's stored assignments are to master vessel ID 2387 only, the existing
registered fixture-only vessel. Five Office users have no stored vessel
assignment and use existing Office vessel visibility.

No vessel, seafarer or onboard assignment is inserted or changed. All existing
users, including 7 and 8, and every pre-existing grant remain untouched.
The standard TEST ONLY Sail Admin profile has explicit limited grants and is
not the real name-based recovery role.

The additional full-field acceptance visit was registered by marker
**TEST ONLY Medical field parity 2026-12-01** before use, then created through
the real main-preview screen as TEST ONLY Master:
`9209c812-8aff-41b2-9af0-b203eca05736`, recorded
`2026-12-01T07:59:45.145Z`. This is the **60th insert**. It has no attachments.
Its actor, vessel and onboard assignment were captured by the server.
An added blank F2 row was inspected but **not saved**.

Read-only fingerprints across all 295 public tables prove the 16,557 existing
rows unchanged, with exactly 60 new rows (16,617 total). Only users, roles,
grants and the one doctor visit changed. No updates or deletes. Evidence:
`generated-artifacts/medical-parity-development-write-check.json` and the
timestamped provisioning journal. Automated tests use the isolated test
database with teardown; they do not provision this pack.

## Verification

Focused verification: **5 files, 50 passed, 0 failed, 0 skipped**.
The main-preview journey passed: simplified switcher, vessel Master recording,
Office View-only rendering, matching expanded fields in F2, and unsaved-row
provenance. Screenshots:

* `generated-artifacts/medical-parity-switcher-office.png`
* `generated-artifacts/medical-parity-switcher-vessel.png`
* `generated-artifacts/medical-parity-vessel.png`
* `generated-artifacts/medical-parity-office-readonly.png`
* `generated-artifacts/medical-parity-f2.png`

These are the actual signed-in main-preview browser, not mocked API data.
The separate sessionless screenshot tool showed the unauthenticated shell;
it is not used as evidence of the signed-in feature.

The first focused run identified two test selectors that needed alignment:
the grid's new Office wording, and reopening the selected vessel after
switching to Office (Office returns to the vessel list). These were corrected
without timeout increases, retries or known-baseline additions. The subsequent
focused run passed.

An initial full run was stopped before completion to align Office reads with
the active-vessel visibility rule and add its regression assertion. It is not
used as closing evidence. No application/test source changes are made during
the subsequent closing run.

### Final verification

Normal, unfiltered **`npm test`** at
`6339cda51246597f88253c0ae381ce386fb0c9a0` completed on 1 December 2026:
**3,418 passed / 161 known failed / 67 known pending**, across 296 files
(275 passed / 21 failed). Duration **906.10 seconds**, started **08:33:21 UTC**.
The npm command exits non-zero for the known failures; this is **not**
an all-green suite. Both independent closing gates passed against that same
full-run JSON, not the focused results:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

Actual compiler comparison at that same HEAD, against the task starting
commit `1ad26f96943c2630a2c9b106361ce6021dd77e56`:

```text
PASS TypeScript named baseline: 212 diagnostics, 0 unknown; limit 212.
```

No baseline/manifest additions, ceiling increases, timeout increases, retries
or serialization changes were used. The 50 focused medical tests passed;
the four repaired Recruitment browser journeys also passed before the full
run. The final full run includes all of them.

Retained machine-readable results:
`generated-artifacts/medical-parity-full-verified.json`,
`generated-artifacts/medical-parity-verified-named-gate.txt`,
`generated-artifacts/medical-parity-verified-manifest-gate.txt` and
`generated-artifacts/medical-parity-types-closing.json`.
The post-final-commit runtime check is retained as
`generated-artifacts/medical-parity-runtime-final.json`; the closing message
reports the final HEAD and backend start time. The final development-data
fingerprint is in
`generated-artifacts/medical-parity-development-write-check.json`.
Production was neither queried nor changed.

### Closing-gate investigation

The first completed normal run at `dba28441e...` reported **3,413 passed /
166 failed / 67 pending**. The manifest passed 113 files and 828 tests; the
named baseline correctly **failed** on five unknown names:

1. `switches to a specific master person and records their real UUID and frozen facts`
2. `submits all C1 decisions and confirms withdrawal as the developer-selected assigned approver without rewriting legacy rows`
3. `B6 changed interviewer remains a UUID through section Submit and Submit for Approval and freezes the actor label`
4. `B7 identified-by remains a UUID through section Submit and independent Save C3; history retains the original actor name and designation`
5. `onboard matrix exact provenance and shared read-only evidence trials a different relief date in a read-only snapshot and clearing restores actual dates`

The first four are in `tests/integration/recruitment-section-browser.test.ts`;
the fifth is in `tests/integration/api/training-compliance-reader.test.ts`.
The first two waited for removed switcher `<summary>` elements. B6/B7 had two
distinct UUID-backed test users sharing the exact option label after an
interrupted run retained an earlier fixture. Captured DOM/network/identity
evidence identified both conditions; no product decision or identity fix was
needed. A guarded isolated-database cleanup probe found the earlier actor
referenced by a screening row and **refused deletion**, rolling back with no
writes. New fixture actors now have unique per-run display labels.

The training reader correctly rejected a relief date earlier than its live
database UTC “today”: its fixed `2026-11-30` date expired on 1 December.
The test now derives future trial/expiry/planned dates, ordered 30/60/365 days
from the database's own UTC date. Production training calculations are
unchanged. Both test-only repairs are isolated in commit
`6339cda51246597f88253c0ae381ce386fb0c9a0`. No timeout, retry, serialization,
manifest or known-baseline changes.

A focused check then passed the four affected Recruitment journeys. The
project's identity-guarded reset procedure recreated **only**
`sail_automated_tests` and reseeded synthetic masters before the final normal
run. An initial reset attempt refused while the preceding test backend was
still closing connections; no database was dropped in that refused attempt.
The subsequent reset completed after those connections closed. Neither the
reference-probe rollback nor the isolated reset modified development data.

## Reviewable commits and changed files

Application and test implementation: `6297b2464d944db3a5716a66358d47454d867762`.
Office active-vessel read alignment and regression assertion:
`dba28441e9ee4ee04422a50f5d8186bdd47bf051`.
The final closing verification runs against test-infrastructure HEAD
`6339cda51246597f88253c0ae381ce386fb0c9a0`, with application code unchanged from
`dba28441e9ee4ee04422a50f5d8186bdd47bf051`. Subsequent changes to this report
contain evidence only.

The switcher shows each **stored master-user identity** once. Distinct stored
IDs can have identical display names or different assigned roles; they are
not merged by name, which would conflict with the trusted-identity rule.

| File | Change |
|---|---|
| `client/src/components/Navbar/DevPersonaSwitcher.tsx` | One Office/Vessel person list, assigned-vessel choices and accessible disabled reasons; preserves identity guards. |
| `client/src/modules/admin/AccessControlPage.tsx` | Allows Office medical View; disables mutations and preserves their stored grants. |
| `client/src/modules/crew-pool/CrewInfoForm_v2.tsx` | Full clinical details in F2, standard recorder timestamp, new-row provenance and complete blank detection. |
| `client/src/modules/vessel/VesselModule_v2.tsx` | Shows the medical tab for explicit Office as well as vessel View. |
| `client/src/modules/vessel/components/OnboardMedical.tsx` | Single table, expanded clinical fields, standard dates and Office read-only controls. |
| `server/v2/vessel/onboardMedical.ts` | Allows explicit Office reads for active visible vessels; all mutations still require vessel classification and stored scope. |
| `scripts/onboard-medical-access-report.mjs` | Flags ineffective Office mutation grants without treating permitted View as an error. |
| `scripts/prepare-medical-standard-test-pack.mjs` | Guarded, explicit insert-or-verify provisioning of exclusive registered test personas. |
| `tests/integration/onboard-medical-access.test.ts` | Exercises Office reads, missing/revoked grants, inactive vessels and all five mutation refusals. |
| `tests/integration/onboard-medical-browser.test.ts` | Uses the simplified real switcher, checks fuller field parity and Office read-only viewing. |
| `tests/integration/recruitment-section-browser.test.ts` | Removes obsolete switcher summary selectors and gives the interviewer's fixture label a unique suffix. |
| `tests/integration/api/training-compliance-reader.test.ts` | Derives future dates from live database UTC today instead of an expired literal. |
| `tests/unit/access-control-panels.test.tsx` | Proves Office View and bulk toggles preserve disabled mutation grants. |
| `tests/unit/development-persona-client.test.tsx` | Verifies unique grouped people alongside existing identity/scope and production-exclusion tests. |
| `tests/unit/onboard-medical-access-report.test.ts` | Verifies the updated read-only operator warning. |
| `docs/onboard-medical-persona-fixtures.json` | Exact new users, roles, grants and acceptance visit for identification/removal. |
| `docs/testing-guide.md` | One-page persona use and removal guide. |
| `docs/crew-database-write-hardening.md` | Records future Clinical details View requirement in the Stage 2 outline only. |
| `docs/vessel-onboard-medical.md` | Marks the historical Office-read policy as superseded. |
| `docs/onboard-medical-field-parity.md` | Full field comparison, write inventory and closing evidence. |
