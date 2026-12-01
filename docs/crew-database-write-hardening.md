# Crew Database write hardening: Stage 1 and Stage 2 outline

## Release scope

Stage 1 uses existing rows and matching actions. It creates no menu rows,
grants, migrations or new medical-access policy. Part H is unchanged. Reads are
unchanged, including existing read shortcomings documented in
[the source inventory](crew-database-part-access-scope.md).

**Release dependency:** vessel-classified users lose **every Crew Database
mutation**, even when they have stored grants and even for their own vessel.
In particular, they cannot add, edit or remove doctor visits or their files
through Crew Database. The separately approved Vessel doctor-visit tab and its
own authorised route must ship in the same release if on-board recording is
needed. This task does not build that replacement. Other modules' independently
authorised workflows are not converted into Crew Database routes.

This work is after the frozen second release candidate
`073dcd36ff7f3e8a6a78e83d5295966ffe99fef7`; it does not silently extend that release.

## Stage 1 permission and route inventory

All paths in this table are relative to `/api/v2/crew-pool`. Add = Create,
change = Edit, remove/archive = Delete. Existing Office/bulk/form checks remain
additional requirements, not substitutes. A trusted persisted role and user
category are required; Ship/Vessel classification in either refuses writes.

| Existing row | Writes covered |
|---|---|
| Crew Database | POST `/crew`, `/crew/with-data`; PATCH `/crew/:crewUuid`, `/protected` for particulars; DELETE `/crew/:crewUuid`; POST `/crew/:crewUuid/unarchive`; PUT personal, address, family, next-of-kin; children and assignments POST/PATCH/DELETE; vessel-types sync; G1/G2 records and attachments |
| CP Dashboard | Changes to status, activity, availability and present rank; employment termination and sign-off operational changes. Mixed dashboard/particulars payloads need both affected Edit rights. |
| CP Travel ID Documents | Documents and visas: POST collection, PATCH/DELETE child; POST/DELETE child attachment |
| CP Training Certificates | Education, licences and training: POST collection, PATCH/DELETE child; licence archive/unarchive; POST/DELETE child attachment; D3 default-course additions need Create |
| CP Sea Service | Internal and external sea-service records and their attachments |
| CP Medical | Pre-joining medicals, doctor visits, their records and their attachments |
| Terminated | Reactivation retains its existing View/Edit and trusted-actor checks, in addition to the vessel prohibition |

For the child families, the concrete prefixes are:

```
/crew/:crewUuid/documents
/crew/:crewUuid/visas
/crew/:crewUuid/education
/crew/:crewUuid/licenses
/crew/:crewUuid/training
/crew/:crewUuid/sea-service
/crew/:crewUuid/medicals
/crew/:crewUuid/doctor-visits
/crew/:crewUuid/briefings
/crew/:crewUuid/debriefings
/crew/:crewUuid/children
/crew/:crewUuid/assignments
```

Attachment routes append `/:childUuid/attachments` (POST) or
`/:childUuid/attachments/:attUuid` (DELETE), for every family with attachments.
The checks resolve child → persisted crew and attachment → persisted child.
Changing a submitted owner/key cannot reparent a record. Sign-off also resolves
its submitted planning UUID back to the URL's crew member.

The distinct `/api/v2/briefings/submissions` and
`/api/v2/debriefings/submissions` write routes are covered too: creation,
Part A/office review, answers, section submission, signature addition,
replacement and removal. They retain the existing responsibility, signer,
witness, section ownership and freeze checks. A replacement signature requires
Create for its new file and Edit/Delete for the replaced content.

Bulk entry points:

* `/import/execute`: Crew Database Create, then Create for every populated
  family in the prepared import, before execution.
* `/import/attachments`: existing bulk View/Edit plus each matched family's
  Create; replacing a file additionally needs Edit/Delete. A complete dry-run
  permission/ownership pass precedes file persistence. Preview-only imports
  remain previews.
* `/transfer/recruitment`: existing Recruitment C3 checks, Crew Database
  Create, and Create for each populated family actually copied. Empty families
  do not require unrelated grants.
