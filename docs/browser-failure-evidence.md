# Failure-only browser evidence

The normal `npm test` setup installs the collector for browser suites; no
diagnostic configuration, custom order, retry, or timeout is required.
Playwright E2E suites use the same collector through their automatic fixture.
The existing E2E retry/worker settings and Vitest fileParallelism are unchanged.

## Location and contents

Only failed browser tests retain evidence:

`generated-artifacts/browser-failures/<UTC run time and random suffix>/<suite--test>/`

Each context has PNG screenshots, HTML DOM snapshots and a JSON record:
request method/path, response status, elapsed time through request completion
(or response headers when still pending), failures, browser console/page errors,
and the selected user/role. Identity changes are recorded across reloads.
Pending requests have null status until a response arrives. URL queries, HTTP
headers, cookies, request bodies and authentication storage are not collected.
Treat DOM/screenshots as sensitive test data; these ignored files are not a
public report or a production log.

The Playwright client failure hook starts capture on a failed browser call
before rejection enters the test's `finally` block. A pre-close snapshot is
also buffered, so ordinary Vitest assertion failures and already-closed pages
retain their last live state. JSON identifies the capture point; a closed or
crashed browser can only supply the last available state, not an invented
screenshot. No HTTP trace archive is kept because it would include credentials.
The installed client instrumentation interface is feature-checked and tested;
an incompatible Playwright upgrade fails explicitly.

All automatic captures stay in memory until the test outcome is known.
Passing tests discard them, including old fixed-path success screenshots and
legacy report writes. Empty legacy output directories may remain. Existing
historical artifacts are not deleted by this change.

The test output prints `BROWSER FAILURE EVIDENCE: <directory>`. The full-run
JSON records those directories; the named-baseline gate repeats them, including
when a failing browser test belongs to the accepted baseline. The manifest
gate still judges the full run, not a dedicated browser result.

## Browser storage isolation

All automated contexts are non-persistent. The Vitest adapter rejects a supplied
`storageState` or persistent profile rather than importing a previous identity.
Each context sets its own intended identity through its fixture setup.
Context closure explicitly clears cookies and local/session storage and then
destroys the context, including IndexedDB. The Vitest collector closes leftover
contexts after each test, including failed tests, before discarding its records.
Playwright's own fixture destroys its fresh context; its evidence fixture does
not close that runner-owned context prematurely.
Switcher selection survives deliberate reloads **within that test only**.

Before this change, `crew-internal-browser.test.ts` created its main context
and page in `beforeAll` (old lines 25–46), so those three cases could share
browser storage. That suite now uses `beforeEach`/`afterEach`. The other browser
suites already created fresh per-test contexts (the section-grid suite has one
test). Recruitment's `if (localStorage.getItem("devPersona")) return` in its
initializer preserves an explicit switch within one context, not between tests.
This removes a possible state leak, but does not prove it caused historical
B7/C3 or Part H failures.

## Verification

`tests/unit/browser-evidence.test.ts` deliberately triggers a browser-call
failure, verifies retained screenshot/DOM/network/console/identity after context
closure and removes that synthetic output. It also proves passing evidence
leaves no screenshot and a new same-origin context inherits no switcher,
session storage or cookies.
