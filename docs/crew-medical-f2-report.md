# Separate F2 Doctor visits — implementation and evidence

## Scope

F — Medical retains the existing CP Medical controls. F1 — Pre-joining
medicals is a control-free grouping of Fitness & expiry and Clinical details.
F2 — Doctor visits is the third deny-only leaf and inherits CP Medical.
H1/H2 labels become Comments/Actions without changing their permissions.

Migration 0291 was created on crew_sahil, staged outside the watched migration
directory pending preflight. It expands only the deny resource allowlist and
copies every existing Clinical denial to F2, preserving actor and timestamps.
This preserves existing denials as well as inherited grants. No source grant
or historical audit entry is changed.

## Final non-overlapping partition

* **Fitness & expiry:** crew_pre_joining_medicals id, med_uuid, crew_uuid,
  vessel_uuid, vessel_name, examination_date, fit_for_duty, expiry_date,
  sort_order, created_at, updated_at, created_by_uuid, updated_by_uuid,
  is_deleted, is_sync; corresponding approved legacy aliases.
* **Clinical details (F1 only):** attachment_ref, bp, weight,
  any_medication_prescribed, clinic_hospital, and every column of
  crew_medical_attachments; corresponding approved legacy aliases.
* **F2 — Doctor visits:** every column of crew_doctor_visits and
  crew_doctor_visits_attachments, including identity, clinical data,
  provenance and audit columns; the legacy crew doctorVisits JSON column.

Unknown preJoiningMedicals properties continue to fail closed. F2 contains
no pre-joining medical field. F1 contains no visit field or visit count.
Vessel-only Doctor Visits authority is independent of all three leaves.

## Verification

Pending implementation and gates. No claim of completion yet.

## Discuss following point with your Development Team

None proposed outside the approved slice.
