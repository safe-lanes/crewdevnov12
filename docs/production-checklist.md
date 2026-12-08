# Per-screen access design rule

Each screen is governed only by its own Access Control row. A denial on a Crew
Database part controls the Crew Database screen and the exports, PDFs, reports
and assistant answers produced from it. It never narrows another module's screen
that has its own row (for example Vessel → Crew List, Training Matrix, Planning,
operational Company Forms). Separately, any path that returns data without
checking any Access Control row is a leak and must be closed under the row that
naturally owns it.

On 08-Dec-2026, all six cross-module paths using borrowed guards were aligned
to their own Access Control rows: **Vessel → Doctor Visits** (office access
governed by `Onboard Medical` View + `Vessel` View without borrowed F2),
**Training Needs** (`Training` View without borrowed Recruitment B7/Part A),
**Vessel crew-list export** (`Crew List` View), **Vessel Officer Matrix**
(`Officer Matrix` View), **Vessel Planning compliance matrix** (`Planning`
View), and **Rotation compliance filter** (`POST /api/v2/rotation/crew/compliance-filter`,
governed by `Plan` View). The Vessel Crew List, Officer Matrix, Planning, and
Rotation compliance changes **restore current production behaviour rather than
widening it** (those fields were masked only by unreleased Part B work on
`crew_sahil`, and vessel users legitimately need DOB and place of birth for
port-entry crew lists). Before deployment, run
`node scripts/crew-database-production-access-check.mjs` per tenant and review
`perScreenGuardAlignment` (roles losing access on these six paths and any
office role holding Doctor Visits View without CP Medical View). See
`docs/crew-database-part-access-scope.md`.

# Crew Database Medical-only Stage 2

## Part G — required before deployment

- Run `scripts/crew-database-production-access-check.mjs` read-only for **each
  tenant**. Review `officeBriefingReadBypasses` with the client before deployment:
  G1/G2 live reads no longer accept Office identity without Crew Database View.
  Review `unresolvedOfficeBriefingReaders` separately; an unresolved stored role
  is not clearance. Do not automatically grant anything.
- Migration 0292 adds empty deny-only G overrides; it changes no CP source grant.
  Check the tenant ledger before applying missing migrations.
- Confirm G denial blocks Crew Database G1/G2 and G3, including files and frozen
  PDFs, showing **Restricted**, while operational Company Forms in Recruitment,
  Vessel and Rotation continues under its own Access Control rows. Never rewrite
  a frozen original to implement a denial.

- Apply missing tenant migrations 0289, 0290 and 0291 only after the Medical
  compatibility preflight. See `docs/crew-medical-stage-two-release.md`.
- Run the read-only Crew Database production access report per tenant and
  review `medicalParts`.
- Each client must review Clinical details and F2 Doctor visits access: all
  three Medical leaves initially inherit existing CP Medical grants; no denial
  or source grant is seeded.
- Confirm empty overrides preserve all existing legitimate access. Confirm a
  Fitness View denial shows **Restricted** in Crew Database F1 and its outputs,
  while the Vessel crew-list medical-expiry summary follows only its existing
  Vessel authority (Vessel View plus Vessel Database View) and is unaffected.
- Confirm Vessel → Doctor Visits remains governed by its own row; Crew Database
  F2, raw files, previews, legacy JSON, exports and PDFs respect F2 Doctor visits
  View.

# Current operator release guide

Use `docs/release-readiness-recruitment.md` as the single operator worksheet.
The 20-Nov-2026 production boundary still needs the operator's deployed commit
and migration ledger; the guide inventories every migration from 0266 onward
without assuming it is pending. Its crosswalk carries every item below forward.
Older measured test counts below are historical, not the current release gates.

# Remaining Recruitment writes: production access review

