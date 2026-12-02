# Crew Database Stage 2 — Medical-only release slice

This release introduces only the two Medical narrowing rows. Parts A–E and G
remain outside the slice; Part H and Approval Workflow are unchanged.

## Operator steps

1. Apply missing migrations in tenant-ledger order:
   - **0289 — Medical deny-only storage and strict legacy JSON projection.**
     No CP source grant is updated and no denial is seeded.
   - **0290 — Medical storage compatibility check.**
     Refuses missing or unsupported storage instead of silently granting.
   Both originated on **crew_sahil / Crew Database Stage 2**. Coordinate
   numbering if another branch introduced these numbers before merging.
2. Run the existing read-only `scripts/crew-database-production-access-check.mjs`
   for every production tenant. Review its `medicalParts` section and any
   ambiguous source. The report does not change grants.
3. Ask each client to review **Clinical details** access. Both Medical rows
   initially inherit the client's existing **CP Medical** rights.
4. Verify no configured entitlement changes when the override table is empty.
   Stop on any gain or unexpected legitimate loss; do not compensate by
   silently changing existing CP grants.

The compatibility comparison measures effective existing **CP Medical**
actions and the independent operational summary, not an assurance that old
unguarded direct requests remain available. Medical reads/files now enforce
their CP source as well as their existing Crew Database and subject boundary.
The operator report separately flags `medicalDirectReadGapClosed` for roles
with Crew Database View but no CP Medical View. Their Medical tab was not
authorised by its CP source; that direct-request gap is closed without granting
or revoking a client permission. Review any claimed legitimate dependency
rather than widening a source or changing a client grant.

No production database was queried during development.

## What administrators see

Under Crew Database, **F — Medical** is a heading without action cells:

- **Fitness & expiry** — View / Create / Edit / Delete.
- **Clinical details** — View / Create / Edit / Delete.

Absence of an override means inherit; a stored row can only deny one action.
The main Save commits menu grants, Medical denials and audit facts together.
Each cell names its source and displays **Inherited — allowed**,
**Inherited — unavailable**, or **Denied**. A disabled control states why.

The Vessel crew-list expiry summary is deliberately different: it retains
**Vessel View plus Vessel Database View**, not CP Medical View. A Fitness
View denial can narrow that summary to **Restricted** but cannot grant it.
With no denial, the six roles identified in the compatibility preflight
retain their existing summary.

Vessel Doctor Visits authority remains independent. Office Doctor Visits
retains its existing doorway grants and additionally requires Clinical
details View. Crew Database writes remain unavailable to vessel-classified
users; this release does not reopen them.

## Data and export rules

Fitness owns the F1 identifiers, vessel, examination date, fit-for-duty,
expiry, ordering and standard audit/sync columns. Clinical owns F1 attachment
reference, BP, weight, medication and clinic/hospital, every F2 doctor-visit
field, and both Medical attachment tables. See the exact shared field
partition; there is no overlap.

Clinical-only F1 editing uses an opaque reference, not the withheld
Fitness-owned record UUID. It remains subject to the same role, action,
crew ownership and parent-lock checks. The reference grants no access.

SQL projects denied fields before results leave PostgreSQL. Unknown legacy
`preJoiningMedicals` properties are refused, not passed through.
Restricted content must display **Restricted**, not an empty, compliant,
zero or expired value. Fitness-only readers do not receive doctor-visit
counts or a complete latest-Medical object.

## Post-deployment checks

- Sign in through the parent application as representative client roles.
- With no denials, compare both Medical parts and Vessel crew-list expiry.
- Deny Fitness View: check F1, dashboard/expiry indicators, exports and the
  Vessel crew-list summary. Each restricted disclosure must say Restricted.
- Deny Clinical View: check F1 clinical fields, F2, attachment previews/raw
  downloads, PDFs/reports and the Office Doctor Visits doorway.
- Verify an authorised vessel user can still use Doctor Visits independently.
- Verify mixed forbidden mutations make no record or file change.
- Change and restore a denial using one Save; verify plain audit wording,
  the captured actor/role/permission/part labels and rollback on failure.

Use designated fixtures for recording tests, not real crew medical records.

## Rollback limitations

Do not simply deploy older code while retaining configured denials: older
code does not enforce them. Do not drop override or audit rows to simulate
a rollback. An operator must approve a coordinated rollback that preserves
captured history and accounts for any narrowed access. Neither migration
deletes Medical records or files, changes an existing CP grant, or provides
a data-loss rollback.

## Discuss following point with your Development Team

The team-owned operational training separation remains a separate delivery.
This slice does not change its three readers, its attachment routes or
existing CP Training Certificates dependencies.
