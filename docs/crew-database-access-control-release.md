# Crew Database Access Control — Combined Release Notes

**Audience:** Development team and release manager  
**Scope:** Documentation summary of the completed Crew Database Access Control enforcement, related Recruitment and Alerts closures, Access Control Save repair, and Access Control grid updates on branch `crew_sahil`.  
**Data notice:** Development roles and user counts are synthetic test data and are intentionally omitted from this document. Production impact must be assessed per tenant using the read-only pre-release checklist below.

---

## 1. The Per-Screen Access Control Rule

Every screen is governed **only by its own Access Control row**:

- A screen shows or refuses its data according to its own configured row in **Admin → Access Control**.
- A Crew Database part denial never narrows another module's screen that has its own Access Control row (for example, Vessel Crew List, Vessel Planning, Vessel Officer Matrix, Vessel Doctor Visits, Rotation Plan, Training Needs, Promotions, Management Dashboard, or operational Company Forms).
- Endpoints that previously had **no Access Control row check** (authentication-only paths, or paths relying on an Office-only identity check or a client-supplied role parameter) are now closed and require the owning screen's row.
- Existing stored grants are preserved as-is: no permissions were auto-granted, auto-revoked, or migrated. Only **Part B**, **Part F (F1 Fitness, F1 Clinical, F2 Doctor visits)**, and **Part G** use deny-only overrides (no override = inherit from the parent source; an override can only deny). Parts **A, C, D, and E** enforce their existing `CP …` grant rows directly.
- **Vessel write closure:** All Crew Database writes (including doctor visits and attachments) are closed for vessel-classified users regardless of stored grants. Onboard doctor-visit recording ships under its own **Vessel → Doctor Visits** (`Onboard Medical`) screen and route.

---

## 2. What Each Row Controls (A–H, F1/F2, Terminated)

