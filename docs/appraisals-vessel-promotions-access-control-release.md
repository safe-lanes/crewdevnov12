# Appraisals, Vessel, and Promotions Access Control — Combined Release Notes

**Audience:** Development team and release manager  
**Branch:** `crew_sahil`  
**Scope:** Combined release summary of the Appraisals, Vessel (Crew List Appraisal, Handover, Crew List Archived), and Promotions (Stages 1–3 plus checklist verification updates) Access Control work.  
**Data notice:** Development roles and counts are synthetic test data and are omitted from this document. Production impact must be assessed per tenant with the read-only pre-release check in Section 6.

### Related Stage Release Notes
- [Promotions Access Control — Stage 1 Release Notes](promotions-access-control-stage-1-release.md) (endpoint inventory, approved vessel narrowing, and the 14 Dec 2026 completed-review incident note)
- [Crew Database Access Control — Combined Release Notes](crew-database-access-control-release.md) (per-screen Access Control rule and earlier Crew Database / Recruitment closures)
- [Crew Database Screen-Level Enforcement Release Notes](crew-database-screen-enforcement-release.md) (decoupling Promotions dashboard reads from Crew Database View)
- [Access Control Parent Cascade](access-control-parent-cascade.md) (Access Control grid cascade behaviour)
- [Production Checklist](production-checklist.md) (operator deployment checks)

---

## 1. What Each New or Changed Access Control Row Controls

### 1.1 Appraisals (`Crewing → Appraisals All` + Appraisal Sections)
- **Appraisals All** (`/crewing/appraisals` / `Appraisals All`): Parent grant row for the office Appraisals module. Controls list access, creating new appraisals (Create), editing appraisals (Edit), and deleting appraisals (Delete).
- **Appraisal Sections (Parts A–G, deny-only overrides in `adm_appraisal_section_overrides`)**:
  - Absence of an override row means **inherit** from `Appraisals All`; an override row can only **deny** View, Create, Edit, or Delete for that section.
  - **Part A — Seafarer Info** (`appraisal.part_a`): Seafarer header and vessel/rank particulars.
  - **Part B — Start Info** (`appraisal.part_b`): Appraisal period, training/target review, and initial details.
  - **Part C — Competence** (`appraisal.part_c`): Competence ratings and comments.
  - **Part D — Behavioural** (`appraisal.part_d`): Behavioural ratings and comments.
  - **Part E — Training Needs** (`appraisal.part_e`): Appraisal training needs rows.
  - **Part F — Summary** (`appraisal.part_f`): Overall score, recommendations, and sign-off summary.
  - **Part G — Office Review** (`appraisal.part_g`): Office-only review section. Always blocked on the server for Ship logins regardless of stored grants.
- View-denied sections are redacted on the server and rendered as `Restricted` in both the browser form and exported PDFs.

### 1.2 Vessel Tree (`Vessel → Crew List`, Appraisal, Handover, Archived)
The Vessel section in **Admin → Access Control** is displayed as a structured hierarchy with parent cascade convenience (editor convenience only, not server inheritance):
- **Crew List** (`/vessel/crew-list`): Top-level Vessel Crew List screen (View, Create, Edit, Delete).
- **Crew List → Appraisal** (`/vessel/crew-list/appraisal`, relabeled in Access Control from the legacy label):
  - **View**: Shows or hides the Appraisal column on the Vessel Crew List and permits reading appraisals along the vessel path.
  - **Create**: Enables the Add Appraisal action on the Vessel Crew List.
  - **Edit**: Enables editing and saving appraisals on the Vessel Crew List.
- **Crew List → Handover** (`/vessel/crew-list/handover`):
  - Enforced strictly by route (replacing the former Ship-user UI bypass and unchecked attachment endpoints).
  - **View**: Shows the Handover column and permits reading/downloading handover attachments.
  - **Create**: Permits uploading handover attachments.
  - **Delete**: Permits deleting handover attachments.
  - **Edit**: Greyed out in Access Control (handover attachments are upload/delete only; there is no in-place edit).
  - Archived planning rows are always read-only for handover uploads and deletes.
