# Imported merge remediation — completion evidence

Recorded 21-Nov-2026. This closes the repairs approved after the historical
[merge assessment](merge-f9340d5b-remediation-assessment.md). It does not
reclassify the original 162 failing tests or 67 pending tests as passing.

## Ownership and limits

- The copied Technical engine was not edited. All **15 engine files** retain
  their starting SHA-256 fingerprints; approval changes are host-only.
- As clarified by the user, the finished `crew_ghazi` branch supplied only
  Approval Workflow engine work. Other imported code came from Datta through
  `crew_dev`; Datta owns it and handles repair merge conflicts.
- Every implementation step has its own commit, listed below. Nothing was
  pushed. Accounts repairs are entirely isolated in step 2, and no Accounts
  file or its supporting fixture files changed in later steps.
- No schema migration, production database access, new database cluster,
  test retries, increased test timeouts or changed suite serialization was
  introduced. `npm test` still uses `fileParallelism: false`.

## Step 1 — converter and crew imports

Commit: `1f33f272c04725f0abba60bbf7fa88bf2f055c4f`

Grant checks now run before the large request-body parsers. Crew spreadsheet
template/validation/execution requires Crew Database View and Create and an
Office actor, because it creates tenant-wide, initially unassigned crew.
Attachment import requires View and Edit and checks each crew subject.
Converter resolution requires View and checks each resolved crew subject,
including explicit UUID overrides. Ship subjects are narrowed to permitted
current own-vessel crew; deleted or inaccessible crew are not resolved.

Genuine signed-JWT checks were used, not successful development-bypass
requests as permission evidence. Targeted result: **21 passed**.

Changed files:

- `server/v2/crew-pool/controllers/attachmentConverterController.ts`
- `server/v2/crew-pool/controllers/crewImportController.ts`
- `server/v2/crew-pool/middleware/bulkAccess.ts`
- `server/v2/crew-pool/routes.ts`
- `server/v2/crew-pool/services/attachment-converter/resolvers.ts`
- `server/v2/crew-pool/services/crewAttachmentImportService.ts`
- `tests/integration/crew-bulk-access.test.ts`
- `tests/unit/attachment-converter-training-matching.test.ts`

## Step 2 — Accounts, isolated for Datta's review

Commit: `ae639b89902d95acf867f99e6f64f004ce14afda`

Pay-item-options reads require Contracts View and are Office-only. Wage-value
reads require Vessel Portage View and retain vessel scoping. The Ship route
inventory now classifies the imported read route.

**Advance creation was not broken.** The eleven financial failures used old
request contracts. Their fixtures now supply the supported engagement UUID
and vessel/period query inputs. The financial assertions remain: 900.00
advance, recovery of 400.00/400.00/100.00, 100.00 allotments, the -600 negative
warning and the 5440.00 settlement.

The 18 pay-item and 32 wage-revision cases now use private schemas inside the
registered test database instead of attempting to start unregistered clusters.
The index assertion still expects two indexes, now scoped to its actual
schema rather than accidentally counting copies in other schemas.

The native confirmation was for **discarding unsaved unavailable Pay Element
entries**, not an approval/revision action as the earlier assessment said.
It now uses the existing SAIL application dialog and preserves cancellation.

Targeted Accounts, financial, inventory and dialog result: **75 passed**.

Changed files — this is the complete Accounts repair set:

- `client/src/modules/accounts/pages/VesselPortagePage.tsx`
- `server/v2/accounts/routes.ts`
- `server/v2/accounts/shipAccessPolicy.ts`
- `tests/contract-pay-items/integration.test.ts`
- `tests/helpers/isolated-account-schema.ts`
- `tests/integration/accounts-imported-read-grants.test.ts`
- `tests/integration/api/crew-finance.test.ts`
- `tests/wage-revisions/backend.test.ts`

## Step 3 — approval host reads only

