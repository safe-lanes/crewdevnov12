# Crew Database per-part access — read-only assessment

## Per-screen access design rule (recorded 08-Dec-2026)

Each screen is governed only by its own Access Control row. A denial on a Crew
Database part controls the Crew Database screen and the exports, PDFs, reports
and assistant answers produced from it. It never narrows another module's screen
that has its own row (for example Vessel → Crew List, Training Matrix, Planning,
operational Company Forms). Separately, any path that returns data without
checking any Access Control row is a leak and must be closed under the row that
naturally owns it.

### Completed per-screen guard alignment (08-Dec-2026)

All six cross-module paths that previously used borrowed guards have been
updated in one atomic change per path to check their own Access Control rows:

1. **Vessel → Doctor Visits (office access)**
   (`GET /api/v2/vessel/:vesselUuid/onboard-medical*`) — removed the borrowed
   Crew Database F2 View check; office access now checks **Vessel → Doctor
   Visits** (`Onboard Medical`) View plus **Vessel** View. The Access Control
   info icon for **Vessel → Doctor Visits** now states: *"Shows onboard
   clinical visit records."*
2. **Training Needs feed** (`GET /api/v2/training-needs`) — added
   `requirePermission("Training", "view")` (**Training & Ret. → Training**) and
   removed the borrowed Recruitment B7/Part A filter; keeps `Recruited`-only
   selection and shows candidate name and rank under **Training** View.
3. **Vessel crew-list export** (`GET /api/v2/vessel/:vesselUuid/crew-list-export`)
   — added `requirePermission("Crew List", "view")` (**Vessel → Crew List**)
   and removed the borrowed Crew Database Part B mask. **This restores current
   production behaviour, not widening**: DOB, gender and place of birth were
   hidden only by unreleased Part B work on `crew_sahil`, and vessel users
   legitimately need DOB and place of birth in crew-list exports for port-entry
   crew lists.
4. **Vessel Officer Matrix** (`GET /api/v2/vessel/officer-matrix/:crewUuid`) —
   added `requirePermission("Officer Matrix", "view")` (**Vessel → Officer
   Matrix**) and removed the borrowed Crew Database Part B mask on English
   proficiency. **This restores current production behaviour, not widening.**
5. **Vessel Planning compliance matrix**
   (`GET /api/v2/vessel/compliance/matrix/:vesselUuid`,
   `POST /api/v2/vessel/compliance/matrix/:vesselUuid/simulated`) — added
   `requirePermission("Planning", "view")` (**Vessel → Planning**) and removed
   the borrowed Crew Database Part B mask on English proficiency. **This
   restores current production behaviour, not widening.**
6. **Rotation compliance filter**
   (`POST /api/v2/rotation/crew/compliance-filter` via
   `evaluateBatchCompliance`) — added `requirePermission("Plan", "view")`
   (**Rotation → Plan**) and removed the borrowed Crew Database Part B mask and
   obsolete `Restricted:` 403 branch. **This restores current production
   behaviour, not widening**, and ensures Vessel Planning and Rotation reach
   identical compliance results for the same seafarer and role, including when
   Crew Database Part B View is denied.

Run `node scripts/crew-database-production-access-check.mjs` per tenant and
review `perScreenGuardAlignment` before deployment: it lists every role losing
access on these six paths and every office role holding **Doctor Visits**
(`Onboard Medical`) View without **CP Medical** View.

## Part G implementation — approved live-form read narrowing (03-Dec-2026)

G1/G2 live-form reads now require G View, inherited from Crew Database.
The approved exception to zero losses is **External 4**, with stored Office
users **Nilesh (18)** and **SDSD Team (19)**: they lose direct live briefing and
debriefing submission lists, submission details (including recorded answers,
signatures and history), and creation-resolution reads. Their role has no Crew
Database View. No grants or stored form originals are changed.

Company Forms keeps its independent operational grants, assignment/vessel scope,
signing and lifecycle rules. G narrows its Crew Database G3 doorway only. The
thirteen Ship configurations with Forms View but no Crew Database View and the
fourteen with Fill in but not both Crew Database Create/Edit retain their
operational authority. See `crew-briefing-stage-two-release.md` for rollout.

**Assessed HEAD: `3658bb93a2d9b97bc1e0ab95c101a3665d189733`.**
Prepared 30-Nov-2026. Source inspection only: no product implementation,
permission changes, migrations, write probes, production queries or test runs.
Line references refer to this HEAD. This report answers the seven requested
questions; recommendations below are not authority to build them.

The Crew Database is a live record, edited in no fixed order. **Do not add
Submit, section submission snapshots or submission history.** Existing
Briefing/Debriefing forms have their own lifecycle; do not remove or replicate
that lifecycle merely because the containing crew record is live. Part H
continues to use its existing two independent permission rows.

## Findings in brief

1. Five existing `CP …` rows hide parts and gate some screen controls, but do
   **not** enforce those parts' ordinary API actions. Part B and G have no
   dedicated row mapping. The Training row also has a real server-side
   consumer in the assistant service; it is not safe to retire it blindly.
2. Most ordinary crew GETs enforce **Crew Database View**, a trusted
   Office/Ship category and current onboard vessel scope for Ship users.
   They do **not** enforce the five part rows. This is broader than file
   streaming: the attachment middleware also guards ordinary crew GETs.
3. Most ordinary POST/PUT/PATCH/DELETE routes enforce **authentication and
   input/business rules only**, not matching menu actions or Ship scope.
   A valid Ship user, or another authenticated role without the relevant
   rights, can directly reach those writes. This is a source finding, not a
   destructive test performed on development data.
