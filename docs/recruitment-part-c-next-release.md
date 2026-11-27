# Recruitment Part C — next release

## Recruitment read-boundary release prerequisite

Production builds now require `VITE_PARENT_LOGIN_URL` in `vite.config.ts`
even when the client bypass flag is set. A bypass flag is not a production
login configuration.

Before deploying the read boundary, the operator must run the database-only
`node scripts/recruitment-read-access-check.mjs` for each production tenant,
supplying only its database connection as `DATABASE_URL`, and review the result.
The existing `recruitment-production-access-check.mjs` CLI also includes this
read report alongside the earlier write checks. No production query was run here.
Exit 0 means no read blocker, 2 means review/blocker, 1 means incomplete evidence.
Intended direct-request losses without tab View and explicit Part A denials are
listed, not silently cleared by development roles.

Legacy identities are informational: count, candidate status, active/removed
state and presence of a recorded decision are reported without name matching.
Their readers use their own roles. An active legacy row without a recorded
decision is flagged separately for verified replacement; a verified UUID
assignment lacking effective module/current-tab/C1 View is also a blocker.
No grant, approver exemption, legacy label correction or data rewrite is implied.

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

## Engine integration assessment — recommendation only

The copied engine and Approval Workflow UI remain untouched. No engine card,
gateway call, workflow, notification, role restriction or integration was
added for C1.

`docs/APPROVAL-ENGINE-REPLIT-RULES.md`, rules 1–3, permits host wiring through
`server/v2/approvals/gateway.ts` and role-approver resolution. Rule 3 explicitly
forbids per-record picked approvers in an engine flow. The integration guide's
section 1 states the same product decision: approvers are roles, not names
picked on each record. C1's existing personal process is not an engine stage.

Rules 4, 6, 7 and 10 require module checks before submission, authenticated
actor identity, idempotent outcomes through the module repository, and closed
generic engine submit/decide HTTP routes. Rules 8–9 prohibit syncing engine
tables or changing ship/office sync. This task makes no exception to them.

### Possible future designs

**Intersection, only if explicitly approved by the engine owner:** retain a
role-based active engine stage and resolve its eligible members normally.
Recruitment's host service could additionally check that the same authenticated
person is the frozen chosen individual, before calling the gateway. Both
checks must pass; a chosen UUID never replaces the engine's role resolver.
This is a new policy choice, not a workaround authorized by rule 3. If the
rule prohibits even a host-side individual restriction, the engine owner must
clarify/amend it first.

| Case | Required future behavior or decision |
| --- | --- |
| Picked person is outside the active role/stage | Refuse; picking them cannot grant engine authority. Decide separately how to correct the pending selection. |
| Stage has several possible role members | The host could narrow to the picked eligible member only after policy approval; it cannot silently change role quorum or let that person's vote satisfy other required roles. |
| Pending reassignment | Requires explicit, audited reassignment and a consistent check against the active stage; decide whether existing stage votes remain valid before building it. Never rewrite a retained decision. |
| No workflow configured or workflow disabled | Rule 5 requires exactly today's behavior: this task's verified personal C1 process, not an invented automatic approval or new denial. |
| No assignee | Preserve the accepted Sail Admin/Super Admin policy for the existing personal process. Whether/how that exception intersects a configured engine stage needs explicit policy; do not invent a stage bypass. Legacy/unresolved assignments are not an empty set. |

**Separate recommendation and formal approval:** C1 can remain a person's
verified recommendation, while a separately named engine action records the
formal role-authorized stage decision. The recommendation must not appear as
an engine approval or automatically satisfy a stage. This preserves rule 3
without narrowing engine role membership; it still needs the user to define
which record/status the formal stage controls and how recommendations relate
to it.

**Recommendation:** keep the current personal C1 process independent. For a
later role-based workflow, prefer the separate-recommendation design unless
the engine owner explicitly authorizes the intersection. It is the smaller
engine-policy change, but is not approval to build it now. No engine defect
was identified or patched in this task.

## Operator actions before the next release

1. Confirm the deployed boundary and tenant migration ledgers; this assessment
   starts after `cf5b568`, and does not replace the current-release guide.
2. Run the read-only Part C access report for every intended tenant and review
   its flagged identities, role access and B8/C1 differences. No production
   database was queried here. A clean development report is not production
   clearance.
3. Apply only missing migrations through the normal ledger runner, in order:
   0284 identity/history and first resource constraint; 0285 second resource
   constraint; 0286 direct initial-decision guard. No grants/backfill are
   seeded. Do not roll back by dropping history or modifying legacy records.
