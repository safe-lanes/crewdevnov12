# Crew Database B — Personal details

## Deployment scope and boundary

Part B is now an independently clickable, deny-only child of Crew Database.
Its stable permission key is `crew_database.part_b`. No override means inherit
the corresponding Crew Database action. Unticking an available cell records a
denial; ticking it removes that denial, never grants a missing source action.
Denied View also makes private Create, Edit and Delete unavailable. One Save
commits all Access Control changes and their frozen-label audit entries together.
Existing source grants, operational training permissions and Part H are unchanged.

**Per-screen rule and boundary:** Each screen is governed only by its own Access
Control row. Part B controls live structured particulars in the Crew Database
screen and every newly generated Crew Database export, PDF, report and assistant
answer produced from it. Files and frozen records owned by other workflows keep
their existing permissions and are not redacted. This is not a claim that Part B
hides information inside an already saved attachment, contract, application,
Company Form, signed record or historical workflow snapshot.

Note on Vessel and Rotation endpoints (updated 08-Dec-2026): the Vessel
crew-list export (path 4 below), Vessel Officer Matrix / compliance matrix
endpoints (path 5 below), and Rotation's compliance filter
(`POST /api/v2/rotation/crew/compliance-filter` via `evaluateBatchCompliance`)
now enforce their own Access Control rows (**Vessel → Crew List**, **Vessel →
Officer Matrix**, **Vessel → Planning**, and **Rotation → Plan**) and no longer
apply the borrowed Crew Database Part B mask. **This restores current
production behaviour, not widening**: those fields were masked only by
unreleased Part B work on `crew_sahil`, and vessel users legitimately need DOB
and place of birth in crew-list exports for port-entry crew lists. Planning and
Rotation now reach identical compliance results for the same seafarer and role,
including when Part B View is denied.

## Field assignment

Operational, outside B and still governed by their existing permissions:
given name, middle name, family name, present rank, photo, nationality,
crew ID (`empNo` and `employeeId`), Vessel Type, Manning Agent, Crew Pool,
Rank Applied For, Recruitment Date and Availability / Next Availability.
The single information icon beside B names this whole group.

Private, controlled by B: DOB and stored/calculated age; birthplace city/country;
height, weight and BMI; native/foreign languages and English proficiency; gender;
marital status, number of dependent children and parents; all spouse fields;
every child's fields, count, ordering and row existence; all next-of-kin fields
and row existence; residence, nearest airport, address lines, landline, mobile
and email. The complete schema-level assignment remains in
`docs/crew-database-personal-details-preflight.md`.

Private values and derived outcomes display **Restricted**, not a substituted
zero, blank, non-compliant result or placeholder family row. A reader denied B
cannot distinguish an absent spouse, child or next-of-kin from a present one.
SQL chooses private projections and excludes private child rows before results
are materialised. Lists/search use operational fields; a contact report denied B
does not sort by hidden phone or email.

Direct private changes require their matching B action, before the handler:
Create for adding, Edit for changing, Delete for removal. Removing a whole
crew member also removes their particulars and therefore requires B Delete.
Full Recruitment transfer and full crew import copy private particulars and
require B Create. Ordinary operational-only edits remain available through
their existing Crew Database controls. An unchanged private-value exception
is never available without B View, preventing guessed-value success/failure
from revealing a hidden DOB.

## Migration and operator review

`0293_crew_personal_details.sql`, created on **crew_sahil for Crew Database
Stage 2**, only extends the shared deny table's permitted resource keys to B.
It was held outside the watched directory until approved preflight and an
isolated, twice-applied DDL check passed. It changes no source grants, users,
crew, existing denials or historical audit entries.

Rollback: first remove/reconcile any **configured B denials through an approved
permission change**, retaining audit history, before attempting to restore the
older CHECK constraint. Do not delete immutable access-audit history. An older
server that does not enforce B is not a safe rollback after administrators
begin relying on B denials.

Before deployment, run `node scripts/crew-database-production-access-check.mjs`
read-only against **each tenant**, and review the `personalPart` section. This
lists every currently active role lacking Crew Database View, stored user
counts, unresolved role groups and the affected endpoint groups. A development
snapshot is not clearance for another tenant. `master_users` has no
active/deleted columns; counts follow the production resolver's stored-user
semantics. Review duplicate/ambiguous identities separately; never add a grant
to make the report green.

## Recorded gap closures — not zero losses

Development census, 4 December 2026: 46 active roles, of which 21 roles /
22 stored users hold Crew Database View; **25 roles / 11 stored users do not**.
The table below is the common affected cohort for each AUTH-only gap listed
after it. Zero users is still a configured role capability requiring tenant
review.

| Role without Crew Database View | Stored users |
|---|---:|
| Auditors | 0 |
| Crew OB | 0 |
| Crew OL | 0 |
| Crewing Support2 | 0 |
| External1 | 0 |
| External2 | 0 |
| External3 | 0 |
| External4 | 2 |
| External5 | 0 |
| TEST ONLY Chief Officer | 1 |
| TEST ONLY Master | 1 |
| TEST ONLY Onboard Medical Vessel | 1 |
| Top Management | 0 |
| User | 0 |
| Vessel Admin | 2 |
| Vessel User | 4 |
| Vessel User10 | 0 |
| Vessel User2 | 0 |
| Vessel User3 | 0 |
| Vessel User4 | 0 |
| Vessel User5 | 0 |
| Vessel User6 | 0 |
| Vessel User7 | 0 |
| Vessel User8 | 0 |
| Vessel User9 | 0 |