| Access Control Row | Backing Source / Model | What It Controls | Detailed Release Note |
|---|---|---|---|
| **Crew Database** | Existing grant row | Top-level access to Crew Database, operational identity fields (name, rank, photo, nationality, employee ID, vessel type, manning agent, crew pool, rank applied for, recruitment date, availability), and parent source for deny-only Parts B and G. Also required alongside part View on Crew Database part endpoints. | [Write hardening](crew-database-write-hardening.md) |
| **A — Dashboard** (`CP Dashboard`) | Existing grant row | Whole Part A Dashboard (`GET /crew/:crewUuid/dashboard`), Crew Database UI (`?section=A`), and Crew Information PDF Part A (prints `Restricted` when denied). Dashboard widgets sourced from Parts B, C, and F continue to respect those parts. Also controls status/activity/availability/present-rank/termination mutations. | [Part A release note](crew-database-dashboard-release.md) |
| **B — Personal details** (`crew_database.part_b`) | Deny-only child of Crew Database (migration `0293`) | Live private particulars in Crew Database (DOB/age, birthplace, height/weight/BMI, languages/English proficiency, gender, marital status, parents, spouse, children, NOK, residence/address/phone/email), filtered in SQL, plus newly generated Crew Database PDFs/exports/contact report. Private writes require matching B Create/Edit/Delete. Files and frozen records owned by other workflows are untouched. | [Part B release note](crew-database-personal-details-release.md) |
| **C — Travel & ID documents** (`CP Travel ID Documents`) | Existing grant row | Part C lists/details/expiring visas, `/profile` (`documents`, `visas`), raw document/visa attachments, legacy `/api/crew-members` JSON projection, Crew Database UI/deep links (`?section=C`, `&doc=`, `&visa=`), Crew Information PDF, and `document_expiration` / `visa_expiration` alerts. | [Part C release note](crew-database-travel-id-release.md) |
| **D — Training & certificates** (`CP Training Certificates`) | Existing grant row | Part D education, licenses, expiring licenses, training courses, expiring training, `/profile` (`education`, `licenses`, `trainingCourses`), raw education/license/training attachments, and Crew Information PDF Part D (prints `Restricted` when denied). | [Parts E, D, G & Promotions release note](crew-database-screen-enforcement-release.md) |
| **E — Sea service** (`CP Sea Service`) | Existing grant row | Part E company and external sea service lists/by-type/experience, `/profile` (`seaService`), raw sea-service attachments, and Crew Information PDF Part E (prints `Restricted` when denied). | [Parts E, D, G & Promotions release note](crew-database-screen-enforcement-release.md) |
| **F — Medical** (`CP Medical`) | Existing parent grant row + 3 deny-only leaves (migrations `0289`–`0291`) | Parent source for the three Medical leaves below. Direct Medical reads/files now require CP Medical View as well as Crew Database View. | [Part F Medical release note](crew-medical-stage-two-release.md) |
| **F1 — Fitness & expiry** (`crew_database.medical.fitness`) | Deny-only leaf under CP Medical | F1 pre-joining medical identifiers, vessel, exam date, fit-for-duty, expiry, and Crew Database exports/PDFs/dashboard expiry indicators. Does not narrow Vessel crew-list expiry summary. | [Part F Medical release note](crew-medical-stage-two-release.md) |
| **F1 — Clinical details** (`crew_database.medical.clinical`) | Deny-only leaf under CP Medical | F1 BP, weight, medication, clinic/hospital, and `crew_medical_attachments`. Clinical-only editing uses an opaque reference without exposing withheld Fitness UUIDs. | [Part F Medical release note](crew-medical-stage-two-release.md) |
| **F2 — Doctor visits** (`crew_database.medical.doctor_visits`) | Deny-only leaf under CP Medical | Crew Database F2 doctor visits, visit attachments/previews/raw downloads, legacy `doctorVisits` JSON, and Crew Database PDFs/reports. Does not narrow **Vessel → Doctor Visits** (`Onboard Medical`). | [Part F Medical release note](crew-medical-stage-two-release.md) |
| **G — Briefing & debriefing** (`briefing_debriefing`) | Deny-only child of Crew Database (migration `0292`) | Crew Database G1/G2 records, G1/G2 live-form reads (closing Office-only direct reads without Crew Database View), G1/G2 raw attachments, G3 Company Forms history in Crew Database, and Crew Database assignment history. Never narrows operational Company Forms in Recruitment, Vessel, or Rotation. | [Part G release note](crew-briefing-stage-two-release.md) |
| **H — Internal comments / H1 & H2** (`Internal Comments`, `Internal Actions`) | Existing independent rows (unchanged) | H1 Internal comments and H2 Internal actions keep their independent permissions and confidential storage boundary. Display labels updated to Comments/Actions; behaviour unchanged. | [Part F Medical release note](crew-medical-stage-two-release.md) |
| **Terminated** | Existing grant row | Terminated crew list and reactivation (View/Edit + trusted Office actor; closed for vessel-classified users). Reactivation status card remains available on Crew Database when the user holds Terminated View + Edit even if Part A View is denied. | [Write hardening](crew-database-write-hardening.md) |

**Database migrations introduced on `crew_sahil`:** `0289`, `0290`, `0291` (Medical deny-only storage and F2 separation), `0292` (Part G deny-only overrides), and `0293` (Part B key added to deny-only storage). None of these migrations modifies stored `CP …` grants, deletes records, or seeds denials.

---

## 3. Approved Caller Exceptions

Four cross-screen callers share an existing endpoint and were explicitly approved to remain functional under the per-screen rule:

1. **Appraisals on training (`GET /api/v2/crew-pool/crew/:crewUuid/training`):** Accepts **Crew Database** View + (**CP Training Certificates** View **OR** **Appraisals** View) so `AppraisalForm_v2` Part B1 auto-fetched training rows remain visible on the Appraisals screen.
2. **Part E on assignments (`GET /api/v2/crew-pool/crew/:crewUuid/assignments`):** Accepts **Crew Database** View + (**Part G** effective View **OR** **CP Sea Service** View) so Part E1 vessel-synced row detection (`isVesselSynced`) remains intact for Part E roles while roles without Part G or Part E are refused.
3. **Vessel Crew List or Planning on vessel planning (`GET /api/v2/vessel/:vesselUuid/planning`):** Accepts **Vessel → Crew List** View **OR** **Vessel → Planning** View (independent of Crew Database Part C).
4. **Promotions on its dashboard endpoint (`GET /api/v2/crew-pool/crew/by-emp-no/:empNo/dashboard`):** Governed solely by **Promotions** View **OR** **Promotions All** View; the borrowed **Crew Database** View check in `attachmentAccess.ts` was removed for this dashboard path only (while `/crew/by-emp-no/:empNo` retains Crew Database View).

