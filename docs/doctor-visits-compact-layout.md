# Doctor Visits — rename, compact layout and verification report

**Status: Step A closed on the record by the user's instruction on
2 December 2026.** The later normal, unmodified quiet full run at
`b6fbcc9c5b2973ecb8e116b7e9e6b90f2a7357b8` met the named gate:
3,418 passed / 161 known failed / 67 known pending, with no unknown names,
unexplained suite failures or unhandled errors. Company Forms passed
113 files / 828 tests; TypeScript reported 212 diagnostics, no new identities.

The separate concurrent run deliberately overlapped the compiler, as the user
requested: 3,417 passed / 162 failed / 67 pending. Its extra Recruitment
browser timeout arose under that stress condition, not in the normal quiet
run. This is not a retry, a baseline exception or proof that load caused it.
The original ECONNRESET cause remains **NOT PROVEN**. A suspected shared
cause is slow candidate-list readiness under load, followed by requests
outliving browser-context closure; neither the reset's socket-closing peer
nor a causal link between the incidents has been established.

Normal-run evidence:
[named gate](../generated-artifacts/browser-failures/transport-capture-verification/alone-named-gate.txt),
[manifest](../generated-artifacts/browser-failures/transport-capture-verification/alone-manifest-gate.txt),
[full results](../generated-artifacts/browser-failures/transport-capture-verification/alone.json),
and [comparison report](../generated-artifacts/browser-failures/transport-capture-verification/report.html).
The concurrent failure's [retained bundle](../generated-artifacts/browser-failures/transport-capture-verification/concurrent-failure-bundle.zip)
includes DOM, screenshot, request timings, identity and lifecycle evidence.
Generated evidence is retained locally, not committed to Git. The original
failed run below remains historical evidence and is not relabelled as passing.

## What changed

The Vessel tab, heading and Access Control display row are **Doctor Visits**,
matching Crew Database F2. Both lists now have one data row per visit when
collapsed. A small, keyboard-accessible chevron expands the additional clinical
fields; edit, attachments and delete use labelled icons. The paperclip always
shows its count, including zero. Attachments open from that icon, so neither
table repeats an empty attachment row.

F2 keeps its existing inline editor and attachment dialog. Its edit icon focuses
the existing first input; it does not introduce a new save or editing model.
The Vessel visit edit dialog and all fields, permissions, origin restrictions,
vessel/assignment scope and server mutation rules are unchanged. Office users
with the existing View grant remain read-only, including within attachments.

**Stable identifiers are deliberately unchanged:**

| Item | Value |
|---|---|
| Resource UUID | `a4790000-0000-4000-8000-000000000001` |
| Internal permission name | `Onboard Medical` |
| Existing resource route | `/vessel/onboard-medical` |
| Live display label | `Doctor Visits` |

Existing audit labels, fixture role names and clinical test markers are stored
facts, not live screen labels. Their older wording is intentionally retained.
Production-report JSON section keys remain compatible; its human-facing
`resourceLabel` and flags now say **Vessel → Doctor Visits**.

## Preflight and migration

The proposed migration was first prepared outside the watched catalogue at
`.local/verification/staged/0288_doctor_visits_display_label.sql`. The read-only
development preflight passed at **2026-12-01 11:15:31 UTC**, before activating
the identical committed migration.

It confirmed one active resource under Vessel, no competing Doctor Visits
display label, the existing UUID/key/route, **16 medical audit entries with
frozen old labels**, and **zero** medical entries depending on a live-label
fallback. It captured fingerprints of all **295 public tables**.

`migrations/0288_doctor_visits_display_label.sql` updates only the existing
resource's display label. The database's existing update trigger also stamps
that row's `updated_at`. It inserts no role grants and rewrites no history.
It was applied in development by the normal startup runner at
**11:22:33 UTC**. No recorded migration was edited.

For each production tenant, the operator must confirm the existing resource
and migration ledger before deployment. Do not query production from this
workspace. In a read-only operator transaction:

```sql
BEGIN READ ONLY;
SELECT filename, applied_at
FROM schema_migrations
ORDER BY id DESC;

SELECT muid, name, display_name, route, parent_menu
FROM adm_menumaster_ac
WHERE muid = 'a4790000-0000-4000-8000-000000000001';

SELECT menu_display_label, count(*)
FROM adm_access_control_audit
WHERE resource = 'menu:a4790000-0000-4000-8000-000000000001'
GROUP BY menu_display_label;
ROLLBACK;
```

Stop for investigation if the resource is missing/ambiguous, another active
resource already uses Doctor Visits, or an existing medical audit label is
NULL. Do not backfill old audit wording. Apply the normal missing migrations
in order; this rename follows `0287_vessel_onboard_medical.sql`. To reverse
the display rename, use a reviewed forward migration changing the display
label back—never remove grants, clinical records, provenance or snapshots.