* Unclassified write paths fail closed. Read-like validation, inspection,
  conversion and report POSTs remain read-like; they do not persist crew data.

Ordinary mutations lock the persisted crew parent through the handler's
transaction. Singleton PUT is classified from persisted existence, not merely
its HTTP verb. A mixed update including soft deletion needs Delete before any
handler effect. A denial cannot be followed by a partial database commit.
Browser batch Save still consists of separate requests: this is not a new
whole-form transaction or a promise to undo previously successful requests.

## Read-only preflight and operator action

Run with the relevant tenant's database connection:

```
DATABASE_URL=<connection supplied securely> node scripts/crew-database-production-access-check.mjs
```

The extended `scripts/recruitment-production-access-check.mjs` CLI includes the
same Crew Database section. No flags beyond the database connection are needed.
Both queries and actor/grant inventory run inside an explicitly read-only
transaction. Exit 2 means review is required; exit 1 means the report could not
be completed. Neither means roles should be granted rights automatically.

Review:

1. Intended Add/Delete losses where the old screen relied on Edit.
2. Every vessel write closed, including medical/doctor-visit writes and bulk
   routes. Confirm the replacement Vessel workflow's release dependency.
3. A gain (including a new control for Create/Delete without former Edit),
   missing/ambiguous menu or grant: stop and investigate.
4. Unknown/missing historical actor pointers: investigate. Ordinary audit
   pointers are **unverified browser-supplied provenance**, not proof that a
   named person really performed the write. Lack of attribution is not proof
   that no one used the route.
5. Stage 2 conflicts are informational for this stage. Do not cap independent
   child grants by the Crew Database parent during Stage 1.

Development preflight, not production clearance:

* 81 stored action restrictions: 35 Office Delete narrowings on the five CP
  rows, plus 46 vessel-classified stored write actions closed.
* The seven affected Office roles are Crewing Executive, Crewing Manager,
  Crewing Support, DPA, Marine Superintendent, Marine Support Technical
  Suppport Crewing Support, and Technical Superintendent. Their CP Create/Edit
  remain; Delete must no longer be inferred from Edit.
* Stored vessel rights affected include Master and Vessel User 2–4. The
  prohibition also covers vessel actors with no rights or contradictory
  Office/Ship identity categories.
* Zero gains, zero missing menu rows and zero duplicate-grant stop flags.
* 95 proposed Stage 2 parent/child conflicts; 18 table-level findings of
  records without a usable historical actor pointer in this snapshot.

Development holds dummy/configuration data. **Production has not been queried.**
The operator must run and review this report per tenant before release.

## Vessel reads: unchanged source-call inventory

This is a code-path inventory, not production traffic measurement.
Existing Crew Database View, trusted-category, current-on-board vessel scope,
bulk and operational-form read guards still apply as before; listing a call
does not claim that every vessel actor passes it.

| Screen / source | Crew Database reads it can issue |
|---|---|
| Vessel page crew-list eye icon (`VesselModule_v2` → `CrewInfoForm_v2`) | Opens the same full profile dialog, not a separate restricted medical/profile implementation: crew list, `/crew/:uuid/profile`, `/crew/:uuid/dashboard`, and the shared form's part reads below |
| Crew Database / Terminated lists | `/crew`, `/crew/search`, `/crew/on-board`, `/crew/for-transfer`, `/crew/terminated`, `/crew/reactivated`; by-employee lookup and dashboard lookups; all-dashboard/rank-date summary calls used by the list/dashboard |
| Shared profile Parts A–B | By-ID/by-employee core/profile/dashboard; vessel-type applications; personal, address, family, children, next-of-kin; assignments, current/history; dashboard experience/ship-type summaries and master dropdown reads |
| Shared profile C1/C2 | Document/visa lists and attachment lists/downloads |
| Shared profile D1–D3 | Education/licence/training lists and attachment lists/downloads; course/default-requirement master reads |
| Shared profile E1/E2 | Sea-service lists, by-type/experience totals, attachments/downloads |
| Shared profile F1/F2 | Pre-joining medical/doctor-visit lists, fitness data and attachments/downloads. The full profile currently includes medical content: no new clinical read boundary is claimed here. |
| Shared profile G1/G2 | Briefing/debriefing rows and attachments; submission lists/detail, pinned structure, signature reads where existing Office/responsibility rules permit |
| Training Matrix crew link / deployment surfaces | Opens the same Crew Database profile at D3; compliance readers consume the persisted certificate evidence through their own module routes/guards |
| Bulk tooling | Existing templates, validation, name-match inspection/report, attachment preview/converter reads; existing bulk guards remain |