Commit: `c613125331876f37f274a72cf9762af6179b6213`

The host requires Approval Workflow View for GET/HEAD configuration reads:
registry, roles, workflows/list/detail and enabled scopes. Existing operational
pending/status reads retain their behavior; generic submit/decide stays closed.
Configuration write protection is unchanged.

**Accepted policy:** Sail Admin and Super Admin may decide when no approver
is assigned. They do not replace an explicitly assigned approver. The
production checklist now requires the parent to restrict creating/renaming
these roles to trusted administrators, because this authority depends on
their names.

No defect requiring a patch inside the copied engine was established.
Any future engine defect must be reported to Technical's master copy, not
patched in Crewing.

Signed-JWT integration result: **3 passed**. Host/engine approval configuration
result after these additions: **44 passed across 6 files**.

Changed files:

- `docs/production-checklist.md`
- `server/v2/approvals/__tests__/configurationReadAccess.test.ts`
- `server/v2/approvals/__tests__/crewingApprovals.test.ts`
- `server/v2/approvals/configurationReadAccess.ts`
- `server/v2/approvals/mount.ts`
- `tests/integration/approval-configuration-read-grants.test.ts`

## Step 4 — Crew Match

Commit: `3117b420e60b96732ae044a659c17fce015a2b1c`

Crew Match now resolves the authenticated parent user's persisted role UUID
and checks both Crew Database View and Terminated View. It no longer calls
the permission service with an undefined role identifier. An arbitrary role
name works when those grants exist.

Ship actors use server-resolved parent vessel membership, not vessel claims
supplied in the JWT. Match input is restricted to current, nondeleted,
unsigned-off OnBoard assignments on those vessels. Missing scope fails
closed. Office actors still need both grants.

Targeted result: **83 passed**. The actual compiler count returned to **222**
at this step; the extra Crew Match diagnostic is retired, not grandfathered.
Its existing 25-case unit suite now directly uses the shared Company Forms
trusted-scope helper and was deliberately added to the manifest.

Changed files:

- `docs/production-checklist.md`
- `server/v2/crew-pool/controllers/crewNameMatchController.ts`
- `tests/integration/crew-match-role-scope.test.ts`
- `tests/manifests/company-forms.json`
- `tests/unit/crew-name-match-controller.test.ts`

### Anonymous development bypass — direct answer

The anonymous branch remains intentionally available only when all of these
hold: development mode, `AUTH_BYPASS=true`, no JWT secret and no signed-in
request user (`crewNameMatchController.ts:26–32`).

**It is not intrinsically impossible in a misconfigured published process.**
The protection depends on the runtime configuration:

- `server/middleware/authMiddleware.ts:34–53` permits missing-secret bypass
  only in development and refuses startup without a JWT secret in production,
  even if `AUTH_BYPASS=true`.
- The Crew Match branch independently requires development mode.
- `package.json:13–14` sets `NODE_ENV=production` in both production start
  commands.

A deployment incorrectly started through the development entrypoint with all
development bypass conditions could enable it. This dependency is now explicit
in `docs/production-checklist.md`. Tests prove production anonymous requests
are refused even with the bypass flag set; there is no claim of independent
deployment-platform detection.

## Step 5 — remaining fixture setup

Commit: `700adc18b00ebd70f81570a6a34a7af8c481e22c`

The seven training-attachment reference cases no longer opt out or start
another cluster. They use a private schema in the registered test database,
without a public search-path fallback, preserving the original assertions.

The five on-board duration cases now render under the actual Permissions
provider and supply the exact incumbent assignment link. Product validation,
including refusal of a missing incumbent link, was not weakened.

Targeted result: **12 passed**.

Changed files:

- `tests/integration/training-attachment-reference.test.ts`
- `tests/unit/modules/vessel/onboard-duration-dialog.test.tsx`

## Step 6 — deliberate manifest registration

Commit: `5537883ba0a53ee091fc73b66dd4fd66b7357daa`

