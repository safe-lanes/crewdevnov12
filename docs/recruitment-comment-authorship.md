# Recruitment comment authorship

## Scope and starting point

Starting HEAD: `4887ae296b880ff7687d56d64cbf0c2eeaa2ec84`.
This change covers threaded comments in B1–B6 and B8. It does not introduce
comment locking, edit history, B7 authorship fields, or change role grants.

## Preflight, completed before adding the migration

The read-only survey recorded 293 public tables and 16,314 rows.
All seven threaded-comment tables existed, with none of the new stamp columns.
The migration is additive and requires no conversion or correction of old data.
Existing rows satisfy its all-null legacy stamp alternative.

| Section | Existing legacy comments | Removed comments |
|---|---:|---:|
| B1 | 3 | 0 |
| B2 | 2 | 0 |
| B3 | 3 | 0 |
| B4 | 1 | 0 |
| B5 | 0 | 0 |
| B6 | 1 | 0 |
| B7 | Not a threaded-comment table | — |
| B8 | 2 | 0 |
| **Total** | **12** | **0** |

Separately, B7 has 82 training rows, of which 17 contain nonblank row comments
(8 active, 9 soft-deleted). Those are not threaded comments and never carried a
separate browser author string. They are not included in the total of 12 above.

No author name is inferred from an existing string or UUID. There is no backfill.
In particular, editing a legacy comment does not turn the editor into its author.

## Server writes and permissions

Both the aggregate section-save routes and all seven individual comment
create/update route families capture identity from the authenticated numeric user
ID, using the same master-user resolver as verified submissions. The UUID must
be unique, and the master user type must match the authenticated type.

The original author stamp contains UUID, frozen name, frozen **user-master
designation**, and server time. Missing designation is stored as
`designation not recorded`; a role name is never substituted.

Edits keep that stamp and record a separate last-editor UUID, frozen name,
designation and server time. New submission snapshots preserve both stamps
directly, without resolving their names again at submission or history-read time.
No edit-history feature is added: the live row holds the latest editor; submission
snapshots retain whichever editor stamp existed when each snapshot was made.

Comment input accepts only `fieldKey` and `commentText`. An individual update can
omit either. The browser must not echo author, UUID, audit identity or time fields,
even when their values equal the recorded ones. Such payloads are refused.
The aggregate client now serializes only the editable content.

The existing candidate lock and current-status tab **Edit** check happen before
comment validation, identity resolution, database changes or file staging. There
are no new role exemptions, grants, renamed roles, or candidate-import changes.

An unchanged comment included in an aggregate save does not receive an editor
stamp. Reordering alone does not change authorship. A new or content-edited
comment requires verified sign-in even when the section is saved as a draft.

## Presentation and old snapshots

The live form and submission history show the frozen author and any separate
editor. A discreet, focusable information icon marks legacy authors:

> Recorded before authorship was verified by sign-in.

It works on hover, focus and tap. It is not a warning label. Unsaved comments say
`Author recorded when saved` rather than presenting a browser string as verified.

Existing snapshots are not rewritten. If an old snapshot already contains a
frozen label for a legacy UUID, that frozen label is retained for display; there is
no live lookup. New snapshots do not infer a legacy author from the user master.
The original legacy string remains in storage.

Blank question answers and table-answer cells display `Not answered`.
`Not recorded` remains appropriate for system information that was not captured,
including missing historical labels and timestamps.

## B7 recommendation — not implemented

B7's **Identified by** records the selected person who identified a training
need. It does not establish who wrote or edited the row's comment: the current
writer may select somebody else, and later edits may be made by another user.
Therefore it does **not** cover verified comment authorship.

Recommendation: add separate original-author and last-editor provenance for B7
row comments in a separately approved change. Do not reinterpret Identified by
as the comment author. No new B7 author field is built here.

## Migration and development writes

`0280_recruitment_comment_authorship.sql` adds eight nullable columns to each of
the seven comment tables: `author_uuid`, `author_name`, `author_designation`,
`authored_at`, `editor_uuid`, `editor_name`, `editor_designation`, `edited_at`.
It adds two all-null-or-complete CHECK constraints per table.

The existing startup migration runner applies it only after the recorded
preflight. No existing data is updated. Rollback refuses once any verified
author or editor exists; it must not erase provenance.

Permitted development writes are limited to this additive schema migration and
its one `schema_migrations` ledger insert. No development candidate, comment,
snapshot, master user, grant or acceptance fixture is created, edited or deleted
for verification. Tests write only to the registered isolated test database.

The raw-SQL proof projects each table onto its original columns and compares its
count and whole-content fingerprint with the preflight, excluding only the new
migration ledger row. This distinguishes the approved addition of null columns
from a change to existing records.

## Regression coverage

- All seven sections: aggregate create; individual create and edit; aggregate
  edit; original-author preservation; missing-designation wording.
- Forged author, UUID, editor, audit UUID and date fields refused on individual
  create/update and aggregate requests, with no partial writes.
- Author and editor master records renamed after capture; original stamps and
  existing snapshots remain unchanged.
- Legacy strings and original creation time retained; only a separate editor
  stamp added on an actual edit.