The full concrete route spellings, aliases and prior guard distinctions are
retained in [the source inventory](crew-database-part-access-scope.md), sections
on route inventory and other readers. Read restrictions must be designed
separately, including immutable form/PDF copies, assistant documents, exports
and other modules' copied facts. Recommendation: scope that follow-on read
boundary explicitly; do not silently remove historical form content.

## Browser-supplied actor inventory: report only

Stage 1 authenticates **authority**, but does not make the old audit values
server-verified. These remain a separate authorship-hardening task:

* Crew core create/aggregate create/update/protected update accept the ordinary
  insert/update audit columns and/or `auditUserUuid`.
* Personal, address, family, children, next-of-kin and vessel-type writes use
  submitted audit fields.
* Document, visa, education, licence, training, sea-service, medical,
  doctor-visit, G1/G2 row and assignment create/update writes accept audit
  fields through their schemas or the controllers' `auditUserUuid`.
* Attachment creation for those families accepts submitted upload/audit
  identity (`uploadedByUuid`, created/updated audit fields where exposed).
  Their removal/archive paths do not thereby gain a verified remover stamp.
* Spreadsheet import, attachment ZIP import and Recruitment transfer accept
  submitted audit/upload identity through their input/options.
* Sign-off accepts submitted `auditUserUuid` through its operational payload.
* **Termination** explicitly reads `submittedByUserId`, `submittedByName` and
  `submittedByRole` from the request; it also uses that submitted user ID as
  `auditUserUuid`. They are not made trustworthy by the new permission check.
* Ordinary soft-delete/archive operations may retain an earlier updater or no
  actor; do not describe that as verified removal provenance.

Exceptions already independently server-verified are not downgraded:
reactivation resolves its actor; configurable G-form section/signature services
capture their authenticated submitter/signer/witness facts; Part H retains its
own verified authorship and retained-history rules. This task does not rewrite
legacy actors or change those systems.

## Stage 2 outline only: no transition implemented

Office users granted Vessel → Onboard Medical View may read the same clinical
records there. Once the Medical split is implemented, they must **also** hold
“F — Clinical details” View. This is a Stage 2 requirement only; it is not
enforced or configured in Stage 1 or the present Onboard Medical parity change.

| Existing row / content | Proposed part row / inheritance |
|---|---|
| CP Dashboard | A — Dashboard; deny-only cap of Crew Database for each action |
| Core Crew Database particulars | B — Particulars; default inherited, no new independent allowance |
| CP Travel ID Documents | C — Travel & ID documents |
| CP Training Certificates | D — Training & certificates |
| CP Sea Service | E — Sea service |
| CP Medical | F — Fitness & expiry and F — Clinical details |
| Existing Crew Database G rights plus form responsibilities | G — Briefing & debriefing; form responsibility/signature/freeze checks remain |
| Internal Comments / Internal Actions | **H unchanged**; not folded into new inheritance |
| Terminated | Keep separate existing operational policy; not a new part allowance |

Each CP action would become an explicit denial only if its current effective
action is false. Where true, inherit only if the parent also permits that
action. Do **not** simply delete old rows or OR grants into the parent.

Current development conflicts: External 1, 3, 4 and 5 have independent CP
actions beyond their parent; Top Management - View has CP writes beyond its
View-only parent. These total 95 action conflicts. A parent cap would lose
those child rights; expanding the parent to avoid that could gain other
rights. A strictly lossless automatic conversion is therefore impossible
under a single parent cap for these roles.