4. A deny-only part model alone cannot honestly promise both unchanged
   access and no widening: old child grants are independent, and Add/Delete
   screen controls commonly follow **Edit**, not Create/Delete. A per-role
   compatibility assessment is required before any migration/enforcement.
5. A denied part must also be withheld from summaries, exports, reports,
   vessel planning, training compliance, assistant answers and form system
   fields. Hiding a tab does not provide confidentiality.

## 1. What the existing Access Control rows do

### Existing rows and screen behavior

`migrations/0103_add_crew_pool_section_menus.sql:5–31` creates five siblings
under **Crew Pool**, with the internal names below and friendly display
labels. That historical migration granted all four actions to roles lacking
a grant row at that time; it does not prove today's tenant grants.

| Existing row / internal name | What it controls today | Ordinary crew API enforcement |
| --- | --- | --- |
| Dashboard / `CP Dashboard` | Part A navigation/rendering via View; dashboard edit/termination-related controls use Edit, with a separate Terminated reactivation rule. | No CP Dashboard View/Create/Edit/Delete check on dashboard/core routes. Crew Database GET guard applies instead. |
| Travel & ID Documents / `CP Travel ID Documents` | Part C visibility and Add/Delete/manage controls via Edit. It is not four-action UI enforcement. | No corresponding CP action check on document/visa reads or mutations. |
| Training & Certificates / `CP Training Certificates` | Part D visibility and Add/Delete/manage controls via Edit; D3 default-training master/requirement queries are enabled through D View and saving defaults through D Edit. | No corresponding CP action check on ordinary licence/training/education routes. **Exception: assistant documents data area requires this row's View**, described below. |
| Sea Service / `CP Sea Service` | Part E visibility and Add/Delete/manage controls via Edit. | No CP action check on sea-service reads, totals or mutations. |
| Medical / `CP Medical` | Part F visibility and Add/Delete/manage controls via Edit. | No CP action check on medical/doctor-visit/fitness reads or mutations. |
| Crew Database | Actual Crew Pool sidebar page, list actions and form-level editing/photo controls. | View guards most crew reads and raw files; imports/converters also use explicit actions. It is not a general mutation guard. |
| Terminated | Separate sidebar/list screen, edit/reactivation presentation. | Reactivation explicitly needs Terminated View/Edit; matching list also encounters Crew Database View middleware. Crew Match needs both rows' View. |
| Internal Comments / Internal Actions | Part H visibility for Office users; independent action permissions. | Real server enforcement, including Office identity and matching View/action. Leave unchanged. |
| Part B Seafarers' Particulars / Part G Brief & Debrief | No dedicated permission-menu mapping (`null`); section helper returns true. B inputs/photo/core controls also use Crew Database Edit in places. G row actions use the unconditionally true section helper. | No B/G deny-only resource enforcement exists. Separate G form services have their own guards, §2. |

**Exact client references:** `client/src/modules/crew-pool/CrewInfoForm_v2.tsx`
`980–989` obtains permissions; `1061–1085` maps A–G and implements View/Edit
helpers; `1072–1073` special-cases H; `1090–1102` reactivation, core Edit and D3;
`1116–1129` lists/filters parts; `5182–5399` C controls, `5441–5921` D,
`5975–6618` E, `6664–6924` F, `6970–7273` G; `10140–10305` renders parts.
Empty permission arrays currently make the A–G helpers return true. This is
presentation fallback, not a server grant.

`CrewPoolSideBar.tsx:12–23,39` has only **Crew Database** and **Terminated**,
not five separate part pages. `CrewPoolModule_v2.tsx:136,1554,1594` maps sidebar
visibility and Create. Do not describe the five CP rows as functioning
standalone sidebar destinations merely because their menu records have URLs.

**Assistant exception:** `server/v2/assistant/services/assistantDataService.ts`
`38–43,71–96` maps the documents area to `CP Training Certificates` and loads
its View/Edit decisions. Its signed-service identity, Office/allowlisted-role
and data-area checks are described at `1–12`; execution receives effective
area checks at `193–205`. The relevant public operation is
`POST /api/v2/assistant/execute`, not ordinary crew CRUD. Preserve this
dependency when replacing old rows; do not create an unguarded alias.

## 2. Current server enforcement — route inventory

### Shared guards and what “authentication only” means

- `server/index.ts:93–96` installs tenant context and authentication before
  application routes. The ordinary production routes below are **not
  anonymous**. Development's separately guarded anonymous bypass is not
  production authentication; it does not create a production grant.
- `server/routes.ts:82–85,133–136` mounts crew-internal, crew-pool and the
  separate operational form routers.
- `server/v2/crew-pool/routes.ts:29–32` installs attachment, JSON-redaction
  and aggregate guards. Their names do **not** mean “files only.”
- `server/v2/shared/attachmentAccess.ts:74–90`: re-resolve persisted role and
  master-user category; require both to be Office/Sail Admin or Ship/Vessel;
  require exactly one active-menu, nondeleted **Crew Database View** grant.
  No CP part grant is consulted.
- Same file `41–71,93–114`: resolve persisted subject/attachment owner and
  nondeleted crew; Ship access uses trusted vessel membership and a current,
  nondeleted **OnBoard** assignment with no sign-off. Historical, cancelled
  or merely planned assignments do not confer this access.
- Same file `133–151`: this applies to GET/HEAD for
  `/crew/:crewUuid/...`, employee-number lookups, and known raw-file paths.
  It **returns immediately for mutation verbs**.