- **Crew List → Crew List archived** (`/vessel/crew-list/archived`, View-only with info icon):
  - **View**: Controls the **Show Archived** toggle on Vessel Crew List, reading archived vessel planning rows, editing Travel End Date on archived rows (when the role also holds Crew List or Planning Edit), and reading handover attachments on archived rows.
  - Create, Edit, and Delete are not used on this row (View-only).

### 1.3 Promotions (`Promotions`, `Promotions All`, Review Sections, and Promotion Checklist)
- **Promotions** (`/promotions`): Module-level View grant. Required for all Promotions reads and serves as the parent source for **Review section View** (A1–A4, Part B, Part C) and **all Promotion Checklist actions**.
- **Promotions All** (`/promotions/all`): Parent source for **Review section Create, Edit, and Delete** (A1–A4, Part B, Part C) and review-level deletion.
- **Promotion Review Sections (deny-only overrides in `adm_promotion_section_overrides`)**:
  - **A1 — Seafarer Information** (`promotion.part_a1`)
  - **A2 — Criteria Review** (`promotion.part_a2`)
  - **A3 — Training Needs** (`promotion.part_a3`)
  - **A4 — Comments & Notes** (`promotion.part_a4`)
  - **Part B — Approval** (`promotion.part_b`): Office-only; always blocked on the server for Ship logins.
  - **Part C — Execution** (`promotion.part_c`): Office-only; always blocked on the server for Ship logins.
- **Promotion Checklist Areas (deny-only overrides in `adm_promotion_section_overrides`, inheriting from `/promotions` View)**:
  - **Checklist** (`promotion.checklist`): Controls opening the Promotion Checklist modal and seeing the A2.5 / table checklist progress links.
  - **Completed & Attachments** (`promotion.checklist_completed`): Controls viewing/toggling the Completed checkbox and viewing/uploading/deleting checklist point attachments.
  - **Comments** (`promotion.checklist_comments`): Controls viewing, adding, editing own, and deleting own checklist comments. Pre-Stage-2 authorless comments remain read-only for everyone.
  - **Verify** (`promotion.checklist_verify`): Controls viewing verification badges/lines, verifying points (Create), and cancelling verifications (Delete).

---

## 2. Per-Screen Entry Rules

Every screen is governed strictly by its own Access Control row:

- **Appraisals Module vs. Vessel Crew List (dual-path entry):**
  - **Office Appraisals module (`/crewing/appraisals`):** Requires `Crewing` View + `Appraisals All` (View / Create / Edit / Delete as applicable), narrowed by any Appraisal section denials (Parts A–G).
  - **Vessel Crew List Appraisal (`/vessel/crew-list/appraisal`):** Requires `Vessel` View + `Crew List` View + `/vessel/crew-list/appraisal` (View / Create / Edit). Server endpoints check that the target seafarer is **currently On Board** one of the actor's assigned vessels on both create and update, refusing signed-off crew. `GET /api/v2/appraisals/check-rank-assignment` serves authorised appraisers on either path without requiring Admin Forms View.
  - **Dashboard:** `Dashboard` View continues to allow read-only appraisal list reads where needed for dashboard widgets.
- **Promotions (onboard-only vessel access, decoupled from Crew Database):**
  - All Promotions screens (table, review form, checklist) use Promotions-owned lookup endpoints gated by `Promotions` View rather than Crew Database or Admin endpoints. `GET /api/v2/promotions/reviews` also accepts `Dashboard` View for the dashboard chart and drill-down.
  - **Vessel (Ship) logins:** Restricted on the server to crew **currently On Board** one of the actor's assigned vessels (`is_current = true`, `assignment_type = 'OnBoard'`, not deleted, empty `sign_off_date`). Crew on leave and signed-off crew are excluded from a Ship user's Promotions list and refused on direct read/write. Ship logins are also blocked on the server from writing Part B (Approval), Part C (Execution), or advancing status to `approved` or `completed`.
  - **Backfill endpoint (`POST /api/v2/promotions/reviews/backfill`):** Restricted to Office logins holding `Admin` View + `Access Control` Edit.