Before deploying remaining Recruitment write authorization, the operator must
run `node scripts/recruitment-production-access-check.mjs` against **each
production tenant** using its database connection, and review every flagged
user/role. The Agent does not run this against production. The read-only report
includes remaining-route writers, Part A matching-action losses/gains, C1 legacy
approver-value counts, and candidate creators/importers with External/Ship flags.
Confirm whether agents submit CVs directly before releasing the In Progress
Create gate. Missing/unverified writer pointers and inability to distinguish
manual creation from import are not evidence of no agent usage. See
`docs/recruitment-remaining-write-access.md`.

Apply both Part A resource-constraint migrations, 0282 and 0283. They cover the
SQL-generated and Drizzle-named CHECKs; neither rewrites existing business rows.
If rollback is required, run 0283's rollback before 0282's. Both refuse while
Part A denials exist; do not silently remove denials to force a rollback.
Part C decisions remain on the approved interim Office boundary, not verified
assigned-approver identity. The production report lists legacy C1 text values;
development's ten such rows are not a production clearance.

# Recruitment submission retention

Recruitment submission history is append-only and retains files referenced by
past submissions, so a rejected applicant's screening content and documents
cannot currently be removed. Some data-protection rules require unsuccessful
candidates' data to be deleted after a set period. A controlled,
administrator-only purge procedure may be needed, as already noted for Part H.
This procedure is not implemented in this task.

# Part H — Internal Comments and Actions

- **Anonymous local-development bypass depends on correct runtime configuration.** Use `npm start` or `npm run start:prod` (both set `NODE_ENV=production`) and configure `JWT_SECRET`. In production, `AUTH_BYPASS` must be unset or exactly `false`; either is permitted and authentication stays required. Every other configured value, including `true`, empty, whitespace and malformed values, refuses startup even with a signing secret. A permitted flag never waives the signing-secret requirement. Remove `VITE_AUTH_BYPASS` from published builds. The shared server decision enables bypass only with `NODE_ENV=development`, exact `AUTH_BYPASS=true` and no signing secret; supplied users still face route-level permission and scope checks. There is no independent deployment detector: publishing a misconfigured development command/environment could enable the development bypass. Verify production-mode startup and anonymous refusal before release.

- The ability to create or rename a role to “Sail Admin” or “Super Admin” in the parent application must be restricted to trusted administrators, since approval authority depends on those names. Their ability to decide when no approver is assigned is accepted policy, matching the Technical module.

- **Recruitment write authorization requires production access review before this release is deployed.** B1–B8 answer edits and Submit require Edit on the candidate's current Recruitment tab; additions require its Create right and removals require its Delete right, further narrowed by stored section denials. An operator must supply only `DATABASE_URL` and run `node scripts/recruitment-production-access-check.mjs > recruitment-access-review.json` against each production tenant database. Review every flagged/refused writer, unknown identity, missing audit pointer, unmapped status and `sectionCreateDeleteLosses` entry with the client before deployment. Any `sectionCreateDeleteGains` entry is a stop condition, not clearance to widen access. Inactive configured roles are marked rather than silently omitted. Exit 2 means review required; exit 1 means an incomplete report, not clearance. No status mapping or grant is to be guessed. The script requests a read-only connection and uses an explicit read-only transaction; it does not start the app, migrate or seed. The development database's dummy roles cannot clear real production users. The agent has not run this report against production. See `docs/authentication-and-recruitment-preflight.md`.

- The user master has no active or left-company flag, so assignees may include people who have left; the parent application must supply one before they can be filtered.
- Part H never hard-deletes. Some data-protection laws grant a right to erasure; a controlled, administrator-only purge procedure may eventually be needed. Not to be built now.
- No company/tenant time zone exists in the current application. Part H Overdue uses today's UTC calendar date: an Open action is overdue only after its due date has ended in UTC. Confirm this convention before production use; no new time-zone setting is added.

# Access audit permission-label snapshot

Migration `0269_access_audit_permission_label.sql` follows the read-only
preflight procedure used for 0267/0268. It adds nullable text only, with no
historical backfill. Verify the central writer captures a server-derived
permission label, the original append-only trigger is enabled, legacy NULL
labels use the live fallback, and CSV distinguishes current/captured labels.
Do not drop this column after capture begins: that destroys historical evidence.
See `docs/access-audit-permission-label.md` for measured read-path diagnosis,
preflight, test isolation and legacy counts. Normal parent sign-in remains
production verification; development personas do not prove parent SSO.