- `attachmentAggregateAccess.ts:6–10`: GET/HEAD `/crew`, `/crew/enriched`,
  `/crew/details`, `/crew/reactivated` requires the same module View.
  Ship rows are filtered through subject authorization.
  `attachmentJsonAccess.ts:32–65` does this response filtering row by row,
  after the query. A future implementation should use database predicates,
  not copy this per-row pattern into new collection checks.
- `attachmentJsonAccess.ts:9–28` strips inline file bytes/internal paths from
  GET JSON. It does not remove private medical fields, deny an update, or
  implement per-part permissions.

In the inventory, **R** means those shared read guards (including Ship
scope); **A** means global tenant/authentication plus schema/business checks
but **no matching menu action, CP part check or general Ship scope guard**.
Business ownership/existence checks are not action authorization. All paths
in the next table start with **`/api/v2/crew-pool`**. These are all route
families in that router, not only the paths used by visible buttons.

| Routes, methods and source lines in `server/v2/crew-pool/routes.ts` | Current checks |
| --- | --- |
| GET `/crew`, `/crew/enriched`, `/crew/details` (`40–42`) | R aggregate guard. Includes query variants such as terminated/all view; no part projection. |
| POST `/crew`, `/crew/with-data` (`43–44`) | A. Multi-part creation accepts related data without per-part action inventory. |
| GET `/crew/by-emp-no/:empNo`, `/crew/by-emp-no/:empNo/dashboard`, `/crew/:crewUuid`, `/crew/:crewUuid/profile`, `/crew/:crewUuid/dashboard` (`45–49`) | R; full profile/dashboard are not filtered by CP part View. |
| PATCH `/crew/:crewUuid`, `/crew/:crewUuid/protected`; DELETE `/crew/:crewUuid`; POST `/crew/:crewUuid/unarchive`, `/crew/:crewUuid/terminations` (`50–54`) | A. “Protected” applies business update protection, not Access Control. |
| POST `/dashboard/ranks-as-of` (`59`) | A read-like POST; not matched by GET middleware, no CP Dashboard action check. |
| GET `/crew/:crewUuid/assignments`, `/assignments/current`, `/assignments/history` (`64–66`) | R. |
| POST `/crew/:crewUuid/assignments`, `/crew/:crewUuid/sign-off`; PATCH/DELETE `/crew/:crewUuid/assignments/:assignUuid` (`67–70`) | A; vessel UUID validity is not actor vessel scope or menu authority. |
| GET `/vessels/:vesselUuid/crew` (`75`) | A: outside the protected `/crew/...` pattern; no actor vessel-scope check in its controller. |
| GET/PUT `/crew/:crewUuid/vessel-types` (`80–81`) | GET R; PUT A. |
| GET/PUT `/crew/:crewUuid/personal`, `/crew/:crewUuid/address` (`86–89`) | GET R; PUT A. |
| GET/PUT `/crew/:crewUuid/family`; GET/POST `/crew/:crewUuid/children`; PATCH/DELETE `/crew/:crewUuid/children/:childUuid`; GET/PUT `/crew/:crewUuid/next-of-kin` (`94–101`) | GET R; every mutation A. |
| GET/POST `/crew/:crewUuid/documents`; PATCH/DELETE `/crew/:crewUuid/documents/:docUuid`; POST `/crew/:crewUuid/documents/:docUuid/attachments`; DELETE `/crew/:crewUuid/documents/:docUuid/attachments/:attUuid` (`106–111`) | GET R; every mutation A, including file addition/removal. |
| GET `/crew/:crewUuid/visas`, `/visas/expiring`; POST `/crew/:crewUuid/visas`; PATCH/DELETE `/crew/:crewUuid/visas/:visaUuid`; POST/DELETE its attachments (`116–122`) | GET R; every mutation A. Attachment suffix is `/attachments` for POST and `/attachments/:attUuid` for DELETE. |
| GET/POST `/crew/:crewUuid/education`; PATCH/DELETE `/crew/:crewUuid/education/:eduUuid`; POST/DELETE its attachments (`127–132`) | GET R; every mutation A; same attachment suffixes. |
| GET `/crew/:crewUuid/licenses`, `/licenses/expiring`; POST `/crew/:crewUuid/licenses`; PATCH/DELETE `/crew/:crewUuid/licenses/:licUuid`; PATCH its `/archive`, `/unarchive`; POST/DELETE its attachments (`137–145`) | GET R; every mutation A. Archive/unarchive are not protected by Delete/Edit checks. |
| GET `/crew/:crewUuid/training`, `/training/expiring`; POST `/crew/:crewUuid/training`; PATCH/DELETE `/crew/:crewUuid/training/:trainUuid`; POST/DELETE its attachments (`150–156`) | GET R; every mutation A. |
| GET `/crew/:crewUuid/sea-service`, `/sea-service/by-type`, `/sea-service/experience`; POST `/crew/:crewUuid/sea-service`; PATCH/DELETE `/crew/:crewUuid/sea-service/:seaUuid`; POST/DELETE its attachments (`161–168`) | GET R; every mutation A, including derived experience reads having no CP Sea Service View check. |
| GET `/crew/:crewUuid/medicals`, `/medicals/fitness-status`, `/medicals/all`; POST `/crew/:crewUuid/medicals`; PATCH/DELETE `/crew/:crewUuid/medicals/:medUuid`; POST/DELETE its attachments (`173–180`) | GET R; every mutation A. Fitness status is not a medically minimised safe alias; see §5. |
| GET/POST `/crew/:crewUuid/doctor-visits`; PATCH/DELETE `/crew/:crewUuid/doctor-visits/:visitUuid`; POST/DELETE its attachments (`185–190`) | GET R; every mutation A. |
| GET `/crew/:crewUuid/briefings`, `/briefings/all`; POST `/crew/:crewUuid/briefings`; PATCH/DELETE `/crew/:crewUuid/briefings/:briefingUuid`; POST/DELETE its attachments (`195–201`) | GET R; every ordinary G1 record mutation A. These are not the separate form-answer endpoints below. |
| GET/POST `/crew/:crewUuid/debriefings`; PATCH/DELETE `/crew/:crewUuid/debriefings/:debriefingUuid`; POST/DELETE its attachments (`207–212`) | GET R; every ordinary G2 record mutation A. |
| GET `/briefing-attachments/:attUuid/raw`, `/debriefing-attachments/:attUuid/raw` (`202,213`); GET `/{documents,visas,education,licenses,training,sea-service,medical,doctor-visits}/attachments/:attUuid/raw` (`218–225`) | R using persisted attachment → parent → crew. Singular `medical` is intentional. No per-part grant. |
| POST `/transfer/recruitment`; GET `/transfer/recruitment/:recCanUuid/check-duplicate`; POST `/transfer/validate` (`230–232`) | Transfer explicitly requires candidate C3 View/Edit before the transfer; check-duplicate and validate lack equivalent route-level rights. See `crewTransferController.ts:9–21,45–75`. These are candidate-origin operations, not a crew-part grant. |
| GET `/crew/reactivated`; POST `/crew/:crewUuid/reactivate` (`34–35`) | Controller additionally resolves trusted actor and Terminated View, plus Edit for POST (`crewReactivationController.ts:16–34,51–61`). GET also encounters R aggregate guard. |
| GET `/import/template`; POST `/import/validate`, `/import/execute` (`246–248`) | Explicit Crew Database View **and Create**, trusted Office-only, before binary parser. |
| POST `/import/attachments` (`249`) | Explicit Crew Database View **and Edit**, trusted Office/Ship category; per-crew readable-subject filtering in import helpers. Not CP per-family authorization. |
| GET `/attachment-converter/profiles`; POST `/attachment-converter/analyze`, `/attachment-converter/convert` (`258–260`) | Explicit Crew Database View, trusted Office/Ship category; converter/import subject helpers do not confer part action rights. Conversion is a read/export operation, not an unguarded profile mutation. |
| GET `/crew-name-match/template`; POST `/crew-name-match/inspect`, `/crew-name-match/report` | Router `33`; `crewNameMatchController.ts:22–51,82–94,106–122`: trusted Office/Ship, both Crew Database **and Terminated View**, Ship vessel filter; documented anonymous-development exception only. No CP part permissions. |

