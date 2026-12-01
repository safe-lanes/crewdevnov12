# Doctor Visits — vessel personas and office permission display

The current display name is **Doctor Visits**. Stored fixture role names,
clinical test markers, historical screenshots and the internal permission key
below are retained exactly; they are not instructions to rename stored facts.

## Scope and diagnosis

This repair changes the developer switcher and permission presentation, not
production authentication, medical authority or existing assignments/grants.

The old **Vessel quick choices → Vessel User → vessel 04** offered an arbitrary
fleet vessel while selecting master user **8** (Vessel Admin selected **7**).
Both users have `vessel_ids = NULL`. Their IDs are valid integers: they do
**not** fail integer validation. The displayed selection was misleading:

1. Quick choices loaded the entire fleet instead of that user's assignments.
2. The browser's `myVessels` remained the user's empty array, even when a
   separate selected `vessel` was saved. The empty array took precedence.
3. The server re-resolved the real master user and performed the authoritative
   master-user vessel lookup. It correctly replaced any claimed vessel scope
   with the empty persisted scope.

Accepting the clicked vessel as authority would have widened access. Instead,
the developer-only picker now calls the same repository vessel resolver as
production authentication and offers only its returned assignments. The
browser no longer fetches fleet vessels for quick choices. Unassigned users
remain visible but disabled, with **“No vessel assigned to this user.”**
Custom-role Ship users, including the registered fixture below, can be
selected by actual user and assigned vessel. An unassigned selected vessel
cannot be saved by the switcher.

### Could earlier vessel-user switcher tests ever have worked?

**Yes.** Tests with a real persisted Ship master user and stored vessel
assignment could and did work. The Doctor Visits real-screen integration
test explicitly inserts its isolated Ship user, decimal-CSV vessel assignment
and current onboard crew assignment before using the real switcher.
What could **not** work was using unassigned users 7/8 and expecting an
arbitrary quick-choice click to grant a vessel. A visible client label alone
was never proof of server-recognised scope.

## Production lookup logging — report only

Production lookup exceptions are **already logged**, not silently swallowed:
`server/middleware/authMiddleware.ts:117–126` calls
`findVesselUuidsByUserId`, logs
`[authMiddleware] vessel scope lookup failed:` with the error, then fails closed
to an empty vessel list.

An absent user, NULL/empty `vessel_ids`, or IDs matching no vessel return an
empty list normally and **do not produce that error log**
(`server/v2/masters/repositories/mastersRepository.ts:526–553`).
Recommendation only: add a rate-limited structured warning for an authenticated
Ship user whose stored scope resolves empty, identifying the master user and
tenant without tokens or clinical information; retain fail-closed behavior.
Neither the middleware nor production sign-in was changed.

## Office roles: presentation and operator report

For a selected role not classified Ship/Vessel, the **Doctor Visits** grid
row is grey and all five checkboxes are disabled. Existing checked grants
stay visible and are preserved when unrelated rights are saved. The row is
keyboard-focusable and exposes:

> Applies to vessel roles only. Office users manage doctor visits in the Crew Database.

The server already refuses Office use of the new routes, even if granted.
This repair does not introduce a new server authorization rule.

The read-only production access report now includes `officeRoleGrants` and a
plain review flag. It does not alter these grants or count them as vessel
recording readiness. It is included automatically in both the Crew Database
report and the combined Recruitment production access report.

Development already had these Office grants before this task; **all were
retained unchanged**, each with View/Create/Edit/Delete:

| Role | Role UUID | Existing grant UUID |
|---|---|---|
| Crewing Executive | `408d6fb4-1d0f-11f1-925d-5419ffd80f01` | `68456101-6c52-4360-8bca-193da30c81a9` |
| Crewing Manager | `408d9fe9-1d0f-11f1-925d-5419ffd80f01` | `023bbe7a-e26c-41de-9674-989b2918cbd2` |

## Registered main-preview fixtures and development writes

The authoritative retained fixture register is
[`onboard-medical-persona-fixtures.json`](onboard-medical-persona-fixtures.json).
This is deliberate main-preview acceptance data, not an automated test seed.

The fixture provisioner requires explicit `--prepare`, checks the registered
development database identity, verifies the allowlisted TEST ONLY vessel and
its actual onboard fixture crew, and refuses nonfixture occupants or an
unexpected existing fixture record. It never overwrites or deletes a row.

New rows provisioned:

| Table | Identity | Purpose |
|---|---|---|
| `adm_rolemaster_ac` | `a4800000-0000-4000-8000-000000000002` | Ship-classified **TEST ONLY Onboard Medical Vessel** |
| `master_users` | ID `480001`, UUID `a4800000-0000-4000-8000-000000000003` | **TEST ONLY Vessel Admin**, designation **TEST ONLY Master**, persisted vessel IDs `2387` |
| `adm_roleaccess_ac` | `a4800000-0000-4000-8000-000000000011` | New fixture role only: Vessel View |
| `adm_roleaccess_ac` | `a4800000-0000-4000-8000-000000000012` | New fixture role only: Vessel Database View |
| `adm_roleaccess_ac` | `a4800000-0000-4000-8000-000000000013` | New fixture role only: Planning View |
| `adm_roleaccess_ac` | `a4800000-0000-4000-8000-000000000014` | New fixture role only: Doctor Visits View/Create/Edit/Delete |

