# Crew Pool Access Control tree — display-only restructure

## Scope and resulting tree

No permission key, catalogue parent, stored label, grant, enforcement, source
right, server file or migration changed. The client builds the same catalogue
tree and applies a separate pure display transform. Save still enumerates
only the original catalogue menu IDs. B, G and the H heading are not resources.

```text
Crew Pool
  Crew Database
    A — Dashboard
    B — Seafarer's particulars              [five disabled controls]
    C — Travel & ID documents
    D — Training & certificates
    E — Sea service
    F — Medical                            [existing CP Medical controls]
      Fitness & expiry
      Clinical details
    G — Briefing & debriefing               [five disabled controls]
    H — Internal comments                  [group, no action controls]
      H1 — Internal comments
      H2 — Internal actions
  Terminated
```

The placeholders' information icons read exactly:
“Not yet configurable — inherits Crew Database.”

Medical children are deliberately not called F1/F2. The Fitness information
sentence covers fitness status, examination dates/expiry and exam/vessel
provenance. The Clinical sentence covers BP, weight, medication,
clinic/hospital, doctor visits and files. Both name CP Medical inheritance.
The independent operational Vessel expiry-source explanation is retained.

## Unchanged permission identities

These names and menu UUIDs were read from the development catalogue; neither
is renamed in storage. Only the rendered labels and nesting change.

| Display label | Existing authorization name | Unchanged resource key |
|---|---|---|
| Crew Pool | Crew Pool | `2dcbfb8e-8cf8-499e-ab9d-d21f9b635eb2` |
| Crew Database | Crew Database | `8e526cf4-d5ab-4e81-9736-bad10a722108` |
| A — Dashboard | CP Dashboard | `48638c2d-fc1e-49a3-84fa-8e00437a873f` |
| C — Travel & ID documents | CP Travel ID Documents | `82b25615-1f5e-48d8-af49-8028c2a2d440` |
| D — Training & certificates | CP Training Certificates | `4c3fc31d-7cac-426b-8d0e-ce554d3259dd` |
| E — Sea service | CP Sea Service | `2fc4f0be-3f92-4be1-b3e2-6d56074e670b` |
| F — Medical | CP Medical | `1dfc3ccf-2807-4cb6-928b-f3c15309f8f1` |
| Fitness & expiry | Medical deny-only resource | `crew_database.medical.fitness` |
| Clinical details | Medical deny-only resource | `crew_database.medical.clinical` |
| H1 — Internal comments | Internal Comments | `cp-internal-comments` |
| H2 — Internal actions | Internal Actions | `cp-internal-actions` |
| Terminated | Terminated | `d1118175-3169-4a9f-9f12-96aa880f6548` |

B and G have UI-only IDs `display-only:crew-pool:B` and
`display-only:crew-pool:G`; the H heading uses `display-only:crew-pool:H`.
None is sent to Save or registered in the permission catalogue.

All existing action availability is retained, including CP source rows'
existing disabled Delete controls and Terminated's View/Edit-only controls.
H1/H2 action behaviour is unchanged. Training readers, development-team
attachment routes, Part H enforcement and approval-engine files are untouched.

## Step 1 — implementation and focused checks

Changed files, one-line purposes:

- `client/src/modules/admin/crewPoolPermissionTree.ts` — extracts the original
  catalogue builder and adds the immutable display-only hierarchy transform.
- `client/src/modules/admin/AccessControlPage.tsx` — renders the transformed
  hierarchy, inert placeholders and H group; nests Medical controls under
  the original CP Medical row without changing grant/save handlers.
- `client/src/modules/admin/MedicalSectionPermissionEditor.tsx` — removes the
  duplicate F heading, indents the two children and specifies their fields.
- `tests/unit/crew-pool-permission-tree.test.ts` — verifies order, original
  keys/names, input immutability and preservation of unrelated/unknown rows.
- `tests/unit/access-control-panels.test.tsx` — verifies both Medical View
  states, inert placeholders, existing controls and original-only Save keys.
- `tests/unit/modules/admin/medical-section-permission-editor.test.tsx` —
  checks the duplicate heading is absent while all child behaviour remains.
- `tests/integration/crew-internal-browser.test.ts` — opens the new display-only
  H group and expects the requested H1/H2 labels; permission assertions,
  fixtures, guards, timeout and test name remain unchanged.
- `scripts/capture-crew-pool-tree.mjs` — read-only main-preview before/after
  captures for two existing roles; never edits or saves a permission.
- `scripts/verify-crew-pool-grid-hierarchy.ts` — read-only all-role catalogue
  comparison proving original resource identities/action inputs survive.
- `docs/crew-pool-grid-hierarchy-report.md` — scope, keys, compatibility,
  changed-file inventory and verification record.

Focused checks: **42/42 passed across three suites**. These include the four
new pure-tree tests and two full grid tests, one with Medical View and one
without. The existing Part H browser journey's label/navigation update is
verified in the normal full run, not represented as part of those 42.

