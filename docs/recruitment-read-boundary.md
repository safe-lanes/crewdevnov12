# Recruitment read boundary

## Preflight — 27 November 2026

Starting commit: `f7aba6b4bdd9efb1886b10d2a8e10d07b4d83227`.
The development check used read-only, repeatable-read transactions. All **7 UUID
assignments** retain module View, Office category, current-tab View and C1 View:
approval IDs 25–31 (30 is removed; 6 remain active). No exemption is needed.
No active stored status is unmapped. No current development role with module
access loses tab access, and no access gain was found. Development dummy roles
are not evidence about production grants.

There are **10 unverified legacy identities**, 7 on active records and 3 removed
or belonging to deleted candidates. Every one has a recorded decision. Per the
operator's decision, these are informational, not blockers: legacy identities
cannot authorize a decision; each reader uses their own role's tab View without
an exemption. All ten rows remain exactly as stored, including IDs 15, 22 and 23
which have both a result and `Review Pending`. An active legacy row **without**
a decision must instead be flagged as needing a verified replacement.

The development before-snapshot covers 295 tables / 16,420 rows. Synthetic
benchmark fixtures are confined to the independently identity-verified test
database; they never alter development users, roles or candidates.

## Route inventory and classification

Paths below are relative to `/api/v2/recruitment`; GET also covers Express HEAD.
Existing module View and Office-category restrictions always remain.

