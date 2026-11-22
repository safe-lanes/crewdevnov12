# Recruitment section history — preflight and migration scope

Starting HEAD: `c0314784b49bc29a07141ac79ae5b162a73d9d54`.

This is Step 1 only. No product code, migration, role or development record
was changed for this preflight. Development queries used an explicit
`REPEATABLE READ READ ONLY` transaction.

## B8 prerequisite: passed for storage; separate read defect remains

Task #456 is still proposed, not delivered. At the starting HEAD, an
authenticated Office fixture user with the existing Recruitment/In Progress
Edit grant exercised B8 in the independently registered test database.
For every case, intended UUIDs, the PUT response, a fresh GET response and raw
SQL `screening_b8_shortlisting.selected_approver_uuids` agreed.

| Change | Save | Reload | Browser selection after loading the saved candidate | Separate details read |
| --- | --- | --- | --- | --- |
| One reviewer | 200 | 200 | 1 approver(s) selected | 500 |
| Two reviewers | 200 | 200 | 2 approver(s) selected | 500 |
| Replace selection | 200 | 200 | 1 approver(s) selected | 500 |
| Restore two, then remove one | 200 for both | 200 for both | 2, then 1 approver(s) selected | 500 |
| Empty selection | 200 | 200 | Approver | 200 |
| Separate legacy approver-child route | 201 | 200 | Not the browser's selection source | Not applicable |

The browser loaded the real Recruitment application, with **all API requests
redirected to the isolated test database/backend**, not the development API.
The writes used a signed JWT, not anonymous bypass. Browser checks verified
the hydrated picker; they do not claim that every UI workflow was tested.

The details read fails at
`server/v2/recruitment/repositories/screeningRepository.ts:1001`:
`ANY(${userUuids})` does not bind a PostgreSQL array as one parameter.
Single values produce 22P02; multiple expanded parameters can produce 42809.
Its controller is `screeningController.ts:1134`. This is a read failure,
not lost or incorrect selection storage.

Storage is a `text[]` column (`shared/v2/recruitment/schema.ts:698`).
The B8 service/repository upsert persists it directly. Browser hydration
reads that parent's `selectedApproverUuids` at
`RecruitmentApplicationForm_v2.tsx:1480`; it does not depend on the separate
details endpoint or the old selected-approvers child table.
That endpoint will **not** be repaired in this task.

Evidence is retained under the ignored
`generated-artifacts/recruitment-history-preflight/` directory: `b8.json`,
six browser images, browser/request logs and raw development aggregates.
Transient synthetic test fixtures are normally removed in the test database.
No development acceptance fixture was created.

## Existing data

| Parent table | Rows | Complete verified stamps | Legacy date/name present | Partial verified | Active duplicates | Missing candidate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| screening_b1_initial | 14 | 0 | 10 | 0 | 0 | 0 |
| screening_b2_references | 13 | 0 | 10 | 0 | 0 | 0 |
| screening_b3_security | 13 | 0 | 9 | 0 | 0 | 0 |
| screening_b4_certificates | 13 | 0 | 8 | 0 | 0 | 0 |
| screening_b5_tests | 13 | 0 | 9 | 0 | 0 | 0 |
| screening_b6_interviews | 14 | 0 | 8 | 0 | 0 | 0 |
| screening_b7_training | 13 | 0 | 6 | 0 | 0 | 0 |
| screening_b8_shortlisting | 13 | 0 | 9 | 0 | 0 | 0 |
| **Total** | **106** | **0** | **69** | **0** | **0** | **0** |

The 21 child tables contain 256 rows, with zero missing-parent links.
Legacy and verified counts are independent, not mutually exclusive categories.
The development fingerprint baseline covers 290 public tables / 16,199 rows.
No existing-data blocker was found. There are **zero verified stamps to
backfill in development**; legacy values must not become invented submissions.

## Existing writes and shared callers

The shared `handleSaveScreening` currently validates B6/B7, writes all eight
parents, reconciles all rows/comments/files, then writes Part C. It is called
by each B Submit, Save Draft, main Submit for Approval and explicit Part C
Submit. Filtering only parent requests would leave cross-section writes and
premature stamps; these callers must be separated.

The existing server inventory comprises eight parent PUTs and 54 child
mutations, all protected by #454. Reads and the details POST are separate.
The child families are:

* Comments and attachments for B1–B6 and B8 (14 tables).
* Reference items, authorities, certificate items, test items, interview
  items and training items for B2–B7 respectively (six tables).
* Legacy B8 selected approvers (one table).

B7 has no comment/attachment table or route. Its local browser-only fields
must not be represented as saved server content.

Uploads currently write physical files after authorization; deletion soft-
deletes the live attachment and removes its physical file. History therefore
needs its own immutable bytes, not a pointer to a mutable/deletable live path.
New aggregate writes must authorize before staging any file, commit section
content and submission atomically, and remove unreferenced staged files after
failure. Existing alternate spellings and child-ID routes retain their guards
and must participate in content-revision tracking.