**Controller evidence for A, beyond missing router middleware:**
`crewMembersController.ts:108–155,211–258`;
`crewPersonalController.ts:23–33,61–71`;
`crewFamilyController.ts:24–34,62–113`;
`crewDocumentsController.ts:80–116,148–177`;
`crewVisasController.ts:75–111`;
`crewLicensesController.ts:82–115,212–235`;
`crewTrainingController.ts:82–118`;
`crewSeaServiceController.ts:94–125`;
`crewMedicalController.ts:80–116,226–264`;
`crewBriefingController.ts:80–109,218–227`;
`crewVesselTypesController.ts:18–33`;
`crewAssignmentsController.ts:65–73,96–108,132–161`.
These parse input/call services, not a shared permission gate.
`crewMedicalController.ts:105–107` prevents a supplied crew UUID from changing
record ownership; it does not check the actor can edit that record.
Several update/delete paths use the child UUID without an authorization lookup
through its persisted parent. A future guard must not trust the URL crew UUID.
File persistence can begin in these unguarded mutation handlers, e.g.
`crewMedicalController.ts:35–50,148–173`; authorization must precede it.

### Additional live G form routes — not the ordinary G1/G2 rows

Both `/api/v2/briefings` and `/api/v2/debriefings` have these routes
(`server/v2/{briefings,debriefings}/routes.ts:45–55`):

| Method / suffix | Current server policy |
| --- | --- |
| GET `/resolve-creation` | Briefing resolves G1/form applicability without a part/module check (`briefings/service.ts:181–185`); Debriefing explicitly requires Office (`debriefings/service.ts:206–207`). |
| POST `/submissions` | Briefing requires authenticated user and valid/available G1 row (`187–203`), not Crew Database Create or vessel scope; Debriefing requires Office (`213–214`). |
| GET `/submissions/crew/:crewUuid` | Office JWT category must agree with persisted master-user category. No G View or Crew Database View check in that service list. |
| GET `/submissions/:uuid` | Office service read plus the standard-signature subject guard: Crew Database View, persisted crew and Ship scope where relevant. Service Office rule still refuses Ship detail reads. |
| PUT `/submissions/:uuid/part-a` | Briefing authentication plus writable lifecycle, not G Edit (`417–430`); Debriefing Office plus writable lifecycle (`446–460`). |
| PUT `/submissions/:uuid/part-c` | Office plus writable lifecycle; no G Edit. |
| PUT `/submissions/:uuid/sections/:sectionUuid/answers` | Existing section-responsibility rule plus lifecycle/ownership checks; Debriefing also invokes Office read policy. Not a Crew Database/part Edit grant. |
| POST `/submissions/:uuid/sections/:sectionUuid/signature` | Office, section responsibility, typed/witnessed signer identity and lifecycle checks; not a matching G action grant. |
| DELETE `/submissions/:uuid/sections/:sectionUuid/signature/:type` | Office and existing signer/witness/removal/freeze rules; not a G Delete grant. |
| POST `/submissions/:uuid/sections/:sectionUuid/submit` | Existing section responsibility, required answers/signatures, lifecycle and parent-first locks; Debriefing also invokes Office policy. No new live-record Submit is proposed. |
| GET `/signatures/:sigAttUuid/raw` | Persisted signature → form → crew, Crew Database View; for briefing Ship access also requires the form vessel in scope. Not G View. |

