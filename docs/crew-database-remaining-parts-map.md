# Remaining Crew Database parts: read-access map

**Assessment only — 3 December 2026. No implementation is approved by this document.**

Source boundary: `5bcffbd1b456f8974316731550490a4420cf0d45`. The development role/grant snapshot was read at **2026-12-03 13:31:13 UTC**; supplementary reads checked Company Forms grants and stored vessel scope. Production was not queried. This document is the only file changed for this assessment.

## 1. Answer about Delete

**Yes, this is genuine inheritance, not a display fault: for Crewing Manager, B and G inherit Crew Database's enabled Delete, while A/C/D/E/F use their separate existing CP source rows, whose stored Delete rights are off.**

The development grants confirm `Crew Database.candelete = true` and `candelete = false` for CP Dashboard, CP Travel ID Documents, CP Training Certificates, CP Sea Service and CP Medical. B has no independent override yet. G uses `crew_database.briefing`; there are currently zero records in `adm_crew_section_overrides`, so no G denial changes that inherited result. This is not a claim that those sibling Delete rights must be false for every possible role.

## 2. Reading this map

### Part boundaries and current source rights

| Part | What the form actually contains | Existing source for its screen/actions |
| --- | --- | --- |
| A — Dashboard | Crew status, availability, employment/deployment history and dashboard summaries/indicators | CP Dashboard |
| B — Seafarers' particulars | General particulars, employee/recruitment identifiers, name, present rank, photo, personal details, address/contact, family/children and next of kin | Crew Database; no separate B deny row exists yet |
| C — Travel & ID documents | Identification/travel documents and visas, including expiry and attachments | CP Travel ID Documents |
| D — Training & certificates | Education, licences/competency certificates and training-course certificates, including archived licence records, expiry and attachments | CP Training Certificates |
| E — Sea service | Service records, attachments, experience totals and type/rank/vessel breakdowns | CP Sea Service |

A dashboard is a **consumer**, not the exclusive owner of every fact it displays. For example, a name/rank originates in B, document expiry in C/D, experience in E, and medical colours in F. An A denial and a denial of an underlying source are different decisions. The existing F/G protections are not to be removed while implementing another part.

Education is D, not B. Recruitment's Part A is not Crew Database's Part A or B. Independent candidate records and frozen operational records must not accidentally be treated as live Crew Database particular records.

### Actual server authority codes

| Code | What is actually enforced today |
| --- | --- |
| **AUTH** | Normal tenant/authentication middleware; no A–E View permission at the listed read boundary. Individual validation, record existence and filters are not part authorization. Development's explicitly configured anonymous auth bypass is an additional development-only exception, not a production role grant. |
| **CD** | Trusted active role and compatible stored user classification, Crew Database View, live crew reference; Ship callers additionally need trusted stored vessel membership and an eligible current onboard assignment for a subject read. Collection/attachment wrappers also apply their existing subject scoping. This does **not** check CP Dashboard/Travel/Training/Sea Service View. |
| **MATCH** | Crew Match's Office restriction and both Crew Database View **and Terminated View**, plus its own validation/rate limits. It has an explicit anonymous-development-bypass exception. |
| **BULK** | `requireCrewBulkAccess` checks the specified Crew Database action(s), trusted role/classification, and Office-only where requested. It does not substitute a CP-part action. |
| **V+CD** | Vessel View **and** Crew Database View, with exact vessel/crew/assignment references and trusted subject scope. This is the existing authority of the three protected operational training readers. |
| **PL** | Planning View and attachment-to-planning-record ownership plus vessel scope. Applies to Planning attachment routes, not automatically to every Vessel/Planning JSON route. |
| **TR** | Training View and the additional subject checks stated in the relevant row. |
| **CF** | Company Forms' host/subject action policy, resource-action grants, stage, subject and vessel rules. Its operational authority is separate from Crew Database G. Some authoring/dimensions reads additionally require Forms View. |
| **ACT** | Accounts' own actor classification, route allowlist and controller/service vessel checks; particular routes additionally require an Account menu action. Not a CP-part gate. The Ship allowlist belongs to Accounts only: it is not global protection for other modules. |
| **ASST** | Service secret and signed identity for live-data execution; tenant/trusted role, Office identity, configured role allowlist, then the tool's data-area View checks. Browser token minting has its own authenticated Office/allowlist/configuration requirements. |
| **LOCAL** | Browser generation from data already returned by another endpoint. There is no new server authorization merely because the user clicked export/print. |

**Flagged** below means the boundary uses AUTH, identity/scope alone, or a different feature/source instead of that part's own View. CD is therefore flagged for A/C/D/E, but is B's current source, not a B bypass. A visible/hidden tab or a frontend menu check is not a server check.

All paths in a table use its stated prefix. Braces enumerate concrete alternatives, not an unrestricted wildcard. Query-string variants (search/filter, expiry windows, archive selection and export selection) use the same route and authority unless stated otherwise.

Role sets and loss sets in section 7 apply to **every flagged row**, including its previews, browser exports and aliases; this avoids repeating forty-six role names beside each URL.

## 3. Crew Database's own endpoints and output surfaces

Prefix **`/api/v2/crew-pool`**, except where an absolute legacy path is shown.

