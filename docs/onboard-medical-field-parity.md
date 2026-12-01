# Onboard Medical field parity and test pack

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

* Onboard Medical has one table, one header and expandable details, rather
  than visit cards. It retains the crew filter.
* F2's table now includes Recorded by and expandable clinical fields. A new,
  unsaved row says **Not yet recorded**. Persisted legacy rows retain their
  unverified-origin description; none are relabelled as verified.
* Date-only values use `dd-MMM-yyyy`. Recorded timestamps include the displayed
  time zone. Date-only storage and frozen recorded instants are unchanged.
* Office reads require a verified Office identity, explicit **Vessel View**
  and explicit **Onboard Medical View**, and an existing vessel. Office vessel
  selection currently covers active, non-deleted master vessels; no new
  assignment requirement is imposed on office staff. Ship reads still use
  genuine persisted vessel assignments. The same assignment-period, child
  ownership, visit and attachment read filters remain in place.
* Office Create/Edit/Delete through Onboard Medical are refused even if stale
  mutation grants exist. The grid allows Office View while greying mutation
  controls. Its bulk checkbox changes only View and preserves existing
  disabled mutation-grant values.
* No role receives production grants by default. Office roles that already
  hold Onboard Medical View can now use it; the older Crewing Manager and
  Crewing Executive development grants are preserved, not removed.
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

The normal full run, named baseline, manifest and compiler closing results
will be added after they finish.
