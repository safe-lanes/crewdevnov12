# B — Personal details: preflight and final field assignment

**Pre-enforcement report — 4 December 2026. No Part B enforcement has been built or enabled.**

Source: `c054b10e7c76b2a6c5c5682fcff0e26258bfb524`. Development role/grant snapshot: **2026-12-04 12:20:21 UTC**. Production was not queried. No server was started or restarted for this preflight.

## 1. Result and limits

* The confirmed field split preserves operational identity and crewing information. It does **not** make Vessel, Rotation, Accounts, Doctor Visits or operational Company Forms require Crew Database View simply to identify their subject.
* The current development snapshot contains **61 roles, 34 stored users and 130 V2 crew records**. There are 46 active, non-deleted roles.
* **21 active roles / 22 stored users** hold the current Crew Database View source. The proposed empty-denial model preserves all four inherited source actions for every role: **zero model gains and zero inherited-action losses**. This is a policy-model comparison, not a claim that unbuilt endpoint enforcement passed a runtime test.
* Private-data direct-request gaps exist. At authentication-only boundaries, **25 active roles / 11 stored users** lack Crew Database View; one additional stored Office user has no matching active role. Those callers must lose **private particulars**, not the operational fields. That is intended gap closing, **not “zero losses.”**
* There are no ambiguous active role names or ambiguous source grants in this snapshot. There are no active roles holding Crew Database Create/Edit/Delete without Crew Database View.
* No role **with Crew Database View** has been identified as needing to lose inherited private-particulars access when no B denial is configured. No widening is proposed. Neither finding substitutes for the required implementation comparison and HTTP tests.

This report is the requested checkpoint **before enforcement**. It does not mark the build complete. The real HTTP Save test, performance measurements, full suite, manifest, compiler comparison, rendered evidence and final post-commit backend restart remain outstanding.

## 2. Final field assignment

This implements the user's confirmed split, not the earlier whole-B identity-denial model in `crew-database-remaining-parts-map.md`.

### Operational identity and crewing fields — outside B

These retain their existing permission and subject/vessel rules. Being outside B does **not** grant a new route, list or crew-record permission.

| Field | Stored forms / aliases to preserve |
| --- | --- |
| Given name | `firstName`, `first_name`; generated full-name labels |
| Middle name | `middleName`, `middle_name` |
| Family name | `familyName`, `family_name` |
| Present rank | `presentRank`, `present_rank`; resolved/historical operational rank labels |
| Photo | `uploadedPhoto`, `uploaded_photo`, including inline photo data |
| Nationality | `nationalityUuid`, `nationality_uuid`, resolved/legacy `nationality` |
| Crew ID | Both `empNo` / `emp_no` and `employeeId` / `employee_id`; crew UUID remains a record reference, not a new entitlement |
| Vessel Type | Core `vesselTypeUuid`, the `crew_vessel_types_applied` choices and legacy `vesselType` / `vesselTypes` |
| Manning Agent | `crew_personal_details.manningAgent` and legacy `manningAgent` |
| Crew Pool | `crew_personal_details.crewPool` and legacy `crewPool` |
| Rank Applied For | `rankAppliedFor` / `rank_applied_for` |
| Recruitment Date | `recruitmentDate` / `recruitment_date` |
| Availability / Next Availability | Core and personal-details copies/fallbacks; legacy `availability` / `nextAvailability` |

### Private particulars — controlled by B