---

## 3. Promotion Checklist Verification Rules

- **Login-tied provenance:** Every new verification is stamped on the server from the authenticated session (`master_users`) and current `crew_assignments` records — recording user UUID, login, user type, role, designation, vessel, seafarer assignment UUID, verifier assignment UUID, verifier crew UUID, onboard match status, tenure key, and UTC timestamp. Client-supplied provenance fields are ignored.
- **A4 Verifier Name (Ship vs. Office):**
  - **Ship logins (onboard-record dropdown):** `GET /api/v2/promotions/verifier-context/:reviewUuid` lists the crew members currently signed on in the login's position (designation) on that vessel.
    - **One holder onboard:** Pre-selected in the A4 dropdown; verifier tenure is that crew member's onboard assignment UUID.
    - **Two or more holders onboard (handover overlap):** Dropdown lists only those onboard holders; Verify stays disabled until a holder is selected. Each selected holder uses their own onboard assignment UUID as tenure, so both incoming and outgoing holders can verify and are counted separately without falling back to `no_match`.
    - **Zero holders onboard:** Falls back to a free-text name input and records the verification as `no_match` (`ship-no-match:<vesselUuid>`).
  - **Office logins:** Unchanged — no A4 box is shown, and the verifier name is taken directly from the login record.
- **Duplicate rule:**
  - Normally, one verification per assessment point per verifier tenure per seafarer assignment. A second attempt by the same login and same selected holder on the same point for the same assignment is refused with HTTP 409 Conflict.
  - **Strict no-match rule:** When a Ship verification resolves as `no_match`, it is refused with HTTP 409 if the same login already has **any** accepted verification on that point for the same seafarer assignment, regardless of its tenure key.
  - **Between contracts:** When the seafarer has no active OnBoard assignment, the server records an explicit `between_contracts` assignment marker, preventing the same login from double-verifying until a new contract sign-on creates a new assignment UUID.
- **Legacy verifications:** Pre-Stage-3 verifications (no `verifierUserUuid`) are not rewritten. They count toward checklist progress, cannot be cancelled, and display `Verified by: <name>, <rank>, <date> (i)` with `"Recorded before login tracking. Counts toward progress and cannot be cancelled."` in the info icon tooltip.
- **Cancelling verifications:** A user can cancel only their own non-legacy verifications from their current tenure (and requires Verify Delete permission). The cancel `×` icon sits inline on the same line directly after the verification text (and info icon when present).
- **Progress parity:** Browser (checklist A3, review form A2.5, promotions table) and server share the same progress calculation (`shared/v2/promotions/verificationUtils.ts`), using the rank group's configured minimum verifications per point and completion threshold percentage.

---

## 4. Safe Saves (Appraisals and Promotions)

- **Point-by-point merge and partial-save safety:**
  - Server write handlers (`enforceAndMergeAppraisalWrite`, `enforceAndMergePromotionWrite`) preserve stored values verbatim for any omitted or View-denied section and merge Promotion Checklist points individually (Completed, attachments, comments, verifications).
  - Non-editors of A2 have derived A2 fields ignored on the server, and the browser omits read-only sections on `PATCH` so saving one part cannot overwrite another part's data.
- **Stale-copy 409 Conflict (optimistic concurrency):**
  - Every Promotion Checklist `PATCH` sends `expectedChecklistVersion`. If another user saved a newer checklist version first, the server refuses the stale save with HTTP 409 (`"This checklist was changed by someone else — please reload."`), preserving the newer verifications and comments.
- **Locked reviews:**
  - Reviews with `isLockForm = true` (submitted, approved, completed) open strictly read-only in the Promotion Checklist UI (no Save button, all mutation controls disabled), and the server refuses checklist mutations with HTTP 403 (`"This promotion review is locked and its checklist cannot be edited."`).
