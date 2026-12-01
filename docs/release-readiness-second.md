# Second release candidate — operator release notes

**Later-release naming note:** the Vessel clinical tab and Access Control row
are now called **Doctor Visits**. The subsequent module/rename migrations and
compact-layout changes are **outside** the frozen candidate below; this note
does not add them to that release. When shipping those later changes, follow
`docs/vessel-onboard-medical.md`, `docs/doctor-visits-compact-layout.md` and the
mandatory **Vessel → Doctor Visits** tenant-grant step in
`docs/production-checklist.md`. Confirm the client's medical-recording vessel
roles and grant the row before or immediately after that deployment.

## Frozen scope

**Second release candidate: `073dcd36ff7f3e8a6a78e83d5295966ffe99fef7`.**
This release contains everything **after** first candidate
`cf5b568491b2584ee48bfc528ec53629d69b85fb` **through and including** that
second candidate. Anything committed later belongs to the following release.
The documentation commit adding this guide does not move the frozen code
boundary. Deploy the reviewed candidate through the team's `crew_dev` release
process, not this branch's latest HEAD by assumption.

This is a delta, not a replacement inventory for the first release. Confirm the
actual deployed commit and every tenant's migration ledger with the operator.
The first guide records the reported earlier production git boundary
`31a92332`; neither that report nor a release date proves a tenant's applied
migrations. No production database was queried to write this document.

## If deploying both releases together

**If cf5b568 has not yet been deployed, apply both documents in order — first
docs/release-readiness-recruitment.md, then this one.**

Use their combined requirements to prepare **one final production build** and
run all pre-release reviews before starting it; there is no requirement to
temporarily expose the earlier application. The normal runner applies missing
files from both inventories in order.

There are **no conflicting operative instructions when read in that order**:
the following first-release statements are historical and explicitly
superseded for this second candidate. Do not apply both versions simultaneously.

| First guide at cf5b568 | Instruction for this second candidate |
| --- | --- |
| 0284–0286 are next-release-only and must not ship with the first candidate. | They now ship with this second candidate; use the ledger and worksheet below. |
| Part A View is greyed and its direct reads are not enforced. | View is editable again within inherited rights, and server read enforcement is active. Test both the checkbox and refused direct reads. |
| C1 is interim Office-only; do not claim assigned-person enforcement. | Decisions now require the verified assigned Office person and effective C1 View, apart from the unchanged, genuinely empty-list named-admin fallback. |
| A client bypass flag can skip the build's parent-login check. | It cannot: production builds require `VITE_PARENT_LOGIN_URL` even with that flag. The developer switcher is excluded from production builds. |
| Older closing counts/checklist figures describe earlier verification. | Use the frozen candidate evidence in §7 below; earlier figures are not new release gates. |

Backups, parent authentication, runtime bypass restrictions, tenant isolation,
retention obligations and all other first-guide checks remain in force.
Approval Workflow is still **not integrated with Recruitment C1**.

## 1. Migrations and recovery

Take a protected database backup and a consistent private-file backup first.
Arrange a tested restoration procedure. Run this read-only query through the
operator's secured connection to **each tenant database**, before and after
deployment, and preserve the results:

```sql
BEGIN TRANSACTION READ ONLY;
SELECT current_database() AS tenant_database;
SELECT id, filename, applied_at
FROM public.schema_migrations
ORDER BY applied_at DESC NULLS LAST, id DESC
LIMIT 1;
SELECT filename, applied_at
FROM public.schema_migrations
ORDER BY filename;
COMMIT;
```

The complete ledger matters: the last recorded migration does not prove that
every earlier filename is present. If the ledger is absent or inconsistent,
stop for the owning developers; do not create entries by hand.

These are **all three forward migrations added since cf5b568**, in runner
order. Corresponding files under `migrations/rollback/` are manual recovery
tools, not forward migrations.