Reused, **not inserted or modified**:

- Registered fixture vessel **TEST ONLY PDF layout review**,
  `a4120000-0000-4000-8000-000000000001` (master ID 2387).
- Crew **TEST ONLY PDF Layout Seafarer**, employee `PDF-LAYOUT-412`,
  `a4120000-0000-4000-8000-000000000004`.
- Current OnBoard assignment
  `a4120000-0000-4000-8000-000000000005`, sign-on 2026-10-01, no sign-off.

Only one vessel role is needed for this acceptance journey. No separate Master
or additional vessel persona was provisioned. No vessel containing nonfixture
crew was assigned. Users 7/8 and every pre-existing user, assignment and role
grant were left unchanged. The new medical grant belongs **only** to the new
fixture role.

The main-preview journey inserted one `crew_doctor_visits` row,
`18b5f450-0c0f-4a8a-a4b2-9ba3ff16685d`, at **2026-11-30T13:52:19.628Z**.
Its reason is **TEST ONLY Onboard Medical persona acceptance 2026-11-30**.
Origin, recorder, vessel and assignment were captured by the server from the
new fixture user and the reused onboard assignment, not submitted by the
browser. No attachments were created.

**Total development writes: seven inserted rows; zero existing-row updates
or deletions.** No vessel, crew or crew assignment was inserted. The user's
`vessel_ids='2387'` is part of the new master-user insert, not a change to
any existing assignment.

A read-only comparison across **all 295 public tables**, against the snapshot
before this task's first write, found **16,549 → 16,556 rows**. After excluding
only these seven registered new rows, all pre-existing row fingerprints and
counts matched. In particular users 7/8, all other users and grants, the reused
crew/vessel and every assignment were unchanged. Evidence:
`generated-artifacts/medical-persona-development-write-check.json`.

No production database was queried or changed. All automated test fixtures
and cleanup writes use the isolated test database.

### Later removal

Use the register's exact IDs, not broad TEST-name deletions. Review/remove the
acceptance doctor visit and any dependent attachments first, then the four
registered grant rows, fixture user and fixture role. **Do not remove** the
reused vessel, crew or assignment, or change any pre-existing grant. Cleanup
is not performed by this task.

## Changes and commits

Implementation commit: `f76f7e7428256c05cf905f7b2b3aff0b1f757c5b`.
Browser selector correction: `dec925e24528a48bc1bf4c33c5b0c9d3bace5d37`
(`tests/integration/onboard-medical-browser.test.ts` only).
Saved-label compatibility: `e428279bb5ce1e8999254d2b435dd5e52055cd41`
(`client/src/lib/devPersona.ts` and
`tests/unit/development-persona-client.test.tsx` only).

| Changed file | One-line change |
|---|---|
| `client/src/components/Navbar/DevPersonaSwitcher.tsx` | Lists actual assigned Ship users/vessels; disables unassigned choices and removes fleet-wide vessel choices. |
| `client/src/lib/devPersona.ts` | Refuses unassigned selected vessels, removes arbitrary token/profile fallbacks and discards old unsupported stored vessel labels. |
| `client/src/modules/admin/AccessControlPage.tsx` | Disables and explains the vessel-only medical row for Office while preserving existing grants. |
| `server/development/personas.ts` | Uses the existing production repository vessel lookup for the developer picker. |
| `scripts/onboard-medical-access-report.mjs` | Reports Office medical grants without granting, removing or counting them as vessel authority. |
| `scripts/prepare-onboard-medical-persona-fixtures.mjs` | Explicit, idempotent, guarded retained fixture provisioning; no existing-row updates. |
| `docs/onboard-medical-persona-fixtures.json` | Registers all new role/user/grant identities and reused fixture subjects for later identification/removal. |
| `tests/unit/development-persona-client.test.tsx` | Verifies assignment-only choices, disabled unassigned users and rejection of arbitrary vessel selection. |
| `tests/unit/development-persona-server.test.ts` | Proves the picker uses the same persisted vessel resolver as authenticated requests. |
| `tests/unit/access-control-panels.test.tsx` | Verifies Office disabling/preservation and normal Ship editing. |
| `tests/unit/onboard-medical-access-report.test.ts` | Verifies Office-grant flags, read-only queries and no false vessel recording readiness. |
| `tests/integration/onboard-medical-browser.test.ts` | Scopes actual-person selection to All master users now that assigned Ship users also appear in quick choices. |
| `docs/onboard-medical-persona-repair.md` | This diagnosis, changed-file list, data-write ledger and closing evidence. |

