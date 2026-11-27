# Recruitment release readiness

**Confirmed git boundary: production `crew_main` at `31a92332`;
release candidate `cf5b568491b2584ee48bfc528ec53629d69b85fb`.**

The development team reports production includes migrations through
`0270_allotment_bond_remarks.sql`, including both files for each of 0267,
0268 and 0269. This boundary was read from **git, not a production database**.
The operator must still run the read-only ledger queries below for **each
tenant**, review discrepancies, and preserve the results before release.
The separate development team deploys merges from `crew_dev` on another
server, not directly from this branch. Task groups below remain an operator
worksheet; a git boundary does not establish each tenant's actual ledger.
No production database was queried to prepare this guide.

### Release-critical source checks (25-Nov-2026)

* **Duplicate 0270 prefix: safe with this runner.** In
  `server/migrationRunner.ts:20–30`, the ledger has a unique `filename` and the
  applied set contains complete filenames. Lines 58–61 skip only an exact
  filename match; lines 103–106 record that filename. Consequently a recorded
  `0270_allotment_bond_remarks.sql` does **not** skip `0270_kpi_targets.sql`.
  This establishes selection, not that its SQL has already succeeded.
* **Part C header Save Draft regression at cf5b568: no.** Checked in a detached
  checkout of the exact release candidate. In
  `client/src/modules/recruitment/RecruitmentApplicationForm_v2.tsx:2863–2875`,
  `handleSaveOnly` explicitly awaits `handleSavePartC(true)` for Part C.
  That handler writes C2 at lines 3210–3217 and C3 at 3219–3229. The missing
  Part C dispatch introduced later is therefore absent from this release.
  This is source-level evidence, not a claim of a browser run on the release
  candidate or a guarantee against every possible older save error.

## 1. Establish the boundary and protect recovery

1. Record the actual deployed commit, the proposed `crew_dev` release commit,
   and the result of the following queries for **each tenant database**.
2. Take a protected database backup and a consistent backup of private files,
   including original PDFs, annotated void copies and historical attachments.
   Prove restoration separately before relying on a rollback.
3. Compare the full migration filenames below with the tenant's ledger.
   Duplicate numeric prefixes identify different migrations, not duplicates
   to discard. Never rename an applied migration or mark one applied by hand
   to make a deployment proceed.

Run through the operator's secured database connection:

```sql
BEGIN TRANSACTION READ ONLY;
SELECT current_database() AS tenant_database;
-- Last actually recorded application, NOT MAX(filename).
SELECT id, filename, applied_at
FROM public.schema_migrations
ORDER BY applied_at DESC NULLS LAST, id DESC
LIMIT 1;
-- Keep the complete ledger too: an earlier-numbered file can still be missing.
SELECT filename, applied_at
FROM public.schema_migrations
ORDER BY filename;
COMMIT;
```

If the ledger is absent or inconsistent, stop for the owning developers.
Do not create or reconstruct it from this document.

**The migration runner applies only migrations missing from the ledger, using
the complete filename as identity.** It sorts matching root migration files
lexicographically. It does not use this worksheet, the largest numeric prefix,
or the release date to decide what runs. With multi-tenant operation, tenant
migrations run when that tenant is first connected; the main database can also
be migrated during startup. Verify every intended tenant, not just startup.
This inventory starts at 0266 as requested; it does not waive missing earlier
migrations or their preconditions. See `server/migrationRunner.ts`.

## 2. Migration worksheet — actual runner order

Struck-through filenames are **reported already applied from the confirmed git
boundary**, still subject to the operator's per-tenant ledger check. Remaining
rows are the pending release inventory, not instructions to reapply recorded migrations.
Most have no automatic reverse migration. Prefer an explicitly reviewed code
rollback that leaves compatible additive schema in place. Never delete
historical evidence or grants to force a schema rollback.