# Company Form unfinished-draft migration rollback

Migration `0266_company_form_unfinished_drafts.sql` allows incomplete Company Form
drafts while retaining database completeness protection for released versions.
Once unfinished drafts exist, this migration cannot be rolled back until those
drafts are completed or removed through an authorised workflow. The rollback in
`migrations/rollback/0266_company_form_unfinished_drafts.sql` must refuse rather
than alter drafts: it validates the original constraints in one transaction
before removing any new guard. It never repairs, fills or deletes data.

# Production checklist

For the parent developers. These are checks and outstanding work, not a declaration that production is ready. Test counts below refer to the last code verification on 23-Oct-2026 at `963354b290912081f797cd0868740aca13e8600b`, not a new suite run for this documentation-only update. No item below is implemented or enabled by adding it here.

## Parent identity, permissions and signing

1. **SAIL Admin category.** Supply the SAIL Admin role category from the parent, so category-based support authority replaces the interim role-name whitelist while preserving the agreed bootstrap/recovery scope. References: `server/v2/admin/services/accessControlManagement.ts`, `server/v2/admin/services/accessControlParentSync.ts`.

2. **User-to-role linkage.** Link users to roles by the parent role identifier, not a role name; replace the current name-based lookup rather than relying on matching labels. Reference: `server/v2/auth/roleResolutionService.ts`.

3. **Office designations.** Supply real job titles for office users, rather than using access-role names as designations, because these values print on signed documents. Reference: `server/v2/company-forms/documentPdfRenderer.ts`.

4. **Authentication bypasses and normal parent sign-in.** Remove `VITE_AUTH_BYPASS` from published build configuration. Leave runtime `AUTH_BYPASS` unset or exactly `false` in production; every other value refuses startup. Configure and verify the normal parent login/handoff with an ordinary Office crew-manager account and a vessel account whose parent-provided membership includes a fixture vessel. Verify signed-in attachment display through the screens, own-vessel access and a plain-language other-vessel refusal. Development personas are UI-only evidence, not evidence of authentication or parent tenant binding. Verify in production mode that login is enforced and unauthenticated requests cannot access protected screens or APIs. This proves the parent identity and tenant/vessel scope actually reach the guards; skipping it risks either exposing private files or refusing legitimate users.

5. **Seafarer self-signing.** Provide trusted account-to-seafarer linkage before enabling self-signing; a browser-supplied seafarer identifier is not proof of identity. Reference: `server/v2/company-forms/trustedPrincipalService.ts`; tracked as #353.

- **Deploy attachment security and provision the necessary grants.** Deploy the attachment guards together with a review of the View grants each Office and vessel role needs. Verify every attachment family, including signatures and stored PDFs. Without the guards private files may be exposed; without the grants users who should see them may be locked out. Do not solve display failures by broadening edit, override or management rights.

- **Default vessel-role access to crew documents and medical records.** Confirm parent-provisioned vessel roles receive the minimum View rights needed to reach their own vessel's documents and medical attachments through the screens, while other-vessel access remains refused. Fixture-only role grants do not establish production defaults. If skipped, officers may be unable to open records needed aboard, even when attachment storage is working.

- **Decide Training Needs Create rights for crewing managers.** Explicitly decide which parent roles receive the existing Training Needs Create permission, then verify that those users can confirm pre-joining compliance suggestions. Suggestions do not grant authority themselves; without the right, managers may see gaps but be unable to turn them into actionable needs.

## Parent master data and synchronisation

6. **Vessel owner and flag.** Supply owner and flag as master data before making them selectable rule dimensions; until then they remain “not yet available”. Reference: `docs/company-forms/applicability-dimensions.md`.