No production-authentication, approval-engine, medical-route, baseline,
manifest, timeout, retry, serialization or database-migration change.

## Verification results

Initial focused regression run: **4 files, 53 passed, 0 failed, 0 skipped**.
Final **normal, unmodified `npm test`**, with `fileParallelism: false` unchanged,
ran against source-stable HEAD
`e428279bb5ce1e8999254d2b435dd5e52055cd41`:

- **296 test files; 3,418 passed / 161 failed / 67 pending (skipped)**.
- All 161 failures and 67 pending names belong to the unchanged known baseline.
- The medical browser journey and all nine developer-persona client cases
  passed, including old saved-label sanitization and production exclusion.
- Both Company Forms combined-grid browser journeys passed.
- Duration **836.35 seconds**, started **2026-11-30 14:05:23 UTC**.

Exact closing-gate output:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

`npm test` itself exits 1 because the accepted known failures still exist;
both named-baseline and full-run manifest scripts exit 0. The dedicated or
focused results did not override any full-run failure. Evidence:
`generated-artifacts/medical-persona-full-final.log`,
`medical-persona-full-final.json`, `medical-persona-final-named-gate.txt`
and `medical-persona-final-manifest-gate.txt`.

Actual final application-code compiler run, at
`e428279bb5ce1e8999254d2b435dd5e52055cd41`:

```text
PASS TypeScript named baseline: 212 diagnostics, 0 unknown; limit 212.
```

The read-only compiler-host comparison used the pre-task HEAD
`e924b8542d89ad2017a3083f4acd673f55899d01`: baseline 212, current 212, introduced
diagnostics `[]`. Evidence:
`generated-artifacts/medical-persona-types-final.json` and
`generated-artifacts/medical-persona-types-final-gate.txt`.
Only documentation/fixture registration will change after this source check.

The final development write comparison after the full run, at
**2026-11-30T14:19:41.891Z**, still found exactly the seven registered inserts
and no changed/deleted pre-existing row across all 295 public tables.
No automated-test fixture escaped into development.

The final closing commit changes only this report and the fixture register's
recorded visit identity. Its HEAD and subsequent backend start time are
reported in the completion response, with runtime attestation saved to
`generated-artifacts/medical-persona-runtime-final.json`.

The first full run caught an existing medical browser selector matching both
the new quick-choice summary and its old All master users role summary.
Failure evidence confirmed a Playwright **strict-mode ambiguity**, before any
medical request, not a scope/recording regression:
`generated-artifacts/browser-failures/2026-11-30T13-56-56-743Z-3e241aed/`.
The separate selector-only commit above retains the full real-screen
create/edit/attachment/office-read/delete assertions. It adds no retry,
timeout, mock or baseline exception. The final normal full run follows that
repair; the earlier run is not accepted as gate clearance.

That exploratory full run finished with **3,416 passed / 163 failed / 67
pending**. The manifest passed at 113 files / 828 tests. The named gate
correctly refused two names: the ambiguous medical browser selector and the
new saved-label compatibility test. The latter was added while that run was
already in progress and observed the earlier unsanitized module; this run
therefore mixed edited test sources with already transformed application
modules and is **not evidence for a single immutable HEAD**. Only the
subsequent normal run, started after all application and test edits were
committed at `e428279bb5ce1e8999254d2b435dd5e52055cd41`, is used for closure.
No baseline name or ceiling was altered.

### Main preview, not the isolated backend

The real quick-choice UI selected **TEST ONLY Vessel Admin** and its stored
fixture vessel on the main proxied application. The server returned the current
fixture crew and accepted the fixture visit. The browser then switched to
existing Office master user **3** and displayed the same unique visit in
Crew Database Part F, including the frozen recorder and designation.
There were no route mocks, scope overrides, direct SQL visit inserts, or
temporary grants for an existing role.

Screenshots supplied with this report:

- `generated-artifacts/medical-persona-onboard-main.png` — Doctor Visits (historical label in screenshot)
  beside Planning, with the newly recorded visit.
- `generated-artifacts/medical-persona-office-part-f.png` — existing Office
  user, Part F2, showing the same complaint, date and captured recorder.

The acceptance driver initially had three selector errors: matching a
visual space before the role-label dot that was absent from DOM text, using
the wrong crew deep-link parameters, and reading an input's value as a text
node. Each was diagnosed from the saved DOM/network evidence and corrected in
the ignored acceptance driver only. No product repair, test timeout increase,
retry setting, or extra visit insertion resulted. The successful journey reused
the single visit already created. Earlier evidence is retained under
`generated-artifacts/medical-persona-main-preview-{first,second,third}.json`;
the successful result is `medical-persona-main-preview.json`.

The screenshot service's fresh unauthenticated context does not select a
developer persona. The feature screenshots above were captured by real
Chromium interactions with the main preview and its normal developer switcher,
not by bypassing server authorization.
