# Recruitment section actions follow matching current-tab rights

Starting HEAD: `d84f2c1b783e995f5fe9df44be2095ca63b848b5`.

## Decision and scope

| Section action | Candidate's current-status Recruitment tab |
| --- | --- |
| View | View, unchanged |
| Create | Create: add rows, comments, attachments or approver selections |
| Edit | Edit: change answers, existing rows/comments, or Submit |
| Delete | Delete: remove rows, comments, attachments or approver selections |

Existing section denials still only remove rights. No denial, grant, schema,
history, author, audit event or existing submission is migrated or rewritten.
View's category/module boundary and mutation-response/egress filtering remain
unchanged. The current-status mapping is unchanged.

The blanket tab-Edit prerequisite has been replaced by the presence of a tab
write right followed by the exact section-action check. Thus explicit
Create-only and Delete-only grants can work without falsely requiring Edit.
This is tested with synthetic test-database roles; no actual role is granted
new rights.

Aggregate saves calculate all additions, changes and removals before upserts,
submission stamps, history/file retention or staged byte writes. One missing
right rejects the whole transaction. Creating an otherwise empty parent as a
container for an authorized child addition does not require Edit. An empty new
answer save, answer changes and Submit still require Edit. Pure approver
additions/removals require Create/Delete respectively; replacing selections
requires both, and order-only changes retain the Edit requirement.

## Read-only development preflight

The preflight ran before enforcement code was changed, in an explicit
repeatable-read, read-only transaction. It compared all four tabs, excluded
deleted/inactive menu/grant rows, and accounted for existing section denials.
A second assessment through the extended report confirmed the same result.

| Impact | Roles and sections affected |
| --- | --- |
| Lose Create or Delete inherited from Edit | **None** |
| Gain Create or Delete without Edit | **None** |

There are **53 stored roles**, **212 role/tab combinations** including
implicit-deny combinations, and **76 configured live grant combinations**.
Under their current grants, Create/Edit/Delete already agree. No widening stop
condition was triggered. No grant was added, changed, renamed or reclassified.

The connected database is `heliumdb`, OID `16384`, matching the preceding
verification's stored identity. The startup text saying `crew_database` is a
hard-coded label, not an identity check. That unrelated logging code was not
changed. The preflight result is retained at
`generated-artifacts/recruitment-section-action-inheritance/development-preflight.json`.

## Production operator report

The existing command still needs only the target tenant's connection:

```sh
node scripts/recruitment-production-access-check.mjs > recruitment-access-review.json
```

It now returns `sectionCreateDeleteLosses` and `sectionCreateDeleteGains`, naming
the role, active state, current-status tab, action and affected B1–B8 sections.
Duplicate grant rows are OR-combined like runtime, and existing section denials
are applied. Inactive configured roles are identified rather than concealed.
The report remains compatible with a schema predating section overrides; if
the overrides table exists but is incomplete, the report refuses clearance.

Every loss requires review before release; any gain is a stop condition.
Either produces `reviewRequired` and CLI exit 2. Existing writer/identity,
status and incomplete-schema checks remain. The explicit read-only transaction
and read-only connection option remain, without application startup or seeding.
The existing integration test attempts a write and proves PostgreSQL refuses
it, compares table fingerprints, and now verifies actual Create/Delete loss
rows returned by the SQL-backed report.

**Production was not queried.** Development's dummy grants are not production
access clearance. The production checklist now records this review.

## Grid and verification

Each checkbox and mixed-tab breakdown now uses its matching tab right. An
absent matching right is greyed with the existing hover. No stored decision is
created just by displaying an unavailable right.

The exact Part B explanation is now:

> These sections follow this role’s Recruitment rights above. Untick to remove a right for one section only.

Coverage includes the sixteen independent View/Create/Edit/Delete combinations,
unchanged deny-only narrowing, mixed tabs, missing rights, independent
Create/Delete without Edit, and the production impact classifier.

Authenticated API coverage uses real JWT verification with bypass disabled:

- Edit without Create cannot add directly or through an aggregate.
- Edit without Delete cannot remove directly or through an aggregate.
- Edit alone can Submit without child additions/removals.
- Create-only and Delete-only direct comments work without a blanket Edit gate.
- Approver-selection additions/removals use their matching rights.
- A mixed save missing Delete leaves rows, stamps, frozen history and file
  effects unchanged.
