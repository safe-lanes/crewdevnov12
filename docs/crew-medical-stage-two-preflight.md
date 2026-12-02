# Medical Stage 2: release compatibility stop

This retains the original pre-approval stop-point evidence. Its development-write
and “Verification not claimed” statements describe that historical point, not
the completed implementation. See
[the implementation report](crew-medical-stage-two-implementation-report.md)
for final commits, measurements, gates and the startup/write attestation.

## Status

**Compatibility decision approved; implementation may proceed.**

The operator chose to preserve the Vessel crew-list summary's existing authority:
Vessel View plus Vessel Database View. It does not inherit CP Medical View.
With no denial, all six roles below retain their existing operational summary.
An explicit Fitness & expiry View denial replaces the summary with `Restricted`;
it cannot grant access. The grid must describe both sources in plain text.
Vessel Doctor Visits authority remains independent. The comparison below is
the original pre-decision evidence, not a completed implementation test.

Source baseline: `b78d1bf4f5dcaa11bca8e34dcda040c6eda1d1de`.
Role/grant snapshot: **2 December 2026, 07:49:38 UTC**.

The approved Medical slice requires both new rows to inherit CP Medical,
enforcement across planning/list summaries, and no legitimate entitlement loss
on release. The existing operational medical-expiry summary has a different
authority. Those requirements need a decision before enforcement can proceed.

## The specific loss

Six active configured roles have both **Vessel View** and **Vessel Database
View**, but no CP Medical View:

| Role | Vessel View | Vessel Database View | CP Medical View |
|---|---|---|---|
| Master | Yes | Yes | No |
| TEST ONLY Chief Officer | Yes | Yes | No |
| TEST ONLY Master | Yes | Yes | No |
| TEST ONLY Onboard Medical Vessel | Yes | Yes | No |
| Vessel Admin | Yes | Yes | No |
| Vessel User | Yes | Yes | No |

The current Vessel crew-list/planning response includes medical expiry without
requiring CP Medical. If every operational fitness disclosure must instead
satisfy the proposed CP Medical inheritance, those roles would receive
**Restricted immediately**, even with no new deny override.

This is a configured workflow entitlement, not merely an API request to a
hidden Crew Database part. It does not prove that each role currently has a
signed-in user, an assigned vessel or a populated medical record. No claim is
made about observed user traffic or production roles.

### Source evidence

- `server/v2/vessel/routes.ts:57`: GET
  `/api/v2/vessel/:vesselUuid/planning`.
- `server/v2/vessel/controllers/vesselPlanningController.ts:166-174`: invokes
  the planning service and returns its result; no CP Medical check.
- `server/v2/vessel/services/vesselPlanningService.ts:232-251`: reads
  pre-joining medicals and derives the latest medical expiry.
- Same service, `918-946`: enriches planning rows with `medicalExpiring`.
- `client/src/modules/vessel/VesselModule_v2.tsx:676-680`: the Vessel Database
  page is available through its existing View right.
- Same component, `1843-1850`: renders `planning.medicalExpiring`, without a
  CP Medical View requirement.
- `server/v2/shared/operationalAttachmentAccess.ts:8-15`: its planning guard
  concerns planning attachments; it does not add CP Medical to this response.

No operational training reader, attachment route or other product file was
changed during this investigation.

## Isolated comparison

The registered `sail_automated_tests` identity was verified against the
independently registered test identity and the protected development identity.
The development snapshot was read inside a repeatable-read, read-only
transaction with the connection default also read-only.

Copied only permission facts into a disposable isolated schema:

- **61 stored roles**, including **46 active roles**.
- **124 existing grant facts** across CP Medical, Crew Database, Vessel,
  Vessel Database and Doctor Visits.
- No users, assignments, crew, medical records or attachments were copied.

For every role, compared the existing CP Medical source bits and category
restriction with both proposed rows when no denial exists:

```text
Initial Medical part-action differences: 0
Configured operational fitness-summary losses: 6
Office Doctor Visits doorway losses in this snapshot: 0
STOP — release-time workflow entitlement loss requires a decision.
```