- **Keep-open Save:**
  - Saving the Promotion Checklist keeps the modal open, refreshes local checklist state and `checklistVersion` from the server response, updates the React Query cache, clears dirty state, and displays a brief **Saved** toast. Closing is via `X`, which shows an in-app confirmation dialog if unsaved changes exist. (Promotion Review Form **Save Draft** already stays open and refreshes its queries.)

---

## 5. Production Bugs Fixed on `crew_sahil`

1. **Appraisals unchecked endpoints** (`2ebbead3a`, `586ee72bd`, `012e9b76c`): Appraisal list, detail, create, update, delete, and promotion-recommendation endpoints previously accepted any authenticated user without checking an Access Control row or vessel onboard scope. They now require either the office `Appraisals All` path or the vessel `/vessel/crew-list/appraisal` path (scoped strictly to currently onboard crew on both create and update), and block Part G writes from Ship logins.
2. **Vessel-user appraisal Add failure (Admin Forms dependency)** (`66f456b96`, `a82ceeea8`): Vessel users clicking Add Appraisal failed when their role lacked Admin Forms View because the rank-assignment check called an Admin Forms endpoint. Added `GET /api/v2/appraisals/check-rank-assignment` authorised for appraisers on either the office or vessel path and updated the Vessel Crew List flow to use it.
3. **Unchecked handover upload and delete** (`381d20e57`, `b5ee6cf5f`): `POST` and `DELETE` on `/api/v2/vessel/planning/:planUuid/attachments*` had no Access Control permission check, and the Handover column used a Ship-user UI bypass. Both UI and server now enforce route-based `/vessel/crew-list/handover` View/Create/Delete with vessel scoping and a read-only guard on archived rows.
4. **Unchecked vessel planning `PATCH`** (`6a4c0d970`): `PATCH /api/v2/vessel/planning/:planUuid` was authentication-only with no Access Control check. It now requires `Crew List` Edit or `Planning` Edit, plus `Crew List archived` View when editing Travel End Date on an archived row.
5. **Promotions empty list for vessel users since 20 October** (`f69a32bdc`, `b602811a5`, `18bc109f7`): Vessel users saw an empty Promotions list because the Promotions UI loaded candidates and context from Crew Database / Admin endpoints gated by Crew Database View and attachment guards. Added Promotions-owned lookup endpoints gated by `Promotions` View with onboard vessel scoping and switched the Promotions table, review form, and checklist to them.
6. **Promotions unchecked writes** (`92c646f8d`, `16f7d731a`): `POST`, `PATCH`, `DELETE` on `/api/v2/promotions/reviews*` and `POST /reviews/backfill` previously lacked Access Control enforcement and trusted client-supplied `auditUserUuid`. All endpoints now enforce `Promotions` / `Promotions All` and Stage 2 section/checklist permissions, derive actor identity strictly from the authenticated login, and restrict backfill to Office `Admin` View + `Access Control` Edit.
7. **Retroactive promotion execution on saving a completed review** (`54fabfeb7`): Saving an already-completed legacy promotion review that had no row in `promo_execution_ledger_v2` re-triggered `runCompletionHook` and retroactively promoted the seafarer. Rank propagation now runs only when a save actually transitions a review's status into `completed` in that request.
8. **Checklist saves blocked by legacy placeholder comments** (`df1e569c7`): Saving a checklist containing pre-Stage-2 authorless empty verification placeholder comments (no `verificationId`) triggered a false 403 illegal-comment-edit refusal. Server canonical comparison now tolerates legacy placeholder comments and no synthetic `verificationId` is injected on mount.
9. **Draft saves wiping other parts' notes** (`75abc8752`): Saving a draft in one part of the Promotion Review Form sent empty values for other parts' notes (`partANotes`, `partBNotes`, `partCNotes`) and read-only sections, overwriting stored notes. Draft saves now preserve existing notes for other parts and omit read-only sections from `PATCH` payloads.

---

## 6. Database Migrations `0294`–`0297`

