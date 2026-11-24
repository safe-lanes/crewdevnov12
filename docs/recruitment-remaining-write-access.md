# Remaining Recruitment write authorization

## Step 1: read-only preflight

Starting commit: `87240b761d98d7755409334bdf77e84bafe6123c`.
Development assessment: 24-Nov-2026. No production query was run.
The development snapshot contained 294 tables and 16,345 rows.

There are 15 candidates (9 active, 6 soft-deleted). All stored statuses map to
existing tabs; no mapping was added. Applied, Draft, Screening, In Progress and
For Approval map to In Progress. Recruited, Waitlisted and Rejected map to their
existing tabs.

C1 has **10 legacy non-UUID approver values**, no UUID values and no blanks.
These are legacy display text, not verified assigned identities. No identity is
inferred from them and no existing row is repaired. Assigned-approver enforcement
and the C1 identity correction remain a later task.

The read-only report found 122 remaining-route writer pointers. These are
legacy/unverified pointers, not proof of an authenticated historical caller.
Only one candidate creator could be attributed from a stored pointer: current
role Crewing Manager, with In Progress Create. Other candidate creator pointers
are absent; manual creation versus import cannot be distinguished. Production
may differ and must be assessed by its operator.

Part A's 212 role/tab combinations produce **zero action gains** and 516 denied
action combinations against the previously unguarded mutation boundary. The
complete per-role/action rows are emitted by the operator report; losses are
intended closure of direct-request access, not permission changes. No role is
granted, renamed or reclassified.

## Route ownership and effects inventory

All routes are under `/api/v2/recruitment`. Candidate ownership terminates at
`recruitment_candidates_v2.rec_can_uuid`; active tenant, candidate and child are
required. Reads are listed separately below and remain unchanged.

| Family | Mutation declarations | Storage and effects |
|---|---:|---|
| Applied vessel types | POST, PUT candidate/vessel-types; DELETE candidate/vessel-types/:id (3) | `cand_vessel_types_applied`; add/reconcile/reorder/remove |
| Personal details | PUT candidate/personal-details (1) | `cand_personal_details`; upsert |
| Address | PUT candidate/address (1) | `cand_addresses`; upsert |
| Family | PUT candidate/family-info (1) | `cand_family_info`; upsert |
| Children | POST/PUT candidate/children; PATCH/DELETE candidate/children/:id (4) | `cand_children`; add/reconcile/change/remove |
| Next of kin | PUT candidate/next-of-kin (1) | `cand_next_of_kin`; upsert |
| Lifecycle | POST /candidates; PATCH/DELETE /candidates/:recCanUuid (3) | Candidate fields/status, soft deletion, file numbering on save |
| Documents | POST candidate/documents; PATCH/DELETE /documents/:id; POST /documents/:docUuid/attachments; DELETE /documents/attachments/:id (5) | `cand_documents`, `cand_documents_attachments`, filesystem |
| Visas | Same five paths under visas/:visaUuid (5) | `cand_visas`, `cand_visas_attachments`, filesystem |
| Education | Same five paths under education/:eduUuid (5) | `cand_education`, `cand_education_attachments`, filesystem |
| Licences | Same five paths under licenses/:licUuid (5) | `cand_licenses`, `cand_licenses_attachments`, filesystem |
| Training | Same five paths under training/:trainUuid (5) | `cand_training_courses`, `cand_training_attachments`, filesystem |
| Sea service | Same five paths under sea-service/:seaUuid (5) | `cand_sea_service`, `cand_sea_service_attachments`, filesystem |
| Additional information | Same five paths under additional-info/:infoUuid (5) | `cand_additional_info`, `cand_additional_info_attachments`, filesystem |
| C1 | POST candidate/approvals; PATCH/DELETE /approvals/:id (3) | `cand_approvals`; list administration versus approval-result fields |
| C2 | PUT candidate/suitability; POST /suitability/:suitUuid/vessel-types and /fleet-groups (3) | `cand_suitability`, vessel-type/fleet-group children; reconciliation |
| C3 | PUT candidate/decision; POST /decisions/:decisionUuid/assigned-groups (2) | `cand_recruitment_decision`, `cand_assigned_groups`; reconciliation |
| Compliance | POST candidate/compliance-screening/screen; PUT candidate/compliance-screening/remark (2) | External sanctions call, persisted check and remark |
| Separate import router | POST /import/validate, POST /import/execute (2 additional) | Workbook parsing/preview; atomic candidate/profile creation and numbering |

Here `candidate/` abbreviates `/candidates/:recCanUuid/`, not another route.
Totals: 59 main-router mutations plus two import POSTs. Child-ID routes must
resolve the stored parent; caller ownership fields cannot redirect an update.
List replacement and upsert permissions follow actual additions/changes/removals,
not just the verb. Mixed requests must be refused before any effect.

## Approved authority

- Part A and all seven profile/file families: matching current-tab action,
  narrowed by `recruitment.part_a` denial. Single grid row above Part B.
- Creation/import: In Progress Create. Other supported initial tab needs its
  Create too. Candidate removal: current-tab Delete.
- Status change: Edit on both stored-current and destination tabs.
- C2/C3 and C1 list administration: matching current-tab actions.
- C1 results: Office actor under existing rules, with accepted named-admin
  no-assignee fallback preserved; no assigned-identity inference.
- Sanctions check/remark: current-tab Edit before external or stored effects.
- Approval engine files are immutable; no new engine flow or Part C rows.

## Reads: recommendation only

Non-Part-B reads currently use module View and Office category, not a complete
current-status-tab View boundary. File reads additionally check ownership and
liveness. Import template GET checks its existing actor boundary. No read
authorization is changed by this task. The Part A View denial's UI affordances
are not represented as server confidentiality enforcement.

Later work should apply current-tab View and Part A denial to candidate/profile/
file reads and lists, and define a precise C1 reviewer-read rule after identity
repair. Child-ID and collection routes both need coverage. Do not silently add
these read changes to the write-hardening task.

## Production operator release requirement

Run `node scripts/recruitment-production-access-check.mjs` with the tenant
database connection, per production tenant, before deployment. It uses a
REPEATABLE READ READ ONLY transaction and needs no app startup or configuration
besides the connection. Review all flagged roles/users, especially External/Ship
creators/importers, to determine whether agents submit CVs directly. Missing
writer evidence is not clearance. Exit 2 means review required; exit 1 means
incomplete/error. The Agent must not run this against production.