---

## 4. Recruitment Confidentiality Fixes & Alerts Role-Spoofing Fix

- **Recruitment confidentiality fixes** ([full note](recruitment-confidentiality-fixes.md)):
  - **B7 in Training Needs:** SQL restricts Recruitment-sourced training needs by the role's Recruitment module/current-tab scope and shared B7 View denial; Part A View denial masks candidate name and rank in SQL. Unrelated Appraisal, Promotion, Others, and compliance needs are unaffected.
  - **Frozen B6 interview reads:** List, detail, and creation-target queries filter in SQL against the live candidate, permitted current-tab statuses, Recruitment View, and shared B6 View. Hidden entries are omitted from lists and return 404/refusal on detail reads.
  - **PDF freshness (Parts A/B/C):** Added `GET /api/v2/recruitment/candidates/:recCanUuid/part-c/export` using a `SHARE`-locked transaction to return fresh authorised inputs only. PDF export starts from an empty form and rechecks A, B, and C View rights immediately before rendering, stopping if access changed.
  - *(Note: Plan 485 as a whole was closed on 04-Dec-2026; parked forms remain editable and only this approved confidentiality slice shipped.)*
- **Alerts role-spoofing fix** ([Part C release note](crew-database-travel-id-release.md)):
  - `GET /api/v2/alerts/events/for-current-user`, `POST /api/v2/alerts/events/:aeuuid/acknowledge`, and `POST /api/v2/alerts/scan` now resolve the actor's role strictly on the server via `resolveRequestRole(req)`. The client-supplied `roleName` query parameter is no longer trusted for any alert type.
  - `document_expiration` and `visa_expiration` alerts are additionally filtered in PostgreSQL by Part C View (plus current onboard vessel scope for Ship roles).

---

## 5. Access Control Save Repair

- **Defect fixed** ([full note](access-control-save-repair.md)): Saving menu or Medical/section changes for locally created roles (`parent_owned = false`) failed with HTTP 400 (`Active eligible parent role not found`) because the combined Save sent all-false optional action-grant groups that were rejected before checking whether any action grant actually changed.
- **Fix:** Inside the same single managed transaction, unchanged effective action decisions for an active local role pass without creating stored grant rows, while any actual requested action-authority change still runs the full eligibility check and rolls back the entire Save if ineligible. Zero partial writes occurred on failed Saves.

---

## 6. Access Control Grid Changes

- **Display hierarchy & part numbering** ([hierarchy report](crew-pool-grid-hierarchy-report.md)): Crew Database children display in lettered order **A — Dashboard** through **H — Internal comments (H1/H2)** with **F — Medical** showing **F1 (Fitness & expiry, Clinical details)** and **F2 — Doctor visits**, without renaming stored catalogue keys or UUIDs.
- **Scoped parent cascade** ([cascade note](access-control-parent-cascade.md)): Implemented for **Crew Pool** and **Recruitment** only (editor convenience, not server inheritance). Ticking a parent action fills eligible displayed descendants while respecting session-protected individual edits; unticking changes only the parent. Recruitment parent ticks fill only the four candidate-list tab grants and never remove Application section denials.
- **Status markers:** Scoped parents show compact inline markers (`All sections match` / `N of M sections changed`; for Recruitment, `All lists match` / `N of 4 lists changed`, plus `N sections restricted` on the shared Application sections heading when denials exist).
- **Confirmed Reset:** **Reset sections to match** appears in the parent label cell, previews every affected resource/action (including any cleared Recruitment denials), and requires explicit confirmation before resetting eligible descendants.

---

## 7. Gap Closures by Path

Every endpoint tightened or realigned in this work:

