# Recruitment submission verification

## Step 1: read-only preflight (20-Nov-2026 UTC)

Baseline HEAD: `f9340d5b601c6973cf885038cf15a6f00ae2e5da`.
No migration or watched source was installed before this preflight.

| Section | Parent table | Rows | Legacy stamps | Original whole-row MD5 |
|---|---|---:|---:|---|
| B1 | screening_b1_initial | 14 | 10 | 40cb9894d2d834c6baf35ef089978469 |
| B2 | screening_b2_references | 13 | 10 | 1e20ec0c1d778272e951ecb5b60c9492 |
| B3 | screening_b3_security | 13 | 9 | 3a32c71c6a18f43a2582ffe05d2fa4c9 |
| B4 | screening_b4_certificates | 13 | 8 | 1293b8aaf5397e31a1316681e331683c |
| B5 | screening_b5_tests | 13 | 9 | dda4892a431d1ff9eea882faa168fb1d |
| B6 | screening_b6_interviews | 14 | 8 | f10c3622c1ca8b60692cea9c6dfe41b2 |
| B7 | screening_b7_training | 13 | 6 | 12a92c73fc56ff5db3e923a21ce40d00 |
| B8 | screening_b8_shortlisting | 13 | 9 | f771d92a1c8392b5dabeef289169d8db |

Total: 106 parent records, 69 legacy section stamps. A stamp means a nonblank
old submitter or date, not a distinct candidate. Fingerprints use
`md5(string_agg(to_jsonb(row)::text, '|' ORDER BY id))`; this is a change
detector, not a security fingerprint.

All 26 master users have a nonblank valid UUID; none has a duplicate UUID;
none currently lacks designation. New submissions must still handle missing
designation and refuse invalid/ambiguous identity.

No database view references these columns. Existing parent constraints are
primary keys and unique section UUIDs; none casts or references the legacy
submitter. Repository search found the B1–B8 screen, summary, schema/types,
controller/service/repository and hooks as the active consumers/writers.
The candidate import has no submission-metadata writer. Part C has a separate
submittedByUuid and is deliberately excluded. Other forms' identically named
fields are unrelated and remain untouched.

## Migration specification (prepared outside the watched migration directory)

On exactly the eight parent tables above:

1. Rename text `submitted_by_uuid` to text `legacy_submitted_by`. Do not
   convert, copy, clear, infer, or update any historic value.
2. Retain text `submitted_date` as the unchanged legacy date.
3. Add nullable native UUID `submitted_by_uuid`, text `submitted_by_name`,
   text `submitted_by_designation`, and timestamptz `submitted_at`.
4. Add a CHECK: either all four new fields are null, or all are present with
   nonblank name/designation. No user-master cascading FK; identity remains
   frozen if the master later changes or disappears.
5. Do not alter child records, legacy dates, audit columns, grants or locks.

Preflight passed: the rename preserves old data without UUID conversion;
new columns are null for all existing records. No historic record needs to
be rewritten to pass the new CHECK.

Rollback must refuse if any verified stamp exists. Before verified submissions
exist, it may drop only the new fields/check and rename the original legacy
column back. It must never translate a verified UUID into a legacy display
string or discard captured facts.

## Access baseline (source inspection; not a permission fix)

`server/index.ts:92–97` establishes tenant/authentication before routes.
`server/routes.ts:77` mounts Recruitment without a module grant guard.
`server/routes/v2/recruitment.ts:116–119,213–301` registers the eight PUTs
without per-action authorization. The attachment and aggregate guards return
without processing PUT requests; redaction is a response concern.
`authMiddleware` loads Ship vessel scope but does not enforce a Recruitment
vessel/role allowlist. B1–B8 service upserts have no further role/vessel checks.

Consequently a normally authenticated, correctly tenant-bound user can call
these PUTs regardless of their Access Control CRUD grants; screen visibility
is a separate client restriction. This applies to Office and Ship callers.
Before this correction, even missing master-user resolution was not checked
by these upserts. New explicit submissions must additionally resolve a valid,
unique master-user identity; this does not introduce section authorization.

Current master-user roles: Admin (1), Crewing Executive (1), Crewing Manager
(1), DPA (1), External 4 (2), Marine Superintendent (1), Sail Admin (8),
Super Admin (2), Technical Superintendent (1), TEST ONLY Joining Declaration
Crewing (1), Vessel Admin (2), Vessel User (4), PDF Layout Review Vessel (1).
The last three are Ship users. The test-only joining role has a master-user
entry but no matching role in the current nondeleted role inventory; identity
capture must not invent an Access Control grant or fix that provisioning here.

Representative direct-request evidence and exact closing route matrix will
be added after isolated tests. No authentication bypass counts as normal
parent sign-in evidence.

## Development-write ledger

- Step 1: SELECT-only development queries; no DDL or DML.
- The only change so far is this report. Migration application, later
  acceptance writes, test evidence and restoration will be listed explicitly.