| Migration filename | One-line purpose | Rollback limitation | Already applied in production? — operator to confirm from the production migration ledger. |
| --- | --- | --- | --- |
| ~~`0266_company_form_unfinished_drafts.sql`~~ | Permit unfinished Company Form drafts while database triggers protect released completeness. | Supplied rollback refuses until unfinished drafts are completed or removed through an authorised workflow; never repairs them. | Reported applied — ledger confirmation required |
| ~~`0267_access_audit_actor_name.sql`~~ | Add captured actor names to new access-audit records, without backfilling old identities. | Dropping captured facts after use destroys history; no supplied reverse SQL. | Reported applied — ledger confirmation required |
| ~~`0267_advance_cancelled_period.sql`~~ | Add `cancelled_period` to Accounts advances. | Live Accounts metadata: retain after use; no supplied reverse SQL. | Reported applied — ledger confirmation required |
| ~~`0268_access_audit_affected_role_name.sql`~~ | Capture affected-role names in new access-audit entries. | Retain captured names; no historical backfill or supplied reverse SQL. | Reported applied — ledger confirmation required |
| ~~`0268_wage_revision_rate_protection.sql`~~ | Store Accounts wage-revision rate-protection records and their revision index. | Do not drop used financial records; Accounts-owner review required. | Reported applied — ledger confirmation required |
| ~~`0269_access_audit_permission_label.sql`~~ | Add frozen human-readable permission labels to new audit entries. | Dropping the column after capture destroys evidence. | Reported applied — ledger confirmation required |
| ~~`0269_contract_pay_item_rules_version.sql`~~ | Add Accounts engagement pay-element eligibility-rules version, default 0. | Removing used version metadata loses provenance; no supplied reverse SQL. | Reported applied — ledger confirmation required |
| ~~`0270_allotment_bond_remarks.sql`~~ | Add remarks to Accounts allotments and bond items. | Do not discard recorded remarks; no supplied reverse SQL. | Reported applied — ledger confirmation required |
| `0270_kpi_targets.sql` | Add KPI definitions, components, annual targets and their supporting catalogue. | Refuse destructive rollback once targets or related audit facts exist without an approved preservation plan. | To confirm |
| `0271_approval_engine_tables.sql` | Install the Technical module's approval-engine tables and indexes. | Treat engine schema as immutable shared ownership; no supplied reverse SQL, preserve decisions. | To confirm |
| `0271_kpi_permission.sql` | Register Set KPI targets as a default-denied permission action. | Existing grant references prevent catalogue removal; never cascade grants or audits. | To confirm |
| `0272_approval_workflow_menu.sql` | Register Approval Workflow and seed View/Edit for Sail Admin and Super Admin. | Review those seeded grants; no supplied reverse SQL, do not erase grants/audit to undo it. | To confirm |
| `0272_retention_all_officers_label.sql` | Rename the Retention Officers component to All Officers without changing identity or targets. | Reverse only with a new reviewed label-only migration; never rewrite captured audit labels. | To confirm |
| `0273_approval_notifications.sql` | Add per-person approval notifications and read state in the host layer. | Preserve notification records; no supplied reverse SQL. | To confirm |
| `0273_crew_internal_records.sql` | Add retained Part H comments/actions, revisions and database integrity guards. | Refuse destructive rollback while records/history exist; no automatic purge. | To confirm |
| `0274_crew_internal_permissions.sql` | Add Part H permission menus and default-off decisions without changing existing grants. | Do not discard used decisions/audit; no supplied reverse SQL. | To confirm |
| `0275_access_audit_search.sql` | Add derived audit-search data, trigram support, indexes and maintenance logic. | Derived search is rebuildable, not a replacement for immutable audit facts; review dependent functions before removal. | To confirm |
| `0276_access_audit_menu_search_parts.sql` | Index stable portions of menu-audit sentences while preserving live-name fallbacks. | Derived data can be rebuilt; preserve the original audit and compatible presenter. | To confirm |
| `0277_access_audit_menu_label.sql` | Freeze new menu labels at capture and maintain their searchable representation. | Retain captured labels; no historical backfill or supplied reverse SQL. | To confirm |
| `0278_recruitment_verified_submissions.sql` | Add all-or-none server-verified B1–B8 submission stamps, preserving legacy stamps. | Supplied rollback refuses once any verified stamp exists. | To confirm |
| `0279_recruitment_section_history.sql` | Add append-only section submissions, frozen snapshots and current-state tracking. | Rollback must refuse once history exists; do not delete history or retained files. | To confirm |
| `0280_recruitment_comment_authorship.sql` | Add verified original-author/editor stamps to the seven threaded-comment families. | Supplied rollback refuses once verified authors or editors exist. | To confirm |
| `0281_recruitment_section_permissions.sql` | Add empty deny-only section overrides, constraints and audit-label support. | Supplied rollback refuses while overrides exist; deliberate reviewed restoration is required. | To confirm |
| `0282_recruitment_part_a_permission.sql` | Extend the SQL-generated resource CHECK to accept the single Part A resource. | Supplied rollback refuses with Part A denials; run 0283 reversal first. | To confirm |
| `0283_recruitment_part_a_schema_check.sql` | Align the separate Drizzle-named CHECK with the same Part A resource. | Supplied rollback refuses with Part A denials; reverse before 0282. | To confirm |