4. Test parent-authenticated assigned approver without Edit, administrator
   cross-person refusal, read-only history, pending legacy replacement,
   section denials and nomination reconciliation on the real role model.
5. Restrict role creation/renaming to trusted parent administrators because the
   accepted no-assignee fallback depends on the exact names Sail Admin and
   Super Admin. That policy remains accepted, not an engine defect.

## Main-preview acceptance and development effects

The fixture register entry is **Recruitment Part C acceptance — 25-Nov-2026**
in `docs/company-form-regression-fixtures.md`. Existing candidate
`a4200000-0000-4000-8000-000000000040`, TEST ONLY ATTACHMENT CANDIDATE,
and existing personas 1 (Sail Admin) and 3 (Crewing Manager) were reused.
The latter role has only fixture user 3; it originally has all four tab
View/Create/Edit/Delete grants. The actor's frozen designation is Crew
Executive, independently of the role name Crewing Manager.

Development personas select an authenticated master-user identity in the
existing development-only path. The new Office-category, current-tab,
section-action, exact-candidate/tenant and own-UUID checks still run; no new
authorization bypass was added. Normal parent sign-in is not verified by
these personas and remains an operator release check.

Clicked-through evidence under `generated-artifacts/recruitment-part-c-main/`:

| Evidence | Result |
| --- | --- |
| `01-part-c-grid-inherited.jpg` | Separate Part C rows and inherited rights. |
| `03-c1-view-only.jpg` | All tab Edit removed, C1 Create/Delete denied; effective C1 View only. |
| `04-owned-recording-1.jpg` to `-3.jpg` | Assigned user recorded Yes, changed to No and cleared it without Edit. |
| `05-history-view-only.jpg` | Three retained, frozen previous/new events readable with C1 View only. |
| `06-other-person-read-only.jpg` | Sail Admin could read the other person's row but had no decision control. Server impersonation refusals are also covered by the integration tests. |
| `08-c2-saved-without-c1-replay.jpg`, `09-c3-saved-without-c1-replay.jpg` | Independent C2/C3 saves; C1 history stayed at three events, with no C1 mutation request. |
| `10-latest-cleared-with-retained-history.jpg`, `07-narrow-part-c.jpg` | Explicitly cleared latest state, retained history and narrow viewport. |

The original acceptance and section-save JSON reports retain the requests,
identities and row IDs. An early section-save observer used the query-key
wording rather than the actual `/decision` route and timed out **after** the
successful screen save. Its saved request report is retained; the corrected
rerun reused both rows and verified the unchanged history. No duplicate C2/C3
parents were created.

No registered pending legacy C1 example exists in development. The real ten
legacy rows were not altered to manufacture evidence, and the development C1
insert guard was never disabled. A browser journey on the separate, identity-
verified test backend creates its own historical test-only row, restores its
insert guard before opening the screen, and cleans up the temporary row and
decision history afterward. It captures the legacy row and information icon,
the verified selection and written reason, the pending replacement alongside
the retained original, and the replacement approver's saved decision:
`generated-artifacts/recruitment-section-browser/c1-legacy-before.jpg`,
`c1-verified-replacement-with-reason.jpg`, `c1-replacement-pending.jpg`, and
`c1-replacement-decided-legacy-retained.jpg`. The test also checks the
original wording remains unchanged and the new decision has one history entry.
This is isolated-test-backend browser evidence, **not main-preview evidence**.

Final review also found that the C3 screen's existing-record checks used a
stale field name rather than the server's `decisionUuid`. The client now uses
the actual response identifier for existence, Edit/Create controls, unchanged
save detection and status transitions. A real-shaped test-backend browser
fixture verifies that an Edit-only user can change an existing decision,
unchanged Save is disabled without a write, and an assignment-only change
does not replay candidate status or Crew Pool transfer. The fixture's
submitted-by value remains unchanged during that assignment-only save.

### Writes, not a claim of zero development changes

The read-only before snapshot contained 294 tables and 16,347 rows. After
the schema changes and registered acceptance it contains 295 tables and
16,414 rows:

| Table/category | Before | After | Explanation |
| --- | ---: | ---: | --- |
| Migration ledger | 305 | 308 | 0284–0286. |
| C1 assignments | 10 | 11 | One registered verified assignment; original ten retained. |
| C1 decision history | absent | 3 | Fixture Yes → No → cleared. |
| C2 parents / vessel-type children | 13 / 78 | 14 / 79 | One registered suitability and one child. |
| C3 parents | 7 | 8 | One registered Waitlist decision. |
| Candidates | 15 | 15 | Only the registered candidate's status moved to Waitlisted. |
| Menu-grant rows | 1,552 | 1,553 | Existing combined-save behavior materialized an all-false fixture-role Approval Workflow row; it grants nothing. |
| Access audit / search rows | 412 / 50 | 440 / 78 | Fixture permission changes and restoration; all target the fixture manager role. |

