# Ship–Shore Sync: Implementation Guide (as built)

**Scope:** Rest Hours and Vessel (planning, revisions) sub-modules of the Crewing project, branch `crew_offline`.
**Status:** implemented and browser-tested on 10 Dec 2026 (office plus one ship in a Docker lab). Results are in section 7 of this file and in section 0 of `VESSEL_SYNC_SETUP_AND_PREREQUISITES.md`.
**Related documents:** `VESSEL_SYNC_SETUP_AND_PREREQUISITES.md` (setup, operation, troubleshooting, limitations) and `docs/offline/Sync-Implementation-Phase-Plan.md` (phase record and verification matrix).

> This guide was first written as a plan before the sync existed. It now describes what is built. Only behaviour that was implemented and checked is stated as fact; anything not checked is listed in section 8.

---

## 1. Design in brief

* The design and engine follow the Technical project's ship–shore sync. Technical's business rules (work-order completion, job tracking) were **not** copied.
* **The ship starts every connection** (HTTP or HTTPS, `POST` with JSON). The office never calls the ship and the ship never touches the office database. A ship works fully offline and syncs when it can.
* **Two data paths**
  * Tables the ship or the office edits field by field (`BOTH_EDITABLE`) are captured in the application as one row per changed field in `sync_field_log` and exchanged as field changes.
  * All other registered tables travel as **whole rows** selected by `updated_at` after a saved checkpoint (`SHIP_ONLY`: ship to office; `ONE_WAY_SHORE_TO_SHIP`: office to ship).
* **Identity:** every row has a UUID. Rest Hours rows get deterministic (v5) UUIDs from their natural key, so the ship and the office create the same id for the same record.
* **Ownership decides conflicts:** the side that owns a field wins (`fieldOwnership.ts`). Every rejected change is written to `sync_conflict_log` and can be reviewed on the Conflict review page.
* **Nothing is lost silently:** a change is marked synced only after the office accepts it; failed items retry (1 h, 6 h, 24 h, 3 d, then 7 d, with no give-up); checkpoints move only after success; rows that cannot be applied yet (for example a missing parent) go to `sync_failed_rows` and are retried every cycle.
* **Clock rule:** the database and Node must run in UTC and agree within 5 seconds, otherwise the engine refuses to sync (capture keeps working).

## 2. Data classification (14 tables from the migrations)

