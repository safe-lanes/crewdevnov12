# Vessel Onboard Medical — implementation and release record

**Current policy update — 1 December 2026:** Office users with explicit Vessel
View and Onboard Medical View can now read the tab. Only medical mutations
remain vessel-only. Existing grants are preserved; new grants still default
off. The historical initial-release description below predates that change.
See [field parity and test pack](onboard-medical-field-parity.md) for the current
field inventory and [testing guide](testing-guide.md) for registered personas.

## Preflight — 30 November 2026

Baseline: `9ffe850d4d296ed3038b4cf69532233914092596`.
Read-only development assessment; production was not queried.

- Standard Form inventory: Crew Appraisal 8 versions; Promotion Review 30;
  Rating Appraisal 0; Debriefing 2; Interview 6; Briefing 5. Drafts and
  released versions were included (51 total). No structured Standard Form
  section names a vessel-classified responsible role, Master, Chief Officer,
  Chief Engineer, Ship or Vessel role, or requires a vessel-management
  signature. Template/version responsibility configuration was also checked.
  Dynamic Company Forms are separate: their vessel signatures are unchanged.
- 26 current non-deleted OnBoard assignments without sign-off: all have ISO
  sign-on dates, and no crew member has two such current assignments.
- 25 non-deleted doctor visits exist; one has no visit date. An undated visit
  cannot establish a current-assignment relationship and is excluded from the
  new ship route, not altered. Existing visit origins are unverified; no
  historical actor or origin is backfilled.
- No existing grant changes are needed or authorised. A new resource starts
  denied, including for administrators. Existing Crew Database vessel writes
  remain closed. Own-vessel authority comes from the persisted master user,
  never browser vessel text or submitted scope.
- All 7 Ship and 19 Office master users in development have user UUID, full
  name and designation populated. The operator report separately flags missing
  recorder facts in production for review before release: onboard creation
  requires all three, and new Office recorder capture requires its real UUID.
  Stop for unexpected legitimate recording loss rather than inventing actor
  facts or falling back to the browser.
- A development snapshot was taken before changes: 295 tables / 16,421 rows.
  Schema and menu registration effects will be enumerated separately from
  operational data changes.

The new permission gates the new Vessel tab and its routes. **Existing Crew
Database reads are unchanged**; this is not a new comprehensive medical-read
boundary over old Crew Database endpoints. The read/link inventory below is
report-only, and per-part Crew Database read design remains a later stage.

## Mandatory deployment sequence — each tenant

Ship this feature in the **same release** as the Crew Database vessel-write
closure. Do not release the closure alone.

1. Confirm with the client which vessel roles record medical care under its
   procedures — commonly the Master and a designated medical officer.
2. Apply missing migrations using the tenant's migration ledger. New rights
   remain off; deployment does not grant them automatically.
3. Before deployment where the resource can already be registered, or
   **immediately after deployment**, the client's authorised administrator
   must grant **Vessel → Onboard Medical** View and the appropriate
   Create/Edit/Delete rights to those confirmed vessel roles. This is a
   required deployment step, not an optional later configuration.
4. Run the read-only production access check separately for each tenant.
   Review its Onboard Medical grant section; a tenant with no eligible vessel
   role granted View and Create is not ready for onboard recording. Also
   review partial grants and Standard Form responsibility warnings.
5. Sign in through the parent application as a vessel user holding the grant.
   On a **designated test vessel or isolated fixture, not real crew**, record
   a test doctor visit for an onboard test seafarer. Confirm the same visit
   appears in Crew Database Part F for an authorised Office user, with the
   server-frozen onboard recorder stamp. Verify cross-vessel refusal.
6. Confirm developer-only controls are absent in production. Do not enable an
   anonymous bypass to perform these checks.

Until step 3 is complete, **no ship can record doctor visits**. Office users
continue through Crew Database under their existing rights.

## Client-facing release note

Onboard doctor-visit recording moves from the crew record to the new
**Vessel → Onboard Medical** tab. Your client's administrator must enable it
for the vessel roles authorised by your medical-care procedures. It is off
by default for every role. Office users continue using Crew Database Part F;
both screens use the same medical records, with no copying or synchronisation.

## Scope and safeguards

The ship can read only current-assignment visits for current onboard crew on
its authorised vessel. Office-origin and legacy-unverified visits are
read-only on the ship. Only onboard-origin visits linked to that assignment
can be edited or removed there. Attachments use the same boundary.
Undated legacy visits remain available to authorised Office readers but
cannot be safely included in a date-bounded ship list.