Accounts migrations above are included because they are in the same runner,
not because this task changes Accounts. Have its owner review pending Accounts
changes. The database administrator must arrange `pg_trgm` availability for
0275 and privileges to install required DDL. Review migration errors and actual
constraints/triggers, not just a successful server start. Stop on failure;
do not bypass a preflight or edit migration history.

**Pending for this release:** `0270_kpi_targets.sql` and every listed file
from 0271 through 0283, including files sharing a number. The 0271–0273
approval-engine/host infrastructure (`0271_approval_engine_tables.sql`,
`0272_approval_workflow_menu.sql`, `0273_approval_notifications.sql`) ships
with this release, although Approval Workflow is **not yet enabled for
Recruitment**. Other 0271–0273 files concern KPI and Part H, not the engine.

**Not part of this release — Task #470 / next release only:**
`0284_recruitment_part_c_identity.sql`,
`0285_recruitment_part_c_schema_check.sql`,
`0286_recruitment_c1_initial_decision_guard.sql`.
See `recruitment-part-c-next-release.md`. Do not deploy this branch's later
HEAD as though it were the approved cf5b568 release candidate.

## 3. Production configuration — build and runtime

No credential value belongs in this guide or a command copied into Git. Values
specific to the parent installation must be supplied by its operators; they
cannot honestly be guessed here. Configure both the production **build** and
the running server, not just a developer shell.

| Setting | Required production value or exact rule | If wrong |
| --- | --- | --- |
| `NODE_ENV` | Exactly `production` at build and runtime; use the production start command (`npm start` / `npm run start:prod`), never `npm run dev`. | Development configuration is not independently detected as a deployment and can enable the documented bypass. |
| `AUTH_BYPASS` | **Unset or exactly `false`**. | Production startup refuses `true`, empty, whitespace and every malformed value. A permitted value never waives `JWT_SECRET`. |
| `JWT_SECRET` | Nonempty, securely provisioned signing secret **exactly matching the parent JWT issuer**; actual value supplied privately by the operator. | Missing refuses startup; mismatch rejects real tokens. Never use an example/development value. |
| `VITE_AUTH_BYPASS` | Remove from production build configuration. The current client also disables bypass for literal `false`, but release practice is to omit it. | Exact `true` selects development personas/no real token and skips the build's parent-login check. A secure server should refuse those requests, not make the deployment usable. |
| `VITE_PARENT_LOGIN_URL` | The operator-confirmed full HTTPS URL of the real parent login, set **before build**. | Normal production build without it fails; an incorrect URL breaks login/logout/401 recovery. This is not this branch's preview URL. |
| `VITE_CLIENT_ENCRYPTION_KEY` | The operator-supplied value matching the parent's AES credential handoff, set before build. Do not substitute `JWT_SECRET`. | Empty/wrong key cannot decrypt `credentials`; parent sign-in fails. Vite values are browser-visible, not server secrets. |
| `DATABASE_URL` | Only the intended production database connection, with the installation's required TLS configuration; never the registered automated-test database. | Startup migrations or data access target the wrong database. Stop if identity is uncertain. |
| `MASTER_DATABASE_URL` | In multi-tenant production, the intended master connection whose active tenants resolve to their own databases; unset only for an intentionally reviewed single-tenant deployment. | Wrong master/domain mapping fails tenant resolution or makes the deployment operate in the wrong mode. |
| `PORT` | Default `5000`, or the exact port the production service/reverse proxy is configured to forward. | Process and proxy disagree; preview/production appears unavailable. |
| `TENANT_POOL_MAX`, `GLOBAL_MAX_CONNECTIONS` | Unset uses exactly `5` per tenant and `80` globally; alternatively provision positive limits within the server's connection budget. | Oversubscription causes connection failures; overly small limits cause waits. Do not copy development tuning blindly. |
| `TEST_BACKEND`, `TEST_BACKEND_INSTANCE`, `TEST_DATABASE_VERIFIED`, `TEST_DATABASE_IDENTITY` | Unset in production. Keep `TEST_DATABASE_URL` in isolated testing only. | Test guards/worker behaviour can be selected accidentally; these are not production-authentication controls. |
| `SCREENING_PROVIDER`, `SCREENING_API_URL`, `SCREENING_API_KEY` | For live screening, select exactly `ofacApi` and provision its approved endpoint/key. Do not leave the provider unset: the current default is `mock`. Confirm provider contract with the owner before release. | Unset/`mock` runs synthetic screening, not real sanctions clearance. An unknown provider fails the check; a failed check is never clearance. |
| `VESSEL_API_URL` | If overriding vessel search, use the approved reachable production endpoint; otherwise the code uses its configured vendor default. | Vessel lookup fails or contacts the wrong service. |
| `VESSEL_API` | The vessel-search vendor credential, supplied privately if that integration is used; it is **not a URL**. | Missing key prevents live vessel refresh/search. Never put it in this guide. |
| `VITE_API_CREWING_URL` | The actual production crewing origin used by the existing screening email-link builder, if those messages are used. | Links in that existing integration are missing/wrong; this does not enable Company Forms email delivery. |

