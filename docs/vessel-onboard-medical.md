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