7. **Vessel feed and sync operation.** Every vessel batch must include vessel identifiers, a refused batch must raise an actionable alert rather than only a log, and synchronisation must have an automated schedule. Reference: #370 for the related identity-validation work.

8. **User vessel membership.** Establish and state the maximum delay between a parent membership change and its enforcement in SAIL, including removal of access.

9. **Vessel sync identity validation.** Complete the draft validation and audit of missing vessel identifiers and user vessel references before relying on the feed for access scope. Reference: #370, “Reject missing vessel IDs and audit user vessel references”.

10. **New-client onboarding order.** Import company sea service history first, then the crew list, then re-run the verified first-service backfill so the initial crew's facts reflect the available history. Reference: `docs/company-forms/crew-import-first-service-completion.md`; the re-run never changes sign-on captures or facts already frozen into requirements.

### Training compliance inputs

- **Review “Certificate expires” for every course, per client, before enabling blocking.** Have the client's administrator review each value in Admin against the actual certificate policy; do not assume development defaults are correct. A wrong value can create false gaps, block a valid seafarer or overlook an expired qualification.

- **Deploy must refuse an unresolved captured contract rank.** Rank capture is called unconditionally at `server/v2/rotation/services/rotationDeployService.ts:189`, but `server/v2/company-forms/subjects/crewAssignmentRuleContext.ts:3–22` can still store a null rank when identifiers do not resolve uniquely. Add a plain refusal before an assignment is deployed without its contract rank; never substitute present rank or a name match. The matrix now shows an amber hollow indicator for these cases, but no training requirement can be checked without rank. If skipped, deployment can leave compliance uncheckable rather than proving readiness. This remains outstanding work, not a change made here.

- **Verify the 67 unrecognised certificate course identifiers on the testing server.** The development investigation found 67 of 388 active certificates with identifiers matching no course: 10 `TRN-…` and 57 `SC…`. This is believed to be development configuration, not proof of a production defect; check the testing server independently. An unrecognised course currently contributes no recognised certificate and appears as “Not held”, indistinguishable from holding nothing. Decide whether and where to surface that mismatch. If skipped, held certificates may be overlooked and misleading gaps reported. Do not map or repair these records without a separate reviewed decision.

## Email, document storage and private data

11. **Email service and domain.** Implement the parent-owned email specification using a transactional service that supports attachments and delivery status, with sending-domain authorisation in place. Reference: `docs/company-forms/email-specification.md`.

12. **Production PDF storage.** Define and verify backup, restore and retention rules for stored form PDFs and their evidence, including original and void-notice copies. Reference: `docs/company-forms/pdf-archive-storage.md`.

13. **Private database backups.** Private backups under `generated-artifacts/` contain personal data; keep them outside Git and delete them when no longer needed.

### Training evidence and record integrity

- **No independent all-time checklist acceptance ledger.** Current frozen snapshots have passed integrity checks, but they are not a complete record of every historical checklist acceptance. Decide and deliver the retention/history needed before promising “every acceptance ever made” for a long-established client. If skipped, that request cannot be answered reliably from current records alone.

- **Certificate ownership and course references have no database foreign keys.** Review database enforcement for `crew_training_courses.crew_uuid` and `course_id`. Application updates now guard ownership, but direct SQL or another writer can still insert a certificate for a non-existent seafarer; course references also lack database-enforced validity. Decide canonical identifiers and any compatibility/data review before introducing constraints. If skipped, orphaned or unrecognised records can persist despite the application guard. No schema or data changes are authorised by this note.

- **Certificate course-reference changes have no retained before/after history.** `courseId` remains editable and the previous value is overwritten. Decide whether an audit history is required, including trusted actor, time and the old/new references. Last-modified metadata is not that history. If skipped, an auditor cannot establish which course a certificate was previously linked to or why it changed. See the read-only assessment below and `docs/training-matrix/profile-record-ownership-guards.md`.

## User-facing correctness and performance