References: Briefing `service.ts:132–145,239–240,406–432,464–492,562–575,
610–611,671–702`; Debriefing `service.ts:157–170,436–468,493–515,
600–610,641–646`; `shared/standardSignatureAccess.ts:7–22,25–58`.
Section responsibility allows a persisted `admin` role, “not applicable”
responsibility, matching department or trusted matching role
(`briefings/service.ts:464–475`; Debriefing `493–505`). It is not a substitute
for part authorization. Thus a Ship user can reach some Briefing operations
under their existing responsibility rules even though Office-only list/detail
operations refuse that same category. Do not summarise all of G as Office-only.

### Part H and other alternate reads

Part H routes `/api/v2/crew-internal/:crewUuid/{comments,actions}` and their
detail/history/create/edit/remove/complete/reopen operations are enforced,
not merely hidden: `crew-internal/routes.ts:20–49`, `access.ts:31–46`,
`write.ts:25,35,52`, `actions.ts:23,36,53`. Read requires the matching View;
create/edit/remove require the matching additional action. Action transitions
also retain their existing assignee/actor rules. Office identity is verified
and frozen. Ship is refused. View sees the removal line/reason; removed wording
and earlier revisions require matching Delete. Do not add an overarching H
row or make either independent row inherit a new denial accidentally.

**Direct-request gaps outside the crew router:**

- `GET /api/crew-members`, still used by vessel/Accounts, has global auth but
  no Crew Database/part or actor-vessel gate
  (`server/routes.ts:366–388,431–565`). It enriches a legacy list, including
  stored JSON fields. It must not be overlooked because ordinary V2 GETs
  already have guards.
- `POST /api/v2/reports/run` passes special read scope for Recruitment reports
  only (`reports/routes.ts:17–63`); Crew Pool/training handlers do not gain
  Crew Database/CP/Ship checks from that. See §4.
- The vessel crew-list/export, expiry/compliance readers and assistant/form
  readers in §4 have their own existing authorities. None understands a new
  crew-part denial today.

**Direct answer:** Yes, authenticated vessel users and roles without matching
part/action rights can reach ordinary A-class writes directly. Office users
with Crew Database View can directly read hidden Medical/C/D/E content through
R-class routes despite their CP row being denied. Ship R-class reads are
currently limited to onboard in-scope crew, but still not part-limited.
Authentication-only alternate reads above lack that same crew/vessel guard.
No unauthenticated production access or successful write was inferred from
a development bypass, and no exploit was executed.

## 3. Recommended model — and compatibility conditions

### Resources and actions

Use one canonical, deny-only resource per new part:

| Part | Proposed stable key | Owned data |
| --- | --- | --- |
| A Dashboard | `crew_database.part_a` | Dashboard presentation/status controls; derived values also need their source part's View. |
| B Seafarers' Particulars | `crew_database.part_b` | Core identity/photo, personal details, address, family/children/NOK and particulars/vessel-type choices. |
| C Travel & ID Documents | `crew_database.part_c` | Travel/identity documents and visas, their metadata and attachments. |
| D Training & Certificates | `crew_database.part_d` | D1 education, licences/certificates, training, D3 choices/defaults and all their files. Education is rendered as D1 (`CrewInfoForm_v2.tsx:5435–5445`), despite older helper names. |
| E Sea Service | `crew_database.part_e` | External/company sea service, experience and files; assignment-derived service changes need an explicit operational crosswalk. |
| F Medical | `crew_database.part_f` | Pre-joining medicals, visits, fitness-derived data and files. |
| G Brief & Debrief | `crew_database.part_g` | G1/G2 records/files and their separate live form reads/mutations, in addition to existing form-specific authority. |
| H | **No new key or combined row** | Existing Internal Comments and Internal Actions policies unchanged. |

Education belongs to D, including all `/education` aliases and attachments;
do not classify it as B merely because it is biographical or an older helper
has an A-style name. Classify assignments/termination/reactivation as operational actions:
do not silently take away their separate Terminated/vessel rules merely by
placing a button on A.

Effective permission for A–G is:
**trusted actor/category + existing subject/vessel eligibility + explicit Crew
Database action + no matching part denial**. View, adding, changing and removing
use **View, Create, Edit and Delete respectively**, not Edit for everything.
Do not use truthy client flags, menu labels as resource identity, or browser
role selection. A whole mixed payload must be classified against persisted
values and rejected **before any database/file effect** if any needed action
is absent. Upsert needs Create only if genuinely adding, Edit if changing;
unchanged values do not demand an extra action. Removing/replacing children
or attachments must be included, including aggregate save/import paths.

Apply read projection before responses/queries and before pagination, totals,
search, sorting or exports; denied values must not affect a visible count or
compliance color. For a readable crew with denied B, allow only an explicitly
agreed non-personal routing envelope; do not leak name/rank/photo through a
list while claiming particulars are denied.

### Existing sibling rows — migrate, do not duplicate