| Category | Direction | Tables |
|---|---|---|
| `BOTH_EDITABLE` (field logs) | both | `rh_vessel_records_v2`, `rh_nc_reports_v2` |
| `SHIP_ONLY` (whole rows) | ship to office | `rh_daily_records_v2`, `rh_crew_records_v2`, `rh_fixed_tasks_v2`, `rh_variable_tasks_v2` (published rows only), `rh_dateline_adjustments_v2`, `rh_vessel_violation_comments_v2` |
| `ONE_WAY_SHORE_TO_SHIP` (whole rows) | office to ship | `vessel_planning_v2`, `vessel_planning_attachments_v2`, `adm_vessel_revisions_v2`, `rh_office_violation_comments_v2`, `crew_assignments`, `crew_members_v2` (this vessel's crew only) |

Ownership rules in force: planning is **office-owned** and read-only on the ship; Rest Hours daily records are ship-owned; on the vessel month record the ship owns the vessel review and the office owns the office review. Other modules (Crewing, Appraisal, Promotion, Accounts) are classified on the development database only and are **not** part of this release.

## 3. Components

All code is in `server/v2/sync/` unless stated.

| Concern | Files |
|---|---|
| Table registry and apply order | `syncConfig.ts`, `applyOrder.ts`, tables `sync_table_config`; migrations `0302`, `0303`, `0305`, `0315`, `0318` |
| Role and clock | `syncRole.ts` (ship id starts with `SHIP-`), `syncClock.ts` |
| Change capture | `changeCapture.ts`, `fieldLogSink.ts`, `initSyncCapture.ts`; repositories write through `capturedInsert` and `capturedUpdate` |
| Office side (protocol) | `syncRoutes.ts`, `syncAuth.ts` (instance id + API key headers), `syncService.ts` (initiate, push, pull, complete) |
| Applier | `syncApplier.ts` (savepoint per row, insert-origin guard, stale-skip with ownership, self-heal, alias handling), `fieldOwnership.ts`, `rhPostApply.ts` (recompute after apply) |
| Ship side | `syncEngine.ts` (cycle and "Sync now" drain), `syncHttpClient.ts` (timeout floor 60 s, retries after 5, 15 and 45 s), `syncGather.ts`, `autoSyncScheduler.ts` |
| Provisioning | `provisioning.ts` (build and import the file), `shipSetupRoutes.ts` (no-login setup page), `shipBootstrap.ts` (first admin), `scripts/import-ship-bundle.ts` |
| Operations | `syncHealth.ts`, `syncPrune.ts`, `syncDiag.ts`, `syncDrift.ts`, `syncHealthScheduler.ts`, `syncShutdown.ts`, `syncFleet.ts` |
| Conflict review | `syncConflictResolve.ts`, `syncHistory.ts` |
| Screens | `client/src/modules/sync/` (Dashboard, Conflict review, Fleet overview, Provisioning), `client/src/components/SyncNowButton.tsx` |
| Multi-company office | master table `tenant_instances` (`migrations/master/0002_tenant_instances.sql`); proof script `scripts/verify-sync-multitenancy.ts` |

Guards on the ship: planning writes (`denyShipPlanningWrites`) and crew writes (`denyShipCrewWrites`) answer 403 or 400 to a ship user; registry and provisioning routes are office-only.

## 4. Sync cycle

1. **Initiate:** the ship opens a batch (office checks the key and binds the request to that ship's one vessel; a vessel id in the body is ignored).
2. **Push:** ship-owned whole rows and field logs in chunks (default 200, maximum 1000).
3. **Pull:** office rows and field logs for that vessel since the ship's checkpoints; the ship applies them in apply order and records rows it cannot apply.
4. **Complete:** the office closes the batch and moves checkpoints only for tables that succeeded.

"Sync now" repeats cycles until nothing is waiting, no progress is made, 20 cycles, 90 seconds, a failure, or a block (`done`, `no_progress`, `cap`, `time`, `failed`, `blocked`). An optional timer (`autoSyncScheduler.ts`, ships only, interval 0 or 5 to 10 080 minutes) runs the same call; it is off by default.

## 5. Provisioning a ship

The Office makes one **provisioning file** (25 tables, about 12,900 rows for Gas Mia, 0.7 MB): shared lists, roles, ranks and this vessel's crew, plus the ship id, vessel, office address and the ship's API key. The first download registers the ship and creates the key; later downloads carry the same key and clear that ship's delivery checkpoints. The ship imports it in one transaction (counts are checked, nothing is saved on a failure) and writes its connection settings last. Details, prerequisites and the three ways to import are in the setup guide, section 4.

## 6. Decisions that differ from the original plan

* One registered ship per vessel with its own key (the shared key of the original design cannot keep ship A out of ship B's data). Protocol under `/api/sync/*` (machine auth, no JWT); admin under `/api/v2/sync/*` with its own `Sync` menu permission.
* Ship key is stored in clear text on the office, as Technical does, so the same key can be re-issued at each download.
* Crew data is office-owned and goes one way, office to ship (not both-editable).
* The sync log, drift check and health line are written to files and the database; nobody is mailed or paged (as in Technical).

## 7. Verification (summary)

Browser test of 10 Dec 2026, Playwright with a visible browser, office on a throwaway copy of the development database, ship in Docker with a blank database:

| Area | Result |
|---|---|
| Provisioning (office preview, download, ship import, test connection) | passed |
| Initial load (first Sync now) | passed: received 39 rows, counts equal the office, 0 failed rows |
| Vessel: office edit reaches ship; ship cannot edit; archive reaches ship | passed |
| Rest Hours: ship hours reach office with identical content; both reviews survive; link down then back | passed |
| Office Dashboard, Fleet overview, Conflict review pages | loaded and showed the correct state |

The full table, the bugs found and what was **not** covered are in section 0 of the setup guide.

## 8. Known limitations (short list; the setup guide has the full table)

* No real office-and-ship pair, no Windows ship without Docker, no production build run.
* Attachment files do not sync (the row does).
* Reference data (masters, users, roles, ranks) changes on the office reach a ship only through a new provisioning file.
* A ship starts without the Rest Hours history the office already holds for its vessel.
* When the non-owner edits a field after the owner, the two sides can end different until a person settles it on the Conflict review page (gap G9).
* Automated tests: `npm run test:isolated` runs 22 files and 414 tests, all passing (11 Dec 2026). The applier, gather, checkpoints, machine auth and provisioning have unit tests (section 9); the engine cycle itself is still verified by the scratch-database and Docker proofs.

## 9. Re-running the sync tests

| Command | What it runs | Needs | Time |
|---|---|---|---|
| `npm run test:sync` | Unit tests of the sync code (applier, gather, checkpoints, machine auth, provisioning, capture, tenant key). A scripted fake database stands in for Postgres; any real connection attempt fails the test. | nothing | about 30 s |
| `npm run verify:sync:office` | The office side on throwaway databases: a real office server, a multi-company master, ships simulated over HTTP (isolation, 401s, batch ownership, capture, prune, apply order). Wraps `verify:sync-multitenancy`. | `SYNC_PROOF_PG_URL`, a Postgres server where databases may be created and dropped | 2 to 4 min |
| `npm run verify:sync:ship` | Real ship containers provisioned from a file and syncing with one office (both directions, repeat cycles quiet, each company sees only its own ship). Wraps `verify:real-ship-multicompany`. | Docker running, `MC_SOURCE_DATABASE_URL` (the development database, read only), `pg_dump` and `pg_restore` on PATH or in `PG_BIN` | 8 to 15 min |
| `npm run verify:sync:all` | The three above in order; stops at the first one that does not pass. | all of the above | |

Each step ends with one line, `PASS`, `FAIL` or `NOT RUN` (with the reason), and the command exits 0 (all passed), 1 (a step failed) or 2 (a step could not start). Add `-- --check` to see only what is missing on this machine, for example `npm run verify:sync:ship -- --check`. A step that could not start is never reported as passed.

The unit tests prove the decisions and the SQL that is sent (for example: the vessel guard in the upsert, owner-wins on a both-edit field, a tie going to the incoming change, `GREATEST` in the checkpoint upsert, the same 401 for every authentication failure, the settings written last in an import). What only Postgres can show (the real `ON CONFLICT`, timestamp comparison, foreign-key order) is left to the two proofs above.
