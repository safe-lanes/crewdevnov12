# Authentication safeguard and Recruitment write preflight

Investigation and implementation: 21-Nov-2026. Step 1 was committed
independently. Step 2 initially stopped at the required read-only access
assessment; the user then expressly authorized enforcement with existing
Edit grants. B1–B8 mutations are now protected. No existing role grants,
status mappings or development candidate records changed. Production was
not queried.

## Step 1 — committed independently

Commit: `ecdb8ef0c57379aba795ca985490f6bc850d60d9`
(21-Nov-2026 11:02:32 UTC).

The shared decision is `server/config/authentication.mjs:3–6`.
Startup validation is at lines 8–18, called by
`server/middleware/authMiddleware.ts:36`. With `NODE_ENV=production`,
unset or exactly `false` is accepted for `AUTH_BYPASS`; every other
configured value refuses startup, regardless of whether a secret exists.
A signing secret is still required with either accepted flag value.
Bypass requires exact development mode, exact `true`, and no secret.

This is an environment-based safeguard, **not independent detection of a
published deployment**. A published process incorrectly configured as
development with an explicit bypass and no secret could still bypass.
The production checklist requires the production start command and environment.

### Runtime reference inventory

| File and line | Purpose / disposition |
|---|---|
| `.replit:48–49` | Existing explicit main-preview backend/frontend opt-ins; not changed |
| `package.json:7,13–14` | Development command sets development mode, not the bypass flag; production commands set production mode |
| `server/config/authentication.mjs:3–18` | Authoritative bypass decision and startup refusal |
| `server/config/authentication.d.mts:1–7` | Types only, no activation |
| `server/middleware/authMiddleware.ts:35–42,140–160` | Startup validation and existing unverified development-persona decoding |
| `server/v2/crew-pool/controllers/crewNameMatchController.ts:5,28` | Shared decision; supplied users still need the existing two View grants and trusted vessel scope |
| `server/v2/recruitment/import/access.ts:5,11–15` | Shared decision; signed users still require their persisted parent ID |
| `scripts/start-test-backend.ts:4–10` | Explicit opt-in after registered test-database identity verification; unchanged |
| `scripts/verify-access-control-parent-sync.ts:8–11` | Shared decision; legacy development-write harness was not executed |
| `scripts/verify-access-control-management.mjs:8–10` | Shared decision; legacy development-write harness was not executed |
| `client/src/lib/authToken.ts:5,11–13,30` | Frontend gating/persona-token selection, not server authorization; unchanged |
| `client/src/lib/devPersona.ts:2–8,50` | Development-persona activation/comments; unchanged |
| `client/src/components/Navbar/HeaderComponent.tsx:407` | Existing conditional persona switcher; unchanged |
| `server/v2/accounts/controllers/_auth.ts:22` | Comment explaining existing unrestricted non-Ship scope, not another bypass switch; no Accounts edit |
| `server/middleware/tenantMiddleware.ts:31–52,60–67,93–112` | Signed domain extraction, existing single-tenant and exempt-path behavior; no new authentication bypass |
| `server/middleware/authMiddleware.ts:135–138,165–190,211–246` | Existing exempt paths, verified tenant token reuse and tenant binding; unchanged |
| `docs/jwt-authentication.md:543–574` | Active configuration guide updated; historical investigation reports left historical |
| `docs/production-checklist.md:3,45` | Unset/exact-false production rule and normal parent sign-in prerequisite |

The complete search inventory, including test setup, comments and historical
documentation references, is retained as
`generated-artifacts/auth-hardening/bypass-reference-inventory.txt`.
Those test setters configure isolated test processes, not the main preview.
The dedicated backend is still guarded by the registered database identity.
No verification harness that writes development data was run.

Focused verification: **104 passed in five files**. These include the
configuration matrix, fresh-process rejection, normal signed production JWT
transport, Recruitment import identity, Crew Match permissions and vessel scope.
Existing production HTTP tests now use the permitted explicit `false`;
rejection of forbidden values is separately tested at startup, not bypassed.

