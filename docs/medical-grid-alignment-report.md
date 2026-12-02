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

## Step 2 — closing gates and runtime handover

Step 1 commit: `5582d8079f9a717fbd76f1f92d78040e096c0c27`.
Step 2 changes only this report: records the full-run and compiler results,
evidence locations and restart procedure. The final documentation commit is
identified by `git log -1` and `final-runtime.json` in the evidence directory;
that runtime evidence is captured after the final commit without another
source edit.

The normal, unmodified `npm test` ran **2026-12-02 10:50:59–11:05:22 UTC**,
with the main backend stopped and no concurrent Agent compiler, benchmark,
browser capture or helper workload. No retries, timeout increases,
serialisation changes, baseline changes or guard changes.

Results: **3,437 passed, 161 failed, 67 skipped**, 299 suite files.
`npm test` exits 1 because the reviewed named failures remain. Both required
gates exit 0:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

Focused Medical control tests: **9/9 passed**. Browser component comparison:
untick/re-tick passed, no browser errors. An initial capture-driver import
used `playwright`, which this workspace does not expose as a top-level
package; it was corrected to the already installed `@playwright/test`.
No dependency or configuration change.

Read-only compiler-host comparison against the approved 212-diagnostic
baseline (`b78d1bf4f5dcaa11bca8e34dcda040c6eda1d1de`):

```json
{
  "baselineCount": 212,
  "currentCount": 212,
  "introduced": []
}
```

Gate evidence is under `generated-artifacts/medical-grid-alignment/`:
`full-run-start.txt`, `full-run-status.txt`, `full-npm-test.log`,
`full-run-results.json`, `named-baseline.log`, `company-manifest.log`,
`typescript-comparison.log`, and `all-role-comparison.json`.

The final-HEAD compiler comparison is retained as
`final-typescript-comparison.log`. Backend startup is deliberately deferred
until after the final documentation commit. Its actual PID, start time and
final HEAD are recorded in `final-runtime.json`; development table fingerprints
before and after startup are recorded alongside it. Screenshots and any
read-only UI inspection must not save a permission or other business record.

## Discuss following point with your Development Team

No additional correction is proposed in this presentation-only task.