| Filename | Purpose | Rollback limitation | Already applied in production? — operator to confirm from the production migration ledger |
| --- | --- | --- | --- |
| `0284_recruitment_part_c_identity.sql` | Allow C1–C3 section permissions; add verified C1 assignment/decision facts, append-only decision history and integrity guards, without backfilling legacy people or granting rights. | Supplied rollback refuses while Part C denials, verified assignments, replacement links or decision history exist. Never delete or rewrite them to make rollback pass. Depends on the earlier screening-history guard from 0279. | To confirm per tenant |
| `0285_recruitment_part_c_schema_check.sql` | Align the separate Drizzle-named resource constraint with C1–C3, so both constraint names allow the same sections. | Supplied rollback refuses while Part C denials exist. Reverse before 0284; do not remove denials merely to downgrade. | To confirm per tenant |
| `0286_recruitment_c1_initial_decision_guard.sql` | Refuse status-only or actor-only initial C1 decisions that bypass decision history. | Supplied rollback refuses while verified C1 assignments or decision history exist; removing this protection is not a way to repair data. | To confirm per tenant |

`server/migrationRunner.ts` applies only full filenames missing from the
tenant's ledger, in lexicographic order; this document does not decide what
runs. It does not rerun an already recorded migration. Check migration logs,
actual constraints/triggers and each intended tenant, not merely the main
server's successful startup. Multi-tenant migration can occur on first tenant
connection. Stop on errors rather than bypassing guards.

If a schema downgrade is separately approved and all guards permit it, the
reverse order is **0286, 0285, 0284**. There is no automatic, lossless downgrade
after verified data/history are used. In particular, old cf5b568 C1 writes
cannot be assumed compatible with the new identity/history guards. Review code
rollback with the developers; do not disable triggers. Restore a consistent
database/file backup only through an approved recovery plan, accounting for
all writes since that backup.

## 2. Configuration and production build

Keep all first-guide runtime settings and parent-supplied values. In particular:

- Set `NODE_ENV=production` at build and runtime; use `npm start` or
  `npm run start:prod`, not `npm run dev`.
- Runtime `AUTH_BYPASS` must be **unset or exactly `false`**. Production startup
  refuses `true`, empty, whitespace and malformed values, and still requires
  the parent's real signing secret. There is no independent deployment
  detector: starting a development command with development bypass settings
  can enable development behavior. Correct production configuration is required.
- Set the operator-confirmed **`VITE_PARENT_LOGIN_URL` before building**, even
  if `VITE_AUTH_BYPASS` was accidentally set. A production build without the
  URL now fails. Supply the real HTTPS parent login, not a preview address.
- Omit `VITE_AUTH_BYPASS` from production build configuration. Independently,
  the client bypass now also requires a non-production build; the developer
  persona switcher is excluded from production bundles even if the flag is
  supplied. Its marked development tokens are rejected outside the guarded
  anonymous-development mode. This does not replace server authentication.
- Keep the parent-matching `JWT_SECRET`, frontend handoff encryption setting,
  intended database/master connections and `/crewing/` proxy/deep-link setup
  from the first guide. No new production persona setting is required.
- Do not deploy test-backend flags or use the isolated test database as an
  application database. The fixed frontend used by browser tests and
  failure-only evidence collection are test infrastructure, not production
  configuration changes.

Production parent sign-in was not verified by development personas or isolated
browser tests. It must be verified on the deployed installation.

## 3. Mandatory production access review — before release

The operator, not the Agent, must run the following **against every production
tenant**, using only its securely supplied `DATABASE_URL`. Prefer a read-only
database account. These scripts import no application startup and request
read-only database transactions; they do not migrate, seed, grant or repair.
Do not paste connection values into reports or Git.

```sh
node scripts/recruitment-production-access-check.mjs > recruitment-access-review.json
node scripts/recruitment-part-c-access-check.mjs > recruitment-part-c-access-review.json
```

Record **each command's** exit code, tenant identity, time and candidate SHA
alongside protected reports. Exit **0** means no automated review flags, not
complete release clearance; **2** means review required; **1** means an
incomplete report and is a stop condition. Review before application startup
can apply migrations. These reports use the pre-existing columns for their
checks; they are not migration commands.

**Both commands are required.** The general report now includes `reads`; it
does not include the full Part C nomination/assignment assessment. The Part C
report wraps the earlier write report as `existing`, and adds `partC` and
`b8StorageDifferences`. A narrower read-only alternative for investigating
reads is `node scripts/recruitment-read-access-check.mjs`, but it does not
replace either complete review.