14. **Admin performance.** Measure Admin screen load times on a production build, rather than treating development-preview timings as production evidence. Reference: `client/src/modules/admin/AdminModule.tsx`.

15. **Promotions for vessel users.** Fix the Promotions screen's use of Admin endpoints, which prevents vessel users from loading it, without granting those users Admin access. Reference: `client/src/modules/promotions/PromotionReviewForm.tsx`.

16. **Recruitment audit identity.** Remove acceptance of the browser-supplied `submittedByUuid` as the submitting identity and derive it from the authenticated actor on the server.

17. **Promotion form selection.** Make promotion form choice deterministic when two forms share a creation time, instead of relying on whichever is returned first. Reference: #331; `client/src/modules/promotions/PromotionReviewForm.tsx`.

18. **Shared HTTP client.** Replace raw `fetch()` calls that bypass the shared client so authentication and error handling are consistent. References: `client/src/lib/queryClient.ts`, `client/src/modules/admin/AdminModule.tsx`.

- **Signed-in screen checks after the ownership guards.** Verify normal editing/creation and a refused owner change through the screens for all seven guarded families: training certificates, travel documents, visas, licences, medical records, doctor visits and recruitment training. Confirm each 409 is shown as a plain sentence explaining delete-and-recreate, never raw JSON/error text or a broken screen. Server integration tests prove refusal, not signed-in screen presentation; skipping this can leave users facing an unexplained failure. Handler/service/repository references: `docs/training-matrix/profile-record-ownership-guards.md` and `docs/training-matrix/certificate-ownership-update-guard.md`.

## Automated verification

19. **Pending workflow tests.** Resolve the fixtures blocking the 67 pending wage, contract and vessel-workflow tests after the assignment guards; do not remove the guards or weaken assertions to make them run. Reference: `docs/testing-isolation.md`.

20. **Failing test baseline.** Investigate and resolve the 162 failing tests, mostly involving dead legacy endpoints, rather than treating the accepted baseline as a clean suite. The last verified full-suite result was **1,753 passed, 162 failed and 67 pending**. Company Forms: **661 passed across 97 suites, zero skipped**. TypeScript: **222 diagnostics**. These are the unchanged-code gates from the verification identified at the top, not fresh results produced by editing this checklist.

- **Mid-lifecycle fixtures are not evidence of a broken Deploy flow.** Several provisioning scripts insert assignments directly as `OnBoard`, bypassing Deploy and leaving captured contract ranks and published matrix context absent. This has caused three separate false-alarm investigations. Check fixture provenance and canonical context before diagnosing a product regression; otherwise repeated investigations test an impossible lifecycle rather than the real flow. The warning and preparation guidance are recorded under “Lifecycle of provisioned fixtures” in `docs/company-form-regression-fixtures.md`. No provisioning script is changed by this documentation task.

## Existing audit mechanisms — read-only assessment

**There is no general, automatic cross-application field-change ledger. There are existing scoped mechanisms whose before/after patterns could support one, but none currently records certificate course edits.** Reuse would require an explicit design, trusted actor propagation, retention and permissions; this checklist does not add that capability.

| What exists | Source and limits |
|---|---|
| Forms Engine created/updated timestamps and user UUIDs | `shared/v2/forms-engine/schema.ts:8–16`. These are last-write metadata, not the previous field values or a list of all edits. The common stamp helper is `server/v2/admin/utils/auditUser.ts:12–23`; its actor comes from the supplied transient `auditUserUuid`, so it is not by itself proof of server-derived identity. |
| Company Form requirement before/after history | `migrations/0247_requirement_recheck_audit.sql:3–15` defines `frm_requirement_audit()`, which writes old/new requirement rows as JSON, actor, reason and resolution run to `frm_requirement_history`. `server/v2/company-forms/requirementsRepository.ts:121–122` reads that history. This demonstrates row-level change evidence in the Forms work, but is scoped to requirements, not arbitrary table fields or certificate edits. |
| Released Company Form content/applicability comparison and snapshots | `server/v2/admin/services/versionChanges.ts:89–115` compares with the previous release and stores `content_changed`, `applicability_changed`, detail and content/policy snapshots in `frm_version_release_changes`. It is release history, not every draft-field edit. |
| Access Control before/after audit | `server/v2/admin/services/accessControlManagement.ts:64–79` derives an authenticated actor and appends resource/action, affected role, before/after JSON and details. `migrations/0236_access_control_management.sql:27–31` makes that audit append-only. It is tied to grant-management events, not a general certificate audit service. |
| Training-matrix equivalents and Training Needs suggestion histories | `server/v2/admin/services/trainingMatrixEquivalents.ts:86–92` records actor and before/after equivalent links. `server/v2/training-needs/complianceSuggestions.ts:16–22` records suggestion events, before/after, actor, reason and closing certificate. These are domain-specific logs; neither captures changes to a certificate's `courseId`. |

