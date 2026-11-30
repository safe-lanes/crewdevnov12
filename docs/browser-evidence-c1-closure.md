# Browser failure evidence, storage isolation and C1 closing report

30 November 2026. Infrastructure and documentation only; no product changes.

## Outcome

The final **normal `npm test`** run met both full-run test gates:
**3,365 passed / 161 known failures / 67 known pending**, across **290 files /
3,593 assertions**. It ran from 03:27:01 to 03:39:43 UTC on 30-Nov-2026.
There were no unknown failures, unknown pending tests or unhandled errors.

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

The C1 assigned-approver journey passed in 5,650 ms. B7/C3 passed in 5,242 ms;
all three Part H cases passed. The collector's two self-checks passed in
919 ms and 733 ms. The result declares `fullRun.full: true` and an empty
browser-failure evidence list. No new failure-evidence files survived this
passing browser run. Raw `npm test` still exits 1 because of the 161 accepted
baseline failures; this is gated acceptance, not a claim of zero suite failures.

The infrastructure and C1 test closure are complete. Final compiler validation,
development-data verification and the backend start time are measured after
the report commit and given in the closing response; no earlier compiler or
runtime figure is being substituted for them.

## Storage isolation — direct answer

Browser storage was **not uniformly per-test**. Part H created its main context
and page in `beforeAll` at old lines 25–46 of
`tests/integration/crew-internal-browser.test.ts`; later cases could reuse that
context, including its cookies/storage. That is not proof that storage caused
the historical Part H assertion failure.

Recruitment already creates a new non-persistent context per call to its
test's `open()` helper (`tests/integration/recruitment-section-browser.test.ts:142`).
Its line 147 preserves a developer selection across reloads **within that
context**, not across separately created contexts.

Part H now creates its context/page in `beforeEach` and closes them in
`afterEach` (`crew-internal-browser.test.ts:47–50`). The normal Vitest adapter
rejects persistent profiles and imported storage state, and closes remaining
test contexts after the outcome is known. Closure captures evidence first,
clears cookies/local/session storage, and destroys the context, including
IndexedDB. The Playwright runner owns and destroys its own fresh per-test
contexts; the automatic evidence fixture does not close them prematurely.
Every switcher-using test therefore destroys its saved selection afterwards,
without breaking the intentional within-test reload.

## Evidence retained only on failure

Location:
`generated-artifacts/browser-failures/<UTC-time-and-suffix>/<suite--test>/`

PNG screenshots, HTML DOM, request/status/timing records, console/page errors
and selected-user/role facts are retained. Failed browser calls initiate capture
before their rejection reaches `finally`; pre-close snapshots cover ordinary
assertions. The JSON states its capture point and any unavailable fields.
Headers, cookies, request bodies and auth-token storage are not collected.
Passing tests discard automatic evidence and old fixed-path success captures.

The normal output and named-baseline gate print
`BROWSER FAILURE EVIDENCE: <test>: <directory>`.
The full-run JSON also retains these paths. See
`docs/browser-failure-evidence.md` for operation and security details.

## Verification history — no failed attempt omitted

All full runs used exactly **`npm test`**, with no extra command-line arguments,
custom configuration or replayed order. Existing `fileParallelism: false`,
timeouts, retries, baselines and manifest entries were not changed.

| Run | Source HEAD | Passed | Failed | Pending | Named gate | Manifest |
| --- | --- | ---: | ---: | ---: | --- | --- |
| First | `697ed7474357b814cb5dd0653d3a5dee451d66e5` | 3,359 | 167 | 67 | Failed | Passed |
| Second | `5b0e3739da6fcdd0168ef6a7a85ccf088f6fb8fb` | 3,365 | 161 | 67 | Failed: six suite errors | Failed: three expected files had suite errors |
| Final | `790401617daac5648ecce64fe676ebf26dc8ddac` | 3,365 | 161 | 67 | Passed | Passed |

Each completed first/second run discovered 290 files and 3,593 assertions.
The two added assertions are the infrastructure collector self-checks, not
Company Forms additions. Company Forms remains 113 expected files / 828 tests.

### First run: JPEG inference defect in the new collector

Suppressing a screenshot's `.jpg` output path caused Playwright to infer PNG.
Six existing callers passed JPEG `quality`, producing
`page.screenshot: options.quality is unsupported for the png screenshots`.
The captured browser call, DOM, PNG, network and selected identity identified
the cause. These six full test names, all in
`tests/integration/recruitment-section-browser.test.ts`, were rejected by the
named gate, not exempted:

- `exports fresh particulars, omits revoked Part A despite cached content, and keeps B/C readable`
- `replaces a pending legacy C1 assignment (TEST ONLY historical text) through the isolated test backend UI`
- `replaces a pending legacy C1 assignment (same verified UUID) through the isolated test backend UI`
- `submits all C1 decisions and confirms withdrawal as the developer-selected assigned approver without rewriting legacy rows`
- `shows compact C1 decisions to assignees and readers, with pending administration in the row menu`
- `offers empty C1 primary actions and only the named administrator's fallback link`

The cause was reported before repair. The collector now preserves the inferred
JPEG type; a regression assertion checks the JPEG signature with `quality`
and verifies that no success file is written.

### Second run: suite teardown signature, despite all browser bodies passing

Vitest rejected `afterAll(async (_context, suite) => ...)` because the first
fixture argument must be destructured. All six browser files acquired a suite
error. The manifest correctly rejected its three affected files even though
all **828 expected assertions passed**. Neither gate accepted that as clean.

