# Crew Database vessel reads — grant-driven preflight

Prepared 2 December 2026 against `32f4f4ee52536b5f9bfcc162706e09cd7939759b`.
**Implementation has not started. Preflight is blocked by the operational
training dependency below. No migration has been created or applied.**

## Agreed approach

Crew Database reads are grant-driven, not forbidden by vessel classification.
A vessel actor needs an explicit, non-deleted View grant on the active Crew
Database resource; no row means no access, with no parent-role inheritance.
Existing subject ownership and current-onboard vessel scope remain additional
conditions, not replacements for View. Part H keeps its separate existing
Office-only permissions. Existing vessel write restrictions do not change.

Crew Database links must use the same explicit grant, not the general client
permission helper's missing-row allow fallback. A denied actor must receive
the same refusal before looking up an existing or nonexistent crew/child/file
identifier. Hiding links alone is not enforcement.

## Exact proposed one-time revocations — not yet applied

The read-only development query found **two** non-deleted Crew Database View
grants on non-deleted vessel-classified roles:

| Role | Role UUID | Grant UUID | Current users | Proposed change |
| --- | --- | --- | ---: | --- |
| Master | `73fa5c3c-0d65-486d-a493-e82eebaaa11e` | `8d1e5daf-e4bb-411c-b935-8252b28a762b` | 0 | Set this grant's View to false once |
| PDF Layout Review Vessel | `a4120000-0000-4000-8000-000000000052` | `7da25780-a041-4966-aee1-7606a3973793` | 1 | Set this grant's View to false once |

Only View on **Crew Database** is proposed for revocation. Do not delete the
grant rows or clear their other actions. CP part grants, Crew Pool, Vessel,
Doctor Visits, Company Forms and all other resources are not proposed for
revocation. Future explicit Crew Database View grants must work; this is not a
permanent override. Production roles/UUIDs must be discovered per tenant,
not copied from this development list.

`master_users` has no active, deleted or status column. The counts above are
all currently stored users matching each role's normalized name, not an
invented active-user flag. The operator report must explain this limitation
when reporting active/eligible users.

**PDF Layout Review Vessel is a registered fixture, not a real account.**
The current matching account is fixture user `412002`, UUID
`a4120000-0000-4000-8000-000000000062`. Its registration and fixture-only role
exclusivity are recorded in `docs/company-form-regression-fixtures.md`,
“Authorised fixture-only role grant”; its creation is in
`scripts/provision-company-pdf-layout-samples.mjs`. The current read-only
query still found exactly that one matching account.

Other stored vessel View grants were also inspected. CP part grants remain
on PDF Layout Review Vessel, Vessel User 2–4, and inactive Vessel Management.
Those are not Crew Database View and must not independently open the full
record. They are to be reported, not silently erased.

## Egress inventory and proposed treatment

**The repository Crew Database doorway inventory is complete at the assessed
HEAD**, including alternate read verbs and the operational dependencies
below. This is a source inventory, not a claim that implementation or runtime
verification has passed. External client applications are not assessed.

In the table, “Crew View gate” means the explicit Crew Database View grant
above for vessel actors, before subject lookup, followed by existing
subject/vessel checks. It does not add authority, replace stricter existing
rights, or authorize vessel writes.

