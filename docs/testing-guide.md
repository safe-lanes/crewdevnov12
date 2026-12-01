# Standard development test pack

Use the developer person button in the top bar. Choose a person from **Office**
or **Vessel**; vessel people also show their actual assigned vessel. Each person
appears once. Grey people cannot be used; hover or focus for the reason. The
selection is marked. This control does not exist in production.

**Only use the registered TEST ONLY vessel and seafarer for recording test
medical information. Never use real crew.** The shared vessel is **TEST ONLY PDF
layout review**, with **TEST ONLY PDF Layout Seafarer** currently on board.

| Choose | What to test |
|---|---|
| **TEST ONLY Master** | Doctor Visits recording, changing a visit, attachments and removal on the assigned fixture vessel. |
| **TEST ONLY Chief Officer** | Onboard recording and editing; removal is deliberately unavailable. |
| **TEST ONLY Crewing Manager** | Vessel medical **read-only** view; shared visit in Crew Database Part F2; office medical Create/Edit/Delete. |
| **TEST ONLY Crewing Executive** | Same read-only Vessel view; office medical Create/Edit, without Delete. |
| **TEST ONLY DPA** | View-only medical review through Vessel or Part F2. No medical writes. |
| **TEST ONLY Marine Superintendent** | View-only medical review through Vessel or Part F2. No medical writes. |
| **TEST ONLY Sail Admin** | Medical review, office medical management and viewing the Access Control grid. This is a test profile with explicit grants, **not** the real Sail Admin recovery role. |
| **TEST ONLY Vessel Admin** | Earlier retained onboard acceptance fixture, still available and unchanged. |

These seven new people use exclusive TEST ONLY roles with limited, deliberate
grants, not copied real-role permissions. Other product areas are not a
general-purpose acceptance pack. All Office profiles have Doctor Visits
**View only**; creating, changing and removing in that tab remain vessel-only.
Office medical writes take place in F2, subject to CP Medical rights.

To compare the same record: choose TEST ONLY Master, open **Vessel → Doctor
Visits**, record a visit for the fixture seafarer and use its row chevron to
expand the details. The paperclip shows the attachment count and opens attachments.
Then choose TEST ONLY Crewing Manager, open the same vessel to check
read-only viewing, and open that seafarer's **Crew Database → Part F → F2 Doctor
Visits**. Expand the details: all clinical fields must match. A fresh unsaved F2
row says **Not yet recorded**, never legacy.

## Registration and removal

The exact IDs, grants and earlier acceptance visit are registered in
`docs/onboard-medical-persona-fixtures.json`. Deliberate provisioning uses
`node scripts/prepare-medical-standard-test-pack.mjs --prepare`, never normal
tests or startup. It verifies this development database, registered vessel,
fixture-only current crew and exclusive roles; it inserts or verifies but never
updates existing rows. Each execution writes an insert journal under
`generated-artifacts/medical-standard-pack-writes-*.json`.

For removal, first review dependencies and remove only registered test visits
and their attachments. Then remove the new pack's exact listed grant IDs, user
IDs and exclusive role IDs, in that order. Remove the older pack separately
only if no longer needed. Preserve the reused vessel, seafarer, onboard
assignment, real users and all unrelated grants. **Never delete by name prefix.**
Removal is a separate authorised operation; this task does not perform it.
