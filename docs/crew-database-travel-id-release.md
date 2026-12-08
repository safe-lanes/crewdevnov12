# Crew Database Part C (Travel & ID Documents) — Release Notes

## Scope and Access Control Model
- Enforces **C — Travel & ID documents** server-side under the per-screen Access Control rule while keeping the existing **CP Travel ID Documents** Access Control row and its stored grants unchanged (no deny-only conversion, no seeded denials, no database migration).
- Standing structure rule: Parts A, C, D, E, and F retain their existing grant rows (`CP …`); only Parts B and G use deny-only overrides.
- Crew Database Part C server reads require both **Crew Database** View and **CP Travel ID Documents** View, filtered in PostgreSQL:
  - `GET /api/v2/crew-pool/crew/:crewUuid/documents`, `GET /api/v2/crew-pool/crew/:crewUuid/visas`, `GET /api/v2/crew-pool/crew/:crewUuid/visas/expiring` return `403 { error: "Restricted" }` when denied and filter in SQL.
  - `GET /api/v2/crew-pool/crew/:crewUuid/profile` filters `crew_documents` and `crew_visas` in SQL, sets `X-Crew-Travel-Id: Restricted`, and returns `travelIdAccess: "Restricted"`, `documents: "Restricted"`, `visas: "Restricted"`.
  - Attachment raw routes (`crew_documents_attachments`, `crew_visas_attachments`) return `403` when Part C is denied.
  - Crew Database UI, deep links (`?section=C`, `&doc=`, `&visa=`), and the Crew Information PDF print `"Restricted"` when denied — never blank, expired, or compliant, with no expiry colours or hints.
- Part C writes, bulk import, and recruitment transfer remain on their existing `CP Travel ID Documents` / workflow checks unchanged.
- Access Control info icon on **CP Travel ID Documents** updated to: `"Also shown in Vessel → Crew List and Vessel → Planning (expiry). Those screens have their own rows."`

## Alerts and Vessel Planning Expiry
- **Alerts** (`GET /api/v2/alerts/events/for-current-user`, `POST /api/v2/alerts/events/:aeuuid/acknowledge`, `POST /api/v2/alerts/scan`):
  - Resolves the actor's role strictly on the server via `resolveRequestRole(req)`; the client-supplied `roleName` query parameter is no longer trusted for any alert type.
  - Gates `document_expiration` and `visa_expiration` by Part C View (plus current onboard vessel scope for Ship roles) directly in PostgreSQL and in acknowledge/scan responses.
- **Vessel planning expiry** (`GET /api/v2/vessel/:vesselUuid/planning`):
  - Closes the authentication-only leak by requiring **Vessel → Crew List** View OR **Vessel → Planning** View.
  - Does **not** narrow Vessel planning expiry by Crew Database Part C.

## Impact and Gap-Closing Losses (Development Preflight, 46 Active Roles)
- **Part C read gains:** 0 roles.
- **Part C screen-visible roles losing access:** 0 roles.
- **Part C write gains or losses:** 0 roles.
- **Part C server-read gap-closing losses** (5 roles, 4 stored users — already could not see Part C on screen because they held Crew Database View without CP Travel ID Documents View):
  - `Master` (Ship, 0 stored users)
  - `TEST ONLY Crewing Executive` (Office, 1 stored user)
  - `TEST ONLY DPA` (Office, 1 stored user)
  - `TEST ONLY Marine Superintendent` (Office, 1 stored user)
  - `TEST ONLY Sail Admin` (Office, 1 stored user)
- **Alerts:** 0 legitimate recipients losing access (`Admin` [1], `Sail Admin` [8], `Super Admin` [2] hold both grants); 30 roles (15 stored users) lose spoofed `?roleName=` access.
- **Vessel planning expiry:** 0 screen-visible roles losing access; 23 roles (3 stored users: `External 4` [2], `PDF Layout Review Vessel` [1]) lose authentication-only access.

## Files and Frozen Records Owned by Other Workflows
- Files and frozen records owned by other workflows — including Vessel Crew List and Vessel Planning operational expiry views, Recruitment candidate records, Company Forms snapshots/artifacts, and attachment routes owned by the development team — keep their existing permissions and are **not** narrowed by Crew Database Part C.

## Measured Database-Side Query Times (Isolated Test Schema)
- Crew list (`crewMembersService.getAllWithDetails`): **9.55 ms** (Part C allowed) vs **5.27 ms** (Part C denied).
- Full profile (`crewMembersService.getFullProfile`): **18.03 ms** (Part C allowed) vs **15.10 ms** (Part C denied).

## Discuss following point with your Development Team
1. **Non-Part-C alert types (`relief_due`, `appraisal_due`):** `GET /api/v2/alerts/events/for-current-user`, `acknowledge`, and `scan` now resolve the user's role on the server instead of trusting `roleName`, while keeping existing policy/recipient filtering unchanged for non-Part-C alert types. Review and align `relief_due` and `appraisal_due` with per-screen Access Control rules when those modules are hardened.
2. **Legacy `GET /api/crew-members` endpoint (`server/database.ts`):** Now masks `documents` and `visas` as `'Restricted'` in PostgreSQL when Part C is denied. Plan removal of this legacy endpoint once all callers are confirmed retired.
