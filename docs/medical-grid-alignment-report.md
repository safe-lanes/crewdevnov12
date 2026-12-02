# Medical permission grid alignment

## Scope

Presentation and control behaviour only. The database model, resource keys,
source grants, permission enforcement, audit capture and atomic Save are
unchanged. No migration or server-side change.

## Step 1 — compact allowed-state controls

- `client/src/modules/admin/MedicalSectionPermissionEditor.tsx` — matches the
  existing grid's columns and compact rows; five allowed-state controls per
  row; one click/hover/focus information icon per part.
- `tests/unit/modules/admin/medical-section-permission-editor.test.tsx` —
  verifies allowed-state toggles, unavailable controls, Select All, retained
  unrelated denials, vessel restrictions and unchanged loading protection.
- `scripts/capture-medical-grid-comparison.mjs` — renders the actual old and
  current React components side by side without any backend or database;
  tests browser untick/re-tick behaviour and captures comparison evidence.
- `docs/medical-grid-alignment-report.md` — scope, evidence, gates, commits and
  development-write record.

Checked means allowed. Unticking adds only a denial; re-ticking removes it.
Select All changes only actionable permissions for that part. Unavailable
permissions stay greyed and unticked. Merely opening the editor produces no
change. No row still means inherit; a row still cannot grant.

Fitness View retains its independent operational-source denial control:
where CP Medical View is absent but the existing operational Fitness source is
available, the tick represents that operational access, **not** Crew Database
Medical access. Its information icon explains the distinction and the Vessel
View plus Vessel Database View source. Clinical and vessel write restrictions
are unchanged.

### Evidence

`generated-artifacts/medical-grid-alignment/` contains:

- `before-after-0.png` — CP Medical View inherited and allowed.
- `before-after-1.png` — no CP Medical rights, no operational source.
- `before-after-2.png` — no CP Medical View, independent operational source.
- `before-after.png` — all three comparisons.
- `information-open.png` — opened information icon.
- `comparison.html` — rendered actual components with identical browser-only
  input props; the old component comes from
  `e6edbeb9f4eafba30bb5f09cfc33012a74071607`.
- `render-result.json` — browser verification result.

These are component renders, not screenshots of altered database grants.
No role, user or fixture was created for them.

### Compatibility comparison

The existing `scripts/verify-crew-medical-stage-two.ts` was run unchanged.
It read development role/source facts in a read-only transaction, compared
the existing permission reader in a disposable isolated-test schema, and
removed that schema afterwards.

Result: **61 roles; zero gains, zero losses, zero differences with no denial
configured**. Both CP Medical-derived actions and independent operational
Fitness visibility were compared. Storage and server enforcement were not
changed by this task.

### Development-data writes

None. Comparison reads development only. Isolated test writes are the
pre-existing suite setup/teardown and the disposable comparison data:
61 role facts, 124 grant facts, 10,000 synthetic crew, 10,000 Medical records,
1,000 visits, 100 assignments and one attachment; schema removed.
No grants, users, crew, visits, audit rows or files in development were changed.
Production was not queried.

## Step 2 — closing gates

To be filled with the actual normal full-run results, final-HEAD compiler
comparison, commit identifiers and backend start time. The backend remains
stopped until after the final commit.

## Discuss following point with your Development Team

No additional correction is proposed in this presentation-only task.
