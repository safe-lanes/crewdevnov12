# Crew Database Part A (Dashboard) — Release Notes

## Scope and Access Control Model
- Enforces **A — Dashboard** as a single on/off server-side control on its existing **CP Dashboard** Access Control grant row (no deny-only conversion, no seeded denials, no database migration, no item-by-item rules inside the Dashboard).
- **Part A controls the whole Dashboard:**
  - `GET /api/v2/crew-pool/crew/:crewUuid/dashboard` requires both **Crew Database** View and **CP Dashboard** View on the server. When denied, the server sets `X-Crew-Dashboard: Restricted`, returns `403 { error: "Restricted" }`, and sends no Dashboard data.
  - When Part A View is denied, the Crew Database UI (including `?section=A` deep links) renders `"Restricted"` and skips fetching `/dashboard`, while preserving the Terminated reactivation status card when the user holds Terminated View + Edit.
  - The Crew Information PDF (`generateCrewInfoPDF`) prints `"Restricted"` for `PART A - DASHBOARD` when Part A View is denied.
- **Items sourced from other parts:** Protections already built for **Parts B, C, and F** inside the Dashboard stay unchanged. Items sourced from other parts follow those parts only where already built (B, C, F).
- **Access Control info icon (`CP Dashboard`):** Added `"Also shown in Promotions (review/checklist) and Management Dashboard (rank history). Those screens have their own rows."`

## Sibling Dashboard Endpoints (Own Screen Rows)
- **Promotions dashboard** (`GET /api/v2/crew-pool/crew/by-emp-no/:empNo/dashboard`): guarded by `requireAnyPermission(["Promotions", "Promotions All"], "view")`, independent of `CP Dashboard`.
- **Management Dashboard rank history** (`POST /api/v2/crew-pool/dashboard/ranks-as-of`): guarded by `requirePermission("Dashboard", "view")`, independent of `CP Dashboard`.

## Production Release Checklist (Mandatory Before Release)
- **Development roles and users are not realistic data.** Role comparisons run in development verify permission logic only and must not be treated as an assessment of real production impact.
- **Before releasing to production**, operators must run the read-only per-tenant access check against every production tenant database and review the `dashboardPart` section in full:
  - Command: `DATABASE_URL=<tenant_read_only_url> node scripts/crew-database-production-access-check.mjs`
  - Review every role and stored user count reported as losing access across all three paths:
    1. Crew Database Dashboard (`GET /api/v2/crew-pool/crew/:crewUuid/dashboard`)
    2. Promotions dashboard (`GET /api/v2/crew-pool/crew/by-emp-no/:empNo/dashboard`)
    3. Management Dashboard rank history (`POST /api/v2/crew-pool/dashboard/ranks-as-of`)

## Measured Request Latency (Isolated Test Schema)
- `GET /api/v2/crew-pool/crew/:crewUuid/dashboard`: **15.94 ms** (Part A allowed) vs **8.76 ms** (Part A denied, short-circuited before `dashboardService.getDashboardSummary`).

## Discuss following point with your Development Team
1. **`crewAttachmentAccess` on `/crew/by-emp-no/:empNo/dashboard` (`server/v2/shared/attachmentAccess.ts` line 159):** Currently checks `Crew Database` View on every `/crew/by-emp-no/:empNo/*` request. Because `GET /api/v2/crew-pool/crew/by-emp-no/:empNo/dashboard` is now guarded by `Promotions` / `Promotions All` View, any Promotions-only role (including Ship roles) without `Crew Database` View is still blocked by `crewAttachmentAccess`. Swapping that borrowed check out is a separate decision because it would grant access to Promotions-only roles that were previously blocked.
2. **`GET /api/v2/crew-pool/crew/:crewUuid/assignments`:** Currently authentication-only in `crewAssignmentsController.ts` (used by Part G `CrewCompanyFormsHistory`). Out of scope for Part A.