Inspect `server/config/authentication.mjs`, `server/middleware/authMiddleware.ts`,
`server/middleware/tenantMiddleware.ts`, `client/src/lib/authToken.ts`,
`client/src/lib/encryptionService.ts` and `vite.config.ts` for the exact guards.
The production frontend uses `/crewing/`; confirm reverse-proxy routing and
parent navigation serve that base and deep links correctly.

**There is no independent “this is production” detector.** The bypass is enabled
only by `NODE_ENV=development`, exact `AUTH_BYPASS=true` and no signing secret.
Correct production startup prevents it; publishing a development command with
that development environment does not. This deployment obligation is a release
stop condition, not something proven by fixture personas.

Email for Company Forms is parent-owned, not enabled by this Recruitment
release. Existing optional email-service credentials are not evidence that
stored-PDF completion/void delivery exists; follow the separate email
specification and do not configure secrets merely to claim it is delivered.

## 4. Mandatory read-only access review — every tenant

Before starting a release that could migrate databases, use a connection to the
**specific production tenant**, preferably a read-only database role, in an
operator-controlled terminal. Supply `DATABASE_URL` through that environment's
secure secret mechanism; never paste it into a report, shell history or Git.
No other application configuration or startup is required.

```sh
node scripts/recruitment-production-access-check.mjs > recruitment-access-review.json
```

Preserve the report, exit code, tenant identity, execution time and release
commit in the operator's protected evidence store. Repeat with each tenant's
connection. The script sets read-only connection options and opens a
REPEATABLE READ READ ONLY transaction; it rolls back and performs no migrations,
seeding, grants or repairs.