### New sections since cf5b568 and what to do with flags

| Report section | Meaning and operator action |
| --- | --- |
| Part C report: `partC.roleActions` | Compare each role's inherited/current-tab rights and effective C1/C2/C3 rights after denials. Record intended narrowing. Stop if a role with the matching right loses legitimate access, or any unexplained widening appears. Do not grant rights automatically. |
| `partC.identities`, `partC.assignmentLosses` | Classify blank, legacy text, resolved UUID and unresolved UUID approvers. Investigate unresolved/ambiguous people and roles. **Stop for legitimate verified assigned users who would lose access**; resolve with the client/developers rather than matching names into UUIDs. Current master roles do not prove historical identity. |
| `partC.nominees` | Check whether each B8 nominated UUID can act as an Office approver with effective current-tab C1 View. Review every ineligible nominee before explicit reconciliation. Nomination never grants authority. |
| `partC.nominationAssignmentDifferences` | Review nominated-but-not-assigned, assigned-but-not-nominated and retained legacy rows. A difference is a review flag, not permission for automatic synchronisation or removal. Preserve recorded decisions. |
| `b8StorageDifferences` | Review B8's saved parent UUID array against the separate legacy child table. The parent array is the screen's nominations source; do not silently merge or overwrite either store. |
| General report: `reads.roleAccess` | Review module/current-tab View and Part A/C1 narrowing. Direct-request read losses without tab View, and explicit Part A denials, are intended closures: record them, do not restore access by default. Stop for legitimate matching-View losses or unexplained gains. |
| `reads.verifiedAssignments`, `reads.blockers`, `reads.unmappedStatuses` | Prove verified UUID assignees retain the required Office/module/current-tab/C1 access. Stop for verified assignment blockers or unmapped statuses; do not guess a tab mapping. |
| `reads.legacy` | Informational count, active state, candidate status and whether a decision result is recorded. Legacy identities are unverified; readers use their own role's rights, with no approver exemption. Existing decided rows are not release blockers solely because their identity is legacy. |
| `reads.legacyNeedingVerifiedReplacement` | Separately flag an active legacy row without a recorded decision. Arrange an authorised, reasoned verified replacement before depending on that approval; preserve the original row. Do not disable the C1 guard. |

The older `partC.identities.hasDecision` also considers comments, date and a
completed review label; `reads.legacy.rows[].recordedDecision` checks the
actual result. Do not treat a comment or label alone as proof of a recorded
decision. Use the explicit legacy replacement flags and inspect discrepancies.

Retain the first guide's review of writers, audit gaps, Part A action changes,
candidate creators/importers (especially External/Ship), unmapped statuses and
all gains. No production data was queried here, and dummy development roles
cannot clear real users for release.

## 4. Changes users will notice

- **Part C permissions:** Access Control now has separate C1 Approval, C2
  Suitability and C3 Decision section rows, using the same deny-only narrowing
  of current-tab View/Create/Edit/Delete as Part B. Inherited and denied
  remain textually distinct. List administration does not allow deciding
  for someone else.
- **Personal C1 decisions:** an assigned, verified Office approver with C1
  View can record their own decision even without administrative Edit.
  Administrators cannot submit another person's decision. Latest decisions
  are displayed compactly, with a history view showing every recording,
  change and withdrawal, frozen actor name/designation and server time.
- **Submit and Withdraw decision:** choices are **Yes**, **Yes, Conditional**
  and **No**. Yes needs no comment; Conditional requires a condition
  (“Please state the condition”), and No requires a reason
  (“Please state the reason”). The server enforces these requirements.
  Submit records **Review Completed**. Confirmed withdrawal clears the
  decision/comment, records **Review Pending** and appends history. There is
  no editable review-status dropdown; the column shows the recorded value.
  A row awaiting a decision shows “Awaiting decision” once in Status and a
  dash in Decision. Legacy rows retain their stored values unchanged.
- **Assignment administration:** pending assignments use verified user UUIDs
  and frozen labels. Pending legacy replacement requires an authorised
  selection and written reason, retains the original row and links the new
  pending assignment. A recorded decision cannot be reassigned or removed.
  Legacy identities have an accessible information icon, not a warning label.