### Effective-action comparison

The new read-only comparison covered **61 stored roles and all 85 active
catalogue resources**: **zero gains, zero losses**. Every original menu name
and resource ID appears exactly once after transformation. Input catalogue
rows are not mutated; display-only nodes are excluded from grants.

The existing Medical effective-actions/projection comparison was also run
unchanged in its disposable isolated-test schema: **61 roles, zero gains,
zero losses**, including independently sourced operational Fitness visibility.
The schema was removed. There were no production queries.

Evidence directory: `generated-artifacts/crew-pool-grid-hierarchy/`.
It contains both role comparisons and the main-preview `before-*` and
`after-*` tree images. The two roles are existing
**TEST ONLY Crewing Manager** (Medical View allowed) and
**PDF Layout Review Vessel** (no CP Medical View). No grants are changed to
produce these states. Before captures are from
`6abc0eb300b3ce52b38a779d20675eb5f7dd9bae`.

### Development-data writes

None. Main-preview inspection selects existing roles and expands the tree
only. Comparisons read development with a read-only transaction.
The unchanged isolated Medical comparison creates/removes its own private
schema containing 61 copied role facts, 124 grant facts, 10,000 synthetic crew,
10,000 Medical records, 1,000 visits, 100 assignments and one attachment.
Normal suites retain their pre-existing isolated fixture setup/teardown.
No main-preview user, crew, grant, file or visit is created or changed.

## Step 2 — closing gates

Step 1 commit: `5201ed7b6ffeefb67c75d39d05d343b1c8864e04`.
Step 2 commit: `96a2b665a5e6e2d2c966b1bdfe82b6be0197fa25`; it changes only
`docs/crew-pool-grid-hierarchy-report.md` to record closing gates and runtime
evidence locations. The subsequent capture-driver-only Step 3 is the final
HEAD, identified by `git log -1` and `final-runtime.json`.

The normal, unmodified full `npm test` ran **2 December 2026,
13:41:21–13:56:06 UTC**, with the main backend stopped and no other Agent
compiler, benchmark, screenshot helper or subagent workload.

Results: **3,443 passed / 161 failed / 67 skipped**, across 300 suite files.
The npm exit status is 1 because reviewed failures remain; both gate scripts
exit 0:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

The Part H browser test passed with the new display-only H group expanded
and the requested H1/H2 labels. Its test name, fixtures, guard operations,
permission assertions and timeout were not changed.

The implementation compiler comparison against the approved
`b78d1bf4f5dcaa11bca8e34dcda040c6eda1d1de` baseline reports:

```json
{
  "baselineCount": 212,
  "currentCount": 212,
  "introduced": []
}
```

No ceilings, baseline identities, retries, timeouts, serialisation or database
guards were changed. The final-HEAD comparison is captured after the final
documentation commit, before backend startup, in
`final-typescript-comparison.log`.

### Step 3 — screenshot-driver readiness correction

The first after-capture stopped because the driver used an immediate
`count()` to decide whether to navigate a mandatory menu. During role loading,
the tree is temporarily replaced; a zero count silently skipped navigation.
The saved diagnostic DOM showed Crew Database still collapsed, not a denied
Medical response. Direct navigation by the existing resource IDs, waiting
for each toggle to be enabled, rendered the complete tree successfully.

This step changes only:

- `scripts/capture-crew-pool-tree.mjs` — awaits mandatory navigation controls
  instead of silently skipping them while the role-bound grid loads.
- `docs/crew-pool-grid-hierarchy-report.md` — records the capture-driver issue
  and the unchanged scope of the passing full run.

No product or suite code changed after the normal full run; the corrected
driver is not part of `npm test`. No retry mechanism or longer timeout was
added. The backend was stopped before this evidence-only commit and is
started again only after the final commit. Final runtime evidence refers
to that last start.

Evidence under `generated-artifacts/crew-pool-grid-hierarchy/`:

- `focused-tests.log` — 42 passing focused tests.
- `all-role-grid-comparison.json` — all 61 roles and 85 catalogue resources,
  original key/name preservation and zero gains/losses.
- `medical-effective-comparison.json` — unchanged isolated Medical comparison.
- `full-npm-test.log`, `full-run-results.json`, `full-run-start.txt` and
  `full-run-status.txt` — normal full-run evidence.
- `named-baseline.log` and `company-manifest.log` — quoted gate output.
- `before-*`, `after-*` and `comparison-*.png` — actual main-preview trees for
  existing roles with and without CP Medical View.
- `final-runtime.json` — final commit time, actual backend PID and start time,
  captured after the final commit without another source edit.
- `development-before-start.json`, `development-after-start.json` and
  `development-write-comparison.json` — read-only public-table fingerprints
  across backend startup and read-only screenshot capture.

Backend startup is deliberately deferred until after the final commit.
No new migration is introduced. Actual main-preview captures select existing
roles and expand menus only; they do not Save or change a permission.

## Discuss following point with your Development Team

No additional correction is proposed in this display-only task.