1. **Legacy crew collection**, `GET /api/crew-members`: those 25 roles /
   11 users lose direct-request private DOB/age, gender, birthplace,
   physical/language particulars, contact/address, family/spouse/children/NOK
   values and dependent-row existence. Operational names/crewing fields remain.
2. **Full profiles, core/employee aliases**: these already enforce Crew Database
   View. They do **not** have 25 newly losing roles or 11 newly losing users.
   A configured B denial now narrows private fields for an otherwise legitimate
   reader. This is not an additional default-off source-access closure.
3. **Dashboard and employee alias emergency contact**: likewise already require
   Crew Database View; zero new default source losses here. A configured B
   denial hides contact values and existence, while operational values remain.
4. **Vessel crew-list export**, `GET /api/v2/vessel/:vesselUuid/crew-list-export`:
   now enforces **Vessel → Crew List** View directly instead of borrowing Crew
   Database Part B. Roles lacking **Crew List** View receive 403; authorised
   roles receive DOB, gender and place of birth as in current production
   (**restores current production behaviour, not widening** — vessel users
   legitimately need DOB and place of birth for port-entry crew lists).
5. **Officer and compliance results**, `GET /api/v2/vessel/officer-matrix/:crewUuid`,
   `GET/POST /api/v2/vessel/compliance/matrix/:vesselUuid*`, and
   `POST /api/v2/rotation/crew/compliance-filter`: now enforce **Vessel →
   Officer Matrix** View, **Vessel → Planning** View, and **Rotation → Plan**
   View directly instead of borrowing Crew Database Part B. Roles lacking those
   rows receive 403; authorised roles receive live English proficiency and
   identical compliance results across Planning and Rotation as in current
   production (**restores current production behaviour, not widening**).
6. **Contact-details report**, `POST /api/v2/reports/run` for
   `cp-contact-details`: the same 25 roles / 11 users lose mobile/email values
   and ordering derived from those values. Operational identity and counts
   based only on permitted filters remain.

Additionally, the unmatched Office identity is **registered fixture user 99**,
`TEST ONLY Joining Declaration Crewing`, documented in
`docs/company-form-regression-fixtures.md`. Its current stored role name has
**no matching local role row**. It is not a newly discovered production Office
role and was not repaired, assigned or granted anything. Its AUTH-only private
reads now fail closed too; report unresolved identities separately per tenant.
This is one additional stored fixture user, not part of the matched 11 above.

The isolated actual resolver comparison covers all **61 stored roles /
244 actions**, with zero gains and zero inherited-action losses when no B denial
is configured. That comparison does not erase the direct-request closures
listed above. Read-only evidence:
`generated-artifacts/crew-personal-details/role-actions.json`,
`production-access-check-development.json` and the preflight role snapshot.

## Verification and development writes

The integration test creates a role locally in an isolated schema, sends the
same combined-permissions HTTP Save as the screen, verifies persistence and the
frozen audit record, and exercises the real crew router. It checks operational
edits, private-write refusal, fixed family Restricted states and report SQL
projection. Query samples and query plan are retained under
`generated-artifacts/crew-personal-details/`.

At 10,000 isolated crew, the normal full run's five-sample medians were:

| Query | Inherited B | B View denied |
|---|---:|---:|
| Crew list, 10,000 rows | 230.4 ms | 215.6 ms |
| Crew search | 32.7 ms | 32.4 ms |
| Full profile | 12.0 ms | 10.5 ms |

These measure real service/SQL work, not browser/network rendering. The normal
full run also records its own samples. No pagination or index was added.

Development application-data writes: **none planned or needed**. The final
post-commit backend start will apply migration 0293 and record its ledger entry;
the release completion report must distinguish this schema/ledger write from
user/grant/crew writes and compare the development-data fingerprint.

Closing gate output and the per-file change list are in
`docs/crew-database-personal-details-completion.md`. The final commit/start and
main-preview evidence are retained under the generated-artifacts directory;
an earlier screenshot is not evidence that the final backend was loaded.

## Tester walkthrough

Use an isolated test role/crew, not a real seafarer or production grant.
1. Open Admin → Access Control. Expand Crew Pool → Crew Database. B should
   read **B — Personal details**, the same height as A and C, with one info icon
   immediately after its label. Open it and check the full operational list.
2. With the source rights available, untick B View and Save once. Reload the
   role; the denial must remain, and Access audit history must name the actor,
   role, B label and action in a plain sentence.
3. Act as that role. Open a crew member with spouse/children/NOK, then one
   without them. Both private groups must look the same: **Restricted**.
   Names, rank, photo, nationality, IDs, agent/pool and availability remain.
4. Check the crew list, name/ID search and profile. DOB/age are Restricted;
   private values must not appear in suggestions or make the result count
   change. Try an operational-only edit; it should still save with its usual
   source permission. Private edits/additions/removals must not be available.
5. Generate a new crew-information PDF, crew-list document and contact report.
   Hidden private values must read Restricted; dates must not become Invalid
   Date. English-dependent compliance must not imply pass/fail/compliant.
6. Re-enable B by removing the denial and Save. Confirm the source rights,
   operational fields and other parts were not changed. Existing files owned
   by other workflows deliberately retain their own permissions.

## Discuss following point with your Development Team

No unrelated repairs were made. Existing workflow-owned files and frozen
snapshots deliberately remain outside B, under the approved boundary above.