The client's mandatory enablement step is still **Vessel → Doctor Visits**:
confirm the medical-recording roles with the client and grant their existing
matching rights before or immediately after deploying the module. Default-off
and Office mutation restrictions do not change.

The frozen second candidate's document includes an explicit later-release
naming note; its release boundary was not moved.

## Audit and data-write evidence

The post-change comparison found exactly three changed tables, with no
unexplained changes:

| Development write | Exact scope |
|---|---|
| Catalogue update | Existing menu UUID above: `display_name` became `Doctor Visits`; the existing trigger changed `updated_at`. Its key, route, parent, active state and all other fields stayed unchanged. |
| Migration ledger insert | One `schema_migrations` row for `0288_doctor_visits_display_label.sql`, including its normal sequence increment. |
| Registered fixture attachment insert | `crew_doctor_visits_attachments.att_uuid` = `69eb7198-c32d-4df3-92c1-e35a48754ec2`, on the already-registered visit `9209c812-8aff-41b2-9af0-b203eca05736`. |

The attachment is `TEST_ONLY_Doctor_Visits_compact_layout.pdf`, added through
the real Vessel screen as **TEST ONLY Master**, user `481006` / UUID
`a4810000-0000-4000-8000-000000000106`, at **11:27:00.785 UTC**. The existing
upload boundary normalised spaces in the supplied filename. Its bytes and
metadata occupy that single attachment row; no extra physical attachment
file was created. It is registered in
`docs/onboard-medical-persona-fixtures.json` for later removal.

**No users, roles, assignments, existing grants or doctor-visit fields were
changed. No new visit was created.** All **494 existing access-audit rows**
are byte-for-byte unchanged, including all **16** medical entries still
labelled **Onboard Medical**.

The real-database audit test also exercises the actual rename migration twice:
old captured labels and grants remain unchanged, the second application is a
no-op, and a subsequent real grant event captures **Doctor Visits**. Search
keeps the old and new captured sentences distinct. This new-event proof uses
the isolated test database, not a development grant toggle.

Both deliberate fixture-provisioning helpers were syntax-checked, and a
read-only check verified all **49 registered fixture grants** resolve through
their stable keys with the same rights. Neither helper was executed with
`--prepare`; no reprovisioning writes occurred.

Evidence files:
`generated-artifacts/doctor-visits-development-before.json`,
`generated-artifacts/doctor-visits-development-writes.json` and
`generated-artifacts/doctor-visits-fixture-compatibility.txt`.
Production was not queried or changed.

## Main-preview screenshots

These are the real running development app, selected through the developer
person switcher, not mocked API responses. Only the registered fixture crew
was used. The already-stored administrator selected for the Access Control
image was used for viewing only; no permission/user changes were saved.

| Evidence | File under `generated-artifacts/` |
|---|---|
| Renamed Vessel tab/heading; visits with 0 and 1 attachments, collapsed | `doctor-visits-vessel-collapsed.png` |
| Same attached and unattached visits, expanded | `doctor-visits-vessel-expanded.png` |
| Vessel attachment icon opens the saved attachment | `doctor-visits-vessel-attachments.png` |
| Office View-only attachment dialog has no upload/delete | `doctor-visits-office-attachments-readonly.png` |
| F2 same visits/counts, collapsed | `doctor-visits-f2-collapsed.png` |
| F2 same visits, expanded with matching fields | `doctor-visits-f2-expanded.png` |
| Same attachment through F2 | `doctor-visits-f2-attachments.png` |
| Access Control: Vessel → Doctor Visits, Office mutations greyed | `doctor-visits-access-control.png` |

The collector confirmed exactly one collapsed table row per saved visit in
both screens. It needed adjustments for the existing filename normalisation
and the grid's initial automatic parent expansion, not product repairs.
The successful journey is `generated-artifacts/doctor-visits-main-preview.json`.

## Original closing verification — subsequently superseded for Step A above

Implementation commit:
`7c0e3eaf041ec672150383e12651590910342a14`.
The normal unfiltered full run and compiler measure that application/test
source. A subsequent one-line compatibility fix to the older **manual-only**
fixture preparer was checked separately as described above; it is not imported
or executed by `npm test` or TypeScript. The closing commit also adds this
evidence report. The final HEAD and post-commit backend start are in the closing
message and `generated-artifacts/doctor-visits-runtime-final.json`.

Actual compiler comparison to starting HEAD
`ca7923b97105b36a21f7523268592f34d6e74551`:

```text
PASS TypeScript named baseline: 212 diagnostics, 0 unknown; limit 212.
```