| Migration | What It Does | Row Lookup Method | Seeds or Copies Permissions? | Audit History Entries |
|---|---|---|---|---|
| `0294_adm_appraisal_section_overrides.sql` | Creates `adm_appraisal_section_overrides` (deny-only overrides for `appraisal.part_a` through `appraisal.part_g`). Does not modify `adm_roleaccess_ac`. | Looks up legacy `appraisals all` and `ap …` section rows in `adm_menumaster_ac` by normalised `name` (legacy AP section rows had no distinct routes). | **Copies** existing stored View denials from legacy `AP …` section rows for active roles that have `Appraisals All` View = true (`updated_by_uuid = 'migration:0294'`). | **None** (flagged — no audit-history rows written). |
| `0295_add_crew_list_archived_menu.sql` | Inserts the `Crew List archived` menu row (`/vessel/crew-list/archived`) under `/vessel`. Fails fast if `/vessel` or `/vessel/crew-list` is not unique or if `/vessel/crew-list/archived` is already used by another UUID. | **Route-only** (`/vessel` with `parent_menu IS NULL`, `/vessel/crew-list`, `/vessel/crew-list/archived`). | **Seeds** `adm_roleaccess_ac` for `Crew List archived` only, copying each role's existing `Crew List` View (`cancreate`/`canedit`/`candelete` = false) so no role loses archived access on release. | **None** (flagged — no audit-history rows written). |
| `0296_seed_ship_handover_access.sql` | Preserves Ship-role Handover access on release once the Ship UI bypass is removed. Does not touch Office roles or any other menu rows. | **Route-only** (`/vessel/crew-list`, `/vessel/crew-list/handover`). | **Seeds** Handover View = true, Create = true, Edit = false, Delete = true for Ship/Vessel roles that hold `Crew List` View and currently have an all-false or missing Handover row. | **None** (flagged — no audit-history rows written). |
| `0297_adm_promotion_section_overrides.sql` | Creates `adm_promotion_section_overrides` (deny-only overrides for `promotion.part_a1`–`part_a4`, `part_b`, `part_c`, and the four checklist keys). Does not modify `adm_roleaccess_ac`. | **Route-only** (`/promotions`, `/promotions/criteria-review`, `/promotions/approval`, `/promotions/execution`). | **Copies** existing stored View denials from `/promotions/criteria-review` (to A1–A4), `/promotions/approval` (to Part B), and `/promotions/execution` (to Part C) for active roles with `/promotions` View = true (`updated_by_uuid = 'migration:0297'`). | **None** (flagged — no audit-history rows written). |

---

## 7. Pre-Release Checklist (Per Production Tenant)

Run the read-only production access-check script against **each production tenant database** before deployment. It executes inside a `REPEATABLE READ READ ONLY` transaction and makes no writes:

```bash
DATABASE_URL=<tenant-connection-string> node scripts/crew-database-production-access-check.mjs
```

- Exit code `0`: no review flags.
- Exit code `2`: `reviewRequired: true` — inspect flagged sections below before releasing.
- Exit code `1`: connection or schema error (incomplete report; no writes performed).
- If `stopRequired: true` (for example, `missingMenus` is non-empty), **stop and resolve the missing menu rows before deploying**.

### What to review in each report section

1. **Appraisals (`appraisalsAccess`)**
   - `missingMenus`: must be empty (`stopRequired` if not).
   - `crewingWithoutAppraisalsAll` and `editWithoutCreate`: confirm whether any office role needs `Appraisals All` View or Create ticked.
   - `copiedViewDenials`: verify the legacy `AP …` View denials that migration `0294` will copy into `adm_appraisal_section_overrides`.
   - `shipPartGServerBlocks`: confirm Ship roles are expected to be blocked from Part G on the server.
   - `vesselRolesLosingAppraisalColumn`, `vesselRolesLosingAdd`, `vesselRolesLosingSave`: for any listed vessel role that should keep the Appraisal column, Add, or Save/Submit on Vessel Crew List, tick **Vessel → Crew List → Appraisal** View / Create / Edit per tenant.
   - `authOnlyReadGapClosedCount` and `authOnlyPromoRecGapClosedCount`: confirm closure of former authentication-only reads.