| Doorway | Concrete surface | Proposed treatment |
| --- | --- | --- |
| Vessel Crew List eye icon | `VesselModule_v2.tsx`, `handleViewCrewClick`, `button-view-crew-*` | Show only with explicit Crew Database View; apply the same check to the open handler. Do not change crew-list data or operational actions. |
| Officer Matrix record control | Same file, `OfficerMatrixRowV2`, `button-view-officer-*` | Never expose a Crew Database link without View. Preserve its current additional vessel-user restriction; do not turn a previously hidden control on as a side effect. Matrix calculations stay unchanged. |
| Training Matrix / Planning compliance record link | `TrainingMatrixCompliance.tsx`, `/crew-pool?crew=…&section=D3` | Hide the link without Crew Database View. Keep compliance results available under their approved operational authority; see the blocker below. |
| Crew Database and Terminated lists, dashboard drilldowns and search results | Crew Pool module/API; dashboard Crew Pool/Appraisals/Promotions drilldowns; Promotions list; Training/Crewing crew selectors | Crew View gate on the underlying Crew Database collection, search/filter/count/detail/enriched response. Record-open controls require explicit View. Do not confuse a destination module's independent facts with permission to open a full profile. |
| Direct page URL and profile popup | `/crew-pool`, `/crew-pool?crew=…`, shared `CrewInfoForm_v2` | No record fetch/render/export without explicit View for a vessel actor; recheck the server regardless of client state. Clear or unmount profile state on identity changes so a previous actor's data does not authorize a new one. |
| V2 collection aliases | `/api/v2/crew-pool/crew`, `/crew/enriched`, `/crew/details`, `/crew/reactivated`, including query variants | Crew View gate before querying/serializing; preserve stricter Terminated policy and current vessel scope. Existing aggregate middleware currently gates these paths, but does not cover every alternative below. |
| Individual/full profile and employee aliases | `/crew/:crewUuid`, `/profile`, `/dashboard`; `/crew/by-emp-no/:empNo` and `/dashboard` | Crew View gate before existence lookup, including employee-number aliases. Full profile, photos and dashboard summaries cannot bypass it. |
| Particulars, family and assignment/history reads | Under `/crew/:crewUuid`: `/personal`, `/address`, `/family`, `/children`, `/next-of-kin`, `/vessel-types`, `/assignments`, `/assignments/current`, `/assignments/history` | Same Crew View gate, including summaries/history and persisted child ownership. |
| Documents, certificates and clinical data | Under `/crew/:crewUuid`: `/documents`, `/visas` and `/expiring`, `/education`, `/licenses` and `/expiring`, `/training` and `/expiring`, `/sea-service`, `/by-type`, `/experience`, `/medicals`, `/fitness-status`, `/all`, `/doctor-visits`, `/briefings`, `/briefings/all`, `/debriefings` | Same Crew View gate, not merely attachment filtering. Keep existing Office and Part H authorities unchanged. |
| Raw files and attachment metadata | `/api/v2/crew-pool/{documents,visas,education,licenses,training,sea-service,medical,doctor-visits}/attachments/:attUuid/raw`; `/briefing-attachments/:attUuid/raw`; `/debriefing-attachments/:attUuid/raw`; inline metadata in profile/list JSON | Check View before attachment/parent existence lookup, then persisted attachment → parent → crew ownership and existing vessel scope. No public/static shortcut is authorized. Operational training uses the same training-file URL today: see blocker. |
| Read-like POSTs, bulk search/export and conversion | `/dashboard/ranks-as-of`; `/transfer/validate`; `/transfer/recruitment/:recCanUuid/check-duplicate`; `/crew-name-match/template`, `/inspect`, `/report`; `/import/template`, `/import/validate`; `/attachment-converter/profiles`, `/analyze`, `/convert` | Cover these explicitly; GET-only middleware is insufficient. Preserve existing additional Create, Terminated, candidate and Office-only checks. This is not approval to change authentication or the documented local-development bypass. |
| Cross-reference and legacy collection | `/api/v2/crew-pool/vessels/:vesselUuid/crew`; `/api/crew-members` with rank/nationality/status/search filters and legacy enriched JSON | Crew View gate for these Crew Database responses; no unaudited alias around the V2 guard. Do not apply this indiscriminately to independently authorized Vessel or Accounts reference endpoints. |
| Profile PDF/export | `generateCrewInfoPDF` called from `CrewInfoForm_v2`, including cached profile/header/photo/medical arrays | Gate the profile/export entry point and authorized source reads; no export from stale state after switching identity. Already downloaded files cannot be recalled by changing a grant. |
| Crew Pool and training report/export results | `POST /api/v2/reports/run`: `cp-active`, `cp-by-rank`, `cp-by-nationality`, `cp-on-leave`, `cp-available-to-join`, `cp-terminated`, `cp-not-for-rehire`, `cp-contact-details`, `cp-contract-expiry`, `trn-certs-expiring`, `trn-training-expiring` | Crew View gate for vessel requests before handler execution; includes rows, totals and client exports/PDFs derived from those rows. Retain existing additional checks. Do not gate every report indiscriminately. |
| G form reads, history and signature bytes | `/api/v2/{briefings,debriefings}/resolve-creation`, `/submissions/crew/:crewUuid`, `/submissions/:uuid`, `/signatures/:sigAttUuid/raw` | Check View before lookup for Crew Database content while retaining stricter Office-only, responsibility and form lifecycle rules. Standard-signature guards currently perform some lookups before authorization. No change to form writes or engine internals is proposed. |
| Part H comments/actions/history | `/api/v2/crew-internal/:crewUuid/{comments,actions}` and detail/history paths | Already Office-only with separate permissions; vessel access stays refused. Do not replace its independent rights with a new inheriting row. |
| Assistant live-data answers/search/aggregates | Assistant execute/live-data tools reading crew particulars, documents, availability or assignments | Existing verified Office-only service identity/role allowlist already excludes vessel actors. Preserve it; no new vessel path or grant inheritance. |
| Independently authorized historical forms, reports and operational snapshots | Company Forms captures/headers/signatures/PDFs; appraisals, promotions, rest-hours and rotation records containing captured crew facts | Not a link into, or an entitlement to, the live Crew Database. Keep their existing destination/subject permissions and frozen facts. Do not rewrite or erase captured historical evidence as an incidental read restriction. Live Crew Database aliases used inside those screens remain subject to the gate above. |
| Explicitly retained Vessel operations | Vessel Crew List and its FAL export; Officer Matrix/compliance and simulations; Planning and its checklists; Training Matrix; Doctor Visits and its files | Preserve their independent authority and data. Hide only their Crew Database record links when View is absent. The existing training dependency prevents claiming this is achieved by revocation alone. |