| Group | Complete assignment |
| --- | --- |
| Core private fields | `crew_members_v2.dob`, `gender`; legacy `dateOfBirth`, `gender`; every date-format alias |
| Age | `crew_personal_details.ageInYears`, legacy `age`, form `ageInYears`, and every age calculated from date of birth |
| Birthplace | `placeOfBirthCity`, `placeOfBirthCountryUuid`, resolved country and combined birthplace labels; legacy city/country aliases |
| Physical particulars | `heightCm`, `weightKg`, stored **and calculated** `bmi` |
| Languages | `nativeLanguageUuid` and its resolved label, `foreignLanguages`, `englishProficiency`; legacy native-language aliases |
| Address/contact | Every business field of `crew_addresses`: `countryOfResidenceUuid`, `nearestAirport`, `addressLine1`, `addressLine2`, `contactLandline`, `mobile`, `email`; legacy/form `countryOfResidence`, `residentialAddressLine1`, `residentialAddressLine2` and the corresponding contact aliases |
| Family | Every business field of `crew_family_info`: `maritalStatus`, `numDependentChildren`, `fatherName`, `motherName`, `spouseFirstName`, `spouseMiddleName`, `spouseFamilyName`, `spouseDob`; legacy/form `numberOfDependentChildren` and `spouseDateOfBirth` |
| Children | All `crew_children` business fields: `firstName`, `middleName`, `familyName`, `dob`, `gender`, `sortOrder`; their count, ordering, row existence and child-specific handles; legacy `children` JSON and all child field aliases |
| Next of kin | All `crew_next_of_kin` business fields: `firstName`, `middleName`, `familyName`, `telephone`, `email`, `address`, `relationship`; all legacy `nok*` aliases |
| Existence/derived outputs | Spouse and next-of-kin row existence, dependent/child counts, emergency-contact summaries, English-proficiency values/results and any summary/filter/count based on a private value |

Family, children and next-of-kin denial must produce a **fixed “Restricted” state independent of whether a row exists**. Do not return an empty child array, zero children, an empty spouse/NOK row or “none recorded” as a substitute. Masking values while disclosing the number or presence of rows is insufficient.

Technical audit columns, internal parent/child references and soft-delete markers are not extra user-facing B fields. They must not leak hidden private-row existence. Operational employment/assignment facts remain owned by their existing workflow; they are not reclassified as private merely because they share a core table. Candidate-owned particulars remain Recruitment data.

## 3. Proposed grid and information icon

Keep the current row position, height, indentation, column alignment and checkbox styling:

```text
B — Personal details ⓘ       View   Create   Edit   Delete
```

No inline explanation, additional status line or new column. The existing placeholder/mirror becomes a real deny-only row; ticked means allowed, subject to its source action. Proposed stored resource: **`crew_database.part_b`**, as in the earlier Stage 2 part map. The existing display-only placeholder ID is not a stored permission.

One icon, immediately after the label with one space; its full hover/panel text:

> Identity and crewing fields (given, middle and family names; present rank; photo; nationality; both crew IDs; vessel type; manning agent; crew pool; rank applied for; recruitment date; availability and next availability) keep their existing permissions and are not controlled by this row. This row controls private particulars by narrowing the corresponding Crew Database action; it never grants access.

The earlier bulk parent/reset implementation must treat this as a real independent descendant rather than silently retaining its old mirror behavior. Loading, refetching and expanding must never create a denial.

## 4. Actual current authorization

These codes describe existing server checks, **not** what the menu appears to permit. The role loss cohorts in §6 apply separately to each flagged private-data route below; they are not successful-request counts.

| Code | Actual check today |
| --- | --- |
| **CD** | Trusted active role, compatible stored actor/role classification, Crew Database View, crew existence and, for Ship subject reads, trusted stored vessel membership plus eligible current onboard assignment. Collection wrappers apply their existing scope. No independent B denial exists. |
| **AUTH** | Mounted tenant/authentication boundary only relative to these fields; no Crew Database View check at the controller. Record validation is not a permission. |
| **MATCH** | Office restriction plus Crew Database View and Terminated View, validation/rate limits; existing anonymous development bypass is separate from production authority. |
| **WRITE** | Trusted resolved Office actor, vessel-write prohibition, matching existing Crew Database Create/Edit/Delete (or CP Dashboard action for dashboard fields), parent lock/child ownership. Method/upsert/soft-delete details matter. |
| **BULK** | Existing Crew Database View plus required Create/Edit, with Office restriction where configured. |
| **PL** | Planning View plus attachment ownership and vessel scope; not Crew Database View. |
| **CF** | Operational Company Forms/Briefing/De-briefing host, stage, assignment and subject policy; not a B permission. |
| **ASST** | Service secret/signed identity, tenant/trusted Office role/configured allowlist, then data-area rights; not a generic browser endpoint. |
| **LOCAL** | Output made from an already returned response. Clicking export/print is not an additional server permission check. |