Normal, unfiltered **`npm test`**, started **11:31:38 UTC** on 1 December 2026,
completed in **1,076.33 seconds**:
**3,418 passed / 161 failed / 67 pending**, across 296 files
(274 passed / 22 failed).

Exact gate output from that same full-run JSON:

```text
FAIL named test baseline: 3418 passed, 161 failed, 67 pending.
- Unexplained suite failure: tests/integration/recruitment-section-browser.test.ts
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

Every individual test in the Recruitment browser file passed. Its `afterAll`
assertion at line 141 rejected a retained transport error:

```text
GET /api/v2/recruitment/candidates/585622a3-fb30-4f53-b8ce-17827972d9e5/decision: Error: route.fetch: read ECONNRESET
```

The observed failure is a connection reset during the test's proxied GET,
not a failed decision assertion. Its underlying cause is **not proven**;
it must not be declared harmless or suppressed. The request interceptor
records unexpected transport errors at lines 156–171; the final assertion is
why the suite fails despite its passing individual tests. This file and the
Recruitment decision server were not changed by this task.

The browser evidence helper retains artifacts on an individual failed test,
but those tests had all passed before the suite hook failed. Consequently it
did not retain a failure screenshot/network/identity bundle for this hook.
The full JSON, full log and test backend log are retained; proving the cause
needs separate diagnostic work rather than a timeout, retry or whitelist.
No repair outside Doctor Visits was attempted and the full run was not
repeated merely to obtain a green result.

The Doctor Visits real-screen journey and strengthened audit-rename checks
passed within the full run. All numeric limits and the Company Forms manifest
pass, but the **overall closing gate remains failed**.

Evidence: `generated-artifacts/doctor-visits-full.json`,
`generated-artifacts/doctor-visits-full.log`,
`generated-artifacts/doctor-visits-named-gate.txt`,
`generated-artifacts/doctor-visits-manifest-gate.txt`,
`generated-artifacts/doctor-visits-types.json` and `test-logs/backend.log`.

No known-failure, pending, diagnostic or manifest baseline was widened. No
timeouts, retries or serialization settings were changed. Two focused test
assertions were corrected for the real four-action initial audit capture and
the new attachment-dialog upload control; the corrected journeys passed.

## Changed files

| File | One-line change |
|---|---|
| `client/src/modules/vessel/VesselModule_v2.tsx` | Renames only the visible Vessel tab. |
| `client/src/modules/vessel/components/OnboardMedical.tsx` | Adds compact icon actions, chevrons and attachment viewing while retaining the visit editor and authority checks. |
| `client/src/modules/crew-pool/CrewInfoForm_v2.tsx` | Matches F2's compact details/actions while retaining inline editing and its attachment dialog. |
| `client/src/modules/admin/AccessControlPage.tsx` | Renames Office-facing explanatory text without changing resource matching or restrictions. |
| `migrations/0288_doctor_visits_display_label.sql` | Idempotently changes the existing resource display label without changing keys or grants. |
| `scripts/onboard-medical-access-report.mjs` | Uses Doctor Visits in human-facing report labels/flags and exposes the retained resource key. |
| `scripts/prepare-medical-standard-test-pack.mjs` | Resolves fixture grants by stable resource key independently of their display name. |
| `scripts/prepare-onboard-medical-persona-fixtures.mjs` | Applies the same lookup compatibility to the earlier manual fixture preparer. |
| `tests/integration/access-control-management.test.ts` | Extends existing coverage to prove actual clinical rename idempotence, old/new label capture and unchanged grants/history. |
| `tests/integration/onboard-medical-browser.test.ts` | Exercises the attachment dialog and compact row expansion through the real screen. |
| `tests/unit/access-control-panels.test.tsx` | Uses the new display label while retaining the old internal key and action assertions. |
| `tests/unit/onboard-medical-access-report.test.ts` | Checks renamed output and the unchanged resource key. |
| `docs/production-checklist.md` | Renames the mandatory per-tenant grant step. |
| `docs/release-readiness-second.md` | Adds a later-release naming/grant note without extending the frozen release. |
| `docs/testing-guide.md` | Uses Doctor Visits, row chevrons and paperclip-count instructions. |
| `docs/onboard-medical-persona-fixtures.json` | Separates current display labels from stable keys and registers the single new fixture attachment. |
| `docs/vessel-onboard-medical.md` | Updates operator/client-facing module and release wording. |
| `docs/crew-database-write-hardening.md` | Updates the later Medical split outline's live module name. |
| `docs/onboard-medical-field-parity.md` | Updates the live screen name and links the subsequent compact-layout change. |
| `docs/onboard-medical-persona-repair.md` | Updates live UI wording while explicitly retaining historical fixture identities and clinical markers. |
| `docs/doctor-visits-compact-layout.md` | Records preflight, migration/audit evidence, screenshots, writes, gates and the complete file inventory. |