The cause was reported before changing the signature to `({}, suite)`.
A focused normal-configuration check then passed the real submission-browser
test and deliberately failed a scratch `beforeAll`. That scratch failure kept
DOM/PNG/console/network/identity records and appeared in full-run JSON metadata
as a suite-failure evidence path. The scratch test was removed before the final
full run. Its filtered result is not a closing gate.

### Other checks and limitations

- A separate Playwright-runner probe passed one case and deliberately failed
  another; the latter retained evidence and attached its directory. It is an
  ignored manual probe, not part of the normal suite.
- Minimal standalone collector checks twice exceeded that configuration's
  default five-second budget; an intervening debug run passed. Both checks
  passed in the first two normal full runs using their unchanged normal
  configuration. Exact timing-variation cause is unproven. These observations
  are recorded in `docs/test-suite-stability-2026-11-17.md`, not the baseline.
- The committed infrastructure helpers passed a separate strict TypeScript
  check. Product compiler validation is performed at the final documentation
  HEAD and reported with the backend's post-commit start time in the closing
  response.
- No historical B7/C3 or Part H root cause is claimed from subsequent passes.
  Their unproven causes and dates remain in the stability document.

## Retained reports

Under `generated-artifacts/`:

- `browser-evidence-full.{json,log}`, `browser-evidence-{named,manifest}.log`
- `browser-evidence-closing-full.{json,log}`,
  `browser-evidence-closing-{named,manifest}.log`
- `browser-evidence-final-full.{json,log}`,
  `browser-evidence-final-{named,manifest}.log`
- `browser-evidence-hook-probe.{json,log}`,
  `browser-evidence-e2e-probe.log`, `browser-evidence-infra-types-final.log`
- The matching `*-head.txt`, `*-start.txt`, `*-finish.txt` and `*-exit.txt`
  files record run provenance.

These artifacts are ignored by Git and deployment; evidence was not committed.
No dedicated result overrides a failing full run.

## Changed files — one-line review inventory

| File | Change |
| --- | --- |
| `docs/browser-failure-evidence.md` | Explain collection, storage isolation, security, limits and artifact locations. |
| `docs/browser-evidence-c1-closure.md` | Record full-run outcomes, diagnosed infrastructure failures and this file inventory. |
| `docs/recruitment-c1-decisions.md` | Record the later gated C1 outcome without erasing the original blocker. |
| `docs/test-suite-stability-2026-11-17.md` | Date unresolved browser failures and standalone self-check observations outside the known baseline. |
| `scripts/verify-named-test-baseline.mjs` | Print failed-browser evidence paths from the full-run JSON. |
| `tests/helpers/browser-evidence.ts` | Collect failure state and acting identity, suppress success persistence, and close owned contexts cleanly. |
| `tests/helpers/install-browser-evidence.ts` | Install normal Vitest browser capture and suite-setup failure handling. |
| `tests/helpers/browser-e2e.ts` | Supply the automatic Playwright-runner evidence fixture. |
| `tests/helpers/browser-artifact.ts` | Buffer old report writes and discard them for passing tests. |
| `tests/setup.ts` | Install the automatic browser adapter in the normal suite. |
| `tests/reporters/full-run-json.mjs` | Include test/suite evidence paths in full-run provenance. |
| `tests/unit/browser-evidence.test.ts` | Verify failure retention, JPEG inference, passing disposal and clean storage. |
| `tests/integration/crew-internal-browser.test.ts` | Replace the shared Part H context with per-test setup/teardown. |
| `tests/integration/company-form-combined-grid-browser.test.ts` | Buffer old fixed-path reports instead of persisting success evidence. |
| `tests/integration/recruitment-section-grid-browser.test.ts` | Buffer its old success report through the collector. |
| `tests/integration/api/company-form-rule-editor.test.ts` | Buffer old fixed-path reports through the collector. |
| `tests/e2e/accounts-module.spec.ts` | Use the automatic runner evidence fixture. |
| `tests/e2e/admin-module.spec.ts` | Use the automatic runner evidence fixture. |
| `tests/e2e/appraisal-workflow.spec.ts` | Use the automatic runner evidence fixture and its Locator type export. |
| `tests/e2e/crew-management.spec.ts` | Use the automatic runner evidence fixture. |
| `tests/e2e/drugs-alcohol-comprehensive.spec.ts` | Use the automatic runner evidence fixture. |
| `tests/e2e/module-coverage.spec.ts` | Use the automatic runner evidence fixture. |
| `tests/e2e/promotions-comprehensive.spec.ts` | Use the automatic runner evidence fixture. |
| `tests/e2e/recruitment-comprehensive.spec.ts` | Use the automatic runner evidence fixture. |
| `tests/e2e/reports-module.spec.ts` | Use the automatic runner evidence fixture. |
| `tests/e2e/rest-hours-recording.spec.ts` | Use the automatic runner evidence fixture. |
| `tests/e2e/rotation-comprehensive.spec.ts` | Use the automatic runner evidence fixture. |
| `tests/e2e/training-module.spec.ts` | Use the automatic runner evidence fixture. |

No files under `client/`, `server/`, `shared/` or `migrations/` were changed.
Neither test configuration, the known failing-name list nor the Company Forms
manifest was changed.

## Data and runtime boundary

All automated fixture writes used the identity-guarded isolated TEST database.
The manual probes used only intercepted browser pages, with no application
database writes. This task issued no production query or database reset.
The development snapshot before work covered **295 tables / 16,420 rows**.
The final read-only fingerprint comparison, final-HEAD compiler measurement
and backend restart attestation are saved under `generated-artifacts/` and
reported after the final commit.