| Area | Endpoint(s) | Previous Behaviour | Current Enforced Rule |
|---|---|---|---|
| **Part A — Dashboard** | `GET /api/v2/crew-pool/crew/:crewUuid/dashboard` | Crew Database View only | **Crew Database** View + **CP Dashboard** View (`403 Restricted` when denied) |
| **Part B — Personal details** | `GET /api/crew-members`, `/crew/details`, `/crew/:crewUuid/profile`, `/crew/:crewUuid/dashboard`, `POST /api/v2/reports/run` (`cp-contact-details`), private write routes | Auth-only on legacy/report paths; no Part B narrowing | Filtered/masked as `Restricted` in SQL when **Crew Database** View or **Part B** View is denied; private writes require matching B Create/Edit/Delete |
| **Part C — Travel & ID** | `GET /api/v2/crew-pool/crew/:crewUuid/documents`, `/visas`, `/visas/expiring`, `/profile` (`documents`, `visas`), `.../documents/attachments/:attUuid/raw`, `.../visas/attachments/:attUuid/raw`, `GET /api/crew-members` | Crew Database View only (or auth-only on legacy) | **Crew Database** View + **CP Travel ID Documents** View (`403 Restricted` / SQL `false` / `Restricted` projection) |
| **Part D — Training & Certs** | `GET /api/v2/crew-pool/crew/:crewUuid/education`, `/licenses`, `/licenses/expiring`, `/training`, `/training/expiring`, `/profile` (`education`, `licenses`, `trainingCourses`), raw attachments for education/licenses/training | Crew Database View only | **Crew Database** View + **CP Training Certificates** View (`403 Restricted` / SQL `false`); `/training` also permits **Appraisals** View + **Crew Database** View |
| **Part E — Sea Service** | `GET /api/v2/crew-pool/crew/:crewUuid/sea-service`, `/sea-service/by-type`, `/sea-service/experience`, `/profile` (`seaService`), `.../sea-service/attachments/:attUuid/raw` | Crew Database View only | **Crew Database** View + **CP Sea Service** View (`403 Restricted` / SQL `false`) |
| **Part F — Medical (F1/F2)** | `GET /api/v2/crew-pool/crew/:crewUuid/medicals`, `/doctor-visits`, `/profile`, raw medical & doctor-visit attachments, legacy `doctorVisits` JSON | Crew Database View without CP Medical or leaf separation | **Crew Database** View + **CP Medical** View + non-denied leaf (**Fitness**, **Clinical**, or **F2 Doctor visits**), projected in SQL |
| **Part G — Briefing & history** | G1/G2 live-submission list/detail/resolve-creation reads; `GET /api/v2/crew-pool/crew/:crewUuid/assignments` | Office-only identity check on live forms; auth-only on `/assignments` | G1/G2 live reads require **Crew Database** View + **Part G** View (plus Office rules); `/assignments` requires **Crew Database** View + (**Part G** View **OR** **CP Sea Service** View) |
| **Crew Database writes** | All `/api/v2/crew-pool` POST/PATCH/PUT/DELETE routes & attachments | Some Edit-only shortcuts; vessel users could hit endpoints | Matching part Create/Edit/Delete required; **all vessel-classified Crew Database writes closed** |
| **Vessel Crew List export** | `GET /api/v2/vessel/:vesselUuid/crew-list-export` | Auth-only (briefly borrowed Part B mask on branch) | **Vessel → Crew List** View (restores production DOB/birthplace for authorised vessel users) |
| **Vessel Officer Matrix** | `GET /api/v2/vessel/officer-matrix/:crewUuid` | Auth-only (briefly borrowed Part B mask on branch) | **Vessel → Officer Matrix** View |
| **Vessel Compliance Matrix** | `GET/POST /api/v2/vessel/compliance/matrix/:vesselUuid*` | Auth-only (briefly borrowed Part B mask on branch) | **Vessel → Planning** View |
| **Vessel Planning expiry** | `GET /api/v2/vessel/:vesselUuid/planning` | Auth-only | **Vessel → Crew List** View **OR** **Vessel → Planning** View |
| **Vessel Doctor Visits** | `GET /api/v2/vessel/:vesselUuid/onboard-medical*` | Borrowed Crew Database F2 check for Office | **Vessel → Doctor Visits** (`Onboard Medical`) View (+ **Vessel** View for Office), independent of Crew Database F2 |
| **Rotation compliance** | `POST /api/v2/rotation/crew/compliance-filter` | Auth-only (briefly borrowed Part B mask on branch) | **Rotation → Plan** View |
| **Training Needs** | `GET /api/v2/training-needs` | Auth-only + borrowed Recruitment filter | **Training** View (plus SQL Recruitment B7/Part A scope on Recruitment-sourced rows) |
| **Promotions dashboard** | `GET /api/v2/crew-pool/crew/by-emp-no/:empNo/dashboard` | Borrowed Crew Database View check | **Promotions** View **OR** **Promotions All** View only |
| **Management Dashboard** | `POST /api/v2/crew-pool/dashboard/ranks-as-of` | Auth-only | **Dashboard** View |
| **Alerts** | `GET /api/v2/alerts/events/for-current-user`, `POST /api/v2/alerts/events/:aeuuid/acknowledge`, `POST /api/v2/alerts/scan` | Trusted client `?roleName=` query parameter | Server-resolved role via `resolveRequestRole(req)`; Part C View (+ onboard vessel scope for Ship) on document/visa expiration alerts |
| **Recruitment B6 & Part C export** | B6 interview list/detail/creation-target; `GET /api/v2/recruitment/candidates/:recCanUuid/part-c/export` | Missing current-tab/B6 SQL filter; PDF could reuse cached form state | SQL current-tab + B6 View filter on frozen B6 reads; `SHARE`-locked fresh Part C export + pre-render A/B/C recheck |