| Endpoints / surface | Parts returned or consumed | Actual check today; flag | Preflight if own source View is added without removing current checks |
| --- | --- | --- | --- |
| GET `/crew`, `/crew/enriched`, `/crew/details` | B identity/profile columns; A status/availability/deployment summaries; enriched/detail projections and nested C/D/E-derived values where selected | **CD**, through aggregate wrappers; no separate A/C/D/E gate | CD roles; A/C/D/E lose **L1**. No new B source loss. |
| GET `/crew/:crewUuid`, `/crew/:crewUuid/profile`, `/crew/by-emp-no/:empNo` | Base/full profile; B personal data and related C/D/E records; A employment/status context. Full-profile return is not limited to the tab currently open | **CD**; **flag A/C/D/E** | Same CD/L1 comparison for each returned part. Must not widen to CP-only roles lacking CD. |
| GET `/crew/:crewUuid/dashboard`, `/crew/by-emp-no/:empNo/dashboard` | A dashboard, B labels, underlying document/experience/medical-derived facts | **CD**; **flag A/C/D/E** as applicable; existing F/G projection remains | CD/L1; hiding A alone must not disclose a denied source through its indicators. |
| POST `/dashboard/ranks-as-of` | B historical rank resolution used outside the form | **AUTH**; explicitly read-only in `crewReadOnlyRequest`, not authorized by the write guard | AUTH roles; B loses **L3** if CD View is newly required. |
| GET `/crew/:crewUuid/assignments`, `/crew/:crewUuid/assignments/current`, `/crew/:crewUuid/assignments/history`, `/crew/:crewUuid/vessel-types` | A employment/deployment history; B rank/identity context; operational service context | **CD**; **flag A**, and E where service/experience is projected | CD/L1 for A/E. Existing assignment authority must be distinguished from external historical sea-service rows. |
| GET `/vessels/:vesselUuid/crew` | B crew roster and A current-assignment context | **AUTH** at this route/controller; the `/crew/:crewUuid` subject matcher and `/crew` collection matcher do not cover this different path | AUTH; A loses **L2**, B **L3**. |
| GET `/crew/:crewUuid/personal`, `/address`, `/family`, `/children`, `/next-of-kin` | B particulars, contact and family records | **CD** | Already B's source. A new configured B denial would still need to cover all five, not just the form. |
| GET `/crew/:crewUuid/documents`, `/visas`, `/visas/expiring` | C records, document numbers, dates, expiry lists and attachment metadata | **CD**; **flag C** | CD roles; C loses **L1**. |
| GET `/documents/attachments/:attUuid/raw`, `/visas/attachments/:attUuid/raw` | C bytes, inline preview and download | **CD** plus exact attachment → document/visa → crew ownership; **flag C** | CD/L1. These existing routes are inventoried only, not changed here. |
| GET `/crew/:crewUuid/education`, `/licenses`, `/licenses/expiring`, `/training`, `/training/expiring` | D education/licences/training, archived licence variants, expiry lists, metadata | **CD**; **flag D** | CD roles; D loses **L1**. |
| GET `/education/attachments/:attUuid/raw`, `/licenses/attachments/:attUuid/raw`, `/training/attachments/:attUuid/raw` | D bytes, preview/download and protected evidence links used by operational training | **CD** plus exact child/attachment ownership; **flag D** | CD/L1. Development-team-owned attachment routes are not to be changed by this assessment or an unapproved follow-on. |
| GET `/crew/:crewUuid/sea-service`, `/sea-service/by-type`, `/sea-service/experience` | E rows, vessel-type/rank breakdowns, totals and experience indicators | **CD**; **flag E** | CD roles; E loses **L1**. |
| GET `/sea-service/attachments/:attUuid/raw` | E attachment bytes and previews/downloads | **CD** plus exact attachment ownership; **flag E** | CD/L1. |
| GET `/crew/reactivated` | A reactivation/status history with B labels | **CD** collection gate; not an A gate merely because the screen has a status action | CD; A loses **L1**. |
| POST `/crew-name-match/inspect`, `/crew-name-match/report` | B name/identity matching, active/terminated status context and generated match report | **MATCH**; **flag A** for status context | MATCH roles listed below; **no currently configured own-source loss** for A–E among those roles. This extra Terminated condition is not a general CD-list rule. |
| GET `/transfer/recruitment/:recCanUuid/check-duplicate`; POST `/transfer/validate` | Existing-crew identity/duplicate and transfer-validation results; B and A status context, not merely candidate-owned data | **AUTH** at the read-like boundary; POST validation is an explicit write-guard exception | AUTH; A **L2**, B **L3**. Mutation/actual-transfer rights are a different boundary and are not exercised here. |
| GET `/import/template`; POST `/import/validate` | Uploaded/import data, matching/validation references and report output spanning B–E | **BULK**: Crew Database View + Create, Office-only | Use Office CD+Create role intersection. Own-part loss is the L1 intersection with Create; counts below. Uploaded-only blank templates do not disclose stored crew facts. |
| POST `/import/attachments?preview=1` or `true` | Dry-run matching, attachment/import references across C/D/E | **BULK**: Crew Database View + Edit; preview branch avoids the write path | CD+Edit intersection; own-part loss is the L1 intersection with Edit. |
| GET `/attachment-converter/profiles`; POST `/attachment-converter/analyze`, `/convert` | Converter definitions and user-uploaded archive/workbook analysis/conversion, with matching references where used | **BULK**: Crew Database View; **not** C/D/E View | CD/L1 if stored/matched part data is involved. Pure uploaded bytes are not new database disclosure; converted output can still contain those parts. |
| Absolute GET `/api/crew-members` | Legacy crew collection, search/rank/nationality/status filters, B identity/photo and A planning/status context | **AUTH**; medical/G response projection does not create an A–E/CD gate | AUTH; A **L2**, B **L3**; other returned part fields must follow their own source rather than this alias escaping enforcement. |

### Form, searches, attachments and generated documents

* `CrewPoolModule_v2` supplies the Crew Database/Terminated lists, filters, counts and row selection. The form and its openers reuse full/profile/enriched records; opening C/D/E does not make the full JSON response part-scoped.
* `CrewInfoForm_v2.canViewSection` checks CP Dashboard/Travel/Training/Sea Service for A/C/D/E in the **browser**. B is rendered as always visible. Its no-permissions-loaded UI fallback is not a server grant.
* The form's document/visa/education/licence/training/sea-service row searches, expiry selections, archive views, attachment counts, paperclips and preview/download dialogs are output surfaces of the endpoints above, not separate authorization boundaries.
* The photo is also in profile JSON and can be a stored data URL. Protecting a hypothetical image URL alone would not protect B.
* `client/src/lib/generateCrewInfoPDF.ts` receives A/B/C/D/E data, including name/rank/photo, family/contact, documents/visas, education/licences/training and sea service. The export action is **LOCAL**, not a second A–E permission check. Its current fresh medical projection does not authorize the other parts.
* List/workbook exports and `generateUSCrewList.ts` are **LOCAL** consumers of crew/operational data. Include the generated result, not just the screen, in a future denial policy. Previously downloaded files cannot be recalled by a later denial.
* Browser cache, copied form state, reopened dialogs, counts and search suggestions are further consumers of the same responses. A future denial must not leave the denied data available from a previous aggregate response.
* There is no separate valid legacy profile API to credit merely because an old component/test names one. Current entry points are the mounted routes above; retired `/api` paths are not permission-protected aliases simply because a historical document mentions them.

## 4. Cross-feature endpoints and derived consumers

These are relevant precisely because closing only Crew Database's router would not settle the part's meaning. An independent operational permission is not automatically a bug or permission to revoke it.

### Vessel and Planning

Prefix **`/api/v2/vessel`**.

| Endpoints / surface | Part data | Actual check today; role/loss comparison |
| --- | --- | --- |
| GET `/list`, `/planning`, `/:vesselUuid/planning`, `/planning/:planUuid`, `/planning/:planUuid/reliever-assignment/:assignUuid`, `/planning/:planUuid/unlinked-reliever-clear-audit` | B identities/ranks in planning records and A assignment/status context | **AUTH** at these JSON read boundaries; the Planning attachment middleware only matches its two attachment paths. For personal data returned: A **L2**, B **L3**. Vessel-only master list entries without crew facts are not themselves B. |
| GET `/crew-counts`, `/planning/check-sign-on-conflict/:crewUuid`, `/planning/:planUuid/incumbent-reconciliation` | A counts, assignment/sign-on/incumbent results and B reference labels where returned | **AUTH**; A **L2**, B **L3**. A UUID reference alone is not the entire B particulars record. |
| GET `/:vesselUuid/crew-list-export` | B crew identity and C travel-document data in the crew-list export | **AUTH** at the export boundary; B **L3**, C **L2**. The client's Vessel controls do not turn this into CP Travel View. |
| POST `/import/generate-workbook-from-db` | Stored assignment/crew references exported to the workbook | Import tenant-context/upload machinery, not A/B View; **flag AUTH/identity-only for stored crew data**. A **L2**, B **L3**. Parsing/generating a workbook solely from uploaded input does not read stored crew parts. No import/mutation is run by this assessment. |
| GET `/compliance/matrix/:vesselUuid`; POST `/compliance/matrix/:vesselUuid/simulated`; GET `/officer-matrix/:crewUuid` | E experience, rank/type/tenure matrices; B names/rank/personal/English-proficiency context and operational indicators | **AUTH** at these controller boundaries, not CP Sea Service View. E **L2**, B **L3**. The inspected compliance controller reads sea service and personal/crew records, not a C/D certificate reader. Simulation is read-like despite POST. |
| GET `/training/:vesselUuid` | Vessel training display and B roster context, with D certificate/training-derived output where returned | **AUTH** at the legacy training-display controller; D **L2**, B **L3**. Do not confuse this route with the separately protected training-compliance reader below. |
| GET `/:vesselUuid/training-compliance` | D onboard matrix compliance, certificate evidence, expiry windows/dots, B names/ranks | **V+CD**, plus exact onboard subject/assignment scope; **flag D**, not B's current CD source. D loses **L1 intersect V+CD**: the same five roles/four stored users as L1, subject to normal scope. **Development-team-owned; unchanged.** |
| GET `/planning/:planUuid/reliever-assignment/:assignUuid/training-compliance` | D reliever training check/evidence, exact saved matrix and B assignment identity | **V+CD**, exact linked reliever and assignment, read-only transaction; same D loss set as above. **Development-team-owned; unchanged.** |
| GET `/planning/:planUuid/checklist-history` | D accepted training evidence/history and frozen actor/crew context | **V+CD**, exact plan/reliever and vessel scope; same D loss set. Existing snapshots are records, not rows to rewrite. **Development-team-owned; unchanged.** |
| GET `/planning/:planUuid/attachments`, `/planning/attachments/:attUuid/raw` | Planning-owned files/metadata, which can carry B/C/D/E information | **PL**, exact planning ownership/vessel scope; different-feature authority. Conditional own-source comparisons: A/C/D/E **L4a**, B **L4b**. A file is not made a Crew Database attachment merely by mentioning a seafarer. |
| GET `/:vesselUuid/onboard-medical/`, `/:vesselUuid/onboard-medical/crew/:crewUuid/visits/:visitUuid`, `/:vesselUuid/onboard-medical/crew/:crewUuid/visits/:visitUuid/attachments/:attUuid/raw` | B crew names/ranks on the independent clinical screen, its subject-linked visit detail and files | Ship: existing Doctor Visits View grant and trusted stored vessel subject scope; Office: Doctor Visits View + Vessel View + effective Crew Database F2 View. The Ship controller does **not** additionally require Vessel View just because the client navigates through Vessel. **Different-feature B identity dependency.** Requiring CD View for the vessel-only doorway would newly exclude the three scoped fixture vessel users in **L4b**; the six unassigned legacy vessel users are already unable to open scoped records. Doctor Visits' independent vessel authority must remain independent. |