No Crew Database reads, existing Vessel links, Standard Form workflows,
approval engine, Part H, or Stage 2 part rows are changed by this task.

## Vessel crew-list links and disclosures — unchanged

The actual current Ship rendering, rather than the earlier scope report, is
the authority for this inventory:

| Control | Current destination/behaviour |
|---|---|
| Crew-list eye icon | Hidden for Ship users (`!isShipUser`). For Office users it opens the shared Crew Database profile dialog. The Officer Matrix eye has the same Ship exclusion. No change here. |
| Underlined “Doc. Expiring” count | HoverCard with document names, expiry dates and status, not a navigation link or file-download action. |
| Medical-expiring date | Coloured summary date, not a clickable link. |
| Appraisal Add / existing appraisal | Existing appraisal form or its existing view, subject to the existing rank/action checks; not the new medical route. |
| Handover Add / View | Existing handover attachment dialog, subject to the existing rank/action checks. |
| Company Forms action | Existing assignment-pinned Company Forms dialog and lifecycle; no new access is conferred here. |
| Planning onboard / reliever names | Existing onboard/relief editing dialogs in Planning, not Crew Database medical entry. |
| Group Sign On / export and archive controls | Existing Vessel operations; their existing category/right conditions are unchanged. |

The earlier statement that the eye “opens Crew Database” describes its
handler, not availability to Ship users: the current UI hides it. Do not
claim that every underlined summary opens a crew record.

## Migration and rollback

`0287_vessel_onboard_medical.sql` adds seven nullable provenance/link fields to
the existing doctor-visit table and one uniquely routed menu resource. It
does not rewrite visits or insert any role grants. Its initial test startup
found that menu routes are unique; both ledgers confirmed it had **not**
applied before the route was corrected to `/vessel/onboard-medical`.

Run the following **read-only query separately on each tenant database**:

```sql
SELECT filename, applied_at
FROM schema_migrations
ORDER BY filename;
```

The runner applies only ledger-missing migrations. Never delete ledger rows
or clinical data to simulate rollback. Preserve the new attribution columns
and visits on rollback; removing them loses facts. Disable the new resource
if necessary, and coordinate an alternative medical-recording procedure
with the client rather than reopening Crew Database vessel writes.

## Reviewable implementation steps

| Step | Commit | Changed file | Purpose |
|---|---|---|---|
| 1 | `40a9f5094` | `docs/vessel-onboard-medical.md` | Read-only preflight, tenant enablement, release coupling and operator instructions |
| 2 | `22e119ce8` | `migrations/0287_vessel_onboard_medical.sql` | Default-denied menu and seven nullable provenance fields |
| 2 | `22e119ce8` | `shared/v2/crew-pool/schema.ts` | Map the existing visit table's new fields |
| 3 | `72e0fd7d2` | `migrations/0287_vessel_onboard_medical.sql` | Correct the unique menu route before either ledger recorded it |
| 3 | `72e0fd7d2` | `server/v2/vessel/onboardMedical.ts` | Narrow authorised ship route family, current assignment filtering, frozen actors, attachment ownership and safe bytes |
| 3 | `72e0fd7d2` | `server/v2/vessel/routes.ts` | Mount the new route without changing existing Vessel operations |
| 3 | `72e0fd7d2` | `server/v2/crew-pool/utils/visitProvenance.ts` | Strip immutable creation facts from incoming changes |
| 3 | `72e0fd7d2` | `server/v2/crew-pool/controllers/crewMedicalController.ts` | Resolve new Office visit recorder from the authenticated master user |
| 3 | `72e0fd7d2` | `server/v2/crew-pool/services/crewMedicalService.ts` | Mark new Office-origin records without trusting browser provenance |
| 3 | `72e0fd7d2` | `server/v2/crew-pool/repositories/crewMedicalRepository.ts` | Preserve creation facts across existing Office updates |
| 4 | `8fa1c7c09` | `client/src/modules/vessel/components/OnboardMedical.tsx` | Crew/visit editor, matching action controls, authenticated files and confirmation dialogs |
| 4 | `8fa1c7c09` | `client/src/modules/vessel/VesselModule_v2.tsx` | Explicit-grant-only tab alongside existing Vessel tabs |
| 4 | `8fa1c7c09` | `client/src/modules/crew-pool/CrewInfoForm_v2.tsx` | Display recorder provenance in Part F |
| 4 | `8fa1c7c09` | `client/src/modules/crew-pool/mappers/v2ToLegacyMapper.ts` | Preserve provenance through the Office form's legacy view model |
| 5 | `ee7a4049e` | `tests/integration/onboard-medical-access.test.ts` | Twelve isolated route, action, ownership, date, attachment and sign-off checks |
| 5 | `ee7a4049e` | `tests/integration/onboard-medical-browser.test.ts` | Developer-switcher journey with actual persistence and Office visibility |
| 6 | `780a11a2b` | `scripts/onboard-medical-access-report.mjs` | Read-only per-tenant grant readiness and full Standard Form version/section inventory |
| 6 | `780a11a2b` | `scripts/onboard-medical-access-report.d.mts` | Type declaration for the report helper |
| 6 | `780a11a2b` | `scripts/crew-database-production-access-check.mjs` | Include Onboard Medical in standalone and integrated operator reports |
| 6 | `780a11a2b` | `docs/production-checklist.md` | Mandatory tenant role grants and designated-test-vessel check |
| 6 | `780a11a2b` | `docs/vessel-onboard-medical.md` | Link inventory, rollback and client-facing release note |
| Presentation follow-up | `d4e0449ef` | `client/src/modules/vessel/components/OnboardMedical.tsx` | Distinguish proven Office origin from unverified legacy origin |
| Presentation follow-up | `d4e0449ef` | `client/src/modules/crew-pool/CrewInfoForm_v2.tsx` | Same Office/legacy distinction in Part F |
| Presentation follow-up | `d4e0449ef` | `server/v2/vessel/onboardMedical.ts` | Make the current assignment-period upper date explicitly UTC |
| Presentation follow-up | `d4e0449ef` | `tests/integration/onboard-medical-browser.test.ts` | Exercise Office read-only records, attachment upload and confirmed visit removal |
| Presentation follow-up | `d4e0449ef` | `docs/vessel-onboard-medical.md` | Record changed files, data effects and verification scope |