| Method | Path | Owner/content | Read rule |
|---|---|---|---|
| GET | `/candidates` | Candidate collection, including browser search source | SQL current-tab eligibility; SQL Part A field projection; search/count predicates before results |
| GET | `/candidates/:recCanUuid` | Candidate core | Current-tab View; SQL Part A projection or routing-only envelope |
| GET | `/candidates/:recCanUuid/part-a/access` | Access booleans only | Current-tab View; no particulars |
| GET | `/candidates/:recCanUuid/vessel-types` | Applied vessel types | Part A View |
| GET | `/candidates/:recCanUuid/personal-details` | Particulars | Part A View |
| GET | `/candidates/:recCanUuid/address` | Address | Part A View |
| GET | `/candidates/:recCanUuid/family-info` | Family | Part A View |
| GET | `/candidates/:recCanUuid/children` | Children | Part A View |
| GET | `/candidates/:recCanUuid/next-of-kin` | Next of kin | Part A View |
| GET | `/candidates/:recCanUuid/documents` | Documents, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/visas` | Visas, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/education` | Education, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/licenses` | Licences, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/training` | Training, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/sea-service` | Sea service, including nested attachments | Part A View |
| GET | `/candidates/:recCanUuid/additional-info` | Additional information and files | Part A View |
| GET | `/documents/:docUuid/attachments` | Document → candidate | Resolve persisted parent, Part A View |
| GET | `/visas/:visaUuid/attachments` | Visa → candidate | Resolve persisted parent, Part A View |
| GET | `/education/:eduUuid/attachments` | Education → candidate | Resolve persisted parent, Part A View |
| GET | `/licenses/:licUuid/attachments` | Licence → candidate | Resolve persisted parent, Part A View |
| GET | `/training/:trainUuid/attachments` | Training → candidate | Resolve persisted parent, Part A View |
| GET | `/sea-service/:seaUuid/attachments` | Sea service → candidate | Resolve persisted parent, Part A View |
| GET | `/additional-info/:infoUuid/attachments` | Additional information → candidate | Resolve persisted parent, Part A View |
| GET | `/documents/attachments/:attUuid/raw` | Attachment → document → candidate | Part A View before bytes |
| GET | `/visas/attachments/:attUuid/raw` | Attachment → visa → candidate | Part A View before bytes |
| GET | `/education/attachments/:attUuid/raw` | Attachment → education → candidate | Part A View before bytes |
| GET | `/licenses/attachments/:attUuid/raw` | Attachment → licence → candidate | Part A View before bytes |
| GET | `/training/attachments/:attUuid/raw` | Attachment → training → candidate | Part A View before bytes |
| GET | `/sea-service/attachments/:attUuid/raw` | Attachment → sea service → candidate | Part A View before bytes |
| GET | `/additional-info/attachments/:attUuid/raw` | Attachment → information → candidate | Part A View before bytes |
| GET | `/candidates/:recCanUuid/compliance-screening` | Saved screening results with identity matches | Part A View; never trigger a new screen |
| GET | `/import/template` | Blank workbook + master catalogues; no stored candidate | Existing import guard unchanged |
| POST | `/import/validate` | Read-like workbook parse; no existing candidate | Existing Create/import policy unchanged |
| GET | `/candidates/next-file-number` | Proposed global number; no particulars | Existing module/Office restriction unchanged; not a candidate read |
| GET | `/vessel-search` | Master vessels; no candidate content | Existing module/Office restriction unchanged |
| GET | `/fleet-groups` | Master fleet groups | Existing module/Office restriction unchanged |
| Client | Profile `Export PDF` | Part A + permitted B/C | Fresh Part A access/data and candidate shell; never reuse denied cached particulars |
| POST | Reports run/export for `rec-*` reports | Recruitment collections/counts/aggregates | SQL current-tab/Part A scope as well as existing B5/C3 restrictions |

The router also mounts Part B parents/children, comments, aggregates, histories,
history-file reads, B8's read-like POST `approver-details`, screening access/export
and summary, and C1–C3 reads/access/history/eligible-users/nomination-preview.
These keep their existing section rules, not a new Part A guard. Their use from
the profile PDF does not confer Part A access. Screening execution, compliance
remark changes and every mutation remain outside this change.

Other mounts inspected: Reports uses its own entrypoint and is included above.
Crew Interview submissions use a separate mount. Its existing Office-identity
and signature/submission guards and snapshots are unchanged by this task; do
not mistake that for new current-tab/B6 enforcement on that mount. Review that
separate boundary in a follow-up before claiming all Interview reads are scoped.
Training-needs references B7, and Crew Pool transfer consumes recruited data as a
write; neither is reclassified as a remaining Part A read.
Protected attachment delivery remains owner-resolved; no public filesystem route
is introduced and existing URL redaction remains in place.

## Collection and envelope contract

Use database predicates/projections, never fetch-and-authorize per candidate.
The routing-only envelope is `id`, `recCanUuid`, `status`, `partAView`; no name,
photo, rank, nationality, dates, audit facts or profile data is required to route
to independently permitted B/C. A denied Part A candidate stays navigable by its
non-personal identifier. Search/sort must not inspect denied particulars; reports
must not group by a denied personal field. Counts use the same SQL scope.
Document-pending counts also require Part A View: even a count would otherwise
disclose private document existence. Status and C3 operational dates remain
subject to their existing independent section rules.

## Performance protocol

Run `node --import tsx scripts/benchmark-recruitment-reads.ts before` before
enforcement and `... after` afterwards, with no other test runner active.
The manual tool checks actual database identities before any synthetic write,
leaves its fixture teardown record under ignored generated artifacts, and removes
its 10,000 synthetic candidates and three roles/users on the after run.

Each dataset/actor/operation uses 21 HTTP requests through the actual Express
Recruitment router, tenant database and persisted-role guards: first request
reported separately, then 20 warm samples, median/p95/max and result counts.
Development uses its existing Office user and unchanged 9 active candidates;
isolated data uses 10,000 candidates distributed equally across the four tabs,
with broad, In-Progress-only and Part-A-denied roles. Timings include HTTP
serialization and response reading, not only SQL.

The old endpoint ignores `search`: before-search timings therefore honestly
represent its full collection response, not a pre-existing server-side search.
Report that result-count difference instead of claiming equivalent filtering.
Before/after raw evidence is under
`generated-artifacts/recruitment-read-performance/`.