**The crew-list eye icon is different from the roster:** it opens `CrewInfoForm_v2` and its CD/profile endpoints. It therefore uses CD for the crew record, whereas the names/ranks already visible in the operational roster come from the Vessel/Planning payload. Closing the eye doorway does not remove those roster identities.

The existing vessel crew-list **medical expiry** summary retains its approved Vessel View + Vessel Database View authority and existing fitness denial. It is not an A–E grant to be redesigned here.

### Rotation, training, retention, other modules and reports

| Endpoints / surface | Part data | Actual check today; role/loss comparison |
| --- | --- | --- |
| `/api/v2/rotation`: GET `/crew/by-rank/:rank`, `/proposals`, `/drafts`, `/drafts/:draftUuid`, `/entries/:entryUuid`, `/due-crew`, `/archive`; POST `/crew/compliance-filter` | A availability/due/deployment, B identities/ranks, D/E eligibility inputs/results where selected | **AUTH** at these read controllers; not A/B/D/E View. A/D/E **L2**, B **L3**. Rotation's frontend rights are not equivalent to server part checks. |
| GET `/api/v2/training-needs/` | B crew names/ranks and D training needs, including confirmed compliance-derived needs | Final aggregate includes `complianceNeedRows`, which requires **Training View**, trusted classification and vessel scoping for Ship callers; **TR**, not D/CD View. For the existing Training role set, source-view loss set is empty; preserve its independent purpose. |
| GET `/api/v2/training-needs/compliance/:uuid/history` | D suggestion/history and B crew/assignment context | **Training View + Vessel and Crew Database subject access**. All currently eligible configured roles also hold the relevant own source View: **zero source-view losses**. |
| POST `/api/v2/vessel/planning/:planUuid/reliever-assignment/:assignUuid/training-suggestions` | D generated gap suggestions and B assignment context, but also persisted suggestion state | Not a read-only probe: Training Create and subject checks. Listed to prevent treating “suggestions” as a harmless GET; **not called**. Its stored data is read through the history/needs boundaries above. |
| GET `/api/v2/training-retention/retention` | A termination/retention totals and B rank-cohort grouping/snapshots | **AUTH**; A **L2**, B **L3** for protected personal/rank outputs. Aggregates still disclose facts even without a full crew object. |
| GET `/api/v2/masters/manning-agents/with-active-crew` | Active-crew-derived agent counts/selection | **AUTH**, not CP Dashboard View. A **L2** if such counts are included in A's denial scope; global agent master data is not automatically crew-private. |
| `/api/v2/drugs-alcohol`: GET `/crew/vessel/:vesselUuid`, `/test-records`, `/test-records/vessel/:vesselId`, `/test-records/:uuid`, `/test-records/violations`, `/stats/violations` | B crew roster/names/ranks in test and violation records; A operational counts | Crew roster is **AUTH**. Test collections have existing Drugs Alcohol attachment-bearing aggregate scope; attachment reads have Drugs Alcohol View/ownership/vessel scope, not B/A. AUTH comparison **L2/L3** for roster; feature-gated comparison **L5** for scoped D&A record/file disclosures. Stored test results are D&A records, not D training certificates. |
| `/api/v2/promotions`: GET `/reviews`, `/reviews/by-uuid/:reviewUuid`, `/reviews/by-id/:id`, `/reviews/crew/:crewMemberId`, `/reviews/crew/:crewMemberId/rank/:promotionToRank`; GET `/criteria-master` supplies reference criteria | B review identity/rank; D training needs and E promotion experience/criteria where included in a review | **AUTH** at ordinary JSON read routes/controllers, not B/D/E View. D/E **L2**, B **L3** for actual crew/review content. The criteria master is reference data, not itself a crew record. GET `/attachments/:attUuid/raw` separately uses Promotions View and exact checklist ownership: **L5** for identity/part-bearing file content. |
| `/api/v2/appraisals`: GET `/`, `/crew/:crewMemberId/promotion-recommendations`, `/crew/:crewMemberId`, `/:id` | B seafarer name/rank in appraisal records, D training needs, promotion context | **AUTH** at these read routes/controllers, not B/D View. D **L2**, B **L3** when applying a whole-part policy. A recorded appraisal name/rank is a captured record, not a mutable present-rank source. |
| Briefings/debriefings: GET `/{resolve-creation,submissions/crew/:crewUuid,submissions/:uuid}` under each `/api/v2/{briefings,debriefings}` | B crew header, joining/sign-off rank and captured personal context; D/E content where authored into the record | Existing briefing/debriefing host/principal, section and reference policy, including the new G doorway narrowing. **Different-feature B/data-content authority**, not a B override. Office CD source comparison produces no new B source loss; literal global B denial would still remove necessary headers. Authored field/file content cannot be assigned to another part merely by its title. |
| Company Forms read endpoints listed below, also reached from Briefing, Joining and Debriefing | B crew identity, captured contract/joining rank; C/D/E data only where configured system fields/attachments include them | **CF**, independent operational action/subject/stage/vessel policy, not CP-part View. Potential configured-role source loss **L6**; current stored Ship callers in that loss set have no trusted vessel scope. This is not authority to revoke Company Forms rights. |
| `/api/v2/alerts/events/for-current-user` | Per-user alert payloads, including crew labels and source-module expiry/operational facts where emitted | Current-user identity/recipient binding, not an A–E gate. **Identity-only flag**: recipient filtering still applies. Only users who actually have a relevant event can read that event; stored role counts are not event counts. Conditional source loss is **L2/L3 intersect the event recipients**, not a claim that every user has an alert. |
| POST `/api/v2/reports/run` | Report tables, totals, charts and downloadable output listed below | **AUTH** for the non-Recruitment handlers below; report schema/filter validation is not Reports/CP-part View. A/C/D/E **L2**, B **L3**, depending on report columns. Recruitment-specific scopes do not protect these different report IDs. |
| Crewing Dashboard charts/drilldowns, Training & Retention tables, Reports print/Excel/PDF buttons | A totals/status and B labels; C/D/E indicators where consumed | **LOCAL** on the appropriate collection/report/module response. Inherits that endpoint's loss comparison; no additional server part authority. |