Every other table retained its exact count/content fingerprint. Before
acceptance, the original C1 content, projected onto its original columns,
matched the before fingerprint exactly (`8fed17653ac05f53178324e20e00e419`).
The new columns explain its schema-level row-JSON difference; they do not
represent a legacy backfill. Fixture tab flags were restored and C1 denials
removed; their update metadata and the retained audit are expected writes.
The new all-false fixture menu row is explicitly registered, not hidden.
Production was never queried or changed.

### Existing limitations left unchanged

- Pending verified reassignment retains the latest assignment stamp, not a
  full append-only history of every earlier pending assignee. It cannot
  reassign a row with a recorded decision.
- C3's existing submitted-by fields remain client-supplied, unlike the new
  C1 server-verified stamps. The development persona fixture displayed
  `Unknown User, Unknown Position` there. This is not a verified C3 identity,
  and it is not silently corrected by the C1 work.
- No C1 decision-driven candidate transition exists to demonstrate. C3/manual
  transitions remain independent; no quorum or automatic consequence was
  invented.

## Closing verification

### Follow-up repair of the two closing-review findings (next release)

These repairs are **not part of the cf5b568 release**.

* Header **Save Draft** on Part C now reports **“Part C was not saved”**
  and directs the user to Save C2 / Save C3. It sends no mutation, reports no
  success, and does not refresh away unsaved input. C1 decisions remain
  exclusively on their own verified decision path.
* C2 and C3 keep independent dirty revisions. Background query refreshes,
  including those caused by saving the other section, do not overwrite
  unsaved local edits. A successful dedicated save clears only its own saved
  revision; newer edits made during that request remain dirty. Failed saves
  leave edits intact. This is in-memory protection against data refetches,
  not a promise to persist unsaved work across closing the browser.
* The explicit legacy replacement path first validates the exact source as
  pending and legacy and requires the written reason. Only that validated
  source is excluded from the duplicate-approver check. Thus a legacy UUID
  can be replaced by the same verified UUID, while any other active
  assignment still conflicts. No legacy row is converted or rewritten.
* Real-screen regression tests use only the isolated test backend and its
  synthetic candidates: text and UUID legacy replacements, preserved original
  rows and replacement decisions, header refusal without writes, dedicated
  C2/C3 saves and preservation of the other section's dirty input.
  Historical test setup alters guards only inside the isolated database's
  setup transaction and restores them before the browser starts.
* No new migration, permission, role grant, approval-engine change or
  development fixture mutation is needed for these repairs. The release
  worksheet separately records the confirmed production git boundary and
  still requires the operator's per-tenant production ledger check.

The figures below describe the earlier #470 closing run, not the follow-up
repair run. The repair's closing report quotes its own full-run named-baseline
and manifest results and actual final-HEAD compiler count.

Normal, unfiltered `npm test`, completed 25-Nov-2026:

- **284 suite files:** 263 passed, 21 contain known failures.
- **3,508 tests:** 3,280 passed, 161 known failed, 67 known pending.
- No new failure/pending identity and no unhandled error. The allowance was
  neither widened nor regenerated.
- The dedicated approval configuration passed **6 files / 44 tests**.
- All **15** engine file SHA-256 values match the before inventory. No
  Approval Workflow source file changed; the private package mirror count
  in the lockfile is **0**.
- Original C1, C2, C3 and C2 vessel-type rows, excluding only newly registered
  fixture rows and projecting C1 onto its original columns, match their
  before content fingerprints exactly.
- The final-HEAD compiler count and backend restart time are reported from
  actual runs in the closing report, not carried forward from interim checks.

Exact full-run gate output:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

Evidence: `generated-artifacts/recruitment-part-c-preflight/full-final.log`,
`full-final.vitest.json`, `named-final.log`, `manifest-final.log`,
`approvals-final.log`, and `kept-integrity-final.json`.

The first full run exposed four browser failures. The Part B success
notification had been removed with the obsolete Part C replay and was
restored unchanged. C3-specific tests now require C3's independent save
message and prove that it neither persists staged B attachments nor calls C1;
child identity, comments and snapshot assertions remain. A focused rerun
passed **35/35**, followed by the complete passing named/manifest gate above.
The latest cleared state is now explicit even though its event has a date.