Recommend **migrating the five CP rows into the canonical A/C/D/E/F part
controls under Crew Database**, adding B/G once. Preserve their identifiers
and audit provenance where possible, but make the deny-only resource key,
not old independent grant rows, the effective part authority. Migrate existing
restrictions deliberately, then retire the old sibling controls and update
all consumers atomically, including the assistant. Never show both an old CP
grant row and a new override row for the same part. Keep Crew Database and
Terminated as real navigation/module rows. H remains separate as requested.

**Do not implement a blanket “all children now inherit” migration.** It could
both expose a previously hidden part and remove access. Required preflight:

1. For every role, compare current module actions, five CP actions,
   B/G's ungated helpers, actual Add/Delete Edit-based controls and server
   eligibility. Report Office/Ship/category differences and unresolved roles.
2. Convert old explicit visibility/edit restrictions to equivalent denials
   only where the new parent action permits them. Treat missing grant rows
   distinctly from historical all-true seed defaults.
3. If a child allowed an action while Crew Database denied it, inheritance
   cannot preserve it without changing parent grants. **Stop for a decision;
   do not grant parent rights or silently claim compatibility.**
4. If Add/Delete was usable through CP Edit but parent Create/Delete is false,
   “what you see governs” changes access. Report the exact role/action and
   obtain approval rather than inventing a compatibility bypass.
5. Closing direct-request writes/reads that lack legitimate rights is security
   hardening, not an unchanged-access promise. Record and approve that scope
   explicitly, as with Recruitment. Stop for loss of legitimate matching-right
   workflows or any unexplained gain.

Therefore **no-client-loss is a pre-release condition to prove, not something
established by the data model or this source-only report**. No tenant grants
were altered or production compatibility claimed here.

## 4. Derived content and cross-module use

The proposed rule is **source permission travels with the value**, in addition
to the destination's permission and vessel/subject scope. A new A Dashboard
View must not bypass C/D/E/F. “Restricted” is not “missing”, “expired”, zero,
compliant or noncompliant. The following reader families need explicit changes
and tests in a future implementation:

| Surface / existing source | Content today and how a denial must be respected |
| --- | --- |
| A Dashboard | `CrewInfoForm_v2.tsx:3792–3990` derives document/visa/licence/training and medical expiry colors from loaded arrays. `dashboardService.ts:119–147,187–212,810–880` returns experience, endorsements, licences and compliance. Require A View **and** C/D/E/F View per item; withhold detail, color, dates and totals when its source is denied. Header name/photo also needs B View. |
| Full profile/detail/list/enriched/by-employee aliases | `crewMembersService.ts:1490–1615` returns joined documents, training, sea service, medicals and doctor visits; core/details aliases and legacy JSON can repeat them. Project every part server-side; do not merely suppress its tab after downloading it. |
| Profile Export PDF | `CrewInfoForm_v2.tsx:8600–8740` builds from cached form/dashboard/photo; `lib/generateCrewInfoPDF.ts:628–700,999–1030` prints identity and medical tables. It has no caller permission contract. Fetch fresh authorized projections; omit all denied sections, source-derived summaries, personal headings/photos and attachment metadata. A stale in-memory array cannot authorize an export. H is not to be added incidentally. |
| Onboard crew list / planning / crew-list export | `vessel/routes.ts:40–67`; `vesselPlanningController.ts:177–180`; `vesselPlanningService.ts:145–260,444–471,772–792` derives expiry/medical indicators, certificates, experience and particulars. Preserve destination/vessel rights, then suppress each denied source including counts/colors/export columns. `/api/crew-members` and `/vessels/:vesselUuid/crew` are alternate paths, not exceptions. Vessel assignment imports/workbook generation also consume identity/sea-service (`vesselCrewListWorkbookService.ts:5`). |
| Crew Pool reports | `reports/handlers/crewPool.ts:99,166,255,346,448,527`: On Leave, Available to Join, Terminated, Not for Rehire, Contact Details and Contract Expiry. Apply module/B and operational source checks in SQL before rows/counts/sort/export. Do not hide a contact column while filtering/counting against denied phone/address data. Retain Terminated-specific scope. |
| Training reports | `reports/handlers/training.ts:46,128`: certificates expiring and training expiring. Require D View and needed identity/crew scope before rows, totals and export. `reports/routes.ts:55–63` currently scopes Recruitment only. |
| Training Matrix compliance popup / onboard matrix | `TrainingMatrixCompliance.tsx:275–278,481`; `VesselTrainingMatrix.tsx:324–327`; `trainingComplianceController.ts:19–26` and `onboardTrainingComplianceController.ts:22–29` check Vessel/Crew Database and persisted assignments, **not CP Training View**. Require D for results, chosen certificates, expiry reasons, counts and suggestions; B for personal labels, E for displayed experience. Do not run a denied check and display a red/green summary. |
| Officer/oil-major matrix and vessel training list | `vessel/controllers/complianceController.ts:195–220`; `vessel/controllers/trainingController.ts`; `vessel/routes.ts:46–50` read sea service, licences and training independently of crew part rows. Preserve destination authority and withhold denied D/E facts and computed compliance. |
| Training Needs suggestions/checklists | `training-needs/complianceSuggestions.ts:25` reads certificate detail; shared `training-compliance/{reader,service,onboard,checklistEvidence}.ts` derives held/expired evidence. Enforce D and crew scope for interactive outputs/history/suggestion descriptions. Background calculations may continue only under their approved service authority; they cannot publish denied facts to an unauthorised reader. |
| Rotation/availability, promotion, alerts and rest-hours-linked experience | `rotation/services/crewAvailabilityService.ts:175–218` reads sea service/licences; `promotions/services/promotionReviewsService.ts:1271–1274,1651–1681` and `rest-hours/services/rhPromotionService.ts` split service; `alerts/services/alertsService.ts` consumes certificate/training data. Inventory destination fields/notifications and apply B/D/E source checks on disclosure. Do not accidentally break authorised operational service updates by treating them as browser crew edits; their write authority needs an explicit crosswalk. |
| Assistant live data | `assistantDataService.ts:38–43,71–96`; assistant livedata documents/lookups/availability/assignments consume crew facts and aggregates outside the form. Replace the old CP Training dependency with the same canonical D View and propagate B/C/E/F as applicable per tool, including totals, grouping and answers. Existing service identity/role allowlist stays required. |
| Company Forms system fields, headers, PDFs and history | `shared/v2/forms-engine/systemFields.ts:7–18` exposes form date plus seafarer name, rank, nationality, vessel-to-join and sign-on date; **not medical diagnoses**. `company-forms/subjects/crewAssignmentSubject.ts:202–235,246–255,364–382,540–550` reads crew identity and captured assignment/contract facts. New live/future captures must check source B/assignment authority in addition to Company Forms permissions. Never replace captured contract rank with today's profile rank. See the snapshot caveat below. |