**Rest Hours:** under `/api/v2/rest-hours`, B-bearing roster/record/rank surfaces are GET `/masters/crew-members`, `/masters/crew-count-by-vessel`, `/crew-records`, `/crew-records/:uuid`, `/violations-by-rank`, `/ncs-by-rank`, `/daily-records`, `/daily-records/by-key/:crewMemberId/:vesselId/:monthYear`, `/daily-records/:uuid`, `/nc-reports/all`, `/nc-reports`, `/nc-reports/:uuid`, `/fixed-tasks`, `/fixed-tasks/by-key/:crewMemberId/:vesselId/:monthYear`, `/fixed-tasks/:uuid`, `/variable-tasks`, `/variable-tasks/drafts`, `/variable-tasks/ranks-as-of-date`, `/variable-tasks/:uuid`. Vessel record/comment/office-comment/detail and vessel-analysis surfaces carry their own operational record context. These reads do not enforce B View; use **AUTH/identity and the handler's record filters**, not the frontend Rest Hours menu, as the part boundary. B's source comparison is **L3**; A's counts/status comparison is **L2** where personal status is returned. `/masters/crew-members` explicitly selects `uploadedPhoto` as well as name/present rank, even when a particular Rest Hours screen does not render the photo.

**Company Forms endpoint inventory:** under `/api/v2/company-form-submissions`, GET `/outstanding`, `/subjects/:subjectType/:subjectRef/requirements/:requirementUuid/definition`, `/subjects/:subjectType/:subjectRef/requirements`, `/subjects/:subjectType/:subjectRef/dimensions`, `/subjects/:subjectType/:subjectRef/eligible-forms`, `/subjects/:subjectType/:subjectRef/submissions/count`, `/subjects/:subjectType/:subjectRef/submissions`, `/subjects/:subjectType/home/:homeRef/submissions`, `/:submissionUuid`, `/:submissionUuid/form`, `/:submissionUuid/pdf/status`, `/:submissionUuid/pdf`, `/:submissionUuid/attachments/:assetUuid/raw`; POST `/subjects/:subjectType/submission-counts` is a count read despite its method. The entire router is also mounted at **`/api/v2/crew-pool/company-forms`**: both mounts have the same host checks. This Crew Database comparison concerns crew/assignment subjects and their actual system-field content, not every possible `subjectType`; independently owned candidate subjects remain Recruitment data. `/dimensions` explicitly requires Forms View; its current roles all have A–E source View, so no source-view losses. PDF retry, handover, voiding, section submission and signatures are **writes**, not export reads to exercise for this task. Frozen PDFs/signatures must not be rewritten to satisfy a later live-data denial.

### Accounts: identity-only and differently scoped consumers

Accounts does **not** inherit the crew form's rights. Office contracts reads explicitly check Office identity; ship-side reads use the Accounts route allowlist and relevant vessel scope. Additional menu middleware is present on particular routes, not every GET.

Relevant `/api/v2/accounts` reads: `/engagements`, `/engagements/:uuid/detail`, `/engagements/:uuid/pay-item-options`, `/engagements/review`, `/engagements/audit`, `/allotments`, `/allotments/crew/:crewUuid`, `/allotments/:uuid`, `/advances`, `/advances/crew/:crewUuid`, `/advances/:uuid`, `/advances/:uuid/detail`, `/portage`, `/settlements`, `/settlements/:uuid`, `/ledger`, `/monthly-transactions`, `/monthly-transactions/:uuid`, `/reports/payslip`, `/reports/payslips`, `/reports/gl-export`, `/reports/fleet-summary`, `/vessel-portage/:vesselUuid/:period/status`, `/vessel-portage/:vesselUuid/:period/wage-values`, `/ctm/:vesselUuid/:period`, `/bond-items`, `/bond-items/crew/:crewUuid`, `/bond-items/:uuid`. These can supply B identity/rank in financial record headers, employee/engagement rows, audit/snapshot labels and exports. They do not return the entire B contact/family record by definition.

* `/engagements/:uuid/pay-item-options` additionally requires **Account Contracts View**; `/vessel-portage/.../wage-values` requires **Account Vessel Portage View**. Their currently granted roles have CD View except Vessel Admin (2) and Vessel User (4) for Vessel Portage; none of those six stored users has trusted stored vessel scope.
* Ordinary Office-only contracts/financial reads are **identity-only relative to B**, not an Account-menu grant merely because the client hides a page. B source loss set is **L7b**, A source loss **L7a** if an A fact is included. An unmatched stored Office role can also pass an identity-only boundary with a valid parent token.
* Ship reads must pass the Accounts allowlist and applicable vessel checks. They are **ACT**, not generic AUTH access to every Accounts route. Configured Ship roles lacking CD are identified in the census; actual current trusted scopes are shown below. Do not count two unassigned Vessel Admin users and four unassigned Vessel User users as six successful scoped financial readers.
* Payslips, portage exports and other financial PDFs are independent captured/payroll outputs. A literal policy suppressing every seafarer identity would make them unusable; there is no approved change to financial document authority in this assessment.

### Report IDs and their part dependencies

All use POST `/api/v2/reports/run`. The `reportId` is an input to this one endpoint, not a separate protected URL.

| Report IDs | Part dependency that must be considered |
| --- | --- |
| `cp-active`, `cp-by-rank`, `cp-by-nationality` | A active/status totals and B identity/rank/nationality groupings |
| `cp-on-leave`, `cp-available-to-join`, `cp-terminated`, `cp-not-for-rehire`, `cp-contract-expiry` | A employment/availability/termination/contract state, B row identity/rank |
| `cp-contact-details` | B contact/person particulars, not just public roster identity |
| `trn-certs-expiring`, `trn-training-expiring` | D actual licence/training expiry data plus B crew labels |
| `rot-overdue-relief`, `rot-planned-sign-ons`, `rot-planned-reliefs` | A deployment/planning facts and B identities/ranks |
| `vsl-crew-on-board`, `vsl-crew-changes` | A roster/assignment facts and B person identities/ranks |
| `vsl-manning-status`, `vsl-vacancies` | Staffing/slot counts and reference ranks; a required-rank master label is not itself a named seafarer's B rank |
| `vsl-compliance-summary` | **Not a D/E certificate/experience report:** the current handler returns vessel/month Rest Hours recording percentages, violations, NCs and review status. It has no crew name/rank or sea-service/certificate projection; do not infer a part dependency from its title. |
| `rh-violations`, `rh-compliance-summary`, `da-violations` | Independent operational facts with B crew/rank labels |
| `appr-pending`, `appr-scores-summary`, `promo-approved-ytd` | Independent appraisal/promotion facts with B crew/rank labels and captured contexts |

The currently registered non-Recruitment report set has no standalone C travel-document report ID; C also leaves through crew-list/document/profile exports. No standalone “E report” is required for experience to be disclosed: officer/compliance matrices, full-profile PDFs and related exports already do so. Candidate-only Recruitment report values follow Recruitment authority, not live Crew Database B; a converted candidate's separate live crew reference must still be checked at its own doorway.

## 5. Assistant data areas — preserve the existing training dependency

Actual paths: browser GET **`/api/v2/assistant/token`**; service GET **`/api/v2/assistant/manifest`** and POST **`/api/v2/assistant/execute`**. The service router is mounted before browser auth but uses its own secret/signed-identity authorization. It is not an anonymous browser data route.