## Step 2 — preflight findings and the recorded decision to proceed

The initial stop was resolved by the user's explicit decision: office roles
with Recruitment duties already have Edit on all four tabs; External 1–5
have no Recruitment rights, including View, and therefore no legitimate
B1–B8 screen access. The unresolved comment authors are office users, not
agents. Agent CV submission uses candidate creation/import, which remain
unchanged. No role is granted rights, renamed or reclassified in this task.
External and Ship roles remain without Recruitment Edit. The production
report and operator review are still mandatory before this release is deployed.

The read-only development preflight found **53 roles: 38 active, two inactive,
13 deleted**. Fifteen active roles are Ship-classified; **none has
Recruitment Edit**. External 1–5 are currently Office-classified, but none
has View/Create/Edit/Delete on any Recruitment tab.

There are **16 candidate records: nine non-deleted and seven soft-deleted**.
All their stored statuses have an explicit mapping; **no status is unmapped**.
In particular, Draft is explicitly in the In Progress bucket, not inferred
from a default/fallback. See
`client/src/modules/recruitment/statusBuckets.ts:1–28`, consumed by
`RecruitmentModule_v2.tsx` for actual filtering/navigation. No mapping was added.

| Stored status | Non-deleted candidates | Soft-deleted candidates | Existing tab |
|---|---:|---:|---|
| Applied | 1 | 1 | In Progress |
| Draft | 0 | 2 | In Progress |
| For Approval | 0 | 1 | In Progress |
| In Progress | 1 | 0 | In Progress |
| Recruited | 2 | 1 | Recruited |
| Rejected | 2 | 0 | Rejected |
| Screening | 1 | 1 | In Progress |
| Waitlisted | 2 | 0 | Waitlist |

### Every role's current grants

Each four-digit value is **View/Create/Edit/Delete**, in that order.
`1111` means all four; `1000` means View only; `0000` means none.
These are stored current grants, not evidence of historical permission.

#### Active roles