**Company Forms snapshot caveat:** system values freeze at the first successful
section submission or signature, not whenever the profile changes. Existing
signed snapshots/PDFs are immutable evidence, not live views to rewrite.
If a part denial is intended to restrict such historical evidence too, deny
access to the containing rendered artifact/read (or use a separately approved
redacted derivative); never edit the frozen original or silently present an
incomplete signed document as the original. The product owner must approve
this cross-module confidentiality/history policy before implementation.
Permission to read an independently authorised form cannot be silently
reinterpreted as permission to read every live profile field.

This is the current source-reader inventory, not proof that clients' external
integrations or already downloaded files can be recalled. Generic copies of
crew names/assignment facts in other modules also need the same field-origin
contract; no automatic cross-application field ledger exists today.

## 5. Medical — exact stored data and recommendation

`shared/v2/crew-pool/schema.ts:405–468` defines:

- **Pre-joining medical record:** database ID, medical UUID, crew UUID,
  attachment reference, vessel UUID/name, examination date, **BP, weight,
  medication prescribed, clinic/hospital, fit-for-duty**, expiry and sort order,
  plus standard created/updated times, created/updated actor UUIDs,
  soft-delete and sync flags.
- **Doctor visit:** database ID, visit UUID, crew UUID, attachment reference,
  vessel, port, visit date, **doctor name, clinic/hospital, reason, doctor
  comments, diagnosis, treatment and follow-up date**, sort order and the same
  audit/delete/sync fields.
- **Each attachment family:** ID/UUID, parent UUID, file name/type/size,
  internal file path or legacy inline data, uploaded-by UUID, sort order and
  audit/delete/sync fields. File contents can themselves be medical reports.
- Legacy `shared/schema.ts:115–116` also has JSON-text
  `preJoiningMedicals` and `doctorVisits`; alternate legacy-list delivery
  must be covered, not treated as a separate permission-free dataset.

Not every stored clinical field is visible in today's table.
`CrewInfoForm_v2.tsx:6664–6945` shows F1 vessel, examination date, BP, weight,
medication, fitness and expiry; F2 vessel, port, date, complaint/illness/injury,
doctor comments and files. The PDF repeats the F1/F2 summaries
(`generateCrewInfoPDF.ts:999–1030`).
The profile and medical APIs return richer records, including clinical fields.
`crewMedicalService.ts:265–311` returns **latestMedical** alongside
fitness/expiry; it is not just a minimal fitness flag. A summary consumer
must not receive that whole object when it needs only operational status.
Medical expiry also appears in Dashboard and vessel planning, §4.

**Recommendation: yes, Medical deserves stricter handling than the default
“inherit everything” user experience.** Retain one canonical F part policy,
but require explicit client review of which real roles may see clinical
content, restrict exports/files accordingly, log sensitive reads, and agree
retention/security controls. Separate minimal fitness/expiry disclosure from
diagnosis/medication/treatment if the business needs the former more widely.
That would be an additional, explicitly approved field-level policy, **not**
a second Medical row with overlapping meaning or an inferred grant.
Do not seed restrictive new defaults or widen operational fitness access
without the no-loss/no-gain review. No extra medical policy is built here.

## 6. Who created or last changed each part

**Having audit columns is not proof of trusted authorship.**
`shared/v2/crew-pool/schema.ts:6–13` supplies server/ORM timestamps and nullable
`createdByUuid` / `updatedByUuid` throughout the normalised crew tables.
The ordinary browser helper adds `auditUserUuid` from browser identity
(`hooks/useCrewPoolV2.ts:7–23`).
Controllers accept it from `req.body`; services copy it to actor columns.
For example `crewMembersService.ts:97–106` copies the supplied pointer;
`crewMedicalController.ts:86–89,113–116` passes it through.
These are **browser-asserted pointers**, not verified frozen name/designation.