| Tool/data area | Parts disclosed by the data rather than the tool's name | Actual existing area checks |
| --- | --- | --- |
| `crewing_find_crew` / crewPool | B search/name/rank/identity and A availability context | Crew Pool View, **not** Crew Database/CP Dashboard View |
| `crewing_query_assignments` / vessel | A assignments and B identity/rank | Vessel View; additionally documents View when `hasDocument` is used |
| `crewing_query_documents` / documents | D licences and training-course certificates, expiry, counts/groupings and B identity/rank | **CP Training Certificates View**, additionally Vessel View when vessel-dependent arguments require it |
| `crewing_query_availability` / crewPool, optionally vessel | A availability and B identities | Crew Pool View; additionally Vessel View for vessel-fact queries |
| `crewing_query_relief_due` | A relief/assignment facts and B labels | Vessel View + Due View |
| `crewing_query_rest_hours` | Independent rest-hour data with B identity | Rest Hours View + Vessel View |
| `crewing_query_rotation_approvals` | A rotation/assignment context and B identity | Rotation View |
| `crewing_query_manning` | A manning aggregates and B rank groupings | Vessel View |
| `crewing_query_appraisals` | Independent appraisal records and B identity/rank | Office/allowlist/tenant checks; `areasNeeded` currently returns an empty list for this tool — **identity/allowlist-only relative to a feature View**, an explicitly accepted existing assistant rule, not a defect to repair here |
| `crewing_resolve_vessel` | Vessel resolution; not a live crew-part disclosure on its own | Vessel View |

The assistant's “documents” means **licences and training certificates**, not C passports/visas. The inspected live-data queries read `crew_licenses` and `crew_training_courses`; no C passport/visa tool or E sea-service tool is implemented merely because the assistant accepts natural language.

**Preservation requirement:** retain CP Training Certificates View as a necessary condition for documents queries and document-conditioned assignment queries. A future D denial can narrow this dependency; it must never replace CP Training Certificates with Crew Pool, Vessel or a new row that grants access by itself. The three operational training readers and their attachment URLs remain development-team work.

The inspected development project configuration has no configured `ASSISTANT_ALLOWED_ROLES`, `ASSISTANT_INSTANCE_ID`, `ASSISTANT_IDENTITY_SIGNING_KEY` or `ASSISTANT_SERVICE_SECRET`. The source default allowlist is **Sail Admin**, with **8 stored users**, all currently holding A–E source View. Thus **zero own-source losses for the default code-eligible role**; no configured live service access can be credited from these settings. This is not a production-configuration assertion or proof that eight users have successfully called the service. If the deployment allowlist differs, intersect its real Office roles with the census; do not assume every signed-in role can use these tools.

## 6. Part B throughout the application

**Does the product remain usable with a literal global Part B View denial covering every seafarer name, rank and photo? No.**

It would remove the identifiers needed to choose a crew member, distinguish people, assign work, review records and issue person-specific documents. Denying the detailed B form is much narrower than denying all operational identity. No exception, alternative grant, resource key or widening is implemented or silently approved here.

In this table **N** = seafarer name, **R** = seafarer rank, **P** = seafarer photo. “Break” means remove essential identification or make the named person-specific workflow impractical under that literal global interpretation, not necessarily crash React. A screen can still render an empty shell.

| Screen / dialogs / output | Identity shown; current source | Effect of literal B denial |
| --- | --- | --- |
| Crew Database list, row/filter selections, Terminated and reactivation views | N/R; CD list/legacy data | Break: cannot identify selected crew or distinguish employment records. |
| Crew information form, header and B particulars; every eye/detail opener | N/R/P; CD profile | Break. C–H forms also need a subject header even if their own content remains allowed. |
| Crew Match inspect/results/report and workbook matching/import preview dialogs | N/R and identity matching fields; MATCH/BULK | Break or remove the very matches being checked. |
| Crew Pool vessel-assignment import and Admin vessel-ZIP upload/generated-workbook preview | N/R where an uploaded or database-resolved assignment names a crew member; BULK/import/operational workbook flow | Stored-person matching/export loses its subject identity. A name supplied solely in the administrator's uploaded file is not a fresh B database disclosure. |
| Crew information PDF and US crew-list export | N/R; P in crew-information PDF; LOCAL/CD/operational response | Person-specific document becomes unusable. Export must not escape the policy. |
| Vessel main crew list, crew selector, onboard/sign-on/off/status edit, group sign-on | N/R; Vessel planning/roster, with CD at the eye doorway | Break selecting/confirming people and ranks. The roster is not authorized by the eye icon. |
| Vessel reliever search/selection, relief status, incumbent reconciliation, linked-assignment panels and planning attachments | N/R; Vessel/Rotation/Planning | Break identifying incumbent/reliever and interpreting evidence. |
| Vessel compliance matrix and officer matrix | N/R; compliance/experience payloads | Break crew-level results; rank-based criteria also lose essential context. |
| Vessel Training Matrix, training-compliance popover/panel, linked-reliever compliance, accepted checklist history | N/R; protected V+CD readers and matrix/history snapshots | Break associating training results/evidence with a person. Do not solve by editing the development team's readers here. |
| Vessel Doctor Visits and visit editor/crew selector | N/R; independent Doctor Visits roster | Break recording clinical care for the right crew member. Its vessel permission must not start depending on CD. |
| Rotation Due, New Plan, Plan, Approval and Archive; crew-by-rank/eligibility selections | N/R; Rotation | Break allocating, proposing, approving or reading a person-specific plan. |
| Crewing Dashboard crew-pool, promotion and appraisal drilldowns/charts | N/R in rows/rank groups; respective module/list responses | Break person drilldowns and rank-based grouping meaning. Anonymous totals could remain only under an explicitly chosen policy. |
| Dashboard recruitment drilldown | Candidate N/R, with linked crew doorway where applicable | Candidate-owned identity remains Recruitment data; a live crew opener would be restricted. Do not hide unrelated applicants under a crew B denial. |
| Recruitment application/name-match/transfer duplicate results | Candidate N/R/P under Recruitment; existing-crew N/R when matched | Candidate form remains independently governed; existing-crew matching/doorways lose their identifying results. |
| Appraisal list/view/form, configured appraisal Part A and promotion-recommendation panels | N/R, including recorded appraisal subject; Appraisals/CD pickers | Break identifying the appraisal or its subject. Frozen appraisals cannot be rewritten to change present-rank disclosure. |
| Promotions table, position selection, review, checklist, criteria and training-needs panels | N/R; Promotions/Appraisals/crew data | Break subject/rank selection and evaluating the correct promotion. |
| Drug & Alcohol test form, onboard crew selector, violation lists/drilldowns and exported test records | N/R; D&A roster/records | Break identifying who was tested or violated a limit. |
| Rest Hours crew records, recording form, daily records, fixed tasks and variable task form | N/R; Rest Hours master/record/rank-as-of reads | Break selecting crew and assigning/recording their work. Photo is present in master JSON but is not rendered as a photo by these screens. |
| Rest Hours violations/NC overview/detail/report dialogs, rank-wise charts, vessel overview/analysis/review and vessel violations/NC dialogs | N/R in person rows/rank groups; Rest Hours | Break person-specific findings, rank breakdowns and issue review. Pure vessel-only totals are a different disclosure decision. |
| Training & Retention Training Needs table, compliance-suggestion history and assignment rows | N/R; Training/compliance-derived needs | Break identifying who needs which training. |
| Training & Retention retention/cohort charts and filters | R/cohorts and employment context; retention aggregate | Lose rank-cohort interpretation under an absolute rank denial; totals are not automatically the full B profile. |
| Accounts Contracts list/detail, pay-element/engagement panels | N/R; Accounts plus crew list references | Break creating/reviewing the correct person's contract. |
| Accounts monthly transactions, payroll run/detail panels/cards and unified/consolidated payroll forms | N/R; Accounts/crew mappings | Break selecting and paying the correct person. |
| Accounts Allotments/end-allotment, Cash & Bond, advances/bond grids | N/R in crew/engagement rows; Accounts | Break assigning/ending the correct crew member's financial transactions. |
| Accounts Portage, Vessel Portage/grids, settlements, payslips, fleet summaries and GL/financial exports | N/R; Accounts documents/ledger/engagement records | Break person-specific statements and settlement identification. |
| Crew G Briefing/Debriefing fixed headers and live submission hosts | N/R; crew/assignment plus captured record identity | Break identifying whom the form is about. G's own View is not authority to grant B private particulars. |
| Operational Joining Company Forms, Crew Company Forms home/history, outstanding report and handover dialogs | N/R and frozen joining/contract rank; CF | Break assigning/reviewing/handover of the right person's form. Existing snapshots, signatures and PDFs require an explicit whole-record vs minimal-identity policy; do not rewrite them. |
| Configured-form rendering, form/PDF previews and rule trials using a real crew subject | N/R where configured system fields select them; CF/Forms authoring | A real-subject preview loses those fields. Dummy/template labels and rank masters are not themselves a crew B read. |
| Reports page: named crew rows, rank charts, report preview and Excel/PDF/print output | N/R and, for contact report, B private particulars; reports/run | Break person-specific reports. A generic rank master label is not the same as disclosing a particular person's rank. |
| Assistant widget/live-data answers and crew-resolution suggestions | N/R from enabled tools, subject to ASST | Break person-specific answers/search. No evidence of a photo-returning live-data tool in the inspected implementation. |
| Alert/event notifications linking to a person-specific record | N/R if stored in that event payload; recipient-bound alert reader | Lose the subject of that alert; event existence/recipient rules still apply. |

