# Access Control parent cascade — Crew Pool and Recruitment

## Approved scope and decision

Plan 484 is implemented **only for Crew Pool and Recruitment**, including
their displayed Crew Database A–H, Medical and Application branches.
Every other module retains its previous checkbox behaviour. This is editor
convenience, not permission inheritance or a new server authority.

Plan 485 is closed and will not be built. Parked Recruitment forms stay
editable, section rights apply in every status, and no lifecycle command,
reopen control or additional C1 restriction was added. The decision is also
recorded in `recruitment-confidentiality-fixes.md`.

## What changed

* Ticking a scoped parent action fills that action through eligible displayed
  descendants, including collapsed branches. Unticking changes only the parent.
  No child edit automatically unticks a parent.
* Individual edits remain protected from subsequent ancestor ticks for the
  editing session. Intermediate parents and independent deny-only cells are
  included. Mirrors still follow their real source.
* Recruitment parent ticks and Select All fill **the four tab grants only**.
  They never remove any Application section denial. Individual section cells
  remain editable; the old bulk “Use inherited permissions” shortcut is removed.
* **Reset sections to match** appears in the existing label cell of actionable
  scoped parents. It previews every changed resource/action, including every
  cleared Recruitment denial, and requires confirmation. It leaves the parent's
  own actions unchanged. The confirmation states that Recruitment section View
  denials apply in every status and output.
* Reset overwrites eligible descendant customisations and clears their session
  protection. Source-unavailable and disabled stored bits are preserved.
  Cancel makes no change. Failed Save retains draft and protection; successful
  atomic Save and confirmed role discard clear session protection.
* Parent markers count immediate displayed child branches, including nested
  content behind a heading, not hidden catalogue siblings. General parent
  markers read “All sections match” or “N of M sections changed”. Protected
  edits count as changed for the session even if their values happen to match.
  The Recruitment parent counts only its four candidate-list grants and reads
  “All lists match” or “N of 4 lists changed”. Its shared Application sections
  heading separately shows “N sections restricted” only when an effective
  section denial exists; that heading has no permission controls.
* Existing row padding, checkbox sizes and grid columns remain unchanged.
  Markers and Reset stay single-line inside the label cell; explanation is in
  the parent's single information icon immediately after its label.
* Only the two approved conditional warnings appear above Save:
  “No independently selectable sections are selected. Seafarer's particulars
  still follow Crew Database View.” and
  “No recruitment tabs are selected. This role can open Recruitment but cannot
  open a candidate tab.”

No source code under `server/` or `shared/` changed. No resource key, API,
permission check, schema, migration, stored grant or audit format changed.
The three operational training readers, B6 signature-file routes, Part H
behaviour and approval engine are untouched.

### Destination rules

Each destination uses its existing action availability, not the parent's:
CP form-source Delete remains disabled; Terminated has only View/Edit; B is
a disabled Crew Database mirror; F1, H and Recruitment Application/Part B/
Part C headings have no grants. Medical/G remain source-capped deny-only
overrides with their existing vessel restrictions and independent operational
sources. Ticking Create, Edit or Delete never silently ticks View.

## Verification

### No editor action, no change

The read-only development comparison covered **61 roles and 7,564 scoped
action cells**, including section projections and inactive-role suppression:

```text
PASS unchanged initial effective actions: 61 roles, 7564 cells, 0 gains, 0 losses, 0 writes.
```

The checker also proves initial marker computation does not mutate configured
draft bytes. It is an editor-effective comparison, not a replacement for server
authorization tests. Server enforcement did not change. Across all **297**
development tables, row counts and content fingerprints were unchanged after
the full suite.

### Normal, unmodified full run

Command: `npm test`, with no test filters, extra flags, compiler or other Agent
workload running concurrently. Started **04-Dec-2026 11:01:43 UTC**, finished
**11:16:27 UTC**. The normal command exited 1 because of the unchanged named
baseline; this is not an all-green suite.

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