## 5. Endpoint and egress inventory

Braces enumerate the listed routes, not arbitrary routes. Query-string search, filter, archive, pagination and export variants share the same boundary. GET also covers the corresponding Express HEAD response.

### 5.1 Crew Database and legacy alias

Prefix `/api/v2/crew-pool` unless absolute.

| Endpoint(s) | Part B returned/derived | Current check | Flag and release impact |
| --- | --- | --- | --- |
| GET `/crew`, `/crew/enriched`, `/crew/details` | Core particulars including DOB/gender; detail/list projections, personal/contact values and derived age where included | CD collection wrapper | Already correct source; no default source loss. Private SQL projections and dependent filter/sort/count behavior need B enforcement. |
| GET `/crew/:crewUuid`, `/crew/:crewUuid/profile`, `/crew/by-emp-no/:empNo` | Core/full record; profile additionally returns personal, address, family, children, NOK | CD subject/employee wrapper | Already correct source. A tab being closed does not restrict the full response. |
| GET `/crew/:crewUuid/dashboard`, `/crew/by-emp-no/:empNo/dashboard` | Emergency-contact name, relationship and phone, including whether NOK exists | CD | Already correct source; emergency-contact presence must also be Restricted. Availability remains operational. |
| GET `/crew/:crewUuid/{personal,address,family,children,next-of-kin}` | Direct private rows, alongside operational agent/pool/availability in personal | CD | Already correct source. Do not suppress the whole personal record and thereby remove operational fields. |
| GET `/crew/reactivated` | Terminated/reactivated detail projection | CD collection wrapper **and** Terminated View in controller | Retain both checks; B narrows private fields only. |
| GET `/crew/:crewUuid/{assignments,assignments/current,assignments/history,vessel-types}` | Assignment/vessel-type records and operational identity context | CD | No private-particulars response proven in these assignment-only payloads. Do not make their operational fields depend on B. |
| GET `/vessels/:vesselUuid/crew` | Current assignment rows | AUTH — **flag: source is not CD** | Inspected service returns `crew_assignments`, not the full private crew profile. **Zero B private-data loss** here; do not import the old whole-B L3 loss assumption. |
| POST `/dashboard/ranks-as-of` | Historical rank | AUTH — **flag** | Rank is now explicitly operational: zero B loss; do not add a CD requirement. |
| POST `/crew-name-match/{inspect,report}` | Existing-crew matching and report output | MATCH | Names/IDs stay operational. Preserve existing MATCH guards; inspect generated outputs/matching inputs for any private-field inference. |
| GET `/transfer/recruitment/:recCanUuid/check-duplicate`; POST `/transfer/validate` | Existing-crew references/validation versus independently owned candidate input | AUTH — **flag** | Names/crew IDs do not become private. Only any stored private facts or private-dependent matching/counts would narrow for **GAP-A**. Do not redact candidate input under crew B. |
| GET `/import/template`; POST `/import/validate` | Blank/input data plus any stored matching references | BULK: View + Create, Office | No default source loss. Uploaded-only values are not a stored crew disclosure; private matching/inference still requires protection. |
| POST `/import/attachments?preview=1` or `true` | Preview matching/output | BULK: View + Edit | No default B source loss. No upload or preview was run for this preflight. |
| GET `/attachment-converter/profiles`; POST `/attachment-converter/{analyze,convert}` | Converter definitions/uploaded input; stored matching references where used | BULK: View | No default B source loss. Definitions and user-provided bytes are not private database facts by themselves. |
| GET **`/api/crew-members`** | Legacy full-row particulars, children JSON, spouse/NOK/contact fields; list search/filter output | AUTH — **flag: no CD source check** | **GAP-A** for private fields only. Keep operational names/IDs/ranks/vessel facts available under existing authority. Existing Medical/G projection does not protect B. |

There is no mounted legacy individual crew-profile CRUD API to credit merely because a retired component mentions one. The full-profile mounted endpoint is listed above; the legacy **collection** is a real alternate private-data egress.