### Photo-specific check

The active TSX consumers explicitly referencing `uploadedPhoto` are `CrewInfoForm_v2.tsx` and the independently owned `RecruitmentApplicationForm_v2.tsx`; the crew-information PDF consumes the photo too. Do **not** infer that Vessel, Rotation, Accounts or Rest Hours currently render a crew photo just because a broad response can contain one. Rest Hours' master-data response nevertheless selects it, so the egress inventory must include it.

Generic navbar/account avatars are signed-in-user identity, not automatically seafarer B. Admin role names, training/rank masters and dummy form-preview values are not live seafarer particulars. Test Cases/fixtures can display test identities; they are not an alternative production crew-data authority.

### Decision needed before a B implementation

Choose explicitly between detailed B personal/contact/family/photo data and the minimal name/rank/identifier needed inside an independently authorized operation. Decide separately how frozen records/files are opened. A literal global denial cannot meet the existing independent Doctor Visits and operational Company Forms requirements without making those workflows unusable. This report recommends agreeing that boundary first; it does not build an exception.

## 7. One role/access preflight for all five parts

### Method and limits

Read-only development SQL inspected `adm_rolemaster_ac`, `adm_menumaster_ac`, `adm_roleaccess_ac`, `adm_resource_action_grants`, `adm_crew_section_overrides`, aggregated `master_users` roles/types and stored vessel membership against active `master_vessels`. No request mutated records or generated a fixture.

* **61 catalog roles: 46 active/non-deleted; 15 inactive/deleted excluded from trusted-role eligibility.**
* **34 stored users: 33 resolve by normalized role name to one active role; one has no matching active role.**
* Counts below are **stored users**, not active sessions, permission usage, successful API calls or affected records. `master_users` has no active/deleted lifecycle column to use as an invented user filter.
* Match uses case-insensitive trimmed names, exactly one active/non-deleted role, and the route's actual actor-classification checks. Inactive same-named catalog rows do not create extra users.
* “Loss” below means adding the part's existing own-source View **as an additional requirement**, preserving the endpoint's current rights. It does not simulate new configured deny rows that do not exist. Removing a current check or substituting a looser source would be a gain and is not proposed.
* For a new **deny-only** row with no denial configured, the intended comparison is zero gains/zero losses. The losses identified here show why merely wiring current source gates into cross-feature reads is not automatically a compatible implementation.
* Scope/recipient/subject constraints remain essential. A role with a View grant is not thereby authorized for every crew/vessel/event. Configured role capability and the stored users currently able to satisfy vessel scope are distinguished below.

### Complete active-role census

`CD/B` is Crew Database View; the other columns are the four existing CP source View bits. All four happen to have identical View membership in this development snapshot; they are still four separate permissions.

| Active role | Classification | Stored users | CD/B | A | C | D | E |
| --- | --- | ---: | --- | --- | --- | --- | --- |
| Admin | Office | 1 | Y | Y | Y | Y | Y |
| External 3 | Office | 0 | — | Y | Y | Y | Y |
| External 4 | Office | 2 | — | Y | Y | Y | Y |
| External 5 | Office | 0 | — | Y | Y | Y | Y |
| Vessel User 2 | Ship | 0 | — | Y | Y | Y | Y |
| PDF Layout Review Vessel | Ship | 1 | Y | Y | Y | Y | Y |
| TEST ONLY Onboard Medical Vessel | Ship | 1 | — | — | — | — | — |
| TEST ONLY Crewing Manager | Office | 1 | Y | Y | Y | Y | Y |
| TEST ONLY Crewing Executive | Office | 1 | Y | — | — | — | — |
| TEST ONLY DPA | Office | 1 | Y | — | — | — | — |
| TEST ONLY Marine Superintendent | Office | 1 | Y | — | — | — | — |
| TEST ONLY Sail Admin | Office | 1 | Y | — | — | — | — |
| TEST ONLY Master | Ship | 1 | — | — | — | — | — |
| TEST ONLY Chief Officer | Ship | 1 | — | — | — | — | — |
| Vessel User 3 | Ship | 0 | — | Y | Y | Y | Y |
| Vessel User 4 | Ship | 0 | — | Y | Y | Y | Y |
| Crew OL | Ship | 0 | — | — | — | — | — |
| Crew OB | Ship | 0 | — | — | — | — | — |
| Marine Dept - View | Office | 0 | Y | Y | Y | Y | Y |
| Technical Dept - View | Office | 0 | Y | Y | Y | Y | Y |
| Crewing Support | Office | 0 | Y | Y | Y | Y | Y |
| Marine Support Technical Suppport | Office | 0 | Y | Y | Y | Y | Y |
| Marine Support Technical Suppport Crewing Support | Office | 0 | Y | Y | Y | Y | Y |
| Top Management | Office | 0 | — | — | — | — | — |
| Auditors | Office | 0 | — | — | — | — | — |
| Crewing Executive | Office | 1 | Y | Y | Y | Y | Y |
| Marine Superintendent | Office | 1 | Y | Y | Y | Y | Y |
| Technical Superintendent | Office | 1 | Y | Y | Y | Y | Y |
| DPA | Office | 1 | Y | Y | Y | Y | Y |
| Crewing Manager | Office | 1 | Y | Y | Y | Y | Y |
| User | Office | 0 | — | — | — | — | — |
| Crewing Support2 | Office | 0 | — | — | — | — | — |
| Vessel User 5 | Ship | 0 | — | — | — | — | — |
| Vessel User 6 | Ship | 0 | — | — | — | — | — |
| Vessel User 7 | Ship | 0 | — | — | — | — | — |
| Vessel User 8 | Ship | 0 | — | — | — | — | — |
| Vessel User 9 | Ship | 0 | — | — | — | — | — |
| Vessel User 10 | Ship | 0 | — | — | — | — | — |
| Sail Admin | Office | 8 | Y | Y | Y | Y | Y |
| External 2 | Office | 0 | — | — | — | — | — |
| Super Admin | Office | 2 | Y | Y | Y | Y | Y |
| Master | Ship | 0 | Y | — | — | — | — |
| Vessel Admin | Ship | 2 | — | — | — | — | — |
| Vessel User | Ship | 4 | — | — | — | — | — |
| External 1 | Office | 0 | — | Y | Y | Y | Y |
| Top Management - View | Office | 0 | Y | Y | Y | Y | Y |

