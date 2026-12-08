# Crew Database Stage 2 — Medical-only release slice

Part F now has **three Medical narrowing leaf rows**. This supersedes the
earlier two-row decision: Doctor visits is no longer part of Clinical details.
Parts A–E and G remain outside the slice; Part H behaviour and Approval Workflow
are unchanged (H1/H2 display labels are now Comments/Actions).

## Operator steps

1. Apply missing migrations in tenant-ledger order:
   - **0289 — Medical deny-only storage and strict legacy JSON projection.**
     No CP source grant is updated and no denial is seeded.
   - **0290 — Medical storage compatibility check.**
     Refuses missing or unsupported storage instead of silently granting.
   - **0291 — Separate F2 Doctor visits denials.**
     Expands deny-only storage and copies each existing Clinical denial,
     including its action, actor and timestamps, to F2. No CP grant is changed.
   All originated on **crew_sahil / Crew Database Stage 2**. Coordinate
   numbering if another branch introduced these numbers before merging.
2. Run the existing read-only `scripts/crew-database-production-access-check.mjs`
   for every production tenant. Review its `medicalParts` and
   `perScreenGuardAlignment` sections, including any office role holding
   **Vessel → Doctor Visits** (`Onboard Medical`) View without **CP Medical**
   View and any ambiguous source. The report does not change grants.
3. Ask each client to review **F1 Clinical details** and **F2 Doctor visits**
   access. All three leaves inherit the client's existing **CP Medical** rights;
   existing Clinical restrictions on visits are preserved by 0291.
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

Under Crew Database, **F — Medical** retains the existing CP Medical controls:

```text
F — Medical
  F1 — Pre-joining medicals         [group only; no action controls]
    Fitness & expiry               [View / Create / Edit / Delete]
    Clinical details               [View / Create / Edit / Delete]
  F2 — Doctor visits               [View / Create / Edit / Delete]
```

Absence of an override means inherit; a stored row can only deny one action.
The main Save commits menu grants, Medical denials and audit facts together.
Checked means allowed, unchecked means denied, and an unavailable action is
greyed. Each leaf's information icon names its fields and inherited CP Medical
source and explains unavailable controls. Only one atomic Save is required.

Under the per-screen access rule, each screen is governed only by its own Access
Control row. The three Crew Database Medical rows control Crew Database F1/F2
and the exports, PDFs, reports and assistant answers produced from them; they
never narrow another module's screen that has its own row.

- **Vessel crew-list expiry summary:** follows only its existing Vessel
  authority (**Vessel View plus Vessel Database View**). A Crew Database
  Fitness & expiry denial does not narrow it.
- **Vessel → Doctor Visits:** follows its own **Vessel → Doctor Visits**
  (`Onboard Medical`) View row (plus **Vessel** View for office users)
  independently of Crew Database Medical / F2 denials. Its Access Control info
  icon notes: *"Shows onboard clinical visit records."* Crew Database F2 Doctor
  visits controls the Crew Database F2 view, attachments, legacy `doctorVisits`
  JSON, and Crew Database exports/PDFs/reports. Crew Database writes remain
  unavailable to vessel-classified users; this release does not reopen them.

## Data and export rules

Fitness owns the F1 identifiers, vessel, examination date, fit-for-duty,
expiry, ordering and standard audit/sync columns. Clinical owns F1 attachment
reference, BP, weight, medication and clinic/hospital, plus
crew_medical_attachments. F2 owns every crew_doctor_visits column, every
crew_doctor_visits_attachments column and the legacy doctorVisits JSON.
See docs/crew-medical-f2-report.md for the complete non-overlapping partition.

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
- With no denials, compare all three Medical leaves and Vessel crew-list expiry.
- Deny Fitness View: check Crew Database F1, dashboard/expiry indicators and
  Crew Database exports say Restricted, while the Vessel crew-list expiry
  summary remains governed only by Vessel View plus Vessel Database View and
  is unaffected.
- Deny Clinical View: check F1 clinical fields and medical files are Restricted,
  while F2 visits and visit files remain available if F2 permits them.
- Deny F2 View: check Crew Database F2, visit attachments/previews/raw
  downloads, provenance and Crew Database PDFs/reports say Restricted; verify
  F1 Clinical details remains available if its own leaf permits it, and Vessel →
  Doctor Visits continues under its own row.
- Verify an authorised vessel user can still use Doctor Visits independently.
- Verify mixed forbidden mutations make no record or file change.
- Change and restore a denial using one Save; verify plain audit wording,
  the captured actor/role/permission/part labels and rollback on failure.

Use designated fixtures for recording tests, not real crew medical records.

## Rollback limitations

Do not simply deploy older code while retaining configured denials: older
code does not enforce them. Do not drop override or audit rows to simulate
a rollback. An operator must approve a coordinated rollback that preserves
captured history and accounts for any narrowed access. None of these migrations
deletes Medical records or files, changes an existing CP grant, or provides
a data-loss rollback.

## Discuss following point with your Development Team

The team-owned operational training separation remains a separate delivery.
This slice does not change its three readers, its attachment routes or
existing CP Training Certificates dependencies.