| JSON section | What it means / operator action |
| --- | --- |
| `readOnly`, `roles` | Confirm the report is read-only; inspect current role/category, active/deleted state and current tab grants. Role labels are not authenticated historical identity. |
| `statuses`, `unmappedStatuses`, `unmappedWriters` | Review candidate counts per stored status, including deleted candidates. **Stop on unmapped statuses**; request the client's mapping decision, do not guess one or edit records to fit. |
| `writerImpact` | Historical B1–B8 writer pointers matched to current users/roles and current-tab Edit. Review every `FLAGGED` reason with the client. No Edit means a previously possible direct write will now be refused. |
| `auditGaps` | Counts without usable writer evidence. Missing/deleted/forged pointers cannot prove who used a route. Obtain client confirmation; never interpret an empty attributed-writer list as no use. |
| `sectionCreateDeleteLosses` | Roles losing B-section additions/removals when matching Create/Delete replaces the old Edit inheritance. Review workflows and intended rights; do not automatically grant missing rights. |
| `sectionCreateDeleteGains` | **Stop** and review every reported configured-action gain before release. A configured grant is not authority for the operator/script to silently widen a role. |
| `remainingWrites.partA`, `partALosses`, `partAGains` | Per-role/tab matching-action comparison for remaining routes, including Part A denials. Record intended mutation losses; **stop on gains**. Its View comparison is not proof of Part A server read enforcement. |
| `remainingWrites.writerImpact` | Remaining Part A/C/profile/file/compliance writer pointers and proposed action results. Review missing rights, mismatched ownership, inactive/ambiguous identities and orphan evidence. |
| `remainingWrites.creatorImporters` | Candidate creator pointers and In Progress Create eligibility. Review **every External/Ship flag** with the client: do agents submit CVs directly? Do not infer category from a role's name. Historical manual creation versus import cannot be distinguished reliably. |
| `remainingWrites.auditGaps`, `creatorCaveat` | Missing remaining-route provenance prevents an exhaustive historical caller list. Client/operator review is required even when no External/Ship creator can be attributed. |
| `remainingWrites.c1Values`, `c1ValueCaveat` | Blank, resolved UUID, unresolved UUID and legacy-text approver counts. These are data-quality facts, not permission to infer users from names or enable assigned-approver enforcement. |
| `reviewRequired`, `caveats` | Read the qualifications and sign off unresolved workflow/access findings explicitly; do not treat the count alone as clearance. |

Exit **0** means the script found no review flags, not that parent login or all
production workflows have been verified. Exit **2** means review is required,
not a connection failure. Exit **1** means an incomplete/failed report: **stop**.
If a role has the expected tab right but would lose legitimate access, or an
unexplained widening is found, stop and ask the developers. Direct requests
without the required grant are the gap being closed; document them rather
than restoring access automatically. The Agent has not run this on production.

## 5. Changes users may notice — strike out groups already deployed

The task numbers below identify implementation groups, not deployment order.
Match their code/migrations to the confirmed `crew_dev` release boundary.

| Task/group | User-visible change |
| --- | --- |
| #450 — verified submissions | New B1–B8 Submitted by stamps use signed-in master identity and server time, with frozen names/designations. Legacy lines keep their wording and get a discreet keyboard/tap-accessible information icon: “Recorded before submissions were verified by sign-in.” |
| #451 — imported-code repairs | Approval reads, Accounts request/test compatibility and native-dialog repairs were isolated from the immutable engine. Retain the accepted Sail Admin/Super Admin no-assignee fallback; do not call this a new restriction on that policy. See the merge-remediation report for the exact already-merged repair scope. |
| #454 — authentication and B writes | Unsafe production bypass settings refuse startup. B1–B8 mutations require the candidate's current-tab rights instead of accepting a bare authenticated direct write. Creation/import is not implicitly covered by screening Edit. |
| #457 — independent submissions/history | Each section Submit saves only that section; Save Draft remains separate. Immutable submissions retain content and referenced files. History shows what was submitted, and Changed since submitted compares the current section against its latest submission. Sections are **not locked** by submitting. |
| Follow-up actor/history corrections | B6 interviewer and B7 identified-by selections use UUID-backed values; history presents frozen data readably. No legacy names are matched into a new verified identity. See `recruitment-actor-history-corrections.md`. |
| Verified comment authorship | New threaded comments record server-verified author/editor stamps. Legacy wording remains unverified; editing does not make the editor its original author. B7 row comments remain a separate limitation. See `recruitment-comment-authorship.md`. |
| #462 — section access | B1–B8 can be narrowed per role, never broadened beyond current-tab rights. A denied section is protected on its scoped server reads/writes, historical links and relevant outputs, not merely hidden in the screen. |
| Follow-up grid/action alignment | Section checkboxes use matching tab View/Create/Edit/Delete; inherited and denied are explicit, with per-tab details where inheritance differs. Create/Delete no longer simply inherit Edit. See `recruitment-section-checkbox-grid.md` and `recruitment-section-action-inheritance.md`. |
| #465 — remaining writes | A single Part A row narrows matching Create/Edit/Delete across particulars and seven profile/file families. Candidate creation/import needs In Progress Create; deletion needs current-tab Delete; status changes need Edit on both current/destination tabs. Part C administrative changes use matching current-tab actions; C1 decisions retain the interim Office boundary. Compliance checks require Edit before external/stored effects. |
| #465 review corrections | Invalid upload aliases cannot attach a caller-supplied stored path. Supported nationality/country/language aliases are resolved before classifying real changes; unchanged values do not cause false Edit demands or rewrites. |
| This follow-up — honest View control | Part A View is greyed and cannot be edited, with the supplied explanatory hover/focus/tap text. Create/Edit/Delete remain editable when inherited rights permit them. Existing View denials are retained, including when restoring editable actions. This does **not** implement server read enforcement. |

