# Company Forms closing test gate

Run the normal `npm test` (no file, name or project filters, sharding or
early bailout). Retain that run's JSON results even when Vitest exits
nonzero because of known failures elsewhere in the project. Then run:

```sh
npm run test:company-forms-gate
# For a saved full result:
node scripts/verify-company-forms-full-run.mjs path/to/full-results.json
```

For a separate evidence file, override the path, not the reporter:
`npm test -- --outputFile.json=generated-artifacts/full-results.json`.
The configured full JSON reporter adds both collection scope and the
unhandled errors from Vitest's run-completion callback. Plain Vitest JSON
and focused, interrupted or incomplete runs are not accepted. Do not
reuse a prior JSON file if a run fails before producing a fresh report.

**Closing reports must quote the gate script's PASS/FAIL output from
that same full run.** Do not count files by a filename filter, or use a
passing `scripts/verify-company-forms-tests.mjs` dedicated run to override
a full-run failure. The dedicated script remains useful for diagnosis.
This gate is separate from the overall suite's known-failure and pending
ceilings.

Also run `node scripts/verify-named-test-baseline.mjs test-results/results.json`
on that same full report and quote its output. It checks the 162 named failures
in `docs/test-suite-stability-2026-11-17.md`, the three frozen pending-name sets
in `docs/merge-f9340d5b-named-exceptions.json`, complete suite inventory and
unhandled errors. An unknown failure or pending name fails even below the
162/67 ceiling. Imported exceptions have all been removed; they are not a
second allowance. A dedicated run cannot override either full-run checker.

## Updating the manifest deliberately

`tests/manifests/company-forms.json` starts with the 105 files found by
`discoverCompanyFormTests()` and all 744 full titles emitted by Vitest
for those files. The gate compares exact file paths and full test-title
multiplicity. Some parameterized cases share a title and must each run.
Missing, empty or failed suites, absent/nonpassing assertions, unexpected
tests and unhandled run errors fail the gate.

When adding, removing or renaming Company Forms tests, edit the manifest
in the **same commit** as the test change. Review the diff by file and
full title, including duplicate occurrences. The gate never updates the
manifest. Do not replace the manifest with a failed, partial or filtered
run's inventory to make a failing gate pass.

After deliberate additions, the current inventory is **113 suite files and
828 tests**: the original 105/744, four Recruitment verification suites with
38 tests, the three imported suites with 21 tests, and the Crew Match
controller suite's 25 tests (now discovered through the shared trusted
Company Forms vessel-scope helper). No earlier expected tests were removed.

For TypeScript, run the read-only compiler-host comparison against
`fd567998d5b7fdb1c281be93d8dcfcd62841cc44`:

```sh
node scripts/compare-signoff-typescript.mjs fd567998d5b7fdb1c281be93d8dcfcd62841cc44
```

Adjudicate its actual `baseline` and `current` arrays with
`checkDiagnosticBaseline()` from `scripts/verify-named-test-baseline.mjs`.
The baseline and current maximum remain 222. Identities are file, diagnostic
code and trimmed source anchor, with occurrence counts, so unrelated line
insertions do not count as new diagnostics. A new occurrence fails even at
the same total. No Crew Match diagnostic exception remains.