### 5.2 Write responses are also egress

No mutation was called. These existing response paths must be included in implementation tests, not only GETs.

| Endpoint(s), same Crew Pool prefix | Current check | Response requiring review | Default-source comparison |
| --- | --- | --- | --- |
| POST `/crew`, `/crew/with-data` | WRITE Create | Created core and related particulars | No active stored role has CD mutation rights without View; no current source loss. |
| PATCH `/crew/:crewUuid`, `/crew/:crewUuid/protected` | WRITE; actual changed fields determine Crew Database/CP Dashboard actions | Updated core, including unchanged private columns | Preserve mutation authority; independently project private response. |
| PUT `/crew/:crewUuid/{personal,address,family,next-of-kin}` | WRITE Create for insertion / Edit for change, child ownership | Upserted rows | Operational fields must still be writable/readable under existing rights. Private actions get the corresponding B narrowing. |
| POST `/crew/:crewUuid/children`; PATCH `/crew/:crewUuid/children/:childUuid` | WRITE Create/Edit and owner check | Child row and ordering/identity | Entire private-row existence protected. |
| DELETE `/crew/:crewUuid/children/:childUuid`; DELETE `/crew/:crewUuid` | WRITE Delete and owner/parent rules | Existing success/error responses, not a new private profile | Preserve existing authority, while preventing private existence/error inference. |
| POST `/crew/:crewUuid/{unarchive,terminations,reactivate}` | Existing WRITE routing; CP Dashboard termination policy; Terminated View/Edit in reactivation controller | Core row in termination/reactivation results | Do not alter operational lifecycle authority. Project returned private core fields. |
| POST `/transfer/recruitment`, `/import/execute` | Existing Create/transfer per-family rights; transfer additionally requires Recruitment C3 View/Edit | Copied/stored result and any matching errors | Do not loosen candidate/transfer/import guards. B must not become a bypass through a success response. |

### 5.3 Cross-feature private particulars and derived values

Prefix `/api/v2/vessel` for Vessel rows.

| Endpoint / egress | Current check; flag | B impact and loss cohort |
| --- | --- | --- |
| GET `/:vesselUuid/crew-list-export` | AUTH — **flag** | Explicit stored DOB and birthplace in export payload; **GAP-A** private-data closure. Retain operational crew-list columns. |
| GET `/officer-matrix/:crewUuid` | AUTH — **flag** | `getEnglishProficiencyV2` feeds returned English proficiency; **GAP-A**. A denied value/result must be Restricted, not missing/not-applicable/pass/fail derived from a hidden value. |
| GET `/compliance/matrix/:vesselUuid`; POST `/compliance/matrix/:vesselUuid/simulated` | AUTH — **flag** | English proficiency and its rule actual/result; **GAP-A** for private output/inference. No inference through compliance-based selections or result counts. |
| POST `/import/generate-workbook-from-db` and import preview/matching output | Tenant/import machinery, no B/CD private read gate — **flag** | Existing-crew DOB participates in matching; separate stored facts and result-dependent inference from the operator's uploaded DOB. **GAP-A** for disclosed stored private data/inference, not for uploaded input. No import was executed. |
| POST **`/api/v2/reports/run`**, `reportId=cp-contact-details` | AUTH at this non-Recruitment handler — **flag** | Returns stored mobile/email and supports sorting on them. **GAP-A**. Protect private sort order as well as cells and downloadable output; retain public identity columns and operational filters. |
| Crew form/list PDFs, US crew-list output, workbook/Excel/CSV exports, print/report previews | LOCAL | Follow each originating boundary above. Private values must be Restricted before response materialization, and the UI/export must render that state consistently. |

Relevant implementation evidence: `vesselPlanningService.ts` (`getCrewListExportPayload`, `getEnglishProficiencyV2`, officer-matrix result); `complianceController.ts` (English actual-value/status computation); `vesselCrewListWorkbookService.ts` (name/DOB matching); `reports/handlers/crewPool.ts` (`crewContactDetailsReport`, mobile/email subqueries and sort map); `server/database.ts` (`getCrewMembers` full legacy column projection); `crewMembersService.ts` (full profile); `dashboardService.ts` (NOK-derived emergency contact).

