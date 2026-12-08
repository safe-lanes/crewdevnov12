# Crew Database Part G — release instructions

## Approved access boundary

G — Briefing & debriefing inherits Crew Database View/Create/Edit/Delete.
No override means inheritance; an override can only deny. Existing source
grants and operational Company Forms grants are not migrated.

G1/G2 live-form reads now require G View as well as their existing Office
identity rules. **Approved narrowing: External 4**, stored Office users
**Nilesh (18)** and **SDSD Team (19)**, lose direct-request reads of G1/G2
live-submission lists, submission details/structure, answer and signature
history where that data was previously accessible under the Office-only
check without Crew Database View. They cannot regain it by calling the
live-submission endpoint directly. Existing raw-signature routes already
required Crew Database View; this does not remove a previously held raw-file
grant. This exception must not be reported as zero total losses.

Under the per-screen access rule, G controls the Crew Database G1, G2 and G3
view and its own outputs only. It never narrows operational Company Forms in
any module that has its own Access Control row (Recruitment, Vessel, Rotation).
Those operational screens keep their own grants, assignment/vessel scope,
responsibility, signing and lifecycle rules; no Crew Database prerequisite is
added to their endpoints. The thirteen Ship-role View and fourteen Fill in
configurations identified in preflight retain that authority.

## Migration and operator checks

Migration 0292 was created on crew_sahil for Crew Database Stage 2.
It was held outside the watched directory until the isolated preflight passed,
then promoted to `migrations/0292_crew_briefing_overrides.sql`. It creates
deny-only override storage without seeding grants or denials.
Rollback cannot reverse the access policy by dropping a table alone:
deploy matching application code, retain audit history and deliberately
review any configured denials before removing their storage.

Before deployment, run the read-only
scripts/crew-database-production-access-check.mjs for every tenant.
Review its Office-role briefing/debriefing read-bypass section with the
client; development's External 4 exception does not prove production's
role names or identities. Any additional production narrowing requires an
operator/client decision before release.

After deployment, verify inheritance, a denied G section displaying
Restricted, denial persistence through the atomic Save, and continued
operational Company Forms access from its operational screens.
Frozen form originals, signatures and generated evidence are never edited.

## Closing evidence

See docs/crew-briefing-stage-two-report.md for implementation commits,
changed files, effective-action comparison, isolated query measurements,
full-run gates and development-write inventory.