This is a comparison of the proposed permission model, **not verification of
a built guard**. Additional existing identity, Crew Database read, subject and
lifecycle checks still apply. Equal CP bits alone do not establish equal
end-to-end access; the six operational losses demonstrate that distinction.

Full per-role before/after results, including inactive/deleted roles and source
identifiers, are retained in:

- `generated-artifacts/medical-stage-two-preflight/role-comparison.json`
- `generated-artifacts/medical-stage-two-preflight/report.html`
- Reproduction script:
  `generated-artifacts/medical-stage-two-preflight/check.mjs`

The HTML report lists all 61 roles and both new rows' initial actions. The JSON
also identifies the disposable schema. Both comparison schemas created during
the investigation were dropped, including all copied rows.

## Decision needed

There are two materially different policies; neither is silently chosen:

1. **Require CP Medical-based Fitness View on the operational summary.**
   The six listed roles lose the summary on release. That loss needs explicit
   acceptance; do not conceal it by granting CP Medical.
2. **Preserve the operational summary's existing authority when no new denial
   is configured.** Define how an explicit Fitness denial affects that
   independently authorised summary and how the grid explains this context.
   This is not the same as a universal CP Medical parent and needs approval
   before implementation.

Vessel-only Doctor Visits stays independent under either interpretation.
No proposal is made to broaden clinical, Crew Database or attachment access.

### Approved policy: built-model verification

The original stop above was resolved by the operator's explicit decision.
The independent Vessel source is preserved; only an explicit Fitness View
denial can narrow its summary.

On **2 December 2026, 08:41 UTC**, the implemented permission reader and SQL
projections were exercised in the registered isolated database:

```text
Roles compared: 61
Initial gains: 0
Initial losses: 0
Initial differences: 0
SQL projection / strict legacy JSON checks: PASS
```

Evidence: `generated-artifacts/medical-stage-two-checks/isolated-comparison-and-projections.json`.
Reproduction: `node --import tsx scripts/verify-crew-medical-stage-two.ts`.
This comparison includes existing category caps and does not waive existing
identity, subject or route boundaries. It does not claim production-role
verification or full HTTP latency.

The compatibility preflight therefore passed before migrations 0289 and
0290 were moved from staging into the watched directory. The main backend
remains stopped until after the final implementation commit.

## Changes and writes

Tracked change:

| File | Purpose |
|---|---|
| `docs/crew-medical-stage-two-preflight.md` | Records the compatibility stop, evidence, isolated comparison and required decision |

Development data: **zero writes**. Production: **not queried**.

Isolated evidence writes:

| Disposable schema | Role facts | Grant facts | Cleanup |
|---|---:|---:|---|
| `medical_preflight_d0da9437eba94fd2b60f23c7ac5c88d0` | 61 | 96 | Dropped |
| `medical_preflight_96f83a646a184e4687ff530ab1d00f65` | 61 | 124 | Dropped |

Each schema contained only two new evidence tables, `roles` and `grants`.
The second comparison additionally includes Vessel Database View to verify
the actual screen's navigation right. No application grant was changed.
An earlier script invocation failed during import, before any database work.

The existing main workflow was stopped before implementation exploration to
prevent an automatic server reload. No backend was started. It remains stopped
pending the decision and final implementation commit.

Migrations **0289 and 0290** are the approved numbers, but neither numbered SQL
file has been created, moved into the watched directory or applied. Their future
headers must identify **crew_sahil / Crew Database Stage 2**.

## Verification not claimed

No product implementation, browser journey, performance benchmark, full test
run, named-baseline verification, Company Forms manifest verification or
TypeScript check has been performed for this slice. None is represented as
passing. Existing ceilings and baselines are untouched.

## Discuss following point with your Development Team

The operational fitness-summary authority is separate from the three training
readers owned by the development team. Do not modify those readers or their
attachment routes to resolve this Medical decision. No unrelated correction
has been made.