| Part | Current record-level attribution |
| --- | --- |
| A Dashboard | Derived data has no single author. Core/status/assignment edits have ordinary audit fields with caller-supplied actor pointers. Termination explicitly accepts browser submitter name/role/user ID, falling back to request ID only when omitted (`crewMembersController.ts:236–257`). Reactivation is a stronger separate trusted-actor path (`crewReactivationController.ts:16–34,60`), not proof for all A edits. |
| B Particulars | Core, personal, address and family/child/NOK have standard audit columns. Ordinary upserts accept body audit pointers (`crewPersonalController.ts:29–32,67–70`; `crewFamilyController.ts:30–33,68–71,91–94,139–142`). No uniform frozen server-authored last-change line. Vessel-type sync has no actor parameter (`crewVesselTypesController.ts:18–33`). |
| C Travel/ID | Documents and visas use body audit pointers for create/update (`crewDocumentsController.ts:86–116`; `crewVisasController.ts:74–111`). Attachment uploaded-by/audit columns do not establish verified uploader identity; add/remove paths lack a uniform server actor. |
| D Training/Certificates | Licences/training/education audit columns exist, ordinary actors are body-supplied (`crewLicensesController.ts:88–115`; training `88–118`). Archive/unarchive does not pass a trusted actor (`212–235`). |
| E Sea Service | Standard audit columns, body-supplied actors on ordinary edits (`crewSeaServiceController.ts:100–125`); generated assignment/promotion splits are separate service sources, not a human author inferred from the browser. |
| F Medical | Standard audit columns; body-supplied actors on medical/visit edits (`crewMedicalController.ts:86–116,232–259`). Deletes can update timestamps/delete flags without setting an actor (`crewMedicalRepository.ts:160–170`). |
| G Brief/Debrief | Ordinary G1/G2 record edits accept body audit pointers (`crewBriefingController.ts:86–109,224–227`). Separate live form services record create/update IDs from `req.user.id`, and signatures/section submission capture additional server identity (`briefings/service.ts:224–225,534–552,595–599,663`; Debriefing `251,564–582,625–629,694`). This does not provide a uniform last-change stamp across G records/files. |
| H Comments/Actions | Already resolves master user and snapshots actor server-side, with revisions/history (`crew-internal/access.ts:31–46`; `write.ts:18–35`). Preserve this stronger existing policy. |

**Recommend**, for every successful real change: resolve the authenticated
master UUID once on the server and persist that UUID, frozen name/designation
and server timestamp in the same transaction as the changed record/file
reference. Ignore/reject browser-supplied identity. Display:
**“Last changed by [name], [designation] on [date/time, time zone]”.**
Show “not recorded” for old/unverified stamps; never backfill today's identity
as historical truth. Preserve separate created-by versus last-changed-by.
For derived A tiles show source-record change information, not a fabricated
Dashboard author. A part-level “latest change” can be derived only from trusted
changed-record stamps, including additions/removals and service-origin events.

This is **not** a recommendation for Submit or immutable full-record
submission history. Do not mutate timestamps on unchanged saves merely to
claim somebody changed a part. Do not remove existing H or signed-form audit
requirements.

## 7. Vessel scope to preserve — and existing gaps not to preserve

The dependable crew-read rule is the persisted-subject rule in
`shared/attachmentAccess.ts:41–71,74–90`:

1. Resolve one trusted active role from the real master user, not a caller's
   role label. Both persisted role category and master user type must agree
   with Office or Ship/Vessel eligibility.
2. Require Crew Database View; for Ship use
   `company-forms/trustedPrincipalService.ts`'s trusted vessel resolution.
   `authMiddleware.ts:92–126` also fills Ship vessel claims from the master
   lookup for valid integer user IDs, failing to an empty scope on error.
   New guards must not trust a browser-provided vessel filter/crew UUID.
3. A Ship reader's crew must have a nondeleted current OnBoard assignment
   on an authorised vessel with no sign-off. No vessels means refusal/no rows;
   past, cancelled and planned assignments do not grant current access.
4. For raw files resolve attachment → persisted parent → crew first.
   Standard briefing signature reads additionally check the form vessel
   (`standardSignatureAccess.ts:14–21`).
5. Lists/aggregates currently filter Ship rows after retrieval; retain the
   same eligibility semantics while moving any new filtering into SQL.
   Crew Match has a separate current-assignment filter and both-menu
   requirement (`crewNameMatchController.ts:45–49,82–94`); do not silently
   weaken it to a user-supplied vessel selection.
6. H remains Office-only; separate Briefing/Debriefing Office, responsibility,
   signature and freeze rules remain additional restrictions, not grants
   that a new G checkbox can override.

**Important qualification:** there is no uniform existing vessel-scoped
mutation policy for ordinary crew writes. The A-class gaps, unguarded
vessel-crew lookup and legacy list are findings to scope explicitly, not
“existing legitimate access” to preserve as a security exception.
Implementing a part checkbox alone would leave those holes open.

## Completion and boundaries

- Product code, schema, permissions, runtime configuration and databases were
  not changed by this assessment. Only this report is intended for commit.
- No production queries, write requests, fixture creation or tests were run.
  The existing read-only fingerprint utility compared development content
  before and after this assessment: **295 tables / 16,421 rows, zero changed
  table fingerprints**. No development-data writes occurred. The ignored
  evidence files are `generated-artifacts/crew-part-scope-development-before.json`
  and `generated-artifacts/crew-part-scope-development-after.json`.
  The documentation commit HEAD is reported with delivery; no backend restart
  was needed or requested for this source/document-only assessment.
- The frozen second release candidate remains
  `073dcd36ff7f3e8a6a78e83d5295966ffe99fef7`. This later assessment is not
  implementation and is not added to that frozen candidate.
- Recommendations requiring decisions: role-by-role compatibility where old
  child rights exceed parent rights; approval of direct-request closures;
  minimal medical-versus-clinical disclosure; historical Company Forms
  artifact access; and the operational assignment crosswalk.
  **Build nothing until the implementation scope is approved.**