### 5.4 Operational identity consumers: retain authority, no B source loss

These are part of the endpoint inventory because they return the newly confirmed **operational** group. They must not inherit the old whole-B source-loss assumptions. An operational-only response is **not** a private-data gap just because it lacks CD View.

| Endpoint family | Current permission actually checked relative to B | Default B loss |
| --- | --- | --- |
| Vessel GET `/list`, `/planning`, `/:vesselUuid/planning`, `/planning/:planUuid`, `/planning/:planUuid/reliever-assignment/:assignUuid`, `/planning/:planUuid/unlinked-reliever-clear-audit`, `/crew-counts`, `/planning/check-sign-on-conflict/:crewUuid`, `/planning/:planUuid/incumbent-reconciliation`, `/training/:vesselUuid` | AUTH at the JSON read boundary — flagged as different/no B source, but operational labels/assignments are outside B | Zero for operational fields; do not add CD as a blanket route requirement |
| Rotation GET `/api/v2/rotation/crew/by-rank/:rank`, `/proposals`, `/drafts`, `/drafts/:draftUuid`, `/entries/:entryUuid`, `/due-crew`, `/archive`; POST `/crew/compliance-filter` | AUTH at read controllers; compliance-dependent private input/output must follow the private-field policy rather than an identity ban | Zero for operational fields; private compliance disclosure would use GAP-A |
| Three **excluded** Vessel readers: GET `/:vesselUuid/training-compliance`, `/planning/:planUuid/reliever-assignment/:assignUuid/training-compliance`, `/planning/:planUuid/checklist-history` | Vessel View + Crew Database View, trusted subject/assignment/vessel scope | Zero; do not edit these routes/controllers or development-team attachment paths |
| Vessel GET `/:vesselUuid/onboard-medical/`, `/:vesselUuid/onboard-medical/crew/:crewUuid/visits/:visitUuid`, and its attachment raw URL | Ship: Doctor Visits View + trusted stored vessel/subject scope; Office: Doctor Visits View + Vessel View + effective F2 View | Zero B loss: crew identity/visit data is not B private particulars; preserve independent vessel authority |
| GET `/planning/:planUuid/attachments`, `/planning/attachments/:attUuid/raw` | PL — different-feature authority, flagged; not a B-owned attachment family | Zero blanket B loss; retain ownership/scope and do not misclassify an arbitrary file as a live B field |
| Training Needs GET `/api/v2/training-needs/`, `/compliance/:uuid/history` | Training View plus existing subject rules; history additionally checks Vessel/CD subject | Zero for operational identity; no independent training grant added |
| GET `/api/v2/training-retention/retention`; GET `/api/v2/masters/manning-agents/with-active-crew` | AUTH at these aggregate boundaries | Zero B loss for rank cohorts, agent/pool and employment/availability facts, now expressly operational |
| D&A GET `/api/v2/drugs-alcohol/crew/vessel/:vesselUuid`, `/test-records`, `/test-records/vessel/:vesselId`, `/test-records/:uuid`, `/test-records/violations`, `/stats/violations` | Roster AUTH; existing D&A aggregate/attachment scope where applicable | Zero B loss for recorded names/ranks; D&A records do not become B particulars |
| Promotions GET `/api/v2/promotions/reviews`, `/reviews/by-uuid/:reviewUuid`, `/reviews/by-id/:id`, `/reviews/crew/:crewMemberId`, `/reviews/crew/:crewMemberId/rank/:promotionToRank`; Appraisals GET `/api/v2/appraisals/`, `/crew/:crewMemberId/promotion-recommendations`, `/crew/:crewMemberId`, `/:id` | AUTH ordinary JSON reads; Promotions View and ownership for its raw files | Zero B loss for identity, rank and separately owned appraisal/review facts |
| Rest Hours GET `/api/v2/rest-hours/masters/crew-members`, `/masters/crew-count-by-vessel`, `/crew-records`, `/crew-records/:uuid`, `/violations-by-rank`, `/ncs-by-rank`, `/daily-records`, `/daily-records/by-key/:crewMemberId/:vesselId/:month/:year` | Existing module read/identity scope, not B; master crew projection uses identity/rank/photo | Zero B loss for these operational fields |
| Accounts GET `/api/v2/accounts/engagements`, `/engagements/:uuid/detail`, `/engagements/:uuid/pay-item-options`, `/engagements/review`, `/engagements/audit`, `/allotments`, `/allotments/crew/:crewUuid`, `/allotments/:uuid`, `/advances`, `/advances/crew/:crewUuid`, `/advances/:uuid`, `/advances/:uuid/detail`, `/portage`, `/settlements`, `/settlements/:uuid`, `/ledger`, `/monthly-transactions`, `/monthly-transactions/:uuid`, `/reports/payslip`, `/reports/payslips`, `/reports/gl-export`, `/reports/fleet-summary`, `/vessel-portage/:vesselUuid/:period/status`, `/vessel-portage/:vesselUuid/:period/wage-values`, `/ctm/:vesselUuid/:period`, `/bond-items`, `/bond-items/crew/:crewUuid`, `/bond-items/:uuid` | Office identity and existing Accounts route/menu/subject policy; Ship allowlist/vessel scope; pay-item-options additionally Account Contracts View, wage-values Account Vessel Portage View | Zero B loss for employee/crew identity, payroll facts and captured rank headers; not permission to redact or rewrite financial records |
| GET `/api/v2/alerts/events/for-current-user` | Recipient-bound signed-in identity, not a B source check | Operational labels remain; do not rewrite captured events. Any **live private** projection added to an event must not escape B |
| Non-contact report IDs at POST `/api/v2/reports/run`: `cp-active`, `cp-by-rank`, `cp-by-nationality`, `cp-on-leave`, `cp-available-to-join`, `cp-terminated`, `cp-not-for-rehire`, `cp-contract-expiry`, `trn-certs-expiring`, `trn-training-expiring`, `rot-overdue-relief`, `rot-planned-sign-ons`, `rot-planned-reliefs`, `vsl-crew-on-board`, `vsl-crew-changes`, `vsl-manning-status`, `vsl-vacancies`, `vsl-compliance-summary`, `rh-violations`, `rh-compliance-summary`, `da-violations`, `appr-pending`, `appr-scores-summary`, `promo-approved-ytd` | AUTH at ordinary non-Recruitment handlers; subject/module facts differ | Zero B loss for operational identity/rank/availability. `vsl-compliance-summary` is Rest Hours recording, not English proficiency |