Verification follow-up — commit `ee2a1e7b7`:

- `scripts/onboard-medical-access-report.mjs` — flag incomplete recorder facts
  for users with recording grants; inspect legacy as well as structured
  Standard Form responsibility configuration.
- `scripts/crew-database-production-access-check.mjs` — surface those
  responsibilities/recorder gaps as stop-for-review conditions.
- `tests/integration/onboard-medical-browser.test.ts` — scope the attachment
  assertion to its visit and close the full-screen Office record before
  switching back to the vessel user.
- `tests/integration/api/profile-record-ownership.test.ts` — supply a real
  synthetic Office master user and role to the controller fixture; keep
  ownership checks and additionally assert server-captured recorder facts.
- `docs/vessel-onboard-medical.md` — complete all 51 version entries and
  record the failed-run evidence and final gate results.

The final presentation follow-up changes the two medical displays and browser
test: distinguish proven Office records from unverified legacy records, and
exercise attachment addition and confirmed removal on the real screen.
No baseline/manifest exceptions, retries, timeout increases or serialisation
changes are introduced.

## Development-data effects

The approved migration was applied automatically by the main backend:

- Seven nullable columns added to `crew_doctor_visits`.
- One menu row inserted in `adm_menumaster_ac`.
- One applied-migration row inserted in `schema_migrations`.
- **No role grants and no clinical record or attachment writes.**

The read-only before/after snapshots cover 295 tables: 16,421 → 16,423 rows.
Only the menu, migration ledger and doctor-visit fingerprints changed.
Projecting the original doctor-visit columns reproduces the exact original
fingerprint for all 25 records; all seven new fields remain NULL in
development. All other 292 table fingerprints are unchanged.

All fixture writes occurred in the separately verified TEST database/private
schemas. The preliminary full run was stopped to correct Office-origin
presentation before final verification; the verified TEST database was
recreated with its existing guarded reset script so interrupted fixtures
could not contaminate the closing run. No production query was run.

## Verification record

Focused verification before the presentation follow-up passed 13/13 tests.
After the fixture/selector repairs below, the complete real-screen journey
passed in **14.269 seconds**: actual developer switcher → onboard create/edit
and attachment upload → Office Part F sees the same visit and original
recorder → return to ship and confirm visit removal.
The preliminary interrupted full run is not gate evidence.

### Final normal full run — application and verification commit `ee2a1e7b7`

Command: **`npm test`**, unchanged configuration. Report:
`generated-artifacts/onboard-medical-full-final.json`.