Route sources: `server/v2/crew-pool/routes.ts`,
`server/v2/crew-pool/controllers/crewNameMatchController.ts`,
`server/routes.ts`, `server/v2/reports/{routes.ts,handlers/*}`,
`server/v2/{briefings,debriefings}/routes.ts`,
`server/v2/shared/{attachmentAccess,attachmentAggregateAccess,standardSignatureAccess}.ts`,
and the source-reader crosswalk in `docs/crew-database-part-access-scope.md`.
Client link search found the shared Crew Info popup in Crew Pool and Vessel,
and the separate D3 URL in Training Matrix compliance. Other listed modules
consume crew APIs without creating an additional full-profile component.

## Blocking conflict: “leave Training Matrix and Planning untouched”

These existing operational reads explicitly require Crew Database View:

| Endpoint under `/api/v2/vessel` | Evidence |
| --- | --- |
| `GET /:vesselUuid/training-compliance` | `onboardTrainingComplianceController.ts:22` requires Crew Database View; line 29 checks every crew subject against that resource. |
| `GET /planning/:planUuid/reliever-assignment/:assignUuid/training-compliance` | `trainingComplianceController.ts:19–26` requires Vessel and Crew Database View, then both subjects. |
| `GET /planning/:planUuid/checklist-history` | `trainingChecklistHistoryController.ts:11–19` requires Vessel and Crew Database View, then the linked vessel and crew. |
| Training-certificate link within those results | `trainingComplianceController.ts:102` emits `/api/v2/crew-pool/training/attachments/:attUuid/raw`, whose current guard requires Crew Database View. |

The development **Master** role currently holds **both Vessel View and Crew
Database View**. Revoking Crew Database View, with no operational code change,
would make the first three guards refuse that configured role. There are
currently zero users on this role; that does not remove the configured loss.
The fixture role has Vessel View false, so its existing Crew Database grant
alone does not authorize these operational endpoints.

Consequently, “revoke these grants” and “leave these operational features'
access unchanged” cannot both be promised by leaving their code untouched.
This dependency is proven from source and current grants; no write probe or
grant modification was performed.

**Proposed resolution, not implemented:** approve a narrowly scoped
separation of operational training authority from live Crew Database access,
including an operationally scoped certificate-file doorway. Retain trusted
identity, Vessel permission, assignment linkage and vessel/crew scope.
Specify who is entitled to those reads before replacing the current check:
using Vessel View alone would admit roles previously refused for lack of
Crew Database View. That must not be described as “no widening.”

## Production report and release requirements — pending implementation

Extend the existing read-only `scripts/crew-database-production-access-check.mjs`
to list, per connected tenant, every vessel-classified role holding any
Crew Database or CP part grant, all action values, role active status, and
current/eligible user counts with the user-status limitation stated above.
Separate the proposed base-View revocations from part grants that stay stored.
Flag the operational training dependency and ambiguities, not just role names.

The deployment operator must run and review this report for **each tenant
before deployment**. Do not run production queries from this task. A later
administrator grant must continue to work, subject to existing scope.
Keep the eventual migration outside the watched directory until preflight
passes. Rollback cannot reconstruct a tenant's previous grants from defaults:
retain the operator's reviewed pre-migration grant inventory and use explicit
reviewed restoration, never a blanket vessel grant.

Sail Admin's existing Office View-only vessel-screen access must remain
unchanged and must be tested after implementation. **Not yet runtime verified.**

## Discuss following point with your Development Team

The general client `canView` helper currently allows an absent permission
row (`client/src/contexts/PermissionsContext.tsx:129–137`). This feature needs
an explicit-grant check at Crew Database doorways; changing that helper
globally would affect other modules and is not proposed here.

## Work and verification record

- Read-only development SELECTs only, using a connection configured with
  `default_transaction_read_only=on`; no development-data writes.
- No production queries, fixtures, grants, assignments, guards, baseline,
  ceiling or approval-engine files changed.
- No product code, migration or test change. No tests or compiler run for
  this documentation/preflight step; no claim that closing gates passed.
- Main backend remains stopped under the existing final-commit restriction.