- **Add approvers from B8:** B8 selections remain nominations. The explicit
  preview shows additions, removals and retained decisions/legacy rows;
  applying it rechecks eligibility and required B8/C1 actions. Saving B8 alone
  does not change C1 decision authority. B8 selected-person labels now load
  correctly without changing stored selections.
- **Independent C2/C3 saves:** use Save C2 and Save C3. Header Save Draft on
  Part C reports **“Part C was not saved”**, sends no mutation and directs
  users to those buttons. Saving one section or refreshing data does not
  discard the other's unsaved local edits. Unchanged saves do nothing.
  Existing C3 rows use their real server identity; assignment-only changes
  do not replay status changes/transfers. C3 operational date visibility is
  independent of its decision-field rights.
- **Read restrictions:** candidate lists, search, counts and aggregates apply
  current-tab View and Part A rules in the database. Direct candidate/profile/
  file routes resolve the persisted candidate and enforce Part A View.
  Section reads, history/files and outputs enforce their corresponding rights;
  C3-derived recruitment reports require C3 View as well.
- **Part A View:** its checkbox is enabled again within inherited rights.
  Denial withholds particulars, photos, profiles, documents and document-state
  counts; permitted B/C work can still be reached through a minimal
  non-personal candidate identifier/status envelope. Search cannot inspect
  denied particulars. Exports fetch fresh authorised data and omit Part A
  even when older personal data remains in a screen cache; fresh visa labels
  are retained when Part A is allowed.

## 5. Known limitations and accepted policy

- The preflight found **10 legacy name/text-valued approvers in development**,
  seven active and three removed; all seven active rows had decisions. Three
  retained rows had a result alongside “Review Pending”. This is **not a
  production count**. All ten remain as stored, without name matching,
  backfill, corrected labels or invented history. Legacy identities cannot
  authorise new decisions. Check each production tenant separately.
- Pending verified reassignment retains the latest assignment stamp, not a
  complete append-only history of every previous pending assignee. Decision
  history is append-only; legacy history is not reconstructed.
- C3's existing submitted-by fields remain client-supplied, not newly
  server-verified by the C1 work. Do not present them as verified C1 stamps.
- **No C1 quorum or automatic candidate-status transition exists.** C3/manual
  transitions remain independent. Recruitment C1 is not an Approval Workflow
  engine stage; no integration, workflow notifications or individually picked
  engine approvers are delivered. The engine copy remains unchanged. See the
  recommendation-only assessment in `recruitment-part-c-next-release.md`.
- Accepted policy remains: Sail Admin and Super Admin may decide for
  themselves when the assignment set is genuinely empty. Legacy, invalid or
  unresolved rows do not make it empty. Restrict creation/renaming of those
  authority-bearing role names to trusted parent administrators.
- The candidate list still returns **every visible candidate, without
  pagination**. The per-candidate crew scan was replaced by a set-based join;
  the isolated 10,000-candidate median was **340.83 ms** versus **382.57 ms**
  before read enforcement. Response construction/transfer still grows with
  the visible count; this is not a production response-time guarantee.
  Bounded server pagination remains a separate recommendation.
- Unsaved C2/C3 protection is in memory, not recovery after closing a browser.
  Already downloaded material cannot be recalled by changing permissions.
- Append-only submissions/decision history and retained attachments have no
  controlled administrator-only erasure workflow. The first guide's retention
  and rejected-applicant data-protection obligations remain unresolved.
  The all-false menu-row/audit-noise limitation and B7 row-comment authorship
  caveat also remain; do not delete audit/history to hide them.
- Historical intermittent B7/C3, Part H and rule-editor browser failures with
  unproven causes are recorded in `test-suite-stability-2026-11-17.md`, not
  added to the accepted failure list. The final normal run passed these
  journeys; a passing run does not prove their earlier causes were fixed.
  New failure-only browser evidence is test infrastructure, not production
  monitoring or proof of parent sign-in.

## 6. Post-deployment checks — real parent sign-in

