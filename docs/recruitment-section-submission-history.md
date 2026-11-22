# Recruitment section saves and submission history

## Delivered behavior

- Each B1–B8 Submit uses its own aggregate transaction. Parent answers,
  ordered rows, comments, file changes, server-derived stamp and frozen
  snapshot commit together. It does not validate or save another section or
  accidentally invoke Part C.
- Save Draft sends only dirty sections. Each is independently atomic.
  Successful sections stay saved when another fails; invalid edits remain
  on screen, with an honest partial-success message. Refetches and late
  responses do not overwrite newer local edits.
- Every explicit submission appends a new record. Old content, master labels,
  submitter UUID/name/designation/time and actual file bytes are retained.
  Later live edits, master renames and file removal cannot rewrite history.
- The latest Submitted by line and its discreet legacy information icon retain
  their existing wording. History is keyboard-accessible. Metadata-only
  migrated entries say **Content snapshot not recorded**.
- **Changed since submitted by [name] on [date]** includes unsaved local edits
  and persisted revision changes. Existing mutation paths participate through
  database triggers; no-ops are ignored, edit-and-revert remains changed, and
  a successful resubmission clears the notice.
- History and retained-file reads require current-tab View and existing
  candidate/category/tenant scope. Writes keep the existing current-tab Edit,
  candidate-first locking and child ownership checks before staging files.
  Foreign-tenant reads were tested with valid grants but no candidate.
- Sections remain editable. No locking/history purge was added. Existing
  explicit main/Part A/Part C workflows and interviewer-assignment
  notifications remain; draft saving adds no new notification type and
  history/migration never sends notifications.

## B8 prerequisite

The selected approver UUIDs save and reload correctly for single/multiple
selection, replacement, removal and empty selection. API, raw SQL and picker
browser checks agreed. The separate nonempty approver-details read still fails
with existing SQL errors (22P02/42809); it does not control stored selections.
See `recruitment-submission-history-preflight.md`. That separately tracked
defect was not repaired here, and no defective details response was frozen.

## Development writes

Migration `0279_recruitment_section_history.sql` added three tables and
append-only/revision guards. It did not change existing answers or stamps.
At application on 22-Nov-2026 07:52:04 UTC:

| Table | Writes |
| --- | --- |
| `recruitment_screening_section_state` | 106 inserts, one per existing B1–B8 parent; key is `(section_number,parent_uuid)` |
| `schema_migrations` | Entry 323, filename `0279_recruitment_section_history.sql` |
| `recruitment_screening_submissions` | Zero: there were no complete verified stamps to migrate |
| `recruitment_screening_submission_files` | Zero |

The exact 106 state identities and ledger row were captured in
`generated-artifacts/recruitment-history-preflight/development-migration-records.json`.
Preflight found 69 legacy stamps and no partial verified stamps, duplicate
active parents or orphaned child links. Existing verified stamps, if present
in another database, migrate idempotently as metadata-only records; no
content is reconstructed.

Registered main-preview acceptance used only the existing TEST ONLY ATTACHMENT
CANDIDATE. All added UUIDs and existing updated fixture records are listed in
`company-form-regression-fixtures.md`. Acceptance added seven rows, bringing
the development database from 16,306 to 16,313 rows in 293 tables.
An initially overbroad fingerprint comparison included the fixture's own B1
attachment audit update. The before/after mismatch is retained in the evidence:
the table had exactly one row, belonging to that fixture, and no unrelated
attachment existed. Other kept-record fingerprints matched. No original image
was removed, no real candidate was edited, and no role/grant was changed.

## Verification through Step 6

- 139 targeted tests passed across eight files, including 67 new tests.
- All eight section Submit buttons were clicked against the isolated test
  backend. B1 with dirty B3 and invalid B6/B7 saved only B1. Partial Draft,
  persisted change notice, resubmission and keyboard history were exercised.
- Main-preview development persona verification repeated isolated B1 Submit,
  partial Draft saving B3 only, reload, resubmission and historical-image open.
  It used real screen controls, not API mutations.
- Direct/legacy writes, row/file/history failures, a real partial disk write,
  immutable snapshots, master renames, retained bytes, cross-section/tenant/
  candidate identifiers and View/Edit denial paths were tested.
- The file writer exposes an optional path-allocation callback so transactional
  Recruitment saves can register rollback cleanup before a disk write fails.
  Existing callers are unchanged.
- The browser helper drains requests before teardown. It explicitly handles
  only read cancellations during navigation; unexpected transport errors
  still fail the test. No retries, timeout increases or suite serialization
  were added.
- Approval regression: 44 passed in six suites; all 15 approval-engine files
  remained byte-identical. No Accounts or Approval Workflow file was changed.

Full-run named-baseline/Company Forms manifest gates and final-HEAD TypeScript
results are recorded below when the closing checks finish.