- Browser flow saves a comment and verifies its frozen server author.
- History tests verify legacy icon hover/focus/tap, frozen authors/editors,
  literal free text, and the blank-answer wording.
- Client serialization never echoes provenance; an in-flight save response
  hydrates stamps without discarding text typed while saving.

## Intermediate checks — not closing-gate evidence

Focused checks initially exposed old `Not recorded` assertions that had to change
to the requested `Not answered` behaviour, including persisted null values.
The first cold-start Recruitment browser scenario also failed before reaching
comment controls in focused runs; the last focused screen/unit run was
41 passed / 1 failed. The new on-screen comment-edit scenario passed.

The browser helper now waits for the actual lazy screen and its eight initial
aggregate reads. Its existing 15-second navigation budget, five-second action
limits, and 30-second test deadline are not raised. A temporary `networkidle`
experiment was removed because the app makes background requests.

Two incomplete full-suite attempts were stopped while the implementation was
still being corrected: the individual on-blur comment path also needed its
browser-audit injection removed, and null-valued answers needed the new wording.
Neither attempt is closing evidence. The isolated test database was reset through
its identity-guarded command after interrupted fixtures; no development data was
used to repair test state. The final complete run below is the gate source.

## Final verification

The completed normal `npm test` run on the committed source tree reported:

- **271 files**: 250 passed, 21 failed.
- **3,252 tests**: **3,024 passed, 161 known failures, 67 pending**.
- Duration: **682.82 seconds**.
- **77/77 directly affected tests passed within this full run**:
  aggregate/API 35, real browser screens 17, draft unit tests 11, history unit
  tests 14. No affected test failed or was skipped.

Exact script output, from that full run:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

The full command exits 1 because the accepted known failures remain. A focused
run is not substituted for either gate. Relative to the prior closing run's 162
failures, the already-known reliever test
`reliever assignment cancellation on planning unassign enforces supported assignment types and NOT NULL in the database`
passed this time. Its file was not changed; this is not claimed as a fix.

The additional approvals check passed **44 tests / 6 files**. All 15 approval
engine files retained identical SHA-256 fingerprints. There are zero
`package-firewall.replit` entries in the lockfile. No approval-engine, approvals,
Accounts, Access Control grant, or package file changed.

After the full run, raw SQL compared **all 293 original public tables**, including
the three existing history snapshots. Projecting away only the eight newly added
comment columns and excluding only the new migration ledger row yielded **zero
changed tables**. All twelve development comments still have null verified author
and editor stamps. No acceptance fixture or business record was written.

The post-commit compiler result, final HEAD/time, actual listening backend
PID/start time and fresh preview check are reported in the closing message so
that runtime evidence is measured **after**, not before, the final commit.

## Changed files

| File | Change |
|---|---|
| `migrations/0280_recruitment_comment_authorship.sql` | Add nullable author/editor stamp columns and complete-stamp constraints, without a backfill. |
| `migrations/rollback/0280_recruitment_comment_authorship.sql` | Refuse rollback if any verified author/editor would be lost. |
| `shared/v2/recruitment/schema.ts` | Expose the eight new fields on each threaded-comment model. |
| `server/v2/recruitment/commentAuthorship.ts` | Validate editable comment input and stamp authenticated individual comment writes. |
| `server/v2/recruitment/screeningWriteAccess.ts` | Route individual comment mutations through stamping only after existing authorization. |
| `server/v2/recruitment/sectionAggregate.ts` | Reject browser provenance and capture original authors or separate editors in section saves. |
| `server/v2/recruitment/sectionHistory.ts` | Preserve comment stamps directly; stop resolving legacy comment strings against the current master. |
| `client/src/modules/recruitment/components/CommentAuthorship.tsx` | Display frozen authors/editors and the accessible discreet legacy icon. |
| `client/src/modules/recruitment/RecruitmentApplicationForm_v2.tsx` | Use that display for every existing threaded-comment location. |
| `client/src/modules/recruitment/components/RecruitmentSectionHistory.tsx` | Display preserved comment provenance and distinguish unanswered questions from uncaptured facts. |
| `client/src/modules/recruitment/hooks/useRecruitmentV2.ts` | Individual comment requests no longer inject browser audit UUIDs; successful writes refresh the aggregate. |
| `client/src/modules/recruitment/hooks/useScreeningSections.ts` | Merge returned verified stamps without discarding text typed during a pending save. |
| `client/src/modules/recruitment/lib/screeningSections.ts` | Serialize only editable comment content and hydrate frozen provenance. |
| `tests/integration/recruitment-section-aggregate.test.ts` | Exercise forged fields, both write paths, frozen authors/editors and legacy preservation for all seven sections. |
| `tests/integration/recruitment-section-browser.test.ts` | Verify author capture and on-blur editing through the screen; await actual initial readiness; assert new blank-answer wording. |
| `tests/unit/recruitment-section-history.test.tsx` | Test accessible legacy markers, frozen identities and blank-answer states. |
| `tests/unit/recruitment-section-drafts.test.tsx` | Test provenance-free serialization and safe hydration during concurrent typing. |
| `docs/recruitment-comment-authorship.md` | Record preflight, B7 recommendation, changes, tests and development-write evidence. |