Other changes covered by pending migrations include unfinished Company Form
drafts (use migration/file identity rather than assume a task-number boundary),
captured/searchable access audit, KPI targets and
All Officers wording, approval notifications, and Part H internal records.
Check the feature-specific documentation and checklist crosswalk below.

## 6. Limitations that must be disclosed

- **Part A server reads are not narrowed by its View denial.** Current direct
  candidate/profile reads retain their existing module/category/ownership
  checks. A disabled checkbox and any screen hiding are not confidentiality
  enforcement. Do not promise a “B6 only” user cannot directly read Part A.
  A separate reviewed read-authorisation task is required.
- The development read-only check for this follow-up found **zero Part A View
  denial rows**. None was removed or changed. Any production rows must be
  inventoried by the operator; they do not secure the direct Part A GET routes.
- **C1 is interim Office-only, not verified assigned-approver enforcement.**
  Development holds **10 legacy non-UUID name/text approver values**; this is
  not a production count. Names are not resolved into authority. Accepted
  Sail Admin/Super Admin fallback stays; only trusted parent administrators
  may create/rename those authority-bearing roles.
- **Legacy submission stamps and comment authors remain unverified.** No
  present-day name lookup rewrites history. New verified submission stamps do
  not retroactively authenticate browser-supplied values. B7 row-comment
  authorship is not supplied by the seven threaded-comment guards.
- Explicit resubmission is allowed. The current Submitted by stamp is replaced;
  with section history deployed, earlier submitted snapshots remain in history.
  This is not a locking/responsibility/reopening feature.
- Submission history is append-only and retains referenced files. Rejected
  applicants' screening data/documents cannot currently be purged through a
  controlled retention workflow. Agree retention/legal handling; an
  administrator-only erasure procedure may be needed but is not built.
- The general menu Save can create an absent all-false menu row and its audit
  entries while saving a section override. This known audit-noise issue is not
  repaired here; never delete audit facts to hide it.
- Already downloaded documents cannot be withdrawn by later access changes.
  This release does not promise an automatic cross-application field ledger.
- Parent sign-in on this installation has **not been verified in this
  environment**. Development personas and signed test JWTs do not prove the
  real parent handoff, tenant binding or vessel memberships.

## 7. Post-deployment acceptance — sign in normally

- [ ] Confirm the developer persona switcher icon does not appear, and that the header shows the signed-in user from the parent application.

Use authorised test/acceptance records approved for the production tenant,
not a real applicant's data for destructive experiments. Do not enable bypass,
change grants or provision new production fixtures without the client's
separate approval. Record actor, role, tenant, time, release commit and outcome.

- [ ] Confirm `NODE_ENV=production`, permitted `AUTH_BYPASS`, real JWT signing,
      frontend build settings and `/crewing/` routing. Anonymous/invalid/expired
      tokens must not reach protected APIs. Check logout and 401 return to the
      actual parent; test double-encoded encrypted credential handoff normally.
- [ ] Sign in through the **parent** as an ordinary Office crew manager, a
      restricted Office role and an actual vessel user. Verify tenant isolation,
      fresh memberships and revocation, not development persona claims.
- [ ] For every tenant, compare ledger and required columns/constraints/triggers;
      confirm no pending migration errors, including both Part A resource CHECKs.
      Preserve backups, access-review report and operator decisions.
- [ ] Verify matching Create/Edit/Delete for Part A records and each profile/file
      family; check plain refusals and no partial effects on mixed requests.
      Verify Part A View is greyed with its exact explanation, and B controls
      remain independently operable. Do not use Part A View as a privacy test.
- [ ] Verify B1–B8 permitted edits and refused direct writes/reads for denied
      sections. Check retained history/file links, section-specific Submit,
      unchanged other sections, Changed since submitted, and history snapshots.