### 5.5 Briefing, Company Forms, files and assistant

* GET `/api/v2/{briefings,debriefings}/{resolve-creation,submissions/crew/:crewUuid,submissions/:uuid}` uses existing host/section/subject policy. Preserve operational person/joining-rank labels. Crew Database G remains separately enforced.
* Both `/api/v2/company-form-submissions` and `/api/v2/crew-pool/company-forms` expose the same CF policy at GET `/outstanding`, `/subjects/:subjectType/:subjectRef/requirements/:requirementUuid/definition`, `/subjects/:subjectType/:subjectRef/requirements`, `/subjects/:subjectType/:subjectRef/dimensions`, `/subjects/:subjectType/:subjectRef/eligible-forms`, `/subjects/:subjectType/:subjectRef/submissions/count`, `/subjects/:subjectType/:subjectRef/submissions`, `/subjects/:subjectType/home/:homeRef/submissions`, `/:submissionUuid`, `/:submissionUuid/form`, `/:submissionUuid/pdf/status`, `/:submissionUuid/pdf`, `/:submissionUuid/attachments/:assetUuid/raw`; POST `/subjects/:subjectType/submission-counts` is read-like. Dimensions additionally requires Forms View. Operational identity remains available; neither independent candidate subjects nor frozen signatures/PDFs are to be rewritten as live B columns.
* There is **no dedicated B-private attachment table or raw route in the current crew schema**. Photo is operational. Existing `/api/v2/crew-pool/{documents,visas,education,licenses,training,sea-service,medical,doctor-visits}/attachments/:attUuid/raw` and `/{briefing,debriefing}-attachments/:attUuid/raw` use exact owner → child → crew checks and their existing CD/Medical/G conditions. These are not newly granted by B. Do not change development-team-owned training attachment routes, B6 signature routes or Part H behavior.
* An arbitrary uploaded file or authored historical form can contain private words. SQL field projection cannot prove that opaque bytes contain no private information. This preflight does **not** certify arbitrary pre-existing files as redacted or authorize a blanket B ban on other parts' files. This limitation must not be presented as completed end-to-end attachment protection.
* Assistant GET `/api/v2/assistant/token` is the browser minting boundary; service GET `/api/v2/assistant/manifest` and POST `/api/v2/assistant/execute` use ASST. `crewing_find_crew` and `crewing_query_availability` use Crew Pool View; assignments use Vessel View (documents additionally where requested); documents uses **CP Training Certificates View** and Vessel View where needed; relief uses Vessel + Due; rest hours uses Rest Hours + Vessel; rotation approvals uses Rotation; manning and vessel resolution use Vessel. Appraisals retains its existing Office/allowlist rule without an additional data-area menu. The inspected selected crew identity fields are operational under the confirmed split: **zero default B loss**. No assistant dependency on CP Training Certificates may be removed.