| Role UUID | Role | Category | In Progress | Recruited | Waitlist | Rejected |
|---|---|---|---|---|---|---|
| d57dd06b-7c4f-4152-8902-c8af0422b3e6 | Admin | Office | 1111 | 1111 | 1111 | 1111 |
| 408d5d06-1d0f-11f1-925d-5419ffd80f01 | Auditors | Office | 0000 | 0000 | 0000 | 0000 |
| crewob00-0000-0000-0000-000000000002 | Crew OB | Ship | 0000 | 0000 | 0000 | 0000 |
| crewol00-0000-0000-0000-000000000001 | Crew OL | Ship | 0000 | 0000 | 0000 | 0000 |
| 408d6fb4-1d0f-11f1-925d-5419ffd80f01 | Crewing Executive | Office | 1111 | 1111 | 1111 | 1111 |
| 408d9fe9-1d0f-11f1-925d-5419ffd80f01 | Crewing Manager | Office | 1111 | 1111 | 1111 | 1111 |
| 408d59a6-1d0f-11f1-925d-5419ffd80f01 | Crewing Support | Office | 1111 | 1111 | 1111 | 1111 |
| 408da043-1d0f-11f1-925d-5419ffd80f01 | Crewing Support2 | Office | 0000 | 0000 | 0000 | 0000 |
| 408d9f21-1d0f-11f1-925d-5419ffd80f01 | DPA | Office | 1111 | 1111 | 1111 | 1111 |
| 5f06d995-832d-42ba-96bd-7928ab9f099g | External 1 | Office | 0000 | 0000 | 0000 | 0000 |
| 85d2d204-c2b8-4d02-812f-af7bf41c3367 | External 2 | Office | 0000 | 0000 | 0000 | 0000 |
| 5f06d995-832d-42ba-96bd-7928ab9f099u | External 3 | Office | 0000 | 0000 | 0000 | 0000 |
| 5f06d995-832d-42ba-96bd-7928ab9f09io | External 4 | Office | 0000 | 0000 | 0000 | 0000 |
| 5f06d995-832d-42ba-96bd-7928ab9f098o | External 5 | Office | 0000 | 0000 | 0000 | 0000 |
| 40893011-1d0f-11f1-925d-5419ffd80f01 | Marine Dept - View | Office | 0000 | 0000 | 0000 | 0000 |
| 408d713f-1d0f-11f1-925d-5419ffd80f01 | Marine Superintendent | Office | 1111 | 1111 | 1111 | 1111 |
| 408d5b1d-1d0f-11f1-925d-5419ffd80f01 | Marine Support Technical Suppport | Office | 0000 | 0000 | 0000 | 0000 |
| 408d5c30-1d0f-11f1-925d-5419ffd80f01 | Marine Support Technical Suppport Crewing Support | Office | 1111 | 1111 | 1111 | 1111 |
| 73fa5c3c-0d65-486d-a493-e82eebaaa11e | Master | Ship | 0000 | 0000 | 0000 | 0000 |
| a4120000-0000-4000-8000-000000000052 | PDF Layout Review Vessel | Ship | 0000 | 0000 | 0000 | 0000 |
| 5f06d995-832d-42ba-96bd-7928ab9f099c | Sail Admin | Office | 1111 | 1111 | 1111 | 1111 |
| 5f06d995-832d-42ba-96bd-7928ab9f099d | Super Admin | Office | 1111 | 1111 | 1111 | 1111 |
| 408ce5d7-1d0f-11f1-925d-5419ffd80f01 | Technical Dept - View | Office | 0000 | 0000 | 0000 | 0000 |
| 408d7219-1d0f-11f1-925d-5419ffd80f01 | Technical Superintendent | Office | 1111 | 1111 | 1111 | 1111 |
| 408d5cb3-1d0f-11f1-925d-5419ffd80f01 | Top Management | Office | 0000 | 0000 | 0000 | 0000 |
| 5f06d995-832d-42ba-96bd-7928ab9f099s | Top Management - View | Office | 1000 | 1000 | 1000 | 1000 |
| 5f06d995-832d-42ba-96bd-7928ab9f099b | User | Office | 0000 | 0000 | 0000 | 0000 |
| 5f06d995-832d-42ba-96bd-7928ab9f099e | Vessel Admin | Ship | 0000 | 0000 | 0000 | 0000 |
| 5f06d995-832d-42ba-96bd-7928ab9f099f | Vessel User | Ship | 0000 | 0000 | 0000 | 0000 |
| 4561735c-1d0f-11f1-925d-5419ffd80f01 | Vessel User 10 | Ship | 0000 | 0000 | 0000 | 0000 |
| b1dcced3-0c2a-11ee-b5dc-0ab7f96323de | Vessel User 2 | Ship | 0000 | 0000 | 0000 | 0000 |
| b1de8a10-0c2a-11ee-b5dc-0ab7f96323de | Vessel User 3 | Ship | 0000 | 0000 | 0000 | 0000 |
| b1df5bd7-0c2a-11ee-b5dc-0ab7f96323de | Vessel User 4 | Ship | 0000 | 0000 | 0000 | 0000 |
| 45613edf-1d0f-11f1-925d-5419ffd80f01 | Vessel User 5 | Ship | 0000 | 0000 | 0000 | 0000 |
| 45616cde-1d0f-11f1-925d-5419ffd80f01 | Vessel User 6 | Ship | 0000 | 0000 | 0000 | 0000 |
| 456170a3-1d0f-11f1-925d-5419ffd80f01 | Vessel User 7 | Ship | 0000 | 0000 | 0000 | 0000 |
| 456171b3-1d0f-11f1-925d-5419ffd80f01 | Vessel User 8 | Ship | 0000 | 0000 | 0000 | 0000 |
| 4561728b-1d0f-11f1-925d-5419ffd80f01 | Vessel User 9 | Ship | 0000 | 0000 | 0000 | 0000 |

#### Inactive and deleted roles (not eligible for trusted-role resolution)

