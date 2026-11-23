# Recruitment section rows — checkbox presentation

## Scope

Presentation-only follow-up to the Recruitment section-access implementation.
Starting HEAD: `212f8165acb4c94f20911abd6ca8079c214c391b`.

The only product file changed is
`client/src/modules/admin/RecruitmentSectionPermissionEditor.tsx`.
There are no changes to the server, shared rights calculation, API contracts,
parent Save handler, audit writer, database schema or migrations. No Approval
Workflow or approval-engine file is changed.

## Presentation decisions

- Reuse the grid's existing Radix Checkbox component, 18px dimensions and blue
  checked styling. Remove the native dropdowns and the inline “Allowed” text.
- Ticked means inheritance with an underlying right. Unticking emits the same
  `{resource, action}` denial as the old dropdown; ticking removes that pair.
- An override is unticked with a textual **Denied** marker. Only a row containing
  an override has **Use inherited permissions**.
- If no tab supplies the underlying right, the checkbox is disabled and
  unticked. Its focusable wrapper explains on hover, focus or tap:
  “This role does not have this right on Recruitment.”
- An already-stored denial is never automatically removed if its underlying
  rights disappear. Its Denied marker and explicit row-restoration action remain.
- When tabs differ, the checkbox inherits the existing tab-dependent decision;
  it is ticked if an underlying right exists on any tab. An information control
  beside it exposes all four tab decisions. Ticking is not a grant on a tab that
  lacks the underlying right. No fourth permission state or new decision is stored.
- **Remove**, rather than repurpose, the grey section Select All placeholder.
  Leave its column blank to preserve alignment. Other rows' Select All behavior
  is untouched.
- Remove both “Grouping only” labels. Collapsible groups use the same
  ChevronDown/ChevronRight icons as the grid, with expanded-state attributes.
- Put the requested explanation behind an information button beside
  **Part B — Company Processing**. Hover, focus and tap/Enter/Space expose it;
  Escape dismisses it. The exact text is:

  > These sections follow this role’s Recruitment rights above. Untick to remove a right for one section only. Create and Delete inside a section follow the Recruitment Edit right.

## Focus, sizing and screenshots

The main-preview acceptance journey reuses the previously registered
Crewing Manager role and Sail Admin management persona. It makes no saved
changes. Denial and base-tab edits in this journey are explicitly **unsaved**,
then discarded by reloading; the original checked state and disabled Save button
are verified afterwards.

- At **1366 × 768**, all eight section rows are visible together in the grid's
  scroll viewport. Each measures **40px** high; all eight bounding boxes are
  inside the viewport. There is no second, inner list to scroll.
- The information button is followed in keyboard order by B1 View.
- At **900px** width, controls remain usable and the document does not overflow
  horizontally. Per-tab explanations and unavailable-right help are exercised.
- The isolated browser test uses Space to untick B3, saves it through the screen,
  and then ticks and saves it again.

Main-preview screenshots and measurements:
`generated-artifacts/recruitment-checkbox-grid/main-preview/`.
The JSON evidence records no page errors, no write requests, and successful
discard of the unsaved changes. These are approved development-persona checks,
not evidence of parent-application production sign-in.

## Stored-decision and audit equivalence

`tests/integration/recruitment-section-grid-browser.test.ts` creates an ordinary
synthetic Office manager with explicit Access Control management and Recruitment
rights, entirely in the registered test database. Both frontend assets and every
API request use the dedicated test backend. No fixture is created in development.

Through the actual screen it focuses B3 View, presses Space, and clicks the
existing Save button. Raw SQL verifies exactly one section row:

```text
resource_key = recruitment.part_b.b3
action       = view
decision     = deny
updated_by_uuid = the server actor's master-user ID
```

It verifies exactly one B3 audit entry with the existing representation:

```text
event        = grant_change
resource     = recruitment.part_b.b3
action       = view
before_value = null
after_value  = deny
permission_display_label = B3 — Security Checks — View
```

The entry retains the frozen actor name, affected role name, server actor ID and
recording time. Ticking and saving removes the override and adds the existing
`deny → null` restoration event, with “uses inherited permissions” in its frozen
label. The first audit entry remains unchanged when queried again.
The test waits for routed requests to settle before closing the browser and
removing synthetic operational fixtures; append-only audit history is retained.

The existing combined Save writer can still materialize unrelated absent
all-false menu rows and their audits; this previously reported behavior is not
changed. The equivalence assertion above is specifically for the B3 decision
and its audit entry.

## Verification record

Focused verification: **12 passed** — 11 component cases and one real browser
save/audit/restoration case. The component cases cover all three checkbox
presentations, mixed-tab hints, preserved dormant denials, parent-disabled state,
exact denial payload, explicit restoration, collapsible headings and keyboard
help.

Full-suite, named-baseline, manifest and final-HEAD compiler results are recorded
at closing, below.

The first full run produced **3061 passed / 162 failed / 67 pending**. Its
Company Forms manifest passed (113 files, 828 tests), but the named baseline
correctly rejected an additional B1 history browser failure: the test read
`h4.allTextContents()` immediately after clicking a submission while its separate
detail query was still loading. The existing product has explicit “Loading
submission content” UI. A test-only readiness assertion now waits for the first
expected heading before retaining the original complete wording/order checks.
No product-history code, test retries, timeout limits or allowances changed.
The full suite was rerun after this synchronization correction.

The test-only synchronization correction was committed separately as
`ca2b02e032171ebff023c80d7217684d6753462f`.

The completed rerun contains **3062 passed / 161 known failures / 67 pending**
across **275 files**. All 19 Recruitment section-browser cases, all 11 grid unit
cases and the isolated grid save/audit browser case pass within that full run.
No baseline, manifest inventory, retry count or timeout limit was widened.

Exact gate outputs from that full run:

```text
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
```

The gate inputs and logs are retained under
`generated-artifacts/recruitment-history-preflight/checkbox-full-2-results.json`,
`checkbox-manifest-2.log` and `checkbox-named-2.log`. The first rejected run is
retained separately; it is not counted as a gate pass.

The final-HEAD compiler comparison and post-commit backend/preview timestamps
are recorded in the closing response and generated evidence, after the final
implementation commit. The TypeScript ceiling remains **212**.

## Development-data verification

Read-only snapshots before and after the main-preview journey have the same
database identity and identical counts and full-content fingerprints for
**all 294 public tables (16,345 rows)**. There are no development-data writes,
new main-preview fixtures, audit entries, migrations, role grants or saved
configuration changes in this task. The persistence/audit proof writes only
disposable operational fixtures and retained audit history in the registered
test database. Production is not queried or changed.

## Changed files

1. `client/src/modules/admin/RecruitmentSectionPermissionEditor.tsx` —
   checkbox presentation, compact rows, conditional restore and accessible help.
2. `tests/unit/recruitment-section-grid.test.tsx` —
   replace dropdown assertions and test the new presentation without changing
   the existing screening-content assertions.
3. `tests/integration/recruitment-section-grid-browser.test.ts` —
   isolated real-screen save, raw stored-decision/audit assertions and restoration.
4. `scripts/verify-recruitment-section-access-main.mjs` —
   support the new controls and add an unsaved-only presentation journey;
   retain the explicit saved enforcement/PDF journey.
5. `docs/recruitment-section-checkbox-grid.md` — this evidence and scope record.
6. `docs/recruitment-section-access.md` — link the original implementation
   record to the current presentation report without rewriting historical results.
7. `tests/integration/recruitment-section-browser.test.ts` — await the asynchronous
   selected-history rendering before the existing exact heading-order assertions.