**3,412 passed / 161 failed / 67 pending**, across 295 test files.
All **12** new route/integration checks and the **one** new real-browser
journey passed inside this full run. Both existing combined-grid browser
tests also passed. No baseline/manifest changes were made.

Exact closing-gate output:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
PASS TypeScript named baseline: 212 diagnostics, 0 unknown; limit 212.
```

The TypeScript measurement is the actual compiler run described below, not
a count inferred from tests. Only this report changed after the final full
run. The final documentation commit and the subsequent main-backend restart
time are reported in the completion response.

The four pure operator-report checks also passed: enabled role readiness,
legacy responsibility detection without confusing subject-rank/course
wording, incomplete recorder facts, and default-off grants. A real read-only
development report confirmed 0 recorder gaps, 0 Standard Form responsibility
flags, and **0 enabled vessel roles**, correctly requiring tenant enablement.

The signed-in journey was verified against the isolated test backend,
not by granting main-preview roles or entering development medical records.

The first **completed normal `npm test`** reported **3,410 passed / 163
failed / 67 pending**. The named gate correctly refused it, naming two
additional failures; neither became an exception:

1. The new Onboard Medical browser test matched the uploaded filename in
   both the real attachment button and the success toast. Captured network
   evidence showed POST attachment **201** and refreshed GET **200**.
   The assertion now targets the visit's attachment button.
2. `tests/integration/api/profile-record-ownership.test.ts :: 'Doctor visit'
   ownership creation still sets the normal owner` called the controller
   without an authenticated identity. The fixture now supplies an isolated
   persisted Office user/role; server identity requirements are not bypassed.

That completed full run's manifest output was:

```text
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

A subsequent focused check passed 66 tests but exposed the browser journey
trying to click the header's developer switcher behind the full-screen
Office crew record. Its DOM and request timeline showed Part F already
loaded and the correct shared recorder stamp visible; no medical request
was pending for the remaining wait. The test now closes the record first.
No timeout or product change was made for either browser-test repair.
Failure-only evidence is retained under
`generated-artifacts/browser-failures/2026-11-30T12-32-35-184Z-deefc132/`
and `generated-artifacts/browser-failures/2026-11-30T12-45-06-938Z-b9416330/`.

An actual compiler comparison of final application sources at
`d4e0449ef19f476888b9c8d03d0fbecc6a89b344` reported **212 diagnostics,
0 introduced**. Later verification changes are outside the TypeScript
project inputs (tests, operator scripts and this report); no application
source changed afterwards. The ceiling remains **212**.

## Standard Form version inventory

Every version below was included in the read-only check, including drafts.
**Result for each: no configured vessel-role section responsibility.**
Briefing and Debriefing use structured section responsibility records.
Appraisal/Promotion legacy configuration was also inspected; Appraisal's
`primaryAppraiser` was empty in all eight versions. Promotion references to
Master/Chief Officer/Chief Engineer describe the subject rank, course
requirements or assessment wording, not an assigned responsible party.
No form configuration was changed. Rating Appraisal has no stored version.
The operator script emits the full version/section responsibility inventory
again against each actual tenant; development is not production clearance.