| Role UUID | Role | Category | State | In Progress | Recruited | Waitlist | Rejected |
|---|---|---|---|---|---|---|---|
| 81a0de26-bf19-4c83-96e8-9b7aaf73c388 | Manager | Office | Inactive | 0000 | 0000 | 0000 | 0000 |
| 102d9bb7-cd0f-4514-b6c7-09b5b5a99912 | Vessel Management | Ship | Inactive | 0000 | 0000 | 0000 | 0000 |
| 93dea77c-6389-49f3-9ad9-6d68225f9640 | Admin | Office | Deleted | 0000 | 0000 | 0000 | 0000 |
| 6809fb30-c419-4820-a91d-499fc9c83701 | External 1 | Office | Deleted | 0000 | 0000 | 0000 | 0000 |
| 65b7376f-2e3f-4885-9a4d-f4b15092bf2c | External 3 | Office | Deleted | 0000 | 0000 | 0000 | 0000 |
| 0d323122-912e-40fb-98ec-3f039f46e5b2 | External 4 | Office | Deleted | 0000 | 0000 | 0000 | 0000 |
| 14da2c90-f6ea-448d-94ce-538ecee82426 | External 5 | Office | Deleted | 0000 | 0000 | 0000 | 0000 |
| 883dda80-5f25-4ae9-8d04-a87583ee42cf | Sail Admin | Office | Deleted | 0000 | 0000 | 0000 | 0000 |
| 277e6550-fea0-4b13-875e-dbbead3e5ab6 | Super Admin | Office | Deleted | 0000 | 0000 | 0000 | 0000 |
| dd6b733f-3edc-4795-8582-f7fee10d4ec6 | User | Office | Deleted | 0000 | 0000 | 0000 | 0000 |
| 18e536c7-e0df-40fc-a867-1c367e1a1f67 | Vessel Admin | Ship | Deleted | 0000 | 0000 | 0000 | 0000 |
| 34299522-df6b-42e8-8b39-2319e0bc1404 | Vessel User | Ship | Deleted | 0000 | 0000 | 0000 | 0000 |
| f2d5bf0b-75a0-40d3-8a4d-2efa3a823048 | Vessel User 2 | Ship | Deleted | 0000 | 0000 | 0000 | 0000 |
| 74bedef1-2e0c-4964-8dd1-2c585165f9fa | Vessel User 3 | Ship | Deleted | 0000 | 0000 | 0000 | 0000 |
| d7adc27e-9e05-49e5-b8d4-a44f919840db | Vessel User 4 | Ship | Deleted | 0000 | 0000 | 0000 | 0000 |

### Recorded writers and proposed impact

All 29 screening parent/child/comment/attachment tables were read. There are
106 section-parent rows (B1–B8), but **zero verified submission stamps**
(`submitted_by_uuid` with `submitted_at`). Existing legacy submit labels are
not sign-in verification. Browser-era audit pointers are unverified too.

The following counts are **pointer occurrences**, not distinct people,
operations or candidates. A row's created/updated pointers can count twice.
Numeric legacy pointer `3` resolves by exact parent user ID, not by name.
UUID pointers resolve by exact user UUID. No display-name matching was used.
Today's user role is a **current role**, not a proven role at the time of writing.

| Current role / provenance | Candidate current status | Pointer occurrences | Proposed tab Edit result |
|---|---|---:|---|
| Crewing Manager; numeric legacy ID | In Progress | 4 | Allowed by current In Progress Edit; not verified historical authorship |
| Sail Admin; legacy UUID | Recruited | 22 | Allowed by current Recruited Edit |
| Sail Admin; legacy UUID | Rejected | 32 | Allowed by current Rejected Edit |
| Sail Admin; legacy UUID | Waitlisted | 39 | Allowed by current Waitlist Edit |
| Unknown; comment display-name pointers | Recruited | 10 | Cannot assess writer's role/grant |
| Unknown; comment display-name pointer | Applied, soft-deleted candidate | 1 | Cannot assess writer; deleted candidate must remain refused |
| External 1–5; no verified attributable writer found | All four tabs | Not established | Would be refused: no Edit; whether any legitimate agent needs access is unresolved |
| All 15 active Ship roles | All four tabs | No verified attributable writer found | Would be refused: no Edit; no category-only rule was added |