## Precise proposed DDL scope

Next migration: `0279_recruitment_section_history.sql`. Existing recorded
migrations remain unchanged. The migration is not present/applied at Step 1.

### Three new tables

1. `recruitment_screening_section_state`:
   `section_number smallint`, `parent_uuid text`, `candidate_uuid text`,
   `content_revision bigint DEFAULT 0`, `latest_submission_uuid uuid NULL`,
   `submitted_revision bigint NULL`.
   Composite primary key `(section_number,parent_uuid)`; section 1–8,
   nonnegative revisions, latest/submitted-revision nullability agreement.
   Candidate foreign key; latest submission must belong to this same parent
   and section. Revision state is mutable; submitted history is not.
2. `recruitment_screening_submissions`:
   `submission_uuid uuid`, `candidate_uuid text`, `section_number smallint`,
   `parent_uuid text`, `sequence integer`, `content_revision bigint`,
   `submitted_by_uuid uuid`, `submitted_by_name text`,
   `submitted_by_designation text`, `submitted_at timestamptz`,
   `origin text`, `snapshot jsonb NULL`, `snapshot_sha256 text NULL`.
   All except the two explicitly nullable fields are NOT NULL.
   UUID primary key; positive per-parent/section sequence with a unique key;
   candidate and section-state foreign keys.
   Nonblank frozen name/designation; origin restricted to new submission or
   verified-stamp migration. New submissions require object snapshots; only
   verified-stamp migration entries may have no snapshot. A database insert
   guard checks parent/candidate binding, source stamp for migrated entries,
   revision/sequence and computes the canonical JSONB SHA-256.
3. `recruitment_screening_submission_files`:
   `submission_uuid uuid`, `att_uuid text`, `file_name text`,
   `file_type text`, `file_bytes bytea`, `file_sha256 text`.
   All NOT NULL, primary key `(submission_uuid,att_uuid)`; restrictive
   submission foreign key; SHA-256 verified/computed from immutable bytes.
   A retained copy is independent of removal of its live attachment.

History and retained-file tables refuse UPDATE, DELETE and TRUNCATE through
database triggers, including cascade attempts. No soft-delete flag or purge
interface is introduced. State/history foreign keys do not cascade-delete
history.

### Existing tables and triggers

No existing column, type, NOT NULL or stamp CHECK constraint is removed or
relaxed. No legacy stamp or existing content is updated.

Content-revision triggers cover the eight parent tables listed above and
all 21 child tables. Real content/ordering/deletion changes increment the
matching section revision; audit-only timestamps, submitter-stamp changes
and exact no-op saves do not. These triggers also cover old, direct-insert
and import/bulk paths rather than relying on the new aggregate endpoint.
An edit followed by a revert still increments revisions.

Exact planned trigger/function names: `recruitment_screening_track_revision`
and `recruitment_screening_track_truncate` on each of those 29 tables, calling
`recruitment_screening_track_revision()` and
`recruitment_screening_track_truncate()` respectively.
`recruitment_screening_immutable_rows` and
`recruitment_screening_immutable_truncate` protect each of the two new immutable
tables through `recruitment_screening_refuse_rewrite()`.
`recruitment_screening_validate_submission` and
`recruitment_screening_validate_file` are BEFORE INSERT guards on submissions
and retained files respectively, calling functions of the same names.
History also references its section-state key restrictively, so deleting a
parent/state, including a cascading candidate deletion, cannot orphan history.

### Backfill and rollback

Initialize bookkeeping for existing parents: currently 106 rows.
Copy each complete verified stamp exactly once to a metadata-only first
history entry, including its original UUID/name/designation/time. In this
development database that is currently **0 history rows and 0 file rows**.
Do not query today's user names to reconstruct older identities; do not copy
today's editable content into an alleged historical submission.

Migration reruns must not duplicate entries or reset later revisions.
Partial stamps, duplicate active parents or orphan links stop migration.

Rollback is limited: before any retained submission exists, the new
bookkeeping/triggers/tables can be removed without rewriting original rows.
Once submission history exists, rollback must refuse rather than erase,
rewrite or fabricate it. A deliberate retention/purge decision is outside
this task. Automated teardown may disable the new append-only guards only
inside the independently registered isolated test database; never in
development.

## Next steps and exclusions

Implement append-only storage, aggregate writes, separated UI callers,
history display, tests and final gates in that order. The production
retention checklist addition ships with storage. No change to B8's separate
details defect, Approval Workflow/engine, Accounts, candidate creation/import,
role grants or Part C semantics is authorized.

This preflight is not a claim that the final implementation or its gates
have passed. Step-by-step commits and final-HEAD checks follow.
