# Promotions Access Control — Stage 1 Release Notes

## Scope
Stage 1 closes all unchecked server doors on `/api/v2/promotions/*` without adding section rows (Stage 2) or changing checklist verification mechanics (Stage 3).

## Endpoint Enforcement
- `GET /api/v2/promotions/criteria-master`: requires `Promotions` View.
- `GET /api/v2/promotions/reviews`: requires `Promotions` View **or** `Dashboard` View (for the Dashboard promotions chart and drill-down). Vessel logins receive only reviews for crew currently On Board one of their assigned vessels.
- `GET /api/v2/promotions/reviews/by-uuid/:reviewUuid`, `/by-id/:id`, `/crew/:crewMemberId`, `/crew/:crewMemberId/rank/:promotionToRank`, and `GET /api/v2/promotions/attachments/:attUuid/raw`: require `Promotions` View, plus currently-OnBoard scoping for Vessel logins.
- `POST /api/v2/promotions/reviews`: requires `Promotions` View + `Promotions All` (Create **or** Edit), plus currently-OnBoard scoping and no Part B/C writes for Vessel logins.
- `PATCH /api/v2/promotions/reviews/:reviewUuid`:
  - Requires `Promotions` View + `Promotions All` Edit for any change to Part A review fields, Part B (Approval), Part C (Execution), or status/lock fields, plus currently-OnBoard scoping and no Part B/C writes for Vessel logins.
  - **Temporary Stage 1 rule (to be replaced by Stage 2 checklist rows):** a `PATCH` that changes **only** checklist data (`checklistProgressData`: Completed ticks, comments, verifications, checklist attachments, verifier name), compared canonically against the stored review, requires `Promotions` View (plus the currently-OnBoard limit for Vessel logins), matching today's progress-bar behaviour.
- `DELETE /api/v2/promotions/reviews/:reviewUuid`: requires `Promotions` View + `Promotions All` Delete, plus currently-OnBoard scoping for Vessel logins.
- `POST /api/v2/promotions/reviews/backfill`: Office-only, requiring `Admin` View + `Access Control` Edit.

## Approved Narrowing — Vessel Logins
- Vessel (Ship) logins can read and write promotion reviews and checklists **only for crew currently On Board** one of the actor's assigned vessels (`crew_assignments.is_current = true`, `assignment_type = 'OnBoard'`, `NOT COALESCE(is_deleted, false)`, `COALESCE(sign_off_date, '') = ''`, `vessel_uuid` in actor's vessel scope, non-deleted `crew_members_v2`).
- This deliberately removes crew on leave (and signed-off crew) from a Master's Promotions list.
- Vessel logins are blocked on the server from writing Part B (Approval) or Part C (Execution) fields or advancing status to `approved` or `completed`, matching the browser's "For Office use only" restriction.

## Server-Derived Actor Identity
- Every Promotions write (`POST /reviews`, `PATCH /reviews/:reviewUuid`, `DELETE /reviews/:reviewUuid`, `POST /reviews/backfill`) derives the actor strictly from the authenticated login (`req.user` / `master_users.user_uuid`) and ignores `req.body.auditUserUuid`.

## Production Preflight Check
- Extended `scripts/crew-database-production-access-check.mjs` with `scripts/promotions-access-report.mjs` (read-only) to list every role affected by Stage 1 before deployment.