## Recruitment Part B section narrowing

- Apply the empty deny-only override migration; it does not seed/copy grants
  or alter candidates, submissions, master roles or menus. With no overrides,
  section actions inherit the matching current candidate status-tab right:
  View from View, Create from Create, Edit from Edit and Delete from Delete.
  No privileged-role exception bypasses denials.
- Run the read-only `scripts/recruitment-section-access-preflight.mjs`
  against the intended tenant using its secured database connection and
  review its findings before release. Production was not queried for this
  development verification. Direct-request read losses without current-tab
  View are the approved gap closure; losses with that View or unexplained
  widening remain stop conditions.
- Test retained/historical links, raw GET/HEAD, blind-write replies, B5-derived
  report totals, fresh PDF export and role/status changes, not just the grid.
  Clearing overrides is audited using frozen labels and server identity.
  Rollback refuses while override rows exist; review and clear deliberately.
- **A “B6 only” role is not automatically private outside Part B.** The older
  unguarded-write finding was repaired by #465: remaining mutations use matching
  current-tab actions, Part A denials narrow its writes, creation/import needs
  In Progress Create, and status changes need Edit on both tabs. C1 decisions
  retain the interim Office boundary. Part A direct reads still lack section
  View enforcement; its View control is now disabled rather than suggesting
  confidentiality that is not implemented. See
  `docs/recruitment-remaining-write-access.md` and the current release guide.
- Development main-preview checks used registered personas, not parent sign-in.
  Include the normal parent-login role checks in release acceptance.
  Already downloaded bytes cannot be withdrawn by a later permission change.
- No Approval Workflow component or `server/v2/approval-engine` file was changed
  by this section-access work. The old combined permission Save may create an
  absent all-false menu row and audit it even when only a section override
  changes; this is recorded separately for follow-up, not fixed by changing
  Approval Workflow or erasing audit entries.

### Next release: Recruitment Part C verified identities and history

This is **after** the current release boundary `cf5b568`, not an amendment to
`docs/release-readiness-recruitment.md`. See the separate assessment
`docs/recruitment-part-c-next-release.md` for migrations 0284–0286, guarded
rollback, identity findings, development evidence and role-versus-individual
engine constraints.

- Before deployment, the operator must run
  `node scripts/recruitment-part-c-access-check.mjs` against every intended
  production tenant using only its secured database connection. It is
  read-only and exits 2 for review findings, 1 for an incomplete report.
  Review pending assigned-UUID access losses, legacy/unresolved identities,
  B8 nomination/C1 differences and writer impact. Stop for legitimate access
  loss/unexplained widening; never repair this by silently granting rights.
  This task did not query production.
- Verify C1 View-only assigned decisions and history with normal parent sign-in.
  Grid Create/Edit/Delete administer assignments; they do not authorize acting
  as another approver. Legacy identities are retained, never matched by name.
  Sail Admin/Super Admin fallback is only for a genuinely empty assignment set.
- Before releasing Recruitment read enforcement, run the read-only
  `scripts/recruitment-read-access-check.mjs` (or the extended production access
  report) on each production tenant using its database connection and review
  every role/status loss and assignment blocker. Legacy identities with a
  recorded decision are informational, not blockers; active legacy rows without
  a decision need a verified replacement. Do not infer identity from names.