- [ ] Check a new verified Submitted by line, legacy information icon by hover,
      tap and keyboard, a new comment's verified author/editor, and a legacy
      comment without invented original authorship. Do not “verify” old stamps
      by backfilling current names.
- [ ] Verify candidate creation and CV import for the roles agreed in the
      access review. Check candidate Delete and both sides of a status change.
      Resolve agent workflows explicitly, not by broadening all External rights.
- [ ] Verify Part C list/C2/C3 actions and the agreed interim C1 decision policy;
      do not claim assigned-identity matching. Check accepted no-assignee admin
      fallback with approved records, not by renaming a role.
- [ ] Check compliance provider success/failure handling and denial before any
      provider call without Edit. Failed checks must show an actionable message.
- [ ] Open permitted crew document/licence/medical/training files, Briefing,
      Debriefing and Interview signatures, Promotion and D&A attachments,
      Recruitment document/screening files, Planning attachments, and Company
      Form signatures/stored PDFs. A vessel user opens own-vessel evidence;
      other-vessel and other-tenant requests get a plain refusal.
- [ ] Check access-audit entries for correct captured actor/role/menu labels,
      plain-language search/paging and retained legacy fallback. Test large
      lists on a production build; compare audit before/after for intended saves.
- [ ] Have the Accounts owner smoke-test advances/cancellations, revisions,
      engagement rule versions and remarks if their migrations/code are pending.
      Review KPI targets/All Officers, Part H permissions and approval
      notifications if those groups are included in this release.
- [ ] Complete the carried-forward checks below or record a named client-owned
      waiver/blocker. An accepted test-failure baseline is not a clean product.

## 8. Cross-check against `docs/production-checklist.md`

Nothing below is silently dismissed as “not Recruitment.” “Carried” means an
existing production obligation, not functionality delivered by this task.
The checklist contains historical baselines and pre-#465 descriptions; current
rules above supersede them without rewriting the historical evidence.