Unmatched stored role: **TEST ONLY Joining Declaration Crewing — 1 Office user**. It cannot pass trusted active-role gates; a valid parent token can still reach an AUTH/Office-identity-only boundary because that boundary does not resolve a local role. Do not grant it anything to make this assessment pass.

Inactive/deleted catalog entries: Vessel Management, Admin, Manager, User, Sail Admin, Super Admin, Vessel Admin, Vessel User, External 1, External 3, External 4, External 5, Vessel User 2, Vessel User 3, Vessel User 4. Same-named users in the census belong to their active match, not a second inactive population.

### Named current reachability and loss sets

* **AUTH current reachability:** every active role named in the census, **33 stored users**, subject to a valid parent token and each route's record filters; plus the unmatched Office role's **1** at boundaries without trusted-role resolution. This is not a claim that a user has logged in or has records matching a filter.
* **CD current configured reachability — 21 roles / 22 stored users:** Admin (1); PDF Layout Review Vessel (1); TEST ONLY Crewing Manager (1); TEST ONLY Crewing Executive (1); TEST ONLY DPA (1); TEST ONLY Marine Superintendent (1); TEST ONLY Sail Admin (1); Marine Dept - View (0); Technical Dept - View (0); Crewing Support (0); Marine Support Technical Suppport (0); Marine Support Technical Suppport Crewing Support (0); Crewing Executive (1); Marine Superintendent (1); Technical Superintendent (1); DPA (1); Crewing Manager (1); Sail Admin (8); Super Admin (2); Master (0); Top Management - View (0). Ship subject rules still apply.
* **MATCH current configured reachability:** Admin (1), TEST ONLY Crewing Manager (1), Crewing Executive (1), Technical Superintendent (1), DPA (1), Sail Admin (8), Super Admin (2). All have A–E source View: **zero source-view losses**.
* **V+CD current configured reachability:** CD list above **except** PDF Layout Review Vessel (1) and Marine Support Technical Suppport (0), because those two lack Vessel View. Nineteen roles; the own-D loss intersection is L1.
* **BULK:** start with the CD role list and intersect the requested stored Create/Edit action and Office-only condition, not a guessed HTTP-method-to-action conversion. The L1 Office fixture roles have no Crew Database Create/Edit. The Office-only import/template/validation combinations therefore have **zero own-source losses**. Attachment preview is not Office-only: Master has CD View + Edit but lacks C/D/E source View, giving **one configured role / zero stored users** as its own-part comparison loss. The converter's View-only gate has the conditional CD/L1 comparison where stored part data is involved. This does not authorize changing any part action rule.
* **TR current Training View roles satisfying V+CD:** Admin (1), Crewing Executive (1), Marine Superintendent (1), Technical Superintendent (1), DPA (1), Crewing Manager (1), Sail Admin (8), Super Admin (2). The aggregate Training View set likewise has no A–E source deficit. **Zero source-view losses** for the listed training-needs readers.
* **Forms View /dimensions roles:** the same eight named roles immediately above; **zero source-view losses**.
* **ASST:** default code-eligible Sail Admin (8), with configuration limitations in section 5; **zero default source-view losses**.

| Loss set | Flagged boundary and target part | Named roles and stored users |
| --- | --- | --- |
| **L1** | CD or V+CD → own A/C/D/E View | TEST ONLY Crewing Executive (1), TEST ONLY DPA (1), TEST ONLY Marine Superintendent (1), TEST ONLY Sail Admin (1), Master (0): **5 roles / 4 users**. |
| **L2** | AUTH → own A/C/D/E View | TEST ONLY Onboard Medical Vessel (1), TEST ONLY Crewing Executive (1), TEST ONLY DPA (1), TEST ONLY Marine Superintendent (1), TEST ONLY Sail Admin (1), TEST ONLY Master (1), TEST ONLY Chief Officer (1), Crew OL (0), Crew OB (0), Top Management (0), Auditors (0), User (0), Crewing Support2 (0), Vessel User 5 (0), Vessel User 6 (0), Vessel User 7 (0), Vessel User 8 (0), Vessel User 9 (0), Vessel User 10 (0), External 2 (0), Master (0), Vessel Admin (2), Vessel User (4): **23 roles / 13 users**, plus the unmatched Office role (1) where AUTH accepts its token. |
| **L3** | AUTH → B's current CD View source | External 3 (0), External 4 (2), External 5 (0), Vessel User 2 (0), TEST ONLY Onboard Medical Vessel (1), TEST ONLY Master (1), TEST ONLY Chief Officer (1), Vessel User 3 (0), Vessel User 4 (0), Crew OL (0), Crew OB (0), Top Management (0), Auditors (0), User (0), Crewing Support2 (0), Vessel User 5 (0), Vessel User 6 (0), Vessel User 7 (0), Vessel User 8 (0), Vessel User 9 (0), Vessel User 10 (0), External 2 (0), Vessel Admin (2), Vessel User (4), External 1 (0): **25 roles / 11 users**, plus unmatched Office role (1) where applicable. |
| **L4a** | Planning View attachment capability → own A/C/D/E View | TEST ONLY Onboard Medical Vessel (1), TEST ONLY Crewing Executive (1), TEST ONLY DPA (1), TEST ONLY Marine Superintendent (1), TEST ONLY Sail Admin (1), TEST ONLY Master (1), TEST ONLY Chief Officer (1), Vessel Admin (2), Vessel User (4): **9 roles / 13 stored users**, subject to ownership/scope. |
| **L4b** | Planning attachments / independent Doctor Visits identity → CD View | TEST ONLY Onboard Medical Vessel (1), TEST ONLY Master (1), TEST ONLY Chief Officer (1), Vessel Admin (2), Vessel User (4): **5 roles / 9 stored users**. Only the three fixture users currently have trusted vessel scope; the six legacy users do not. |
| **L5** | Drugs Alcohol / Promotions scoped attachment identity or embedded part content → own source View | Vessel Admin (2), Vessel User (4): **2 roles / 6 stored users**; neither role currently has a stored user with valid trusted vessel scope. They are a configured capability delta, not six newly blocked successful reads today. |
| **L6a** | Company Forms View capability → own A/C/D/E source | Crew OL (0), Crew OB (0), Vessel User 5 (0), Vessel User 6 (0), Vessel User 7 (0), Vessel User 8 (0), Vessel User 9 (0), Vessel User 10 (0), Master (0), Vessel Admin (2), Vessel User (4): **11 roles / 6 stored users**, subject/stage/vessel scope still required. |
| **L6b** | Company Forms View capability → B's current CD source | Vessel User 2 (0), Vessel User 3 (0), Vessel User 4 (0), Crew OL (0), Crew OB (0), Vessel User 5 (0), Vessel User 6 (0), Vessel User 7 (0), Vessel User 8 (0), Vessel User 9 (0), Vessel User 10 (0), Vessel Admin (2), Vessel User (4): **13 roles / 6 stored users**. Those six currently have no trusted vessel scope; no successful scoped read by them is established. |
| **L7a** | Office-identity-only → own A/C/D/E View | TEST ONLY Crewing Executive (1), TEST ONLY DPA (1), TEST ONLY Marine Superintendent (1), TEST ONLY Sail Admin (1), Top Management (0), Auditors (0), User (0), Crewing Support2 (0), External 2 (0): **9 roles / 4 users**, plus unmatched Office role (1). |
| **L7b** | Office-identity-only → B's current CD source | External 3 (0), External 4 (2), External 5 (0), Top Management (0), Auditors (0), User (0), Crewing Support2 (0), External 2 (0), External 1 (0): **9 roles / 2 users**, plus unmatched Office role (1). |