- Configure `VITE_PARENT_LOGIN_URL` for production builds even when the client
  bypass flag is set; the build no longer permits that flag to replace login.
- C1 decision history extends the append-only Recruitment retention policy:
  past decision comments and frozen actor facts are retained. An unsuccessful
  applicant's retained content cannot currently be purged through ordinary
  removal. A controlled administrator-only retention/erasure procedure may be
  needed; it is not implemented by this task.
- The engine remains a byte-identical Technical-owned copy. Picked C1
  individuals are not engine approvers. Review the two future designs in the
  separate assessment before authorizing any engine integration.

## Crew Database write hardening

- Before release, run `scripts/crew-database-production-access-check.mjs` with
  each tenant's database connection, or inspect the Crew Database section of
  the extended Recruitment production access report. It is read-only. Review
  intended Edit-only Add/Delete losses and every vessel write closed; stop for
  gains, ambiguous configuration or unexpected legitimate-right losses. Never
  grant or reclassify roles automatically to clear the report.
- Historical actor pointers may be missing or browser-supplied. Review those
  gaps; they do not prove that the listed person performed a write, or that
  an unattributed route was unused. Production was not queried by this task.
- Vessel users cannot write through **any** Crew Database route, including
  doctor visits and medical attachments. If on-board doctor-visit entry is
  needed, ship the separate Vessel-page tab and its own authorised route in
  the same release. This task does not supply that replacement.
- Stage 1 leaves reads and Part H unchanged. Do not describe it as clinical
  confidentiality enforcement. Stage 2 is an outline only; its two proposed
  Medical rows initially inherit CP Medical, and each client must review
  clinical-details access before that later transition is released.

## Vessel Doctor Visits — mandatory tenant enablement

- Ship with the Crew Database vessel-write closure, following
  `docs/vessel-onboard-medical.md`. The new resource is **off for every role**.
  Confirm with each client which vessel roles record medical care (commonly
  the Master and a designated medical officer); their administrator **must**
  grant Vessel → Doctor Visits View and the appropriate Create/Edit/Delete
  rights before, or immediately after, deployment. Until then no ship can
  record doctor visits. Do not clear this flag by granting roles automatically.
- Run the read-only production access report **per tenant** after deployment.
  Review `crewDatabase.onboardMedical` in the integrated report, or
  `onboardMedical` in the standalone Crew Database report. A tenant with no
  granted vessel role, or no vessel role with both View and Create, must be
  flagged and enabled under the client's procedures before handover.
- Sign in through the parent as a granted vessel user; on a designated test
  vessel/fixture **not real crew**, record a test visit for an onboard test
  seafarer and confirm the same visit and frozen recorder appear in Office
  Crew Database Part F. Confirm wrong-vessel refusal and no production
  developer switcher.
- Client-facing note: onboard doctor-visit recording moves from the crew
  record to the new Vessel tab and must be enabled by the client's
  administrator. Office entry remains in Part F.

### Mandatory per-tenant Part B private-particulars review

- Before deploying Crew Database **B — Personal details**, run
  `node scripts/crew-database-production-access-check.mjs` read-only for each
  tenant and review `personalPart`, including active roles/stored-user counts
  lacking Crew Database View and unresolved role groups.
- Record the legacy collection, vessel export, English-proficiency/compliance
  and contact-report private-read gap closures individually. Full profile and
  dashboard aliases already require Crew Database View; do not invent default
  losses there. See `docs/crew-database-personal-details-release.md`.
- Apply migration 0293 after 0292. Source grants are unchanged; the B override
  is deny-only. Test an inherited role and a deliberately denied test role.
  Verify fixed Restricted family groups without revealing whether rows exist.
- **B controls live structured particulars and every newly generated B-derived
  export, PDF and report. Files and frozen records owned by other workflows
  keep their existing permissions and are not redacted.**