The 11 unknown occurrences are in `screening_b1_comments` (2),
`screening_b2_comments` (2), `screening_b3_comments` (3),
`screening_b4_comments` (1), `screening_b6_comments` (1), and
`screening_b8_comments` (2). Stored pointers are the display strings
`Sahil, Marine Manager`, `SAIL, other`, and `Samiksha, Office User`.
These strings are not authenticated identifiers; no user's identity or
current role was inferred from them.

Ten candidates have no non-null B1–B8 parent creation/update/submission
writer pointer: non-deleted Applied (1), Screening (1), Recruited (1);
soft-deleted Applied (1), Draft (2), For Approval (1), Recruited (1),
Screening (1). This is not evidence that no one ever edited them.

**Decision recorded:** the user accepted the attribution limitation and
authorized the existing status-tab Edit rule without changing grants.
This does not turn legacy pointers into verified identities and does not
constitute production access clearance. No grants or identities were guessed.

Ordinary vessel users should not recruit unless they have an explicitly
assigned office-recruitment responsibility. This is a recommendation only;
no Ship category ban or role reclassification was implemented.
The scanned candidate schema has no assigned-recruiter field; the inspected
candidate/import paths provide no established per-agent candidate ownership
restriction. Import currently requires a persisted authenticated user, not
tab Edit; this task has not silently changed that separate policy.

### Protected mutation inventory

All paths below are relative to `/api/v2/recruitment`.
Source: `server/routes/v2/recruitment.ts:213–312`.

| Family | Writes (in addition to section upsert / explicit Submit) |
|---|---|
| B1 | Comment POST/PUT/DELETE; attachment POST/DELETE |
| B2 | Reference item POST/PUT/DELETE; comment POST/PUT/DELETE; attachment POST/DELETE |
| B3 | Authority POST/PUT/DELETE; comment POST/PUT/DELETE; attachment POST/DELETE |
| B4 | Certificate item POST/PUT/DELETE; comment POST/PUT/DELETE; attachment POST/DELETE |
| B5 | Test item POST/PUT/DELETE; comment POST/PUT/DELETE; attachment POST/DELETE |
| B6 | Interview item POST/PUT/DELETE; comment POST/PUT/DELETE; attachment POST/DELETE |
| B7 | Training item POST/PUT/DELETE; no screening comments/attachments in this family |
| B8 | Selected-approver POST; comment POST/PUT/DELETE; attachment POST/DELETE |

Each section uses `PUT /candidates/:recCanUuid/screening/bN`;
`submitSection` on that same path is the explicit Submit action.
Child creates carry the parent `bNUuid` in the path; mutations by child ID
must resolve that child's stored parent, not trust browser candidate data.
Reference update/delete paths use `/items/:refUuid`;
authorities use `/authorities/:authUuid`.
B4/B5/B6/B7 updates use `cert-items`, `test-items`, `interview-items`,
`training-items`, while deletes use `certs`, `tests`, `interviews`, `training`.
Those alternate spellings must not be missed.

GET section, item, comment, attachment list and raw file routes are reads.
`POST /screening/b8/approver-details` is also a **read**, not a mutation.
Existing attachment access guards/redaction at router lines 117–119 and
raw screening byte routes at lines 347–353 remain unchanged.
File creation currently occurs in the controller before the service write;
authorization now precedes that side effect.

Adjacent candidate status PATCH, candidate-profile mutations, import,
separate `/approvals`, suitability and candidate-decision routes were also
identified. They are not alternate B1–B8 table upserts in this router.
The approvals engine and gateway policy were not changed.

## Evidence and remaining work

All investigation queries used `BEGIN ... READ ONLY` and rollback. Raw results
and SQL helper are retained under `generated-artifacts/auth-hardening/` and
`.local/verification/task454-preflight.mjs`; no application startup,
mutation helper, cleanup, seeding or migration was used for this preflight.
Development fingerprints were taken before changes for all 290 public tables,
16,199 rows, not just selected categories.