---

## 8. Consolidated Pre-Release Checklist (Run Per Production Tenant)

Do **not** rely on development database role counts. Before releasing to production, run the read-only access check against **every** production tenant database:

```bash
DATABASE_URL=<tenant_read_only_connection_string> node scripts/crew-database-production-access-check.mjs
```

The script opens a `REPEATABLE READ READ ONLY` transaction, rolls back on exit, makes zero writes, and exits `0` (no review flags), `2` (review required), or `1` (connection/schema error).

### What to review in the JSON output
1. **Hard stop conditions (`stopRequired: true`):** Stop deployment and resolve before releasing if any of these are non-empty:
   - `missingMenus` or `ambiguousGrants` (missing or duplicate `adm_menumaster_ac` / `adm_roleaccess_ac` rows).
   - `gains` (any role unexpectedly gaining an action it did not previously have).
   - `medicalParts` rows with `officeDoctorVisitsSourceReview` or `ambiguousSources`.
   - `onboardMedical` responsibility or recorder-fact gaps (`!onboardMedical.readyForOnboardRecording` if onboard recording is required in that tenant).
2. **Expected narrowing & gap-closure sections (`reviewRequired: true`):** Review every active role and stored user count listed under:
   - `intendedNarrowing` and `actorResolution` (vessel-classified roles losing Crew Database writes; Edit-only roles losing Add/Delete shortcuts; unresolved `master_users.role` names).
   - `officeBriefingReadBypasses` and `unresolvedOfficeBriefingReaders` (Office users previously reading G1/G2 live forms without Crew Database View).
   - `medicalParts` (`medicalDirectReadGapClosed`: roles with Crew Database View but no CP Medical View).
   - `personalPart` (active roles lacking Crew Database View that previously reached private fields via legacy/report paths).
   - `perScreenGuardAlignment` (roles lacking **Training**, **Crew List**, **Officer Matrix**, **Planning**, or **Plan** View on the realigned cross-module endpoints; also review `officeDoctorVisitsWithoutCpMedical`).
   - `dashboardPart` (roles losing access to Part A Dashboard, Promotions dashboard, or Management Dashboard rank history).
   - `screenEnforcementParts` (roles losing access to Part E Sea Service, Part D Training & Certificates, or Part G/E `/assignments` history; and Promotions-only roles regaining `/by-emp-no/:empNo/dashboard` without Crew Database View).
3. **Migration & deployment order:**
   - Apply migrations `0289`, `0290`, `0291`, `0292`, and `0293` in tenant-ledger order (coordinate numbering if another branch added these numbers).
   - Ship the Vessel Doctor Visits (`Onboard Medical`) screen/route in the same release for any tenant where vessel users record doctor visits.
   - Verify no stored grants changed and confirm post-deploy that an Access Control Save for both parent-owned and local roles persists and writes plain-language audit entries.

### Rights to grant when a role genuinely needs a screen it previously reached through an unchecked path

Only grant a right after client/operator confirmation that the role legitimately uses that screen (never grant permissions merely to silence the report):