Use client-approved acceptance records and real authorised parent accounts.
Record tenant, actor/role, deployment SHA, time and outcome. Do not create
production fixtures, broaden grants, rename roles or enable bypass merely
to make a check pass.

- [ ] Confirm the intended frozen code is deployed, each tenant's ledger
      includes the three missing migrations where applicable, and startup
      reported no migration errors. Preserve both access-review reports and
      the client's disposition of every flag.
- [ ] Confirm a production build cannot omit `VITE_PARENT_LOGIN_URL`, the
      developer persona switcher does **not** appear, and its production
      bundle is absent. Check the header shows the real parent-signed-in user.
- [ ] Sign in through the **parent application**, not a developer persona;
      verify login/logout/expired-token recovery, `/crewing/` deep links,
      tenant binding and refusal of anonymous/invalid requests. Verify both
      an ordinary Office account and a vessel account with real memberships.
      No developer-persona token may authenticate in production.
- [ ] Confirm current-tab and C1/C2/C3 rights with the agreed real roles:
      legitimate View holders retain access; roles without it cannot read
      through direct requests, child/file/history routes or reports. Check
      the first guide's creation/import, deletion and status-change rules too.
- [ ] Exercise Part A View enabled and denied: no personal search hits,
      document counts, photos, profile files or stale-cache exports leak
      through denial; separately allowed B/C work remains reachable.
- [ ] As the actual assigned approver with C1 View and without administrative
      Edit, submit Yes, Conditional and No on approved records. Confirm blank
      Conditional/No comments are refused, then accepted with condition/reason.
      Verify Review Completed and frozen actor facts/history.
- [ ] Cancel a withdrawal and confirm no change; confirm withdrawal and check
      Review Pending plus a retained history entry. Confirm other users,
      including administrators, cannot decide for that assignee.
- [ ] Check legacy information icons and unchanged stored decisions/statuses.
      On the **first real pending legacy approval**, verify authorised
      replacement with a reason, original-row retention, pending replacement
      and the new person's decision. This journey passed on the isolated test
      backend, not on the signed-in main preview; never disable the insert
      guard to manufacture a production example.
- [ ] Preview B8-to-C1 additions with real UUID nominees; review differences,
      preserve decided/legacy rows and confirm B8 Save alone changes no C1
      authority. Exercise explicit application only on approved records.
- [ ] Verify separate C2/C3 saves preserve the other's dirty input; header
      Save Draft reports no Part C save. Confirm unchanged/assignment-only C3
      saves do not replay candidate status or Crew Pool transfer.
- [ ] If a genuinely empty assignment set naturally exists, verify the
      accepted named-admin fallback records that administrator's own identity,
      not somebody else's, and does not activate for legacy rows.
- [ ] Measure list/search and report behavior with the real tenant's volume.
      Record any large-response issue rather than declaring the isolated
      benchmark a guarantee. Continue all first-guide backup, private-file,
      vessel-scope and retention checks.

## 7. Frozen candidate verification and release decision

The closing evidence for the frozen candidate is recorded in
`browser-evidence-c1-closure.md`, with earlier failed infrastructure attempts
retained rather than hidden:

- Normal full `npm test`: **3,365 passed / 161 known failed / 67 known pending**,
  290 discovered files and no unhandled errors.
- Exact gate output:

```text
PASS named test baseline: 161 known failures, 67 known pending, 0 unknown failures, 0 unknown pending, 0 unhandled errors.
PASS Company Forms full-run manifest: 113 suite files, 828/828 tests passed, 0 failed, 0 skipped, 0 unhandled errors.
```

- Actual compiler run at frozen HEAD: **212 diagnostics**, zero unknown
  diagnostics against the named baseline; ceiling remains 212.
- Assigned-person C1 Submit/Withdraw, B7/C3, Part H and combined-grid browser
  journeys passed within that normal full run. Signed-in main-preview and
  production parent handoff were **not** verified by those isolated journeys.

These are recorded candidate results, **not tests rerun for this
documentation-only change** and not a claim that the raw suite has zero
failures. Any unrecognised failure/pending test/diagnostic or a manifest
failure blocks acceptance; a clean dedicated run never overrides the full run.
Production access review, backups and real parent-authenticated acceptance
remain the operator's release obligations.