“L6” in the cross-feature table means **L6a for A/C/D/E, L6b for B**. Which content a configured form contains is also required; these are not counts of every form or attachment containing that content.

### Stored vessel scope: do not confuse grants with successful reads

Read-only validation used the production trusted parser's strict positive-decimal CSV rule and required every referenced vessel to resolve to an active, non-deleted vessel with a UUID:

| Stored Ship role with users | Stored users | Users with valid trusted stored vessel scope |
| --- | ---: | ---: |
| PDF Layout Review Vessel | 1 | 1 |
| TEST ONLY Onboard Medical Vessel | 1 | 1 |
| TEST ONLY Master | 1 | 1 |
| TEST ONLY Chief Officer | 1 | 1 |
| Vessel Admin | 2 | 0 |
| Vessel User | 4 | 0 |

The four scoped identities are registered fixture/review personas. No existing user, assignment or grant was changed. A missing scope is **not** permission to auto-assign a vessel.

For example, imposing CD on vessel-only Doctor Visits would affect **three currently scoped fixture users**, not nine successful current readers. Imposing CD on Company Forms' ship capability changes its configured role model, but the six stored legacy users in that loss set already fail trusted vessel scope. Both facts matter; neither permits changing operational access without approval.

### Five-part conclusion

| Part | Own-form source enforcement delta at ordinary CD reads | Wider reachability requiring a policy decision |
| --- | --- | --- |
| A | L1 | AUTH/identity-only dashboard, availability, status/count and operational summaries: L2/L7a; independent operational use must be separated from the dashboard presentation. |
| B | No new source requirement at correctly CD-gated reads; no independent denial currently exists | AUTH L3, Office L7b, Planning/Doctor Visits L4b, Company Forms L6b; literal denial breaks operational identity everywhere listed in section 6. |
| C | L1 | Crew-list/workbook/full-profile/PDF export and attachment previews; AUTH L2 where stored travel data is returned. |
| D | L1 | Three protected operational readers have the same L1 source mismatch; Training needs has zero current source losses; assistant must retain CP Training Certificates. Other AUTH reports/eligibility outputs use L2. |
| E | L1 | Officer/oil-major/compliance/rotation matrices, experience summaries, profile PDFs and attachment output; AUTH L2 and operational subject policies. |

No permission was gained or lost by **this read-only assessment**. These are comparison results, not an instruction to apply the listed losses. Production counts, role assignments, feature usage and per-tenant deltas remain unverified. The existing source grants are to be preserved; a future implementation must repeat the comparison against its agreed policy and stop on any unapproved loss or gain.

## 8. Relative work and likely breakage

Ascending implementation/risk order, **not approval to start**:

| Order | Part | Relative effort | Main work and likely breakage |
| ---: | --- | --- | --- |
| 1 | C — Travel & ID documents | Medium; most bounded | Document/visa lists and owned attachments are a clear family. Must include full profiles, expiry output, crew-list/workbook/PDF exports and cached previews. Main operational risk is travel/crew-list export, not a standalone tab. |
| 2 | A — Dashboard | Medium–high | A is assembled from multiple sources. Need an agreed scope for dashboard-only presentation versus operational employment/status/availability facts; avoid hiding or misrepresenting C/D/E/F indicators. Main risk is list counts, status/reactivation and planning/retention summaries. |
| 3 | E — Sea service | High | Own rows/files are bounded, but experience totals feed officer, oil-major and compliance/rotation eligibility. Main risk is a denied value becoming zero experience or a false compliant/non-compliant result. |
| 4 | D — Training & certificates | Very high; external-team dependency | Education/licences/training, archives, evidence files, derived dots/expiry, assistant, training needs and deployment checks. Main risk is breaking operational training/deployment or disclosing denied certificate evidence. Coordinate the three protected readers/attachments with the development team's work; do not absorb it into this task. |
| 5 | B — Seafarers' particulars | Highest; policy decision first | Split the meaning of private particulars versus essential operational identity and frozen-record identity before implementation. A literal global rule makes much of the product unusable; all selectors, outputs, histories, files and reports need the chosen policy. |

This order favours the clearest data boundary first. It does not imply A is a safe one-line middleware change or that D can ship independently of the development team's training separation.

## 9. Evidence pointers and verification

Key current sources used:

* `client/src/modules/admin/AccessControlPage.tsx`, its Crew Database/Medical/G row editors, and the existing `generated-artifacts/crew-grid-alignment/` evidence: displayed inheritance versus source actions.
* `client/src/modules/crew-pool/CrewInfoForm_v2.tsx`: `sectionMenuMap`, `canViewSection`, always-rendered B, section renderers and PDF construction.
* `server/index.ts`, `server/routes.ts`, `server/middleware/authMiddleware.ts`, `server/middleware/requirePermission.ts`: mounted routes and actual authentication/action boundaries.
* `server/v2/auth/roleResolutionService.ts`, `server/v2/company-forms/trustedPrincipalService.ts`: trusted stored role, classification and vessel resolution.
* `server/v2/crew-pool/routes.ts`, controllers/services; `shared/crew-write-policy.mjs`: read routes, read-like POST exemptions and existing write policy.
* `server/v2/shared/attachmentAccess.ts`, `attachmentAggregateAccess.ts`, `attachmentJsonAccess.ts`, `operationalAttachmentAccess.ts`: subject/file ownership and the precise paths matched by the wrappers.
* `server/v2/vessel/routes.ts`, compliance/planning/training controllers, all three protected training reader controllers, and the Doctor Visits module: operational versus CD doorways.
* Rotation, Rest Hours, Drugs Alcohol, Promotions, Appraisals, Training Needs/Retention, Company Forms and Accounts route/controller/service trees; report registry/handlers and assistant live-data/service authorization.
* `client/src/modules/` consumers listed by screen in section 6; `client/src/lib/generateCrewInfoPDF.ts`, `generateUSCrewList.ts`, Reports and financial output components.

This is a source-and-development-data assessment, **not a browser acceptance run or proof of production access**. No broad full-suite run was needed to validate a Markdown-only change, and none was run: doing so would invoke fixture operations outside this read-only request. No TypeScript source was changed; **new TypeScript diagnostics in touched source files: 0 (no touched TypeScript files)**. This does not claim a fresh global compiler count.

Development-data writes: **none**. No product/test/configuration source, migration, grant, fixture, attachment route, operational training reader, Part H behaviour or approval-engine file was changed. Backend was not restarted and no migration runner was invoked.

## Discuss following point with your Development Team

* The AUTH/identity-only and cross-feature boundaries documented above are findings for the agreed part-access design, **not fixes made during this assessment**.
* The older `docs/crew-database-part-access-scope.md` predates the current Medical/G/write hardening. Its historical gap descriptions and any suggestion to replace the assistant's CP Training Certificates dependency must not be treated as a current build instruction.
* Static/previously generated PDFs, arbitrary uploaded files, signatures and captured operational names/ranks cannot be field-filtered safely merely by filtering a live crew table. Agree whole-artifact access versus permitted contextual identity before promising literal Part B confidentiality.

**Stopped for review. No remaining-part implementation, migration or grant change has started.**
