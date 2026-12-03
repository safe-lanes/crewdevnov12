# Part G implementation and evidence

## Stage 1 — read-only preflight

Migration 0292 is free after 0291. It was prepared outside the watched
directory with the crew_sahil / Crew Database Stage 2 header.

`node --import tsx scripts/verify-crew-briefing-preflight.ts` passed:

```text
PASS G preflight: 61 roles; 0 gains; 0 inherited CRUD losses; only approved live-read closure External 4 (Nilesh, SDSD Team); operational Company Forms unchanged.
```

The staged DDL was applied twice in a disposable schema in the registered
isolated test database; it created zero initial overrides. Development was
queried read-only. No production queries, grant changes or frozen-record
changes occurred.

Per-role source/effective actions and the read-only facts are in
generated-artifacts/crew-g/preflight.json. Runtime reader comparison and
query measurements will follow after implementation.

## Approved exception

External 4, stored Office users Nilesh (18) and SDSD Team (19), loses the
Office-only direct-request read bypass on both:

* GET /api/v2/briefings/submissions/crew/:crewUuid
* GET /api/v2/debriefings/submissions/crew/:crewUuid
* GET /api/v2/briefings/submissions/:uuid
* GET /api/v2/debriefings/submissions/:uuid
* GET /api/v2/briefings/resolve-creation
* GET /api/v2/debriefings/resolve-creation

The detail responses include recorded answers/signatures/history as
supported by their existing services. Raw signature bytes already require
Crew Database View. No additional raw-file grant is being removed.

G3 must have a separately enforced Crew Database doorway; the original
operational Company Forms API must retain its existing authority. Never
make an operational route depend on G or Crew Database, and never redact a
frozen original to implement a viewer's denial.

## Development writes

None. Only disposable isolated-test schema objects have been created and
dropped during preflight.

## Changed files

* shared/crew-briefing-permissions.ts — stable G identity, inherited-rights
  calculation, four actions and one-sentence scope explanation.
* .local/staged-crew-part-migrations/0292_crew_briefing_overrides.sql —
  staged deny-only storage, with no source-grant changes.
* scripts/verify-crew-briefing-preflight.ts — read-only development facts
  and isolated idempotent DDL/initial-action comparison.
* docs/crew-briefing-stage-two-release.md — inheritance, approved named
  narrowing, operational exception and deployment checks.
* docs/crew-briefing-stage-two-report.md — scope, evidence and file inventory.

## Discuss following point with your Development Team

No unrelated correction is included.