| Existing checklist item | Treatment in this release document |
| --- | --- |
| Remaining-write access review; 0282/0283; C1 text | §§2, 4, 6–7: mandatory review, dependency order and interim authority. |
| Recruitment submission retention | §6: retained rejected-applicant data/files and missing controlled purge. |
| Anonymous bypass; normal parent sign-in | §§3, 7: exact production guard and mandatory real handoff checks. |
| Trusted Sail Admin/Super Admin role naming | §§5–7: accepted policy; parent restricts role creation/rename. |
| B1–B8 production writer/action review | §4: every report section, loss/gain, inactive role and unknown identity. |
| Part H assignees have no active/left-company flag | Carried: parent must supply this flag before former staff can be filtered; not changed by Recruitment. |
| Part H never hard-deletes; data-protection erasure | Carried alongside §6 retention: no purge built; controlled administrator process may be needed. |
| No company/tenant time zone; Part H Overdue uses UTC | Carried: confirm UTC with client; no new time-zone setting. |
| Access-audit permission-label snapshot | §§2, 7: retain captured facts/append-only trigger and legacy live fallback; check CSV captured/current distinction. |
| Unfinished Company Form draft rollback | §§1–2: rollback refusal; do not complete/delete drafts by migration. |
| 1. Parent SAIL Admin category | Carried: parent category delivery remains outstanding; do not infer it from an Office role name. |
| 2. Parent user-to-role identifier linkage | Carried: review legacy role-name resolution; stable-ID replacement is not built here. |
| 3. Real office designations | Carried: parent supplies job titles for relevant signatures/PDFs; do not assume role labels are actual titles. |
| 4. Authentication and vessel-scope sign-in | §§3, 7: ordinary Office/vessel sign-in, attachments, isolation and membership changes. |
| 5. Trusted account-to-seafarer self-signing | Carried: do not enable from a browser seafarer ID; trusted parent link is still required. |
| Attachment guards and required View grants | §7: all families; client reviews minimum View rights, never broad management/edit/override grants as a workaround. |
| Vessel-role default crew-document/medical View | §7: fixture grants are not production defaults; test real parent-provisioned vessel rights. |
| Training Needs Create decisions | Carried: client chooses parent roles and verifies suggestion confirmation; suggestions grant no authority. |
| 6. Vessel owner/flag dimensions | Carried: unavailable until parent supplies master data; not invented or enabled here. |
| 7. Vessel feed IDs, actionable refusal, schedule | Carried: parent developers confirm feed validation and scheduled sync operation. |
| 8. Membership revocation delay | §7: establish and measure parent-to-SAIL enforcement delay. |
| 9. Missing vessel IDs/user vessel references | Carried: complete the separate validation/audit before relying on the feed. |
| 10. New-client import ordering/first-service backfill | Carried: history, then crew list, then verified re-runnable backfill; frozen/sign-on captures remain protected. |
| Certificate expires policy review | Carried: review each client's settings before blocking; development defaults are not authoritative. |
| Deploy without captured contract rank | Carried outstanding work: no present-rank/name fallback; missing rank must not be called compliant. |
| 67 unrecognised development certificate identifiers | Carried investigation: independently assess the target installation; no mapping/data repair authorised here. |
| 11. Parent email service/domain | §3: separate Company Forms email specification, no email feature delivered here. |
| 12. PDF backup/restore/retention | §§1, 7: original and void-notice evidence plus file/database consistency. |
| 13. Private backups outside Git | §1: access-controlled storage, restore proof and disposal when no longer required. |
| No all-time checklist acceptance ledger | Carried: frozen current snapshots are not every historical acceptance; agree retention before promising that report. |
| Certificate owner/course references lack database FKs | Carried: application guards are not direct-SQL constraints; no new schema/data conversion here. |
| Certificate course edits lack before/after history | Carried: decide a separate trusted audit design; latest-write metadata is not history. |
| 14. Admin production-build performance | §7: measure production bundle, not preview timings. |
| 15. Promotions vessel users depend on Admin endpoints | Carried known gap: do not grant Admin to work around it; fix separately and verify screens. |
| 16. Browser-supplied Recruitment submission identity | Superseded for **new** B submissions by #450; §6 retains legacy unverified values, no historical backfill. |
| 17. Promotion form selection tie-breaking | Carried separate correctness work; no deterministic-selection change here. |
| 18. Raw fetch bypassing shared HTTP client | Carried separate audit/repair; normal parent-token and error handling must be checked. |
| Signed-in ownership-guard presentation | §7 plus carried check: test normal save and plain 409 delete/recreate guidance for training, documents, visas, licences, medical, doctor visits and recruitment training. |
| 19. 67 pending wage/contract/workflow tests | Carried debt: fix setup separately; never remove guards or weaken assertions. |
| 20. Failing/TypeScript historical baseline | The old 162/222 and 661-test figures are historical, **not this gate**. Current ceiling is 161 failures/67 pending, no unknown names, Company Forms manifest complete, TypeScript at most 212. |
| Mid-lifecycle fixture provenance | §7: use registered fixtures and canonical Deploy context; direct OnBoard inserts do not establish a Deploy defect. |
| Scoped audit-mechanism assessment/table | Carried: timestamp stamps, requirement history, released-version snapshots, access audit and training suggestion/equivalent logs are domain-specific; none is a general certificate field ledger. |
| Part B deny-only migration/inheritance | §§2, 5: empty overrides; View/Create/Edit/Delete follow matching current-tab rights. Older “all writes from Edit” wording is superseded. |
| Part B read preflight/history/raw GET/HEAD/PDF/totals | §§4, 7: test all entry points, role/status changes and retained links; preserve frozen audit and rollback safeguards. |
| Older “B6 only / non-Part-B writes unguarded” finding | Superseded by #465 for mutations; §§5–6 distinguish remaining Part A read gap and interim C1 decisions. |
| Persona-only evidence/downloaded bytes | §§6–7: real parent sign-in required; downloaded bytes cannot be recalled. |
| Unchanged engine/Approval Workflow; unrelated empty-menu audit | §§5–6: engine remains immutable; known no-op menu Save audit noise is not repaired here. |

## 9. Evidence for this follow-up

No migration, environment setting, grant or development business row is changed
by this task. The development denial inspection is a read-only query; the UI
verification uses existing registered fixtures and does not Save. The full
suite runs only against its registered isolated test database.

Final HEAD, changed files, named-baseline/manifest output, actual compiler count
and a backend start strictly after the final commit are reported in the closing
summary. Preserve that report with the release worksheet. Passing those gates
does not resolve the unconfirmed production boundary or replace operator sign-off.
