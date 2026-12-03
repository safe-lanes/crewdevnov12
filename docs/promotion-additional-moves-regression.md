# Additional promotion moves: behaviour and regression evidence

## Scope and limits

This extension adds explicit directional rank changes within Promotions. It is not
a replacement for the existing hierarchy or Primary/Secondary configuration.
No finite test suite proves that a change is regression-free.

Example:

```
Normal: AB → [Pumpman Primary / Bosun Secondary] → Fifth Engineer
Additional: Pumpman → Bosun
Additional: Bosun → Pumpman
```

Each additional direction must be configured separately. A reverse direction is
never inferred. No six-month waiting period, automatic demotion approval, waiver
of qualifications, or new execution mechanism is introduced.

## Configuration and persistence

- One additive table: `adm_promotion_additional_moves_v2`.
- No columns added to existing tables by this extension.
- Source/target use active, applicable company base-rank UUIDs.
- Active direction is unique; self-moves are prohibited by server and database.
- Cycles remain prohibited in the normal hierarchy. Explicit additional
  directions may form a pair because they describe separate career events.
- Normal Primary/Secondary defaults and relative choice ordering remain intact.
- Additional choices append to normal choices and are deduplicated.
- Additional-only sources require a user-started review; they never acquire a
  fabricated Primary or trigger automatic review creation.
- Deletes are soft deletes and affect only one configured direction.
- Configuration operations use the existing tenant database and shared
  configuration advisory lock. They never write crew rank or historical reviews.

## API contract

- `GET /api/v2/admin/promotion-additional-moves`
- `POST /api/v2/admin/promotion-additional-moves`
  accepts only `sourceRankUuid` and `targetRankUuid`.
- `DELETE /api/v2/admin/promotion-additional-moves/:moveUuid`
- Creation/deletion require explicit Rank Admin create/delete permissions.
- Audit identity comes from the authenticated request, not the body.
- The existing crew destination-options API may now return `priority: "additional"`.
  It does not change normal primary/secondary values.
- The legacy crew/rank review lookup now resolves an open current-source event,
  not an arbitrary completed event. Completed records open by review UUID.

## Repeated reviews and historical safety

- `AB → Pumpman → Bosun → Pumpman` creates three distinct review UUIDs.
- A completed destination does not suppress a later review to the same rank.
- Checklist progress, answers, comments, attachments and approvals remain
  associated with their original review, never implicitly reused.
- Submitted review version/destination locks remain.
- Empty draft retargeting still requires the expected previous destination.
- A saved checklist or evidence prevents destination switching.
- Stale checklist writes are rejected and the editor remains open.
- A review from a different current source rank cannot be updated/executed as
  though it belongs to the current rank period.
- The existing unique-per-review execution ledger retains exactly-once
  application; source/destination/effective date remain separate per event.
- The existing vessel position locking, sea-service and Rest Hours split
  consumers are retained, not replaced.
- History fallback never guesses a predecessor for an additional-move target
  without a saved source. Old data without snapshots may show an unknown source
  rather than a false historical rank.

## Automated regression matrix

Command: `npx vitest run --config vitest.promotion-destinations.config.ts`

Result at delivery: **332 passed across 18 files**.

| Area | Covered cases |
| --- | --- |
| Normal hierarchy | Sequential paths, neutral Select persistence, grouped alternatives, onward progression, top peers, duplicate ranks, orphan/multiple Secondary, cycles, compatibility errors |
| Primary/Secondary | New-review Primary default, saved Secondary retention, unchanged rank-only A1 labels, scalar destination, immutable submitted identity |
| Additional rules | No rules preserves choices; one-way and explicit reverse; multiple destinations including OS; extra-only source; duplicate target deduplication; absent/deleted/invalid target |
| Configuration writes | Exact source/target identities, duplicate/self/unavailable rejection, soft removal, recreate, reverse/unrelated preservation, simulated rollback |
| Security | Strict payloads, forged actor/unsupported reverse fields rejected, JWT actor attribution, create/delete permission grants and denial, unresolved-role denial |
| Repeated events | Completed review does not block create/retarget/auto-create; current-source lookup excludes history and stale-source drafts; concurrent create yields one new event |
| Checklist/evidence | Save UUID/expected target, saved evidence locks, stale tab rejection, readable failure and preserved editor |
| Execution | Independent AB→Pumpman→Bosun→Pumpman ledgers, source rank at each event, idempotent replay, stale-source protection, both completion timing paths |
| Linked consumers | Existing Rotation planning, prior-joining destination selection, position concurrency, Appraisal tests, sea-service/Rest Hours consumer calls |
| UI failure handling | Permission-hidden controls, confirmation cancellation, create failure retains choices, load error distinct from empty, filtered invalid targets |
| Historical fallback | Saved source retained; ambiguous branching sources not guessed |

Unit tests exercise real application logic with simulated SQL/service boundaries.
They are not a live multi-tenant, payroll, vessel sign-on or database-concurrency
acceptance test.

## Browser checks

Command: `npx playwright test --config playwright.promotion-destinations.config.ts`

Five flows passed, with the corrected additional-only reopen test run separately:

1. Existing inline priorities save/reopen, grouped display and reset to Select.
2. Add both explicit directions, reopen configuration, remove one direction only.
3. Additional-only review opens/reopens by UUID with rank-only destination.
4. Existing Secondary review opens, changes while empty, saves and reopens.
5. Checklist left open in another tab cannot save against a changed destination.

Browser tests use the real UI but intercept all `/api/` calls. They do not create
operational crew, configuration or review records. The existing module consumes
the deep-link query after opening; reopen tests navigate explicitly to the UUID.

## Database and build checks

- Real development PostgreSQL constraints checked using a temporary table copied
  from the new table and a rolled-back transaction.
- Duplicate active direction rejected, self-move rejected, explicit reverse
  accepted. No persistent test fixtures left.
- Additional-move configuration table contains no enabled rules at delivery.
- Frontend and backend builds passed.
- TypeScript remains at 222 pre-existing diagnostics, with no diagnostics in the
  changed/new application files.

## Release gates and remaining limitations

1. Apply the additive schema through the project's approved release flow before
   serving code that reads the new table; do not drop identity/history data on
   rollback. Development and production are separate.
2. Release the frontend/backend together, including clients understanding the
   additional choice classification and active-event lookup contract.
3. Verify real-role authorization and cross-tenant isolation in a verified
   isolated environment. Do not bypass authentication to obtain acceptance.
4. Run actual AB→Pumpman→Bosun→Pumpman events using isolated crew, including
   approvals, repeated target selection, checklist reopening, both promotion
   timing paths, history, vessel placement, sea-service and Rest Hours.
5. Validate Accounts separately. Its previously identified ledger rank-label
   versus wage-scale rank-ID mismatch was not repaired by this extension.
6. The existing review controller still accepts body-supplied auditUserUuid;
   additional-move controllers do not. Broader audit-attribution hardening is
   separate from this bounded feature.
7. A saved form and execution follow-ups retain existing separate commit
   boundaries. Do not blindly retry a promotion after a follow-up failure.

No publishing, production migration, historical backfill, payroll rewrite or
operational crew promotion was performed as part of this verification.