| Form | Version | State | Version UUID |
|---|---|---|---|
| Crew Appraisal | 01 | draft | `0560fdee-b13f-4685-8fc7-e766cacb7893` |
| Crew Appraisal | 01 | released | `547e47c4-d499-45b6-84d4-7278e2e3435f` |
| Crew Appraisal | 01 | released | `66b509f5-7737-4ac7-8ff9-72896f1b91be` |
| Crew Appraisal | 01 | released | `bc2ddda7-c2ad-4a43-a18d-bfd12047c383` |
| Crew Appraisal | 01 | released | `e54114f1-c7b1-4a7f-b564-174d2e37aacf` |
| Crew Appraisal | 02 | released | `063e2175-3883-4e53-9718-1710ef2b2c97` |
| Crew Appraisal | 02 | released | `423292ab-7147-4a28-a895-b5ee8dd86363` |
| Crew Appraisal | 02 | released | `d0373db4-9f1a-43e0-b808-e900f4cc735a` |
| Crew Briefing | 01 | draft | `2a339f64-6015-42c4-993a-db091704368a` |
| Crew Briefing | 01 | draft | `3c8de738-a66f-4234-a6c4-e62c3658c3a6` |
| Crew Briefing | 01 | released | `32ce7af2-3613-4e4c-9987-1931b8cb0e8a` |
| Crew Briefing | 01 | released | `a02afedd-777b-4915-93c7-90a45d9257bb` |
| Crew Briefing | 02 | released | `1fd7b390-defe-49d2-8d2d-fde6eca92584` |
| Crew Debriefing | 01 | released | `a8b3ed3b-5659-4e43-bd8d-8ff524a4d312` |
| Crew Debriefing | 02 | draft | `ba3cd485-c336-4433-8dd7-6b8afafd6ac3` |
| Crew Interview | 01 | released | `07bc12fd-3c5d-4a70-9d8b-eba2456c2ea0` |
| Crew Interview | 01 | released | `ee62e559-440d-4e43-962a-585aabadb345` |
| Crew Interview | 02 | draft | `2ac96d1f-34e5-49b5-b788-e809678825c9` |
| Crew Interview | 02 | draft | `66058259-35e5-4279-bb55-f4ee17775220` |
| Crew Interview | 02 | draft | `8962381b-6805-4c2e-b05c-3b85d49ff9cf` |
| Crew Interview | 02 | draft | `d1371784-58cd-4da9-889b-78705e31afcd` |
| Promotion Review | 01 | released | `179239ce-9754-46ec-a624-178ae92a43ac` |
| Promotion Review | 01 | released | `780fa555-a939-472d-964d-47387c403600` |
| Promotion Review | 01 | released | `84f8c597-ccf2-4168-9474-1ecf7e36036f` |
| Promotion Review | 01 | released | `a09741c5-b70b-458a-9a2a-dd5dc25415e9` |
| Promotion Review | 01 | released | `b7a59dba-ce51-4140-8e69-31763c03fb73` |
| Promotion Review | 01 | released | `c7b29be8-7bef-4597-ad65-7c415b12311a` |
| Promotion Review | 01 | released | `d62de1ea-2a57-4e17-8dd3-b09c5207dc5e` |
| Promotion Review | 01 | released | `e5dbd25a-f62c-4f17-b4ac-da5f4d431a9d` |
| Promotion Review | 01 | released | `eb3092c6-d5bb-4b16-bfb9-f5ff32315367` |
| Promotion Review | 02 | released | `0e37bdb0-57c9-43ed-b268-a143e3d0f44e` |
| Promotion Review | 02 | released | `489370e6-81e4-4204-99cf-0000a9cebda2` |
| Promotion Review | 02 | released | `ab93be16-f452-4115-9dd5-5421943231ad` |
| Promotion Review | 02 | released | `af142548-85a4-4b38-bfb4-cf9fc40d59a5` |
| Promotion Review | 02 | released | `ce5723f1-d8f5-4f2b-9fa1-a12e9d391a3d` |
| Promotion Review | 03 | draft | `5745effc-f35e-4b80-95ae-079b3d3ae684` |
| Promotion Review | 03 | released | `9eaf06a5-2c54-4836-b9ab-1549bf09cbf6` |
| Promotion Review | 03 | released | `e7bf71ab-7dad-4013-9ae8-f0f91f308295` |
| Promotion Review | 04 | released | `669409e6-ea4e-448d-9977-e65880cced6d` |
| Promotion Review | 04 | released | `cf8b8725-31ee-4bc0-83c9-f1432f53db2d` |
| Promotion Review | 05 | released | `219f6062-3c56-4c93-a95f-bcbee920bc85` |
| Promotion Review | 05 | released | `e42ba772-eda3-4706-ac33-6f13e92e690a` |
| Promotion Review | 06 | released | `3d1a49a7-a7b2-43b2-8afc-40f64f3c13e6` |
| Promotion Review | 06 | released | `c7a08887-4f44-4079-ad5b-71f90205ce7b` |
| Promotion Review | 07 | released | `3e1dff48-421d-48e9-aaea-607a3501a52d` |
| Promotion Review | 07 | released | `e91bd3a5-67be-46ff-a448-204f1df34e6b` |
| Promotion Review | 08 | released | `349e9ba4-61c3-4294-aa67-34bdee4022d4` |
| Promotion Review | 08 | released | `a84b9960-1bd4-4502-9767-e6c01959dd35` |
| Promotion Review | 09 | released | `aea84765-034c-4b6f-8a45-7f4e10e75962` |
| Promotion Review | 09 | released | `bc0b2ed2-29bb-4879-9d36-227392df4b43` |
| Promotion Review | 10 | released | `8b3cac4f-0504-45e6-b177-ed8356ac149c` |
