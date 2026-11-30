# Vessel Onboard Medical — implementation and release record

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
- A development snapshot was taken before changes: 295 tables / 16,421 rows.
  Schema and menu registration effects will be enumerated separately from
  operational data changes.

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

Focused verification before the presentation follow-up passed 13/13 tests,
including a real-screen developer-switcher create/edit → Office Part F
journey. The final run must also exercise Office-origin labels, onboard
attachment addition and confirmed removal; its final output is recorded
below when complete. The preliminary interrupted full run is not gate evidence.
