# Generic promotion destinations: release checks

## Behavior agreed with the user
- Any source company rank can have one primary and one optional secondary destination.
- New reviews default primary. Existing reviews retain one saved selection.
- Changing destination is permitted only before first submission and only without saved answers, comments, evidence, training needs or approvals. Local edits also disable switching until the form is reopened.
- Removing a destination never rewrites existing reviews. It blocks first submission while that destination is invalid; submitted reviews continue with their pinned version and existing execution checks.
- Checklist and other evidence saves carry the destination seen by that editor; the server validates it under the crew write lock even if the request does not change the destination. A stale tab must reopen rather than attach evidence to a newly selected rank.
- A background refetch cannot silently replace an editor's destination identity while it holds local answers. Only that editor's acknowledged save advances the identity.

## Coordinated release order
1. Review additive migration `0272_generic_promotion_destinations.sql` against the project's existing tenant migration process. No rows are backfilled, deleted or rewritten by this migration.
2. Confirm the new table and the three nullable review snapshot columns exist in each target tenant before serving the new backend. Development and production are separate targets; this task does not authorize publishing or running production migrations.
3. Deploy backend and frontend together. Do not enable new mappings against an old backend or serve a new backend before its schema is available.
   Forms/checklists already open before the release must be reopened: unversioned partial evidence writes are intentionally rejected rather than attached to an unverified destination.
4. Check that authorized Rank Admin users can save/reopen one primary and optional secondary configuration. Check an unrelated engineering source as well as a ratings source.
5. Check both choices through draft save, refresh, UUID reopen, first submission, approval, and the existing prior-joining/onboard execution paths on isolated test fixtures.
6. Confirm existing single-path reviews, history, training links, attachments, vessel positions, sea-service dates and Rest Hours remain correct. Selecting/saving must not change current crew rank.

## Inline hierarchy controls
- Include the additive `0273_inline_promotion_rank_priorities.sql` metadata column before serving the inline hierarchy backend; release frontend and backend together. The development column was added and the existing migration runner recorded the idempotent migration. No production changes were made.
- The existing string rank path remains junior-to-senior. A Primary followed by an optional Secondary forms one destination group; both progress to the next higher group, not to each other. An entry-level Secondary, an orphan Secondary and multiple Secondaries in one group are rejected.
- Each editor rank defaults to Select (neutral sequential progression), retaining explicit saved priorities. The one hierarchy save atomically writes metadata and changed UUID-based destination slots under the shared configuration lock.
- All-primary legacy saves do not materialize unnecessary mappings. Changed slots are soft-retired, unchanged mapping UUIDs stay intact, and existing review/evidence records are never rewritten.
- Existing explicit mappings are checked before edit/delete. Incompatible groups are visibly blocked; standalone sources outside a hierarchy are reported rather than silently hidden. Do not clear mappings to bypass this guard.
- Direct destination writes cannot modify ranks already managed by inline hierarchy metadata. Use the hierarchy save action. Deleting a hierarchy retires its source mappings atomically; it does not modify old reviews or executed promotions.
- A1 options contain rank names only. Routine lock explanations are removed, but disabled selection, expected-target checks and actionable errors remain.
- Configuration create/edit/delete now enforce the corresponding Rank Admin permission and use the authenticated token actor, never a body-supplied audit identity.
- Retain the additive column on rollback. Rolling back to a reader that ignores inline priorities would interpret alternatives as sequential ranks; review configuration compatibility first rather than reverting only the UI.

## Automated checks
- `npx vitest run --config vitest.promotion-destinations.config.ts`
- `npx tsc --noEmit --incremental false` compared with the pre-change baseline; do not treat existing repository-wide errors as new regressions.
- Frontend/backend build, application restart, logs, and unsigned preview.
- PostgreSQL constraints checked using a temporary table in a rolled-back development transaction, never persistent crew fixtures.

## Recovery boundaries
- Additional explicit moves are stored separately; see `promotion-additional-moves-regression.md`. Removing a hierarchy does not remove separately configured additional moves.
- Removing an explicit mapping restores legacy next-rank resolution for that source. Review saved choices and first-submission validity before removing it.
- The preceding standalone-mapping recovery rule does not apply to inline-managed hierarchies: their stored row priorities remain authoritative when no explicit slot is necessary.
- Existing review destinations and canonical source snapshots are not cleared when mapping configuration changes.
- Do not drop the new table/columns to disable the feature; doing so would lose identity/history and break new readers.
- Once a promotion executes, disabling the dropdown or reverting application code does not reverse crew rank, vessel placement, sea-service or Rest Hours. Do not blindly replay execution or manually delete the ledger.
- A form save and the existing promotion execution hook retain separate commit boundaries. A later follow-up failure must not be interpreted as proof that the rank update did not commit.
- Onboard completion holds a separate outer position lock through fresh validation, form commit, ledger/rank commit, target placement and old-position sign-off. Do not move execution outside this lock or nest the ledger commit inside the form transaction.

## Pre-existing Accounts contract
Accounts consumes ledger destination text as a wage-scale rank identifier in some paths. The ledger currently stores rank labels, while wage-scale selection expects rank IDs. This is a pre-existing contract mismatch, not a reason to rewrite payroll or recompute historical pay in this feature. Validate it with a bounded fixture and report it separately before relying on payroll acceptance.

## Verification limitations
Isolated tests mock database and linked-service boundaries; they are not a production payroll reconciliation or a live vessel sign-on. The unsigned preview cannot authenticate as an actual office/ship user. Document any unavailable signed-in browser verification explicitly rather than describing this release as risk-free.

Browser fixtures load the real Admin and promotion form UI but intercept all actual `/api/` calls. They verify configuration save/reopen and selected destination save/refresh without creating crew records through the real review-list endpoint.

The two-tab browser fixture also checks that an old checklist remains open with a readable rejection after another tab changes the review destination. Concurrency unit fixtures exercise the real position-lock method, guard reads, completion hook, ledger engine, placement and sign-off with simulated SQL/persistence boundaries: a vacant target gets one Primary and one Secondary; when only one Secondary slot remains, the second crew is rejected before its review/rank commits. These are not live PostgreSQL concurrency or sign-on acceptance tests.

An additional legacy boundary run found pre-existing failures: Recruitment, Drugs & Alcohol and vessel-draft tests import schemas no longer exported by the unchanged `shared/schema.ts`; Crew Pool has two outdated required-field assertions; the Accounts test cannot initialize without a verified isolated test database. They are retained as a separate reproducible check in `vitest.promotion-boundary-baseline.config.ts`, not silently treated as passing or repaired by changing unrelated modules. These findings, the Accounts contract mismatch and signed-in acceptance remain release limitations.