Totals: **306 files; 3,531 passed, 161 failed, 67 skipped; 3,759 tests**.
All 62 tests across the cascade, Access Control panels and Recruitment section
grid files passed, including the 19 new tests. Coverage includes collapsed/
nested descendants, single action versus Select All, protected re-ticks,
confirmed/cancelled Reset, every Recruitment denial action, source caps,
disabled-bit preservation, no parent auto-untick, failed-save retention,
successful-save lifecycle and confirmed role-switch discard.

Compiler comparison from pre-task `c20be83a2` to implementation `6ccdee126`:
**212 → 212 diagnostics, no new diagnostic identities**. No baseline, ceiling,
timeout, retry, test ordering or guard was changed.

Evidence is retained under `generated-artifacts/access-control-cascade/`:
`full-run.log`, `full-results.json`, `gates.log`, `effective-actions.json`,
`typescript-comparison.json`, and the development fingerprint snapshots.

### Post-commit main-preview evidence

The closing procedure restarts the main backend only **after the final task
commit**, verifies the actual listening PID/start time is later than that
commit, and uses the existing authenticated developer profile.

`main-preview.json` records the final HEAD, listening process, check time,
before/after row heights, unchanged section resource keys and all non-read
requests observed. The four `crew-pool-before/after.png` and
`recruitment-before/after.png` files show both expanded trees and their markers/
Reset controls around actual draft cascades. No permission Save is used in this
journey; closing/reloading discards the demonstration draft.

These generated files, rather than this pre-restart document, are the evidence
for the actual post-commit runtime and rendered checks. The final completion
summary must report their result; a missing or failing record is not verified.

## Commits and every changed tracked file

1. `6dceee63e` — pure scoped draft operations and their initial 14 tests.
2. `6ccdee126` — connected editor, confirmed Reset, interaction tests,
   destination masks, compatibility checker and closed-plan decision.
3. Closing documentation/ledger commit — this report and the task completion
   record. Its exact hash and time are captured in `main-preview.json`.

| File | Purpose |
|---|---|
| `client/src/modules/admin/accessControlCascade.ts` | Pure displayed-tree traversal, protection, destination caps, markers and reset preview. |
| `client/src/modules/admin/CascadeParentTools.tsx` | Compact existing-label-cell info, marker and Reset control. |
| `client/src/modules/admin/AccessControlPage.tsx` | Scoped draft handlers, confirmation, session lifecycle and truthful warnings; existing atomic Save preserved. |
| `client/src/modules/admin/RecruitmentSectionPermissionEditor.tsx` | Removed the unconfirmed bulk-denial clearing shortcut; individual cells retained. |
| `tests/unit/access-control-cascade.test.ts` | Sixteen pure cascade/source-cap/protection/no-denial-bypass tests. |
| `tests/unit/access-control-panels.test.tsx` | Three new real-page DOM interaction tests, including failed Save and role discard. |
| `tests/unit/recruitment-section-grid.test.tsx` | Updated restoration expectations to deliberate single-cell edits and unavailable-denial preservation. |
| `scripts/verify-access-control-cascade.ts` | Read-only all-role initial effective-action and draft-byte comparison. |
| `docs/recruitment-confidentiality-fixes.md` | Recorded the final decision not to build the broader lifecycle proposal. |
| `docs/access-control-parent-cascade.md` | Scope, behaviour, exact gates, evidence and write inventory. |
| `docs/task-ledger.md` | Recorded the completed scoped implementation against its implementation commit. |

## Development-data writes

**None.** No grants, denials, users, assignments, crew, fixtures, migrations or
other development rows were written. The compatibility checker and fingerprint
snapshots run read-only. Main-preview demonstrations remain unsaved drafts.
The unchanged full suite used only its existing isolated-test setup/teardown;
no fixture operation or guard toggle was added, widened or moved. Generated
reports/screenshots/browser-cache files live in ignored `generated-artifacts/`.

## Discuss following point with your Development Team

No additional repair or permission redesign was made. The separately owned B6
signature-file release dependency remains as recorded in the confidentiality
report; this editor task neither repairs nor widens that route.