Recommended transition: per-tenant read-only effective-rights snapshot and
old/new comparison; require an owner decision for every conflict; keep old
evaluation until resolved; migrate explicit denials and switch atomically only
when the comparison has neither gains nor unapproved losses. Initially both
F rows must reproduce **today's effective CP Medical rights**, not a newly
chosen business policy. Release notes must ask each client to review clinical
details access. No such rights are changed in Stage 1.

A lossless compatibility option is to **retain the existing CP resource keys
as the inheritance sources** for C, D, E and the two F rows, rather than
immediately substituting Crew Database as their parent. New part controls
would only deny from those existing CP bits; B/G use Crew Database, H keeps
its own sources, and every existing additional guard stays. With no new
denials, this preserves each role's Stage 1 write entitlement without adding
parent grants. Retain the old CP resources until the operator approves any
later move to a single Crew Database parent. Recommend this compatibility
option if strict zero-change migration is required; do not silently introduce
per-role positive exceptions to a supposedly pure single-parent model.
Read-boundary changes still need their separately approved assessment.

### Medical field partition from the actual schema

Every column below belongs to exactly one proposed disclosure row for its
table. Cross-references remain internal join keys; permission on one row must
not expose the other row's values or files. Attachment metadata and bytes are
clinical, not a way around the split.

| Table | F — Fitness & expiry | F — Clinical details |
|---|---|---|
| `crew_pre_joining_medicals` | `id`, `med_uuid`, `crew_uuid`, `vessel_uuid`, `vessel_name`, `examination_date`, `fit_for_duty`, `expiry_date`, `sort_order`, `created_at`, `updated_at`, `created_by_uuid`, `updated_by_uuid`, `is_deleted`, `is_sync` | `attachment_ref`, `bp`, `weight`, `any_medication_prescribed`, `clinic_hospital` |
| `crew_doctor_visits` | None | `id`, `visit_uuid`, `crew_uuid`, `attachment_ref`, `vessel`, `port`, `visit_date`, `doctor_name`, `clinic_hospital`, `reason`, `doctor_comments`, `diagnosis`, `treatment`, `follow_up_date`, `sort_order`, `created_at`, `updated_at`, `created_by_uuid`, `updated_by_uuid`, `is_deleted`, `is_sync` |
| `crew_medical_attachments` | None | `id`, `att_uuid`, `med_uuid`, `file_name`, `file_type`, `file_size`, `file_path`, `file_data`, `uploaded_by_uuid`, `sort_order`, `created_at`, `updated_at`, `created_by_uuid`, `updated_by_uuid`, `is_deleted`, `is_sync` |
| `crew_doctor_visits_attachments` | None | `id`, `att_uuid`, `visit_uuid`, `file_name`, `file_type`, `file_size`, `file_path`, `file_data`, `uploaded_by_uuid`, `sort_order`, `created_at`, `updated_at`, `created_by_uuid`, `updated_by_uuid`, `is_deleted`, `is_sync` |

## Verification

Closing results must come from the unchanged normal full `npm test`, its named
baseline and full-run manifest verifiers, plus a compiler run at final HEAD.
Focused tests are diagnostic evidence, not replacements for those gates.
The closing chat records exact outputs, final HEAD, changed files, backend
start time and the before/after development fingerprint comparison.

The preliminary full run produced 3,393 passed / 166 failed / 67 pending.
Its five new failures were diagnosed rather than added to the baseline:
the retired `/assign` spelling returned 403 instead of its permanent 404,
and four reactivation tests exposed the unnecessary second transaction around
an already guarded controller. The retired route is now permanently rejected
without dispatching a handler. Reactivation retains its original authentication,
Terminated View/Edit, trusted actor and single locked transaction, with the
new vessel prohibition added to that controller's own pre-write check.
Its existing assertions are retained, including 401 for unauthenticated
requests and no transaction when authority is missing.