The full-run report is
`generated-artifacts/auth-hardening/full-run.json`; gate output and the final
compiler, fingerprint and backend-start measurements are reported with delivery.
Automated tests use the existing registered test-database guard and backend.

### Implementation and verification

`server/v2/recruitment/screeningWriteAccess.ts` wraps all eight exported
controllers' mutation methods, covering all **62** inventoried write routes.
It resolves stored parent/child links, locks the current candidate first,
reads its stored status, resolves the authenticated persisted parent role,
and checks Edit on that tab beneath the Recruitment menu. There is no role-name,
Office/Ship or development-bypass exemption for these mutations.

It then rechecks/locks the parent and child under the candidate lock.
Matching browser ownership echoes are removed; conflicting ownership is refused.
`screeningDb.ts` keeps repositories, services and submission stamps on the
same transaction without changing the global database accessor or Accounts.
Responses are withheld until commit; controller-handled errors roll back.
This is a short authorization transaction, not submission locking/history.
Candidate status PATCHes acquire the database's normal row lock, so a screening
write waiting behind a status change uses the committed new status and tab.
Deleted/orphaned/cross-tenant/unmapped records fail closed. File writing/deletion
occurs only after authorization. Read/download routes are unchanged, including
the read-only approver-details POST.

The new integration suite covers all eight sections and four tabs; View-only,
Create-only, different-tab Edit, ungranted vessel callers, all 62 mutation
routes, unchanged denied children, zero denied file writes/deletes, reparenting,
deleted children/parents/candidates, orphaned children, another tenant,
status races, authorized child/file behavior and read-only report output.
The old submission-provenance suite now seeds a synthetic Office Edit role;
its eight formerly permissive caller tests explicitly reject ungranted Ship
callers and preserve the Office stamp. Those eight full test names were
deliberately updated in the Company Forms manifest; no suite/test was removed.

The production script is **built but has not been run on production**:

```sh
# Operator supplies DATABASE_URL through the environment; never paste/log it.
node scripts/recruitment-production-access-check.mjs > recruitment-access-review.json
```

Only the database connection is configured. The script imports no application,
starts no backend, performs no migrations/seeding, requests a read-only
connection, and starts an explicit repeatable-read read-only transaction.
It checks required schema columns before reporting, scans all 29 screening
tables, lists every attributable writer and current role/tab/Edit result,
distinguishes verified stamps from unverified pointers, and flags unknown
users/roles, missing audit pointers, orphaned/deleted candidates, missing grants
and unmapped statuses (including candidates with no writer).
Selected approvers are not misreported as writers.

Exit **0** means a complete report with no flags; **2** means a complete report
that requires review; **1** means missing configuration/schema or an incomplete
report. Neither a flag nor an unknown status is silently cleared. The report's
current role is not a claim about the role held when a historical write occurred.

Synthetic registered-test-database evidence exercises refusal of writes inside
the report transaction, unchanged content fingerprints for all 34 inspected
data/master tables, flagged missing grants/unknown writers, verified stamps,
unmapped candidates with no writer, and a missing-schema refusal. Automated
fixtures are cleaned up only in that isolated database.

**Still required before deployment:** the production operator runs this script
against each actual tenant database, reviews its flagged list with the client,
and resolves access/unmapped-status decisions. Do not run it against production
as the Replit Agent. Development data is not production clearance.

No file in `server/v2/approval-engine/`, Accounts or sync was changed.
The accepted Sail Admin/Super Admin no-assigned-approver fallback remains.
No development fixture was created or changed; isolated automated fixtures
are not added to the main-preview fixture register.

### Separate finding, not repaired

A non-empty `POST /screening/b8/approver-details` selection hits PostgreSQL
`22P02` in the existing `ScreeningB8Repository.getApproverDetailsByUuids`
array binding (`ANY` receives a scalar for one selection).
This is a read-path defect, not a new authorization refusal. The read handler
is not wrapped or changed in this task; an empty selection still returns 200
without Edit. The existing SQL is left unchanged for a separately approved fix.