## 6. Named loss cohorts and stored-user counts

Counts are development **stored users**, not production users, logged-in users, matching records or successful scoped requests. Roles with zero users remain listed because their configured capability matters.

### Preserved CD View cohort — 21 roles / 22 users

Admin (1); Crewing Executive (1); Crewing Manager (1); Crewing Support (0); DPA (1); Marine Dept - View (0); Marine Superintendent (1); Marine Support Technical Suppport (0); Marine Support Technical Suppport Crewing Support (0); Master (0); PDF Layout Review Vessel (1); Sail Admin (8); Super Admin (2); TEST ONLY Crewing Executive (1); TEST ONLY Crewing Manager (1); TEST ONLY DPA (1); TEST ONLY Marine Superintendent (1); TEST ONLY Sail Admin (1); Technical Dept - View (0); Technical Superintendent (1); Top Management - View (0).

### GAP-A — authentication-only private-data closure: 25 roles / 11 users

Auditors (0); Crew OB (0); Crew OL (0); Crewing Support2 (0); External 1 (0); External 2 (0); External 3 (0); External 4 (2); External 5 (0); TEST ONLY Chief Officer (1); TEST ONLY Master (1); TEST ONLY Onboard Medical Vessel (1); Top Management (0); User (0); Vessel Admin (2); Vessel User (4); Vessel User 10 (0); Vessel User 2 (0); Vessel User 3 (0); Vessel User 4 (0); Vessel User 5 (0); Vessel User 6 (0); Vessel User 7 (0); Vessel User 8 (0); Vessel User 9 (0).

Additionally, one stored Office user is in the unmatched role group `test only joining declaration crewing`. Existing AUTH-only routes can accept an authenticated actor without resolving an Access Control role; private source enforcement must fail closed for this user. No identity is inferred from a name or repaired in this task.

For **each GAP-A endpoint in §5**, these are the configured roles/users that would lose its private projection if they directly requested a matching record. The endpoint may have additional validation or data filters. This is not a claim that every user has a successful request or a matching subject at every endpoint.

### Other-feature / identity-only cohorts — not automatic B losses

* Office-identity-only callers without CD: Auditors (0), Crewing Support2 (0), External 1 (0), External 2 (0), External 3 (0), External 4 (2), External 5 (0), Top Management (0), User (0): **9 roles / 2 users**, plus the unmatched Office user where accepted. Operational Accounts headers remain; these are **not** three blocked financial users.
* Planning View without CD: TEST ONLY Chief Officer (1), TEST ONLY Master (1), TEST ONLY Onboard Medical Vessel (1), Vessel Admin (2), Vessel User (4): **5 roles / 9 users**. Do not add CD to their operational planning/Doctor Visits identity. The earlier scope assessment proved stored vessel membership for the three fixture personas, not the six legacy Vessel Admin/User accounts; this role-count snapshot does not re-certify current assignments.
* Training View without CD: **0 roles / 0 users**. Crew Pool View without CD: **0 roles / 0 users**. Preserve existing area-specific rights anyway; a coincidental empty current cohort is not authority to change the model.