2. **Vessel (`perScreenGuardAlignment.rolesLosingAccess` & `vesselRolesWithCrewListArchived`)**
   - `vesselPlanningPatch`: roles losing formerly unchecked `PATCH /api/v2/vessel/planning/:planUuid` (confirm only roles with `Crew List` Edit or `Planning` Edit should edit planning rows).
   - `vesselCrewListArchived`: roles with `Crew List` View that do not yet have `Crew List archived` View (migration `0295` seeds this automatically on release).
   - `vesselRolesWithCrewListArchived`: vessel roles that will retain archived crew-list visibility after migration `0295`; administrators can untick `Crew List archived` View after release for vessel roles that should not view archived crew.

3. **Handover (`perScreenGuardAlignment`)**
   - `shipRolesSeededByMigration0296`: Ship/Vessel roles whose all-false or missing Handover row will be seeded to View/Create/Delete = true by migration `0296`.
   - `vesselHandoverShip`: Ship roles with `Crew List` View currently lacking Handover View (covered by migration `0296` when their Handover row is all-false/missing; inspect any partially configured row).
   - `vesselHandoverOfficeAttachments`: Office roles with `Planning` or `Crew List` View that lack Handover View and will lose direct handover attachment access (Office roles are **not** auto-seeded by migration `0296`; tick Handover View/Create/Delete if needed).

4. **Promotions (`promotionsAccess`)**
   - `missingMenus`: must be empty (`stopRequired` if not).
   - `rolesLosingUncheckedRead`, `rolesLosingReviewCreate`, `rolesLosingReviewEdit`, `rolesLosingReviewDelete`: confirm closure of former unchecked Promotions API access and verify every intended Promotions user holds `Promotions` / `Promotions All`.
   - `shipRolesApprovedNarrowing`: confirm Ship roles are expected to see only currently On Board crew (no crew on leave) and be blocked from Part B/C writes.
   - `rolesLosingBackfill`: confirm only Office `Admin` View + `Access Control` Edit roles should run `POST /api/v2/promotions/reviews/backfill`.
   - `stage2LegacyDenialsCopied` and `stage2RolesVisibilityChanges`: verify the legacy View denials migration `0297` will copy from `/promotions/criteria-review`, `/promotions/approval`, and `/promotions/execution` so no role's visibility changes unexpectedly on release.

---

## 8. Known Open Items for the Development Team

1. **Completed-review lock enforcement on the server:** `isLockForm = true` currently locks Promotion Checklist mutations on the server (HTTP 403), but full server-side immutability of all review fields once a review reaches `completed` still needs to be enforced uniformly across `PATCH /api/v2/promotions/reviews/:reviewUuid`.
2. **Server-side calculation of A2 "Meets criterion":** Non-editors' derived A2 fields are ignored on the server, but A2 "Meets criterion" values are still calculated in the browser rather than computed authoritatively on the server.
3. **Client allow-by-default permission fallback:** Some frontend permission checks still default to allowed before or in the absence of loaded permission state; these should be tightened to fail closed consistently across modules.
4. **Unguarded `/api/v2/admin/*` read endpoints:** Several `/api/v2/admin/*` read endpoints remain authentication-only without an Access Control row check and should be audited and gated by their owning Admin screen or moved to module-owned lookup endpoints.
5. **Migration audit entries:** Migrations `0294`–`0297` copy or seed permissions directly in SQL without writing Access Control audit-history records. Decide whether future permission-seeding migrations should insert synthetic migration audit entries.
6. **Test database growth:** Isolated test schemas and retained test fixtures in `TEST_DATABASE_URL` can accumulate over time if interrupted runs skip teardown; add periodic cleanup or schema pruning for the test database.
7. **Misleading `"attachment"` 403 message on crew list endpoints:** Shared attachment-guard middleware (`attachmentAccess` / `attachmentAggregateAccess`) can return a generic `"attachment"`-worded 403 error message on crew list and aggregate JSON endpoints even when the caller is simply denied list/screen View.