| Screen / Workflow Legitimately Needed | Grant to Add in Admin → Access Control |
|---|---|
| Crew Database Part A (Dashboard) | **Crew Database** (View) + **CP Dashboard** (View) |
| Crew Database Part C (Travel & ID) & doc/visa expiry alerts | **Crew Database** (View) + **CP Travel ID Documents** (View) |
| Crew Database Part D (Education, Licenses, Training) | **Crew Database** (View) + **CP Training Certificates** (View) |
| Crew Database Part E (Sea Service) | **Crew Database** (View) + **CP Sea Service** (View) |
| Crew Database Part F (Pre-joining Medicals / Doctor Visits) | **Crew Database** (View) + **CP Medical** (View) |
| Crew Database Part G (Briefing/Debriefing & G3 history) | **Crew Database** (View), with no Part G denial |
| Adding or deleting Crew Database records (previously Edit-only) | Matching part **Create** and/or **Delete** (Office roles only; vessel roles cannot write Crew Database) |
| Vessel Crew List export / Vessel Planning expiry | **Vessel → Crew List** (View) |
| Vessel Compliance Matrix / Vessel Planning | **Vessel → Planning** (View) |
| Vessel Officer Matrix | **Vessel → Officer Matrix** (View) |
| Onboard Doctor Visits (vessel or office viewing onboard visits) | **Vessel → Doctor Visits** (`Onboard Medical`, View; plus Create/Edit/Delete for vessel recorders; plus **Vessel** View for Office) |
| Rotation compliance filter | **Rotation → Plan** (View) |
| Training Needs screen | **Training** (View) |
| Promotions review / checklist dashboard | **Promotions** (View) or **Promotions All** (View) |
| Management Dashboard rank history | **Dashboard** (View) |
| Appraisals Part B1 training auto-fetch | **Appraisals** (View) + **Crew Database** (View) |

---

## 9. Known Open Items (Handed to the Development Team)

These items were intentionally kept outside this scope and are handed to the development team for follow-up:

1. **Client permission allow-by-default fallback:** `PermissionsContext` still defaults unknown/unmatched menu names to allow in the browser UI. Server endpoints now fail closed, but the client fallback should be replaced with fail-closed behaviour once all UI menu names are verified against the catalogue.
2. **Rotation `"Rotation Plan"` name mismatch:** `client/src/modules/rotation/RotationPlanTable_v2.tsx` checks `canCreate("Rotation Plan")` and `canDelete("Rotation Plan")`, whereas the Access Control catalogue row is named `"Plan"`. The client allow-by-default fallback currently masks this mismatch in the UI.
3. **B6 signature-file routes:** `GET /api/v2/interviews/signatures/:sigAttUuid/raw` (via `authorizeStandardSignature` in `server/v2/shared/standardSignatureAccess.ts`) checks Recruitment candidate/module authority but does not yet enforce current-tab or B6 View scope. B6 egress is not fully closed until the attachment-route owner updates this helper.
4. **`POST /api/v2/reports/run` not checking the Reports row:** Part B masks private fields in `cp-contact-details`, and other report projections follow their data guards, but `POST /api/v2/reports/run` itself does not yet enforce the **Reports** Access Control row.
5. **Prefix-based read-scope middleware pattern:** Read-scope middlewares in `server/routes.ts` (`medicalReadScope`, `personalReadScope`, `travelIdReadScope`, `trainingCertReadScope`, `seaServiceReadScope`, `briefingReadScope`) are mounted by URL prefix. A request-scoped `WeakMap` cache (`crewSectionMenuCache.ts`) now deduplicates the Part C/D/E menu query per request, but moving read-scope attachment closer to route/router boundaries would reduce global middleware coupling further.
6. **Test-database growth (`TEST_DATABASE_URL`):** Accumulated leftover crew fixtures (1,339 rows in `TEST_DATABASE_URL`) slowed Crew Pool AG Grid rendering in browser tests and required the single approved 15-second initial visibility timeout exception in `tests/integration/crew-write-browser.test.ts` (see [test-suite stability note](test-suite-stability-2026-11-17.md)). Schedule a controlled cleanup of orphaned fixtures in `TEST_DATABASE_URL`.
7. **Legacy `/api/crew-members` endpoint:** `GET /api/crew-members` (`server/database.ts`) now masks Part B and Part C fields as `Restricted` in PostgreSQL when denied, but should be retired and removed once all callers are confirmed off it.
8. **#482 training-reader handover:** The three operational training readers and the training routes handed to the development team under #482 were intentionally left untouched and remain owned by the development team for separate delivery.