The older whole-B L3/L4b/L6b/L7b cohorts must **not** be applied wholesale to names/ranks/photos/nationality or the newly confirmed operational fields.

## 7. Required release-note wording

> **Personal-details confidentiality:** The new B — Personal details row inherits existing Crew Database actions unless an administrator denies one. Names, identifiers and the listed crewing fields retain their existing permissions. Private particulars are also being removed from legacy and cross-feature direct responses for callers without Crew Database View. This intentionally closes an existing direct-request gap: the development preflight identified 25 active roles with 11 stored users, plus one unmatched stored Office user, potentially affected at authentication-only private-data boundaries. These are not zero access losses or production counts. Existing operational screens must retain their non-private crew identity and crewing information.

A per-tenant operator check must reproduce the cohorts against that tenant's actual role/user/grant data before release. This assessment never changes a grant.

## 8. Implementation conditions and outstanding scope boundary

The attachment requirement needs an explicit distinction: **protect live B fields and any B-owned generated output**, while preserving separately authorized opaque files/frozen operational records; or deny those independently owned files too. The latter can remove legitimate other-feature access, is not implementable by database column filtering, and conflicts with leaving the specified development-team attachment paths untouched. **Do not silently choose the latter or claim it was solved.** No implementation is started at this checkpoint.

For structured live data, no other stop-rule conflict was found in the source/grant comparison. Implementation still has to prove:

1. SQL projection/predicates before materialization, including private sort/search/filter/count and existence-independent family states.
2. Real deny persistence through the grid's existing atomic HTTP Save and frozen, plain-sentence access audit; unchanged source grants and unrelated override bytes.
3. Before/after role-action comparison, no denial configured, with any actual legitimate loss or gain stopping work.
4. Realistic isolated-data list/search/full-profile timing with denial on/off; no row-by-row authorization or private-data post-filtering.
5. Normal unmodified full suite, named identity gate ≤161 failed / 67 pending, Company Forms 113 files / 828 tests, TypeScript ≤212 with no new identities; no retry/timeout/serialization changes.
6. Next free migration at this snapshot is **0293**. No migration has been created or reserved. Any eventual migration must be header-commented “Created on crew_sahil for Crew Database Stage 2” and held outside the watched directory until the complete preflight passes.
7. Final implementation commit followed by the actual listening backend's strictly later UTC start and main-preview checks. No backend restart was performed during this preflight.

## 9. Files, evidence and writes for this checkpoint

* `scripts/crew-personal-details-preflight.mjs` — development-only read-only role/grant/user-count snapshot and empty-denial source-model comparison; no app bootstrap or identity names/contact data selected.
* `docs/crew-database-personal-details-preflight.md` — this report, final field assignment, actual permission inventory, named cohorts and release-note wording.
* Ignored evidence: `generated-artifacts/crew-personal-details-preflight/roles.json`.
* All database work used a repeatable-read **READ ONLY** transaction, verified `transaction_read_only=on`, ending in rollback. **Development writes: 0; isolated fixture writes: 0; production queries: 0.**
* Product/server/client/schema/grant/migration/test assertion changes: **none**. No TypeScript files were changed; no new TypeScript diagnostics are attributable to a touched TS file. A fresh compiler/full-suite gate is **not claimed** for this pre-enforcement report.

## Discuss following point with your Development Team

No unrelated repairs were made or proposed. The three operational training readers and their attachment routes remain exclusively with the development team; this report does not reopen that work.

## Approved implementation boundary

The subsequent approval resolved the file-ownership question: **B controls live
structured particulars and every newly generated B-derived export, PDF and
report. Files and frozen records owned by other workflows keep their existing
permissions and are not redacted.** The live operational field assignment is
unchanged. Implementation/release details and the named gap-closure cohort are
in `docs/crew-database-personal-details-release.md`; the earlier stop in this
preflight is historical, not a claim of an outstanding file-ownership blocker.
