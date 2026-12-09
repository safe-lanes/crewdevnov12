# Crew Database Screen-Level Enforcement (Parts E, D, G History, and Promotions) — Release Notes

## Standing Rule and Scope
- Each screen shows or refuses its own data according to its own Access Control row.
- Existing grant rows are kept as-is (no deny-only conversion, no seeded denials, no database migration, no cross-screen info-icon text, and no item-by-item rules inside a screen).

## Enforced Endpoints and Checks

### 1. Part E — Sea Service (`Crew Database` View + `CP Sea Service` View)
- `GET /api/v2/crew-pool/crew/:crewUuid/profile` — omits `seaService` (`"Restricted"` + `seaServiceAccess: "Restricted"`, skips DB rows via SQL `false`) when denied.
- `GET /api/v2/crew-pool/crew/:crewUuid/sea-service` — returns `403 { "error": "Restricted" }` and `X-Crew-Sea-Service: Restricted` when denied.
- `GET /api/v2/crew-pool/crew/:crewUuid/sea-service/by-type` — returns `403 { "error": "Restricted" }` when denied.
- `GET /api/v2/crew-pool/crew/:crewUuid/sea-service/experience` — returns `403 { "error": "Restricted" }` when denied.
- `GET /api/v2/crew-pool/sea-service/attachments/:attUuid/raw` — returns `403` `"Restricted"` when denied.
- Crew Information PDF (`client/src/lib/generateCrewInfoPDF.ts`, `drawPartE`) — prints `"Restricted"` for E1 and E2 when `seaServiceAccess === "Restricted"`.

### 2. Part D — Training & Certificates (`Crew Database` View + `CP Training Certificates` View)
- `GET /api/v2/crew-pool/crew/:crewUuid/profile` — omits `education`, `licenses`, and `trainingCourses` (`"Restricted"` + `trainingCertAccess: "Restricted"`, skips DB rows via SQL `false`) when denied.
- `GET /api/v2/crew-pool/crew/:crewUuid/education` — returns `403 { "error": "Restricted" }` and `X-Crew-Training-Cert: Restricted` when denied.
- `GET /api/v2/crew-pool/crew/:crewUuid/licenses` — returns `403 { "error": "Restricted" }` when denied.
- `GET /api/v2/crew-pool/crew/:crewUuid/licenses/expiring` — returns `403 { "error": "Restricted" }` when denied.
- `GET /api/v2/crew-pool/crew/:crewUuid/training` — requires `Crew Database` View + (`CP Training Certificates` View OR `Appraisals` View) so `AppraisalForm_v2.tsx` Part B1 auto-fetched trainings remain visible on the Appraisals screen.
- `GET /api/v2/crew-pool/crew/:crewUuid/training/expiring` — returns `403 { "error": "Restricted" }` when denied.
- `GET /api/v2/crew-pool/education/attachments/:attUuid/raw`, `.../licenses/attachments/:attUuid/raw`, `.../training/attachments/:attUuid/raw` — returns `403` `"Restricted"` when denied.
- Crew Information PDF (`client/src/lib/generateCrewInfoPDF.ts`, `drawPartD`) — prints `"Restricted"` for D1, D2, and D3 when `trainingCertAccess === "Restricted"`.
- Untouched: the three operational training readers and all routes handed to the development team under #482.

### 3. Part G History (`GET /api/v2/crew-pool/crew/:crewUuid/assignments`)
- Requires `Crew Database` View + (Part G effective View OR `CP Sea Service` View) so Part E1 vessel-synced row detection (`isVesselSynced`) remains intact for Part E roles while roles without Part G or Part E receive `403 { "error": "Restricted" }`.

### 4. Promotions (`GET /api/v2/crew-pool/crew/by-emp-no/:empNo/dashboard`)
- Follows `Promotions` / `Promotions All` View only (`requireAnyPermission(["Promotions", "Promotions All"], "view")`).
- Removed the borrowed `Crew Database` View check in `server/v2/shared/attachmentAccess.ts` for `/crew/by-emp-no/:empNo/dashboard` only (keeping `Crew Database` View on `/crew/by-emp-no/:empNo`).

## Production Release Checklist (Mandatory Before Release)
- **Development roles and users are not realistic data.** Do not treat development role counts as production impact.
- Before releasing to production, run the read-only per-tenant access check against every production tenant database and review `screenEnforcementParts`:
  - Command: `DATABASE_URL=<tenant_read_only_url> node scripts/crew-database-production-access-check.mjs`

## Discuss following point with your Development Team
1. **B6 signature-file routes, Part H behaviour, `POST /api/v2/reports/run`, client permission fallback, and `server/v2/approval-engine`:** Intentionally left unchanged as out-of-scope boundaries.
2. **Operational training readers and #482 routes:** The three operational training readers and routes handed to the development team under #482 were intentionally left untouched.
3. **Shared cross-screen callers preserved by design:** `AppraisalForm_v2.tsx` (Part B1) currently calls `GET /api/v2/crew-pool/crew/:crewUuid/training` (allowed via `Appraisals` View + `Crew Database` View), and `CrewInfoForm_v2.tsx` (Part E1 `isVesselSynced`) calls `GET /api/v2/crew-pool/crew/:crewUuid/assignments` (allowed via Part G View OR `CP Sea Service` View). If the team later prefers dedicated screen-owned endpoints for those two callers, those allow-lists can be narrowed further in a future change.