- Create-only aggregate additions can create an empty parent container.
- The existing seventy-route authorization/ownership/egress cases remain.

The new successful Submit test uses a clean fixture section. The suite's older
main candidate deliberately holds blank attachment rows for denial probes;
those rows cannot produce a valid retained submission snapshot. The test uses
the existing immutable-history cleanup helper before removing its owned rows.
The initial broad focused command exceeded the execution tool's five-minute
limit after all nineteen screen cases passed; it is not reported as a complete
suite. The normal full run is executed as one uninterrupted background process,
without changing test timeouts, retries or file parallelism.

Main-preview verification reuses registered fixtures and the approved development
persona. Changes to tab checkboxes are unsaved visual probes, discarded by
reload. They demonstrate Create/Delete greyed while Edit remains checked and,
conversely, Create/Delete available while Edit is absent. No configuration Save
is clicked. Parent production sign-in is not part of this development check.

## Development writes

No development-data write is intended or needed. Read-only before/after snapshots
cover every public table's count and full-content fingerprint. The main-preview
request inventory must contain no mutating API request. Automated fixtures and
their temporary permission changes run only in the registered test database;
normal teardown restores/removes them. No new main-preview fixture is created.
Final measured results are recorded with the closing gates and runtime proof.

## Changed files

- `shared/recruitment-section-permissions.ts` — matching inheritance and shared approver-delta classification.
- `server/v2/recruitment/sectionPermissions.ts` — read all four tab rights without changing View boundaries.
- `server/v2/recruitment/screeningWriteAccess.ts` — exact mutation rights instead of a blanket Edit gate.
- `server/v2/recruitment/sectionAggregate.ts` — separate approver/answer deltas and child-container authorization.
- `client/src/modules/admin/AccessControlPage.tsx` — pass actual Create/Delete bits into the section grid.
- `client/src/modules/admin/RecruitmentSectionPermissionEditor.tsx` — match each checkbox and shorten the information text.
- `scripts/recruitment-production-access-check.mjs` — read-only section-action impact rows and review flags.
- `scripts/verify-recruitment-section-access-main.mjs` — unsaved matching-tab browser probes.
- `tests/integration/recruitment-screening-access.test.ts` — action-specific authorization, atomicity, Submit, report and teardown coverage.
- `tests/integration/recruitment-section-aggregate.test.ts` — explicitly grant synthetic fixture Create/Delete.
- `tests/integration/recruitment-section-browser.test.ts` — explicitly grant synthetic fixture Create/Delete.
- `tests/integration/recruitment-section-grid-browser.test.ts` — explicitly grant synthetic fixture Create/Delete.
- `tests/integration/recruitment-submission-provenance.test.ts` — explicitly grant synthetic fixture Create/Delete without changing stamp assertions.
- `tests/unit/recruitment-section-permissions.test.ts` — independent rights matrix and approver classification.
- `tests/unit/recruitment-section-grid.test.tsx` — matching grey states and exact information text.
- `tests/unit/recruitment-section-inheritance-report.test.ts` — loss/gain, denials, duplicates and inactive-role report tests.
- `docs/production-checklist.md` — require review of section-action impacts before release.
- `docs/recruitment-section-action-inheritance.md` — scope, preflight, file inventory and evidence record.

## Closing gates

The uninterrupted normal `npm test` run completed with **3088 passed / 161
known failures / 67 known pending**, across **276 files**. All 51 Recruitment
authorization cases, 23 permission cases, 12 grid cases, five report-classifier
cases and nineteen Recruitment screen cases passed within that full run.

Exact script outputs:

```text
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
```

The full reporter output and gate logs are retained under
`generated-artifacts/recruitment-section-action-inheritance/` as
`full-results.json`, `manifest.log` and `named.log`. No allowance or manifest
inventory was expanded. The pre-commit approval check also passed all 44 tests;
the copied approval engine's fifteen files have identical SHA-256 fingerprints.

The TypeScript ceiling remains **212**. Its actual final-HEAD comparison,
post-commit backend start, main-preview check time and final development-table
fingerprint comparison are recorded in the closing response and generated
`final-runtime.json`, after the implementation commit.
