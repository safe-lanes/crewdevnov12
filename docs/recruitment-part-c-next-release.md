# Recruitment Part C — next release

Current release boundary: `cf5b568491b2584ee48bfc528ec53629d69b85fb`.
This assessment is separate from the current Recruitment release-readiness guide.

## Step 1 — read-only development preflight

25-Nov-2026: read-only queries at the boundary above found 10 C1 rows, all
legacy non-UUID text, seven on live rows/candidates. There are zero UUID C1
assignments, zero blank identities and no unmapped candidate statuses. No name
was resolved into an identity. All ten legacy rows must remain unchanged.

There are 13 B8 parents, eight active on active candidates. All selected UUIDs
resolve uniquely to master users. Five active parents (45, 46, 48, 49, 51)
contain respectively 1, 2, 2, 2, 2 selected UUIDs while the separate legacy
selected-approvers child table has none for them. The existing screen, B8
aggregate save and reload use the **parent UUID array**; the legacy child table
is independently writable, not a synchronized authoritative mirror. Use the
parent as nominations, never silently merge the two stores. Any production
disagreement still requires operator review; never guess a person's identity.

The existing details lookup uses a Drizzle interpolated array in PostgreSQL
`ANY`, which is independently documented as failing for nonempty selections.
It does not change saved UUIDs. Correct its binding only where needed for this
task; do not repair stored selections or backfill names.

C1 presently has no automatic candidate-status transition or quorum rule.
The current client performs transitions for C3 recruitment status, or submission
for approval, not for an individual C1 result. Do not invent a transition from
a C1 Yes/No vote. Manual C3 and candidate transitions retain their own rights.

Evidence: ignored `generated-artifacts/recruitment-part-c-preflight/` contains
the read-only report, stored-identity assessment, engine fingerprints and a
294-table development content fingerprint (16,347 rows). It contains record
identifiers and is not a public release artifact.

## Operator pre-release access check

Run against **each production tenant**, using its securely supplied database
connection:

```sh
node scripts/recruitment-part-c-access-check.mjs > recruitment-part-c-access-review.json
```

This imports no application startup, uses read-only transactions and requires
no configuration beyond `DATABASE_URL`. It includes the earlier Recruitment
access report, C1 identity classifications, assigned-user losses, B8 nominee
eligibility, parent/legacy-child storage differences and per-section/tab
administrative actions. Exit 2 means review required; 1 is incomplete, not
clearance. Legacy pointers are not authenticated historical authorship.

Stop for any legitimate UUID-assigned user's loss, a role with its matching
grant losing legitimate access, or an unexplained access gain. Direct-request
access without matching grants is a gap to close, not a reason to grant rights.
No production query has been run here.

## Implementation status

### Step 2 schema foundation

Migration `0284_recruitment_part_c_identity.sql` extends only the allowed
resource-key CHECK on `adm_recruitment_section_overrides` to C1–C3; it does not
insert denials or grants. It adds these nullable fields to `cand_approvals`:
`assigned_name`, `assigned_designation`, `assigned_at`, `assigned_by_uuid`,
`decision_by_uuid`, `decision_by_name`, `decision_by_designation`, `decided_at`,
`replaces_approval_uuid`, `replacement_reason`; it adds
`decision_sequence integer NOT NULL DEFAULT 0`.

The new `recruitment_c1_decision_history` table stores submission UUID,
approval/candidate UUID, sequence, frozen actor UUID/name/designation and server
time, plus JSON previous/new decisions. It reuses the screening history
append-only row/TRUNCATE guard. New guards require verified UUID assignment
facts, unchanged ownership, retained legacy identities, a coherent history
chain and a history entry for any decision change at commit. Existing legacy
decision values are not changed or backfilled.

Rollback refuses if Part C denials, verified assignments, replacement links or
history exist; it never edits/deletes them to pass. With none of those records,
the paired rollback restores the previous schema/constraint. Private-schema
tests install the real migration and exercise direct/bulk/copy writes,
deferred history checks, append-only row/TRUNCATE paths and rollback refusal.

### Step 3 section boundaries

C1/C2/C3 lists and parent-ID child reads now require matching current-tab
View and the corresponding section permission. C2/C3 mixed writes require
every actual action before effects. Terminal candidate-status edits also
respect C3 Edit; the existing source/destination tab requirements remain.
Crew Pool's separate transfer endpoint requires C3 View/Edit before invoking
its existing transfer behavior.

The Recruited/Waitlist/Rejected reports read C3 recruitment dates, so their
rows/counts are filtered to effective C3 View statuses as well; their HTTP
exports use the same report handler. No unrelated report semantics changed.

The database also has the Drizzle-named `recruitment_section_known_resource`
constraint alongside the SQL-named resource CHECK. Migration 0285 aligns that
second CHECK and the Drizzle schema with C1–C3. 0284 was already recorded and
was not edited. Roll back 0285 before 0284, only when their guards permit it.

### Step 4 verified personal decisions

`c1DecisionService` is Recruitment's host boundary, not an engine adapter.
Both original PATCH and explicit decision PATCH require the exact assigned
Office user's UUID and C1 View, independently of Edit. Administrative
assignment/decision fields cannot be mixed. Each explicit recording, comment
change, result change or clearing saves its prior/new snapshots and frozen
actor facts in the same candidate-first transaction. History failure rolls
the decision back; concurrent decisions preserve a contiguous previous/new
chain. No C1-derived candidate transition exists, and none was invented.

Pending assignment administration freezes separate assignee facts. Legacy
rows remain unchanged/read-only; explicit pending replacements retain the old
row and link/reason/actor/time. Decided rows cannot be reassigned/removed.
Sail Admin/Super Admin retain the accepted fallback only for a genuinely
empty assignment set, recording themselves. Invalid/legacy rows do not
activate fallback.

B8 remains nominations. A read-only preview shows additions, removals,
retained decisions and retained legacy rows before explicit reconciliation.
Reconciliation repeats eligibility and matching B8/C1 action checks under
the candidate lock. B8 edits alone cannot alter C1 authority. The B8 UUID
label read now binds a single PostgreSQL array; no stored nominations were
changed.

Migration 0286 covers status-only/actor-only direct inserts without history,
an additional path exercised by the direct-persistence tests. Its guarded
rollback refuses while any verified C1 records/history exist. Rollback order
is 0286, 0285, then 0284. No legacy backfill or grant changes.

### Step 5 screen separation

The Access Control grid has independent Part B and Part C collapsible groups,
with the existing compact inherited/denied action display. C1 explains that
list administration does not authorize someone else's decision.

C1 uses verified UUID-valued choices and frozen labels; legacy text remains
literal with an accessible information icon, not a warning badge. Latest
decision and complete history are separate from assignment administration.
The genuine no-assignee fallback is offered only on server-confirmed metadata.

C2 and C3 have independent saves based on actual action differences; unchanged
saves do nothing. Shared Save/Part B submission no longer replay Part C rows.
Only an explicit changed C3 status invokes its existing status/transfer flow.
Section reads and cached content are scoped to current user/role/status, and
exports omit sections without View. Verified C1 export labels are frozen,
not the present user master or a name match.