Registered the three original imported discrepancies after their assertions
passed: reactivation (8), version effectiveness (8), and on-board duration (5).
No existing expected names were removed. Targeted result: **21 passed**.

Changed file:

- `tests/manifests/company-forms.json`

The resulting manifest is **113 files / 828 tests**:
105/744 original, four Recruitment files/38 tests, three imported files/21
tests and one Crew Match file/25 tests. Discovery matches it exactly.

## Step 7 — retire exceptions and enforce exact identities

The active imported allowance is now empty: **18 extra failures, 57 extra
pending cases, three manifest discrepancies and one compiler diagnostic have
all been retired**. The original ceiling remains 162/67/222.

The new named-baseline checker requires the complete unfiltered full-run
inventory, exact failure identities including repeated names, exact frozen
pending-name groups and no unhandled errors. It rejects unknown failures or
pending names even below the ceiling. The compiler adjudicator also checks
known diagnostic identities and multiplicity, not just the count. Eleven
fault-injection tests passed; the existing manifest checker's 16 tests passed.
A dedicated Company Forms run cannot replace full-run evidence.

Files in this final step:

- `docs/company-forms/full-run-test-gate.md`
- `docs/merge-f9340d5b-named-exceptions.json`
- `docs/merge-f9340d5b-remediation-completion.md`
- `scripts/verify-named-test-baseline.mjs`
- `tests/unit/named-baseline-gate.test.ts`

### Three unchanged full runs

The implementation and gate files were unchanged throughout the three runs.
They were committed after measurement; the final report is documentation only.
The raw `npm test` exit is 1 because the accepted baseline still fails; both
adjudication scripts returned 0 for every run.

| Run | UTC start–finish | Files | Passed | Failed | Pending | Unknown failures/pending | Combined-grid browser |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 1 | 08:57:53–09:11:01 | 264 | 2,854 | 162 | 67 | 0 / 0 | Passed, both tests |
| 2 | 09:11:01–09:23:48 | 264 | 2,854 | 162 | 67 | 0 / 0 | Passed, both tests |
| 3 | 09:23:48–09:36:17 | 264 | 2,854 | 162 | 67 | 0 / 0 | Passed, both tests |

Exact named-checker output, independently obtained for **each** run:

```text
PASS named test baseline: 162 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
```

Exact manifest-checker output, independently obtained for **each** run:

```text
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

Raw JSON reports, logs and both checker outputs are retained outside Git in
`generated-artifacts/merge-remediation/`, with run numbers 1–3. No clean
dedicated run was substituted.

### Development data and final commit checks

All fixture writes used the registered test database. A repeatable-read,
read-only snapshot before and after the three full runs compared every public
table's count and ordered full-row content fingerprint: **290 tables,
16,199 rows, zero changed tables**. The identity also matched. No development
fixtures were created or changed for this task.

Before the final commit: **44/44 approval tests passed**, all 15 copied engine
fingerprints matched, package-lock contained **zero**
`package-firewall.replit` occurrences and `git diff --check` passed.

The actual compiler comparison at the final committed HEAD, the final HEAD
itself and the later backend process start must be obtained after this report
is committed. Their exact values are supplied in the closing message and
retained verification outputs, rather than inventing a self-referential
commit hash or carrying forward the earlier compiler count.

## Remaining boundaries

This was not a blanket repair of all historical server permissions.
Recruitment B1–B8 still have the previously reported per-action write-grant
gap; verified submission identity is not authorization. Existing broader
Accounts permission work is also separate. The imported converter/import
exposure, two imported Accounts reads, approval configuration reads and Crew
Match were repaired as scoped.

Assistant service authentication was not removed or weakened: its separate
service secret, signed identity, tenant binding, server-resolved Office role
and per-area View checks remain. Parent sign-in and correctly configured
production runtime verification remain production-checklist obligations.