Two existing known failures in the canonical assignment suite still use an
unresolved synthetic JWT identity. They are not treated as proof of an
authorised workflow; the new isolated action/ownership and real-controller
tests use persisted fixture identities and grants. No baseline name or ceiling
was added or widened.

## Changed files

| File | Change |
|---|---|
| `shared/crew-write-policy.mjs` | Existing resource/family crosswalk, singleton list and vessel/read-like classification |
| `shared/crew-write-policy.d.mts` | Types for the shared policy |
| `server/v2/crew-pool/middleware/writeAccess.ts` | Matching-action, persisted ownership and request-transaction boundary |
| `server/v2/crew-pool/middleware/writeDbScope.ts` | Crew-write-only transaction context |
| `server/v2/crew-pool/middleware/formWriteAccess.ts` | Separate G-form mutation boundary, including signature replacement |
| `server/v2/db.ts` | Reuse the guarded transaction only inside a Crew write context; other callers unchanged |
| `server/v2/crew-pool/routes.ts` | Mount write checks before controllers/file handling; leave reads intact |
| `server/v2/briefings/routes.ts` | Apply existing Crew Database actions and vessel prohibition to standard Briefing writes |
| `server/v2/debriefings/routes.ts` | Apply the equivalent Debriefing boundary |
| `server/v2/crew-pool/controllers/crewImportController.ts` | Authorise populated import families and preflight all ZIP file actions |
| `server/v2/crew-pool/controllers/crewTransferController.ts` | Require Create for core and populated copied families |
| `server/v2/crew-pool/controllers/crewReactivationController.ts` | Add the vessel write prohibition to its existing pre-transaction authority check, retaining its single locked transaction |
| `server/v2/crew-pool/services/crewImportService.ts` | Run supplied family authorisation after preparation, before persistence |
| `server/v2/crew-pool/services/crewAttachmentImportService.ts` | Expose matched persisted owners/replacements to pre-write authorisation |
| `server/v2/crew-pool/services/crewTransferService.ts` | Expose populated copy-family permissions before starting transfer writes |
| `client/src/modules/crew-pool/CrewInfoForm_v2.tsx` | Match Add/Edit/Delete/file/photo/default-course controls; prevent forbidden licence-upgrade staging and vessel writes |
| `client/src/modules/crew-pool/CrewPoolModule_v2.tsx` | Hide vessel write controls while preserving list/read access |
| `client/src/modules/crew-pool/crewControlRights.tsx` | Apply row-aware Create/Edit/Delete caps without disabling attachment reading |
| `client/src/modules/crew-pool/components/CrewConfiguredFormRenderer.tsx` | Supply existing Crew Database actions to the G-form host |
| `client/src/modules/crew-pool/components/BriefingLiveSubmissionHost.tsx` | Use the Crew-specific renderer host |
| `client/src/modules/crew-pool/components/DebriefingLiveSubmissionHost.tsx` | Use the Crew-specific renderer host |
| `client/src/components/configured-form/ConfiguredFormRenderer.tsx` | Optional Crew-only answer/signature action caps; unchanged defaults for other hosts |
| `scripts/crew-database-production-access-check.mjs` | Standalone read-only grant, writer, vessel-loss and compatibility report |
| `scripts/crew-database-production-access-check.d.mts` | Report helper declarations |
| `scripts/recruitment-production-access-check.mjs` | Include the Crew Database report in the existing operator command |
| `tests/integration/crew-write-access.test.ts` | Isolated action, ownership, vessel, photo, G-route and real certificate/compliance checks |
| `tests/integration/crew-write-browser.test.ts` | Real-screen Edit-only document controls and refused direct writes |
| `tests/unit/crew-write-controls.test.tsx` | Row-control and preflight comparison tests |
| `tests/unit/crew-reactivation.test.ts` | Prove vessel denial even with stored reactivation grants, retaining the existing authority/actor/transaction assertions |
| `docs/production-checklist.md` | Require tenant report review and coordinated Vessel doctor-visit release |
| `docs/crew-database-write-hardening.md` | Scope, route/read/actor inventories, Stage 2 outline and reviewable file list |
