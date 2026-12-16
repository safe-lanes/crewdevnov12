# Vessel Sync: Setup, Operation and Prerequisites

How to prepare a vessel (ship) so that it can connect to the Office, load its initial data and synchronize, with the results of the browser test of 10 Dec 2026 and the known limitations.

**Audience:** engineers who set up and operate a vessel; managers who need the verified status.
**Scope:** Rest Hours and Vessel sub-modules. **Branch:** `crew_offline`. **Verified:** 10 Dec 2026.
**Related:** `docs/offline/Sync-Implementation-Guide.md` (design as built) and `docs/offline/Sync-Implementation-Phase-Plan.md` (phase record and scenario matrix).

**Evidence tags used below**

| Tag | Meaning |
|---|---|
| **Verified 10 Dec** | Done in a visible browser on 10 Dec 2026 (section 0) |
| **Verified earlier** | Run on the Docker lab on 8 or 9 Dec 2026; scripts were not kept; not repeated on 10 Dec |
| **Not verified** | Code exists, but it was not run end to end; listed in section 10 |
| **[Manual]** / **[App start]** / **[Office UI]** / **[Script]** | Who does the step: a person installing, the backend at start-up, an Office administrator, a person running a command on the ship |

---

## 0. Verification summary (10 Dec 2026)

### 0.1 Environment

| Part | Setup |
|---|---|
| Office | The real backend (`server/index.ts`) on `http://localhost:5056` using a **throwaway copy of the development database** (`lab_office`, UTC, instance `OFFICE`, 351 migrations, 90 vessels). The development database was not changed (still 40 batches). |
| Ship | Docker: Node 22 image built from the working tree plus Postgres 17 in UTC, on `http://localhost:5100`; **blank database**, 343 migrations applied at start; `SYNC_INSTANCE_ID=SHIP-GASMIA`. |
| Browser | Playwright with a visible Chromium, one tab for the Office and one for the ship; development login by persona token (Sail Admin on the Office, Vessel Admin on the ship). |
| Vessel | Gas Mia (`744535d0-841a-11ed-aa7c-7003bca91a86`). |

### 0.2 Results

| # | Check | Result |
|---|---|---|
| 1 | Office Sync, Provisioning: choose Gas Mia (marked "new"), preview | **Pass.** 12,905 rows: 12,837 in 23 shared lists, 68 vessel-crew rows in 2 tables; Office schema `0319` |
| 2 | Download the provisioning file | **Pass.** The first download registered `SHIP-GASMIA` (active, key created, vessel linked). The page afterwards says the ship has a key and a download carries the same one |
| 3 | Blank ship, Provisioning page | **Pass.** "Not connected to the office yet" with the Import card; start-up log "created first admin (user id 7)" |
| 4 | Import the file through the browser | **Pass.** 12,905 rows in 24 lists (the file holds 25 tables; one, `master_vessels_api`, is empty). The card changes to "Connected to the office" with the address. Ship then holds 1,311 users, 36 roles, 90 vessels |
| 5 | Test connection | **Pass.** "Connected to OFFICE (40 ms)" |
| 6 | First Sync now | **Pass.** Received 39 rows, sent 0, one round, 610 ms, completed. Ship equals Office: 30 plans, 1 plan attachment, 7 revisions, 1 office comment, 35 crew assignments. 0 failed rows, 0 conflicts; none of another vessel's plans on the ship |
| 7 | Vessel: Office sets the 2nd Officer's relief status to Planned (Planning tab); Sync now on the ship | **Pass.** Ship received 2 rows; its Planning tab shows Planned |
| 8 | Vessel: the ship tries to edit planning | **Pass.** The relief status field is disabled in the ship dialog. Direct calls from the ship session: create, archive and attachment add answer **403** "Planning is managed by the office"; changing an office-owned field answers **400** |
| 9 | Vessel: Office archives a plan; Sync now | **Pass.** Ship received 1 row; the plan is archived on the ship |
| 10 | Rest Hours: ship records day-work hours for 2 days in the recording form and saves (201); Sync now | **Pass.** Sent 2 rows and 9 field changes. The Office row has the same id and identical content (matching hash); the Office recording form shows the hours. The Office already held other Gas Mia hours; they did not appear on the ship (see G2) |
| 11 | Rest Hours: the ship submits the vessel review and the Office submits the office review for the same month at about the same time; Sync now | **Pass.** Both fields are Submitted on both sides, 0 conflicts, and the next Sync now says "Already up to date" |
| 12 | Link down: ship saves more hours, the Office is stopped, Sync now | **Pass.** After about 65 s (built-in retries): "cannot reach the office (ECONNREFUSED). Your changes are safe and will be sent next time." The failed cycle is in the ship's history and log; no row is marked synced |
| 13 | Link back: Office restarted, Sync now | **Pass.** Sent 2 rows once; the Office content is identical to the ship's |
| 14 | Office Dashboard, Fleet overview, Conflict review | **Pass.** History lists the batches as completed; Fleet overview shows the ship as **Synced** (6 syncs, sent 15, received 43 in 24 h); Conflict review loads with 0 conflicts |

Checks 9 and 11 were sent as API calls from the signed-in browser sessions (the review buttons appear only when a month is "Due"). The rest was done on screen.

### 0.3 Bugs and gaps found on 10 Dec

| # | Finding | Impact | Status |
|---|---|---|---|
| F1 | **The automated test claims in the earlier guides were wrong.** They quoted 32 test files and 611 to 614 tests. `npm run test:isolated` runs **14 files, 182 tests: 179 pass, 3 fail** (`sync-capture-repositories`: the daily-record fixtures predate the natural-key id change and miss the vessel and crew ids). About 25 sync test files named in the old guides (engine, applier, provisioning, conflict review, start-up, operations) are **not in the repository or in its git history** | The engine, applier and provisioning have no automated regression tests; they rely on live runs | Documentation corrected. Tests not rewritten |
| F2 | The Dashboard card **"Waiting to send" counts only field changes**. It showed 0 while 2 ship-owned Rest Hours rows were waiting. The result panel ("Still waiting") and the next sync are correct | Misleading number for the operator | Open, cosmetic |
| F3 | The ship's Rest Hours Dashboard is the Office fleet view and lists all 90 vessels (names from the master list, no data) | Cosmetic | Open |
| F4 | A ship has **no Rest Hours history** after provisioning: the Office holds Gas Mia hours but the ship starts empty and only sends what it enters (G2) | Expected by design; must be known to the vessel | Documented limitation |
| F5 | The ship's Vessel and Rest Hours pages need the vessel in the browser profile. With no vessel the ship shows "No vessel assigned to your account". The user's own record (`master_users.vessel_ids`) was correct; the development persona was missing the vessel | Test set-up only; on a real vessel the parent app supplies the profile (G22) | Documented |
| F6 | Console noise unrelated to sync: AG Grid license notice, expected 404s for "no record yet", a React Query warning on the Office Vessel page | None | Not sync |
| F7 | The `.playwright-mcp/` folder contains a copy of a provisioning file (it holds a ship key) and is in the git index | Key could be committed | Not committed; remove the file from the index |

Not reproduced on 10 Dec: the stale "Not connected" banner after import (seen 9 Dec). The card changed to Connected at once.

### 0.4 Not covered by the 10 Dec test

A real Office-and-ship pair; a Windows ship without Docker; the production build with real login; NC reports, a month lock (D3) and draft variable tasks on the current build; the automatic timer; a cut in the middle of a push; a second ship; file attachments; parent-app login on a vessel. Section 10 lists them as limitations.

### 0.5 Automated tests

Run `npm run test:isolated` from PowerShell at `D:\crewdevnov12` (uppercase drive letter; from Git Bash with a lowercase `/d/` path every file fails to load). Result on 10 Dec: 14 files, 182 tests, 179 pass, 3 fail (F1). Sync files in the repository: `sync-capture-guard` (scans all of `server/`; every write to a registered table must be captured and no hard delete), `sync-capture-registration`, `sync-capture-repositories`, `sync-field-log-sink`, `sync-tenant-key`, `rest-hours-sync-capture`.

---

## 1. Objective and architecture

The ship runs its **own copy of the application and its own PostgreSQL database** and works with no internet. It authenticates to the Office with an instance id and an API key, **pushes** what was entered on board, **pulls** what the Office changed and acknowledges both. The ship never touches the Office database.

```mermaid
flowchart LR
  subgraph Ship["Vessel (ship)"]
    SUI["Ship UI / Browser"] --> SAPP["Ship backend (Node, same code as Office)"]
    SAPP --> SDB[("Ship PostgreSQL")]
    ENG["Sync engine<br/>Sync now / timer"] --> SDB
  end
  subgraph Office["Office"]
    OAPP["Office backend<br/>/api/sync/* (machine auth)"] --> ODB[("Office PostgreSQL")]
  end
  ENG ==>|"HTTP(S) POST, ship initiates<br/>X-Sync-Instance-Id + X-Sync-Api-Key"| OAPP
```

| Question | Answer |
|---|---|
| Who starts the connection? | The ship. The Office never calls the ship, so a vessel behind NAT or a satellite modem needs only outbound access. |
| Protocol | HTTP or HTTPS, JSON bodies. `POST /api/sync/initiate`, `/push`, `/pull`, `/complete` and `GET /api/sync/ping` (`server/v2/sync/syncRoutes.ts`) |
| Authentication | Two headers: `X-Sync-Instance-Id` and `X-Sync-Api-Key`; no JWT. The Office checks the key's SHA-256 hash in `sync_ships` and binds the request to that ship's one vessel; every failure is the same `401` (`syncAuth.ts`) |
| How are changes captured? | In application code (a change sink), not by database triggers. Only the both-editable tables are field-logged; other tables travel as whole rows |
| Does the Office also act as a ship? | No. A ship answers `403` on protocol routes; the Office answers `409` to Sync now |

What syncs (25 tables from the migrations; the 11 office-to-ship tables of the Training Matrix and Check Compliance were added by migrations 0320 and 0321 on 10 Dec, see the paragraph under the table):

| Category | Direction | Tables |
|---|---|---|
| `BOTH_EDITABLE` | both, field by field | `rh_vessel_records_v2`, `rh_nc_reports_v2` |
| `SHIP_ONLY` | ship to Office, whole rows | `rh_daily_records_v2`, `rh_crew_records_v2`, `rh_fixed_tasks_v2`, `rh_variable_tasks_v2` (published only), `rh_dateline_adjustments_v2`, `rh_vessel_violation_comments_v2` |
| `ONE_WAY_SHORE_TO_SHIP` | Office to ship, whole rows | `vessel_planning_v2`, `vessel_planning_attachments_v2`, `adm_vessel_revisions_v2`, `rh_office_violation_comments_v2`, `crew_assignments`, `crew_members_v2` (this vessel's crew) |

The owner of a field wins a conflict (`fieldOwnership.ts`). Planning is Office-owned and read-only on the ship (**Verified 10 Dec**, checks 7 and 8).

**Training Matrix and Check Compliance on the ship (migrations 0320, 0321; lab-verified 10 Dec).** These two screens read more than planning. Also `ONE_WAY_SHORE_TO_SHIP`: `adm_training_master_v2`, `adm_company_training_groups_v2`, `adm_available_ranks_v2`, `adm_company_trainings_v2`, `adm_company_training_requirements_v2`, `adm_training_matrix_vessel_revisions_v2` (this vessel), `adm_training_matrix_equivalents_v2` (saved revisions of this vessel only), and for the people assigned to this vessel `crew_assignment_rule_context`, `crew_training_courses`, `crew_personal_details`, `crew_sea_service` (this reverses decision P0-6: sea service now goes to the ship). Four of them (`adm_training_master_v2`, `adm_company_trainings_v2`, `adm_company_training_requirements_v2`, `adm_available_ranks_v2`) point at each other by **serial id**, which whole-row sync normally drops, so they have `sync_table_config.keep_id = true` and the ship keeps the office's id. The first load of those four (plus `adm_company_training_groups_v2` and `oil_major_rules`) is in the provisioning file. `oil_major_rules` has no uuid, so it is provisioned only and is not kept current by sync. The ship cannot change any of these (403 on the crew certificate, personal details, sea service and the Admin training and rank routes). Not synced: certificate files, and the relief-planning readiness data (documents, visas, licenses, medicals).

---

## 2. Prerequisites

### 2.1 Software (vessel computer)

The vessel is a **Windows** machine and **does not need Docker**. Docker was used only for the test lab (section 8B).

| Item | Needed for | By |
|---|---|---|
| Windows 10/11 or Server | the vessel computer | already there |
| **Node.js 22 (LTS)** and npm | runs the backend (and the UI in development mode) | **[Manual]** |
| **PostgreSQL 17** for Windows (with `psql`, `pg_dump`) | ship database | **[Manual]**; remember the `postgres` password and port (default 5432) |
| Git or a copy of the repository | the code | **[Manual]** |
| PM2 (`npm install -g pm2`) | optional, keeps the production backend running | **[Manual]** |
| nginx for Windows | only for the production build | **[Manual]**, optional |

Add `C:\Program Files\PostgreSQL\17\bin` to `PATH`. No PostgreSQL extensions, triggers or functions are installed by hand: all sync tables come from migrations.

### 2.2 Files and configuration

| File | Purpose |
|---|---|
| `.env` (repository root) | database URL, port, instance id, secrets. **You create it on the vessel** (start from `.env.dev`) |
| `migrations/` | all schema and sync tables; applied by `server/migrationRunner.ts` at start **[App start]** (343 files on a blank database, newest `0319`) |
| `docker-compose.ship.yml`, `Dockerfile.ship`, `.dockerignore` | the optional Docker lab (uncommitted) |
| `ecosystem.config.cjs`, `deploy/` | PM2 and nginx for the production build; the PM2 file has **no `TZ`** (section 2.5) |

### 2.3 Environment variables (`.env` on the vessel)

Example for development mode (the mode that was tested):

```env
NODE_ENV="development"
PORT="5000"
DATABASE_URL="postgres://postgres:<PASSWORD>@localhost:5432/crew_ship"
SESSION_SECRET="<long random string>"
SYNC_INSTANCE_ID="SHIP-GASMIA"
# Development only, never in production:
AUTH_BYPASS="true"
VITE_AUTH_BYPASS="true"
```

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | the ship's own database. Do **not** set `MASTER_DATABASE_URL` (that is multi-company Office mode) |
| `SYNC_INSTANCE_ID` | ship identity; **must start with `SHIP-`** and must equal the ship id inside the provisioning file. A database value `sync_settings.instance_id` wins if both exist. Not used on a multi-company Office |
| `TZ` | **must be `UTC`** for the Node process (section 2.5) |
| `AUTH_BYPASS`, `VITE_AUTH_BYPASS` | development only. A real vessel needs `JWT_SECRET` and real login (G6) |
| `SYNC_FIRST_RUN_DELAY_MS` (60 000), `SYNC_DRAIN_MAX_MS` (90 000) | first timer run and the time cap of one Sync now |
| `SYNC_LOG_DIR` (`.private/sync-logs`), `SYNC_LOG_RETENTION_DAYS` (90) | sync log folder and retention |
| `SYNC_DRIFT_INTERVAL_HOURS` (24), `SYNC_HEALTH_LOG_INTERVAL_HOURS` (6) | drift scan and health line intervals (`0` = off) |
| `SYNC_SHUTDOWN_WAIT_MS` (10 000) | how long a stop waits for a running sync; the process manager must allow longer before it kills the server |
| `SYNC_STALE_BATCH_HOURS` (6), `SYNC_PRUNE_COMPANY_TIMEOUT_MS`, `SYNC_DRIFT_COMPANY_TIMEOUT_MS`, `SYNC_HEALTH_COMPANY_TIMEOUT_MS` | Office only: clean-up limits |
| `SYNC_HEALTH_LOG_WARN` / `_CRITICAL`, `SYNC_HEALTH_STALE_HOURS`, `SYNC_HEALTH_FAILED_STUCK_DAYS` | dashboard banner thresholds |

A single-company Office also needs `SYNC_INSTANCE_ID` (or `sync_settings.instance_id`), and it must **not** start with `SHIP-`. A multi-company Office ignores the variable: each company's `sync_settings.instance_id` must be `OFFICE-<name>`; a company without one is not synced and the start-up log names it as an error.

### 2.4 Ports, network, credentials

| Port | Where | Needed |
|---|---|---|
| 5000 (development) or 4000 + nginx 8080 (production build) | ship app | inbound from the vessel LAN so crew computers can open the UI |
| 5432 | ship PostgreSQL | local only; do not open it |
| Office web port (443 in production) | Office | **outbound from the ship**; the only link sync needs |

* `shore_url` is the Office address **as seen from the vessel**, base address only (`https://office.example.com`); `localhost` only works if the Office is on the same computer. Use `https://` in production; TLS termination for sync is not provided in the repository (G7).
* The request timeout is clamped to at least 60 s; calls that fail by network error, timeout, 5xx, 408 or 429 are retried after 5, 15 and 45 s; other 4xx answers are not retried.
* The application connects as the `postgres` superuser (G8). Keep `.env` readable only by the service account.
* The sync API key is in `sync_settings` on the ship. On the Office it is in `sync_ships.api_key` **in clear text, as in the Technical project** (G23), with its SHA-256 hash used for checking.

### 2.5 Time zone and clock (required)

The engine refuses to sync unless (`server/v2/sync/syncClock.ts`):

1. the database session time zone is a UTC zone (`UTC`, `Etc/UTC`, `GMT`); `Europe/London` fails even in winter;
2. the Node process runs at UTC offset 0 (`TZ=UTC`);
3. the database clock and the application clock differ by at most 5 seconds.

A PostgreSQL install on Windows takes its zone from Windows (a machine set to India shows `Asia/Calcutta`). The Windows clock itself may stay in local time. **[Manual]**:

```powershell
# a) server-wide: C:\Program Files\PostgreSQL\17\data\postgresql.conf  ->  timezone = 'UTC'  and  log_timezone = 'UTC'
Restart-Service postgresql-x64-17          # service name may differ
# b) per database
psql -U postgres -d crew_ship -c "ALTER DATABASE crew_ship SET timezone TO 'UTC';"
# c) Node
$env:TZ = "UTC"; npm run dev               # or: setx TZ UTC /M   (PM2: add TZ: "UTC" to env in ecosystem.config.cjs)
# verify in a NEW session
psql -U postgres -d crew_ship -c "SHOW timezone;"
```

The log must show `[Sync] Clock OK: DB 'UTC', app UTC, drift ...ms.` Keep the Windows clock accurate (`w32tm /resync`). While the clock is wrong, capture keeps working (changes queue); only the engine refuses to run. The Office needs the same settings (**Verified 10 Dec**: the Office copy ran with `ALTER DATABASE ... SET timezone='UTC'` and `TZ=UTC`; without it the clock check blocks sync).

---

## 3. Initial database setup

| Step | How | When |
|---|---|---|
| Create the database | `CREATE DATABASE crew_ship;` (section 7) | **[Manual]** |
| Create schema and sync tables | `migrationRunner.ts` applies every file in `migrations/` at server start (**Verified 10 Dec**: 343 migrations on a blank database, no error) | **[App start]** |
| Seed default sync settings, table classification, roles and the **Sync** menu | migrations `0302`, `0303`, `0305`, `0309`, `0311`, `0315` | **[App start]** |
| Reference data, users, roles, ranks and this vessel's crew | the **provisioning file** (4.2) | **[Office UI]** then ship import |
| Sync metadata (batches, checkpoints) | created by the first cycle | automatic |

**Validate before the first sync** (all **Verified 10 Dec** on the lab ship):

```powershell
psql -U postgres -d crew_ship -c "SHOW timezone;"
psql -U postgres -d crew_ship -c "\dt sync_*"       # sync_batches, sync_conflict_log, sync_failed_rows, sync_field_log, sync_settings, sync_ships, sync_table_checkpoints, sync_table_config, sync_row_aliases
psql -U postgres -d crew_ship -Atc "select category, count(*) from sync_table_config group by 1;"   # BOTH_EDITABLE 2, ONE_WAY 6, SHIP_ONLY 6
```

Log lines that confirm readiness: `[Sync] Change capture on: instance 'SHIP-GASMIA', 2 table(s) logged.` and `[Sync] Clock OK`. A development Office database can log more tables (16 on the copy used on 10 Dec) because extra tables were registered by hand there (G24).

---

## 4. Vessel registration and provisioning

### 4.1 Who does what

| Step | Who | Where |
|---|---|---|
| 1. The vessel exists in Office `master_vessels` | Office admin | master data |
| 2. Set the **Office address for vessels** once (may differ from the address staff type in a browser). The lab used `sync_settings.public_shore_url` | Office admin **[Office UI]** | Sync, Ships tab |
| 3. Choose the vessel, check the preview, **Download provisioning file**. The first download registers the ship (id `SHIP-<NAME>` from the vessel name) and creates its key; later downloads carry the same key | Office admin **[Office UI]** | Sync, Provisioning |
| 4. Carry the file to the vessel (USB stick or secure transfer) | anyone | |
| 5. First import (4.4) | vessel engineer | ship |
| 6. Start the ship with `TZ=UTC`, **Test connection**, **Sync now** | vessel engineer | section 6 |
| Reinstalled ship | Office admin, then vessel | Provisioning, same vessel, download again (same key), import. A **new** key (lost or leaked) is made on the Ships tab |

### 4.2 The provisioning file (**Verified 10 Dec**)

One gzip JSON file made by `server/v2/sync/provisioning.ts`. Contents (31 tables since 10 Dec, parents first; the 25 listed here plus the six Training Matrix lists in the next paragraph):

| Group | Tables |
|---|---|
| Shared lists (all rows) | `data_masters`, `master_countries`, `master_nationalities`, `master_languages`, `master_ports`, `master_vessel_types`, `master_vessels`, `master_vessels_api`, `master_fleet_groups`, `master_additional_groups`, `master_crew_pools`, `master_manning_agents`, `master_licenses_dce`, `master_appraisal_types`, `master_training_category`, `master_training_status`, `master_travel_document_types`, `master_data_entries`, `master_users` |
| Roles, menus, ranks (all rows) | `adm_menumaster_ac`, `adm_rolemaster_ac`, `adm_roleaccess_ac`, `adm_company_ranks_v2` |
| This vessel only | `crew_assignments` (this `vessel_uuid`), `crew_members_v2` (people assigned to it) |
| Training Matrix lists (all rows, ids kept; added 10 Dec) | `adm_training_master_v2`, `adm_company_training_groups_v2`, `adm_available_ranks_v2`, `adm_company_trainings_v2`, `adm_company_training_requirements_v2`, `oil_major_rules` |

**A ship provisioned before 10 Dec must be provisioned again** (blank ship, or the "replace" option): its migration-seeded rows in `adm_available_ranks_v2`, `adm_training_master_v2`, `adm_company_trainings_v2` and `adm_company_training_requirements_v2` have ids of their own that clash with the office's, and the sync keeps the office's ids. A file made by an older office is refused because it lacks the six tables.

The manifest carries the ship id, vessel, Office address, **the ship's API key**, creation time, the Office's newest migration and a row count per table. For Gas Mia: 12,905 rows, about 0.7 MB.

**What the import does** (`importBundle`, one transaction):

1. Refuses a damaged file, an unknown table, a row count that differs from the manifest, or crew assignments of another vessel.
2. Refuses a ship whose software is **older** than the Office (the file's newest migration is newer than the ship's). Only the newest file name is compared (G26).
3. Refuses to replace a different key, ship id or vessel unless "replace" is chosen.
4. Replaces shared lists and roles with the Office's; **crew tables are never emptied** (rows are added or updated).
5. Matches columns by name; moves id sequences past the imported ids; counts every table (a shortfall rolls everything back).
6. Writes `instance_id`, `vessel_uuid`, `shore_url`, `sync_api_key` into `sync_settings` **last**, so a failed import leaves the ship unconfigured.

Importing the same file twice is safe. The import writes with plain SQL and creates no `sync_field_log` rows. A second import on a set-up ship through the no-login route is refused with 403 (**Verified earlier**).

**Security:** the file holds the ship's key and the Office's full user list. Treat it like a password and delete it after the import; it is not encrypted (G14). `master_users` means the ship database holds the Office's user data.

**Making a file clears that ship's delivery checkpoints on the Office** so that a reinstalled blank ship receives the vessel's data again. Do not download files for a running ship just to look; use the preview (it creates nothing). The page warns about this.

### 4.3 Office screen (**Verified 10 Dec**)

`/sync/provisioning` on the Office (`SyncProvisioningPage.tsx`): 1 Choose the vessel (list of all vessels with ship id; "(new)" = no ship yet), 2 What the file will hold (rows per list, schema version, any reason the file cannot be made), 3 Download. Needs the **Sync** menu permission (edit). Routes (all need a JWT and Sync permission; `syncRoutes.ts`):

| Method and path | Purpose |
|---|---|
| `GET /api/v2/sync/provision/vessels` | every vessel with its ship id and whether it is registered, active, last seen (Office only) |
| `GET /api/v2/sync/provision/preview?vesselUuid=` | what a file would hold; creates nothing |
| `POST /api/v2/sync/provision/bundle` | the file; registers the ship on the first call. Headers `X-Bundle-Rows`, `X-Ship-Id`, `X-Ship-Created`, `X-New-Key` |
| `GET` / `PUT /api/v2/sync/shore-url` | the Office address for vessels |
| `GET/POST /api/v2/sync/ships`, `.../:id/rotate-key`, `/deactivate`, `/activate` | ship registry (Ships tab) |
| `POST /api/v2/sync/provision/import` | import on a set-up ship (ship only; `?replace=1` allows replacing a key or vessel) |
| `GET /api/ship-setup/state`, `POST /api/ship-setup/import` | first-time setup of a blank ship, **no login** |

Registration rules (`registerShip`): ship id matches `^SHIP-[A-Z0-9_-]{1,40}$`; the vessel must exist in `master_vessels`; one ship per vessel and one vessel per ship (409 otherwise); the key is 32 random bytes.

```mermaid
sequenceDiagram
  autonumber
  participant Admin as Office administrator
  participant OUI as Office Sync, Provisioning
  participant ODB as Office DB
  participant Eng as Vessel engineer
  participant Ship as Ship (blank database)
  Admin->>OUI: choose vessel, preview, Download
  OUI->>ODB: first time: register ship and create key, then clear checkpoints
  OUI-->>Admin: SHIP-GASMIA-provisioning.json.gz
  Admin-->>Eng: file by USB
  Eng->>Ship: Provisioning page, Choose File, Import (one transaction)
  Note over Ship: data loaded, counts checked, then connection settings written
  Eng->>Ship: Test connection, Sync now
```

### 4.4 First import on the ship

**The problem:** permission checks find the caller in `master_users` by the user id in the parent app's token. A new ship has no users, so every permission-checked call answers 403 and the Sync page is empty. Two things solve this, and both work only while the ship is **blank** (no key and no other users): the **setup page** `/ship-setup` (no login at all) and the **token role rule** (a SAIL token whose `role` is `Sail Admin` or `Vessel Admin` is let in as Vessel Admin; `blankShipAdmin.ts`). The old `SHIP_BOOTSTRAP_ADMIN_ID` variable is no longer asked for or needed; if it is still set it still works.

**Option A: token role rule and the Provisioning page (recommended; the earlier bootstrap-admin version was verified 10 Dec, this token-role version is not yet).**

1. Start the ship (no admin id in `.env`).
2. A person whose SAIL token role is `Sail Admin` or `Vessel Admin` logs in, opens **Sync, Provisioning** (`/sync/provisioning`). The page says **Not connected to the office yet**. Choose the file and click **Import**. It reports the row count and "The ship can now sync: use Sync Now."
3. Reload the page (the import replaces users, roles and menus). After the import only the users in the starter file can sign in; a SAIL admin who is not an Office user loses access and gets 403. This is by design.
4. Open **Sync, Dashboard**, **Test connection**, **Sync now**.

*Lab note (development mode only):* the browser's persona must carry the Vessel Admin id and the vessel. Set in the browser console on the ship page, then reload:

```js
const v = {vessel:'Gas Mia', vesselId:'744535d0-841a-11ed-aa7c-7003bca91a86', imoNumber:'9321225'};
localStorage.setItem('devPersona', JSON.stringify({personaKey:'vessel-admin',masterUserId:7,role:'Vessel Admin',roleId:'',userType:'Ship',vessel:v}));
localStorage.setItem('userProfile', JSON.stringify({role:'Vessel Admin',roleId:'',userId:'7',userType:'Ship',myVessels:[v]}));
// plus localStorage 'devAuthToken': an unsigned JWT whose payload is {id:7,userType:'Ship',role:'Vessel Admin'} (see client/src/lib/devPersona.ts)
```

Without the vessel in the profile the ship's Vessel and Rest Hours pages say "No vessel assigned to your account" (F5). Whether the real parent app issues such a token on a vessel is **not verified** (G22).

**Option B: the setup page, no login** (`http://<ship>/ship-setup`, `ShipSetupPage.tsx`). Same file, no person needed. Refuses with 403 once the ship has a key or users. Until then anyone who can reach the address can load a file (G16). **Not clicked through in a browser.** The state route answered correctly on 10 Dec (`canSetup: true`, ship id shown).

**Option C: the script** (works without a login because whoever can run it already holds the database password; **Verified earlier**):

```powershell
cd C:\sail\crewing
$env:TZ = "UTC"
npx tsx --env-file=.env scripts/import-ship-bundle.ts C:\transfer\SHIP-GASMIA-provisioning.json.gz    # add --replace to switch key or vessel
Remove-Item C:\transfer\SHIP-GASMIA-provisioning.json.gz
```

For every option the ship must have started once so migrations created the tables, and `SYNC_INSTANCE_ID` must equal the ship id in the file (otherwise the import is refused and says what to set). The import is also refused on the Office.

**Settings after the import** (`sync_settings`): `instance_id`, `vessel_uuid`, `shore_url` (base address only), `sync_api_key`; seeded by migrations: `auto_sync_enabled=false`, `sync_interval_minutes=360`, `chunk_size=200`, `sync_request_timeout_ms=60000`. The engine reads them at the start of every cycle, so no restart is needed. Without `shore_url`, `sync_api_key` and `vessel_uuid` it stops with `not_configured`.

---

## 5. Connection and synchronization

### 5.1 Cycle

`initiate`, then **push** (per chunk), then **pull** (apply, per chunk), then `complete`. "Sync now" repeats cycles until nothing is waiting or it stops for one of: no progress, 20 cycles, the time cap (90 s), a failed cycle, or a block. One sync runs per vessel at a time. Checks before any call, in order: this instance is a ship, settings present, **clock OK**, not already running.

```mermaid
sequenceDiagram
  autonumber
  participant Ship as Ship engine
  participant Office as Office /api/sync/*
  Note over Ship: checks: ship role, settings, clock UTC
  Ship->>Office: POST /initiate (instance id + API key)
  Office-->>Ship: 200 batchId
  loop push chunks
    Ship->>Office: POST /push rows + field logs
    Office-->>Ship: accepted / rejected / conflicts
  end
  loop pull chunks
    Ship->>Office: POST /pull checkpoints
    Office-->>Ship: this vessel's rows + field logs
    Ship->>Ship: apply in order, failures go to sync_failed_rows
  end
  Ship->>Office: POST /complete checkpoints, applied ids, counts
```

### 5.2 Triggers

* **Manual:** the Sync icon in the header or the Sync button on the Dashboard (`POST /api/v2/sync/trigger`, Sync edit, ships only) (**Verified 10 Dec**).
* **Automatic:** a ship-only timer, off by default; switch on with `PUT /api/v2/sync/settings` `{ "autoSyncEnabled": true, "intervalMinutes": 15 }` (0 = manual, otherwise 5 to 10 080). It waits 60 s after start, backs off 15, 30, 60 min after failures (never beyond the interval) and recovers after a success. **Not re-run on 10 Dec** (checked live 26 Nov).
* The Office has no timer; it only answers.

### 5.3 Offline behaviour (**Verified 10 Dec**, checks 12 and 13)

While the link is down the ship keeps working. Every change to a both-editable table is written to `sync_field_log` (`is_synced = false`); other tables are found by `updated_at` after the checkpoint. A failed cycle is recorded on the ship ("tried, link down") and nothing is marked synced. When the link returns, the next Sync now sends the backlog once and pulls what was missed. A log is marked synced only after the Office accepts it; failed items retry after 1 h, 6 h, 24 h, 3 d, then every 7 d with no give-up.

### 5.4 The Sync pages (all use the **Sync** menu permission, migration `0311`; times in UTC)

| Page | Path | Where | Use |
|---|---|---|---|
| Dashboard | `/sync` | ship and Office | health banner, Sync now (ship), last result, timer and other settings, test connection, history, what is waiting, rows that cannot be applied, clean-up |
| Conflict review | `/sync/conflicts` | ship and Office | what sync did when both sides changed the same item; choose a value, dismiss, or open again |
| Fleet overview | `/sync/fleet` | Office only | every ship's status and recent cycles |
| Provisioning | `/sync/provisioning` | Office: make the file. Ship: import it | section 4 |

**Verified 10 Dec:** Dashboard (ship and Office), Provisioning (Office and ship), Fleet overview (ship shown as Synced), Conflict review (loads, 0 conflicts). **Verified earlier (8 Dec, browser, scratch database and lab ship):** choosing a value, dismiss and open again on the Conflict review. The header sync panel also shows "Waiting to send" (see F2).

* **Health banner** (`syncHealth.ts`): `clock`, `logBacklog` (100 000 warning, 200 000 critical), `failedRows`, `connection` (ship), `staleSync` (48 h, ship), `quietShips` (Office).
* **Fleet status** (first rule that matches): Deactivated, Never synced, Problems (last cycle partial or failed), Overdue (no good sync for 48 h), Stale (24 h), Synced.
* **Conflict review** statuses: Open, Resolved (a person chose a value), Dismissed (can be opened again). Choosing writes the value to the record and a new change log row in one transaction, so both sides end the same after the next sync. A side cannot override a field the other side owns; whole-row conflicts (`unique key`, `merged`), fields sync does not carry and removed records can only be dismissed. Open conflicts are never cleaned up. Routes: `GET /api/v2/sync/conflicts`, `/conflicts/summary`, `/conflicts/:id`, `POST /conflicts/:id/resolve`, `/conflicts/dismiss` (up to 200), `/conflicts/:id/reopen`.
* **Clean-up** (`syncPrune.ts`, daily and `POST /api/v2/sync/prune`; `{ "dryRun": true }` only counts): removes change logs the other side accepted (default 90 days), finished batches (365) and settled conflicts (180). Rows that cannot be applied and anything waiting are never removed.

### 5.5 Operations (**Verified earlier** in the Docker lab on 8 Dec; the sync log and drift scan also ran on 10 Dec: the ship wrote `SYNC CYCLE` and `DRIFT SCAN: 0 finding(s)` lines)

* **Sync log:** one file a day `sync-diag-YYYY-MM-DD.log` in `SYNC_LOG_DIR`; read with `GET /api/v2/sync/diag-logs` and `/diag-log?date=`. Every finished cycle, timer result, clean-up, provisioning event, drift scan and health line is written.
* **Health line:** every 6 h one line per database (`HEALTH healthy` or the first warning). Nobody is mailed or paged (as in Technical; G34).
* **Drift check** (`syncDrift.ts`, migration `0317`): reports a both-editable row that no longer agrees with its own newest change log; never repairs. Daily or `POST /api/v2/sync/drift/scan`.
* **Stop while syncing:** a stop waits up to `SYNC_SHUTDOWN_WAIT_MS` for a running cycle and records it as interrupted. Checked on Linux in Docker, **not** under Windows with PM2 or a service.
* **Batches that never ended** (Office) are closed as failed after 6 hours by the daily clean-up.
* **Backup runbook (a runbook only):** `npm run db:backup` (`pg_dump`). Back up before deployments. A restored ship: make a new provisioning file for its vessel (clears checkpoints) and Sync now. **An Office restored from an old backup loses what ships delivered after it and nothing re-sends it.** A restore was **not rehearsed**.

---

## 6. First synchronization flow

1. Prepare the environment (sections 2 and 7).
2. Start the ship once with `TZ=UTC` so migrations create the tables.
3. Office: set the Office address, choose the vessel on Provisioning, download the file.
4. Ship: first import (4.4).
5. Start with `TZ=UTC`; **Test connection**; **Sync now**. The vessel's planning, attachments, revisions, office comments and crew arrive.
6. Validate:
   * the result says completed with no errors; ship `select status, started_at from sync_batches order by started_at desc limit 3;` shows `completed`; the Office shows `completed` for `SHIP-<NAME>`;
   * `select count(*) from sync_failed_rows;` is `0` on the ship;
   * `GET /api/v2/sync/status` shows `clock.ok = true`;
   * the Dashboard banner is **Healthy** and the Office Fleet overview shows the ship as **Synced** (a partial cycle shows **Problems** until the next clean one);
   * a change on the Office reaches the ship and an entry made on the ship reaches the Office (**Verified 10 Dec**).

Lab proof: import 12,905 rows, first Sync now received 39 rows (30 plans, 1 plan attachment, 7 revisions, 1 office comment) with no errors and no failed rows (10 Dec; the same counts on 2, 8 and 9 Dec).

---

## 7. Vessel setup on Windows (no Docker)

| Component | How | Port |
|---|---|---|
| PostgreSQL 17 | Windows service, database `crew_ship` | 5432 (local) |
| Ship backend | `npm run dev` (development mode) or the production build under PM2 | 5000 / 4000 |
| UI | dev server in development mode; nginx from `dist/public` in the production build | 5000 / 8080 |

**Option K: the ship kit (recommended; verified 15 Dec 2026 on one PC).** `npm run build:ship` (PowerShell at `D:\crewdevnov12`; set `VITE_PARENT_LOGIN_URL` to the vessel-side SAIL login address first, it is built into the page) makes `ship-deploy/` and `ship-deploy-<migration>-<date>.zip`: the production build (`dist/index.js` + `dist/public`), `migrations/`, PDF fonts, a production-only `package.json` and a lockfile with the Replit URLs rewritten, and `setup.bat`, `start.bat`, `install-service.bat`, `ecosystem.config.cjs`, `.env.template`, `README.md`. On the vessel: unzip, `setup.bat` (asks for the PostgreSQL password, database, ship id, first admin id, JWT secret and port; creates the database set to UTC; writes `.env`; runs `npm install --omit=dev`, internet once), then `start.bat` (forces `TZ=UTC`, runs `node --env-file=.env dist\index.js`) or `install-service.bat` (PM2). The page is at **`/crewing/`** (the setup page at `/crewing/ship-setup`, no login). Source of the kit: `scripts/build-ship-deploy.mjs`, `scripts/ship-kit/`.

Verified 15 Dec: build (fails with a message when the login address is missing; fails if the bundle statically imports a dev-only package); clean-folder `npm install --omit=dev` (777 packages); `setup.bat`/`setup.mjs` (placeholder or malformed ship id refused, database created in UTC, `.env` read back); `start.bat` on a blank database (346 migrations, `Change capture on`, `Clock OK`, first admin created); `/` redirects to `/crewing/`, assets 200, `/api/*` unknown 404; a Node process on `Asia/Calcutta` logs `Clock NOT OK`; production auth (no token and an unsigned token both 401, an HS256 token signed with `JWT_SECRET` works); import of a 13,635-row file through the setup page in Chrome (30 lists, no errors); Test connection (`Connected to OFFICE`) and Sync now (3 cycles, pulled 623 rows, 0 errors, 0 failed rows) against a throwaway Office. **Not verified:** PM2 and start-on-boot (PM2 was not installed; the config loads and names `TZ=UTC`, `kill_timeout` 40000), a stop during a running sync under PM2 on Windows, login through the real SAIL app on a vessel (G22), a push from the ship in this run, an update of a running ship from a newer kit.

**Fresh full run, 15 Dec 2026, production kit ship (:5160) against a throwaway Office copy (:5056):** Office in Chrome (address saved on Sync, Dashboard, Ships tab; Provisioning preview with 0 blockers; download) and the file imported on the ship in Chrome (13,635 rows, 30 lists). Then 43 checks passed (two further checks failed only because the test script assumed the wrong thing, see the notes, and were replaced by corrected ones), driven by API calls with a signed ship token: status/clock/key, Test connection, first Sync now (pulled 623, 0 errors), this vessel's planning (30) and assignments (35) equal the Office, no other vessel's planning on the ship, the five Training Matrix lists identical by id, an Office plan edit on the ship in one sync, ship planning writes refused (400/403), Rest Hours vessel-month review fields both ways with equal dates, a new ship daily record on the Office with an identical hash and a later edit updating the same row, no conflicts, Fleet overview Synced, Office stopped (Sync now fails after 65 s with `ECONNREFUSED`, change stays queued) and back (backlog sent once), ship restarted (still set up, sync works). Notes: with the address cleared the Office refuses (preview blocker and a 400 on the bundle); derived counts (`total_crew`, recording percent) are computed on each side and do not travel; the review routes take the vessel id plus `monthValue`. The ship's own Sync screens were not clicked in Chrome in this run (the production page needs a SAIL login).

Two fixes the kit needed in shared code: `server/vite.ts` loads `vite` and `nanoid` lazily and serves the client under `/crewing` (the client is built for that base path); `client/src/App.tsx` now accepts `/crewing/ship-setup` (it only matched `/ship-setup`, so a production build redirected to the SAIL login before the no-login setup page could open).

**Option A: development-mode run (older way, kept for the lab).** This is the same way the Office and the Docker ship were run. The Windows-native install was **not repeated from scratch on a clean PC** (the pieces were run).

```powershell
cd C:\sail\crewing
node -v ; npm -v ; psql --version
psql -U postgres -c "CREATE DATABASE crew_ship;"
psql -U postgres -d crew_ship -c "ALTER DATABASE crew_ship SET timezone TO 'UTC';"
npm install
# create .env (2.3), then start with UTC; the first start applies all migrations (about a minute)
$env:TZ = "UTC"
npm run dev
#   wait for: serving on port 5000 / [Sync] Change capture on ... / [Sync] Clock OK ...
curl.exe -s -o NUL -w "%{http_code}`n" http://localhost:5000
```

Then continue with section 4 (import) and section 6.

**Option B: production build (not tested for sync).** Steps in `deploy/LOCAL_TESTING_GUIDE.md` (`npm run build:prod`, backend `dist/server/index.js` on 4000, nginx on 8080). `npm run start:prod` uses Unix syntax and fails on Windows: use `pm2 start ecosystem.config.cjs` or `npx cross-env NODE_ENV=production node dist/server/index.js`. Add `TZ: "UTC"` to the PM2 `env`. A production backend needs a real `JWT_SECRET` and login (G6). Start on boot is not set up (G12).

**Everyday commands:** `Get-Service postgresql*`, `pg_isready -h localhost -p 5432`, `psql -U postgres -d crew_ship`, `netstat -ano | findstr :5000`, `select status, started_at from sync_batches order by started_at desc limit 5;`. `GET /api/health` answers 200 (**Verified 10 Dec** on the Office).

---

## 8B. Appendix: Docker lab (testing only)

Used to run a second, separate ship on the same PC as the Office. Not needed on a real vessel. Files: `docker-compose.ship.yml`, `Dockerfile.ship`, `.dockerignore`.

| Service | Image | Purpose | Host port |
|---|---|---|---|
| `db-ship` | `postgres:17` with `-c timezone=UTC -c log_timezone=UTC` | ship database `crew_ship` | 5433 |
| `ship-app` | built from `Dockerfile.ship` (Node 22) | ship backend and UI; `stop_grace_period: 30s` | 5100 |

**Recipe used on 10 Dec** (about 10 minutes):

```powershell
# Office = throwaway copy of the development database (read-only dump; the dev database is not touched)
psql -U postgres -d template1 -c "CREATE DATABASE lab_office"
pg_dump -h localhost -U postgres -Fc -d postgres -f office.dump ; pg_restore -h localhost -U postgres -d lab_office --no-owner office.dump
# clear sync state, set the Office address vessels use, force UTC
psql -d lab_office -c "truncate sync_ships, sync_batches, sync_table_checkpoints, sync_conflict_log, sync_field_log, sync_failed_rows, sync_row_aliases, sync_drift_findings restart identity cascade"
psql -d lab_office -c "insert into sync_settings(key,value) values ('public_shore_url','http://host.docker.internal:5056') on conflict (key) do update set value=excluded.value"
psql -d template1 -c "ALTER DATABASE lab_office SET timezone='UTC'"
# Office server on :5056 (the environment variable beats .env)
$env:DATABASE_URL="postgres://postgres:<pw>@localhost:5432/lab_office"; $env:PORT="5056"; $env:TZ="UTC"
node --env-file=.env node_modules/tsx/dist/cli.mjs server/index.ts
# Ship: wipe and rebuild from the working tree (the image holds the code, so rebuild after code changes)
docker compose -f docker-compose.ship.yml down -v
docker compose -f docker-compose.ship.yml up -d --build
```

The ship reaches the Office at `http://host.docker.internal:<port>`. Docker Desktop must be running (`docker` commands fail otherwise, T20). Ports 5100 (ship UI) and 5433 (ship DB) are on the host. In the lab `psql` for the ship runs through `docker exec crew-ship-db-ship-1 psql -U postgres -d crew_ship`.

The `crew_dev` lockfile has entries that point at a Replit-internal proxy, so `npm ci` fails outside Replit; the ship Dockerfile rewrites them to the public registry in the image only (G31).

**Earlier lab runs (8 and 9 Dec 2026; scripts not kept).** 14 scenarios and 84 checks passed on 8 Dec, including: month and daily records created on the ship reach the Office under the same ids; the same entry made on both sides gives one row; a duplicate natural key is settled in one cycle (the ship's row replaces the Office row, the old row is soft-deleted, one `unique key` conflict is recorded; G18); a ship soft delete reaches the Office; both reviews survive; ship writes to planning and crew answer 403; crew edits and a new assignment reach the ship in one cycle with 0 failed rows; the Conflict review on ship and Office (G9 convergence by choosing the owner's value, dismiss, reopen); wrong key, no key and unknown ship all answer 401; link down then back. On 9 Dec a fresh provisioning and two-way sync passed in a visible browser, and a merge error (`useCallback(useCallback(` in `useRankNormalization.ts`) that stopped both servers compiling was found and fixed in the working tree.

## 8C. Appendix: two-company proof (multi-company Office)

`npm run verify:sync-multitenancy` (`scripts/verify-sync-multitenancy.ts`) creates scratch databases (needs `SYNC_PROOF_PG_URL`, for example `postgres://postgres:<pw>@localhost:5432/postgres`), starts the real Office server in multi-company mode, simulates one ship per company over HTTP (the ship's own engine is not used), checks routing, the same 401 for every refusal, rows in the right company database only, deactivation and key rotation, change capture per company, one winner when two companies register the same ship id at once, the daily prune with a company that hangs, the sync log and drift check per company, and the foreign-key apply order.

**Result, 10 Dec 2026: 94 of 94 checks passed** (about 3 minutes; Postgres 17 on the same PC). It is a manual check, not part of `npm run test:isolated`. It is not a real Office-and-ship pair and does not cover the Sync pages of a second company in a browser.

---

## 9. Troubleshooting

| # | Symptom | Likely cause | Fix |
|---|---|---|---|
| T1 | Backend exits at start | PostgreSQL stopped, bad `DATABASE_URL`, failed migration | read the terminal (`ECONNREFUSED`, `password authentication failed`, migration error); start the service, fix `.env` |
| T2 | `Sync is blocked by the clock settings ... UTC+05:30` | PostgreSQL or Node not on UTC | section 2.5; `SHOW timezone;`, `GET /api/v2/sync/status` shows `clock.problems`; same for the Office |
| T3 | `The Node process runs at UTC+05:30` | Node started without `TZ=UTC` | `$env:TZ="UTC"; npm run dev` |
| T4 | Clock drift message | DB and app clocks differ more than 5 s | fix host time sync |
| T5 | Sync result `not_configured` | `shore_url`, `sync_api_key` or `vessel_uuid` empty: file not imported | import the file (4.4) |
| T6 | `401 unauthorized` / "the office does not accept this ship's key" | ship not registered, wrong key, inactive, id differs from `SYNC_INSTANCE_ID` | `GET /api/v2/sync/ships` on the Office; New key (Ships tab) then a new file; activate the ship |
| T7 | `403 not_a_shore_instance` | `shore_url` points at another ship | point to the Office |
| T8 | `503 sync_not_configured` from the Office | the Office has no instance id | set `sync_settings.instance_id` (not `SHIP-`); on a multi-company Office per company |
| T9 | `cannot reach the office (ECONNREFUSED)` or `no answer within 60s` | Office down, wrong address or port, firewall, `localhost` in `shore_url` | **Test connection**; allow outbound HTTPS; use the Office's real address. A failed Sync now takes about 65 s to report (retries). **Verified 10 Dec** |
| T10 | `409 Only a ship can start a sync` | trigger sent to the Office | call the ship |
| T11 | `N row(s) cannot be applied yet ... foreign key` | parent rows missing on the ship (file not imported or for another vessel; or a ship without migration `0318`) | `select * from sync_failed_rows;` import the file for this vessel; they retry every cycle |
| T12 | Port already in use | another process or a second `npm run dev` | `netstat -ano | findstr :5000` |
| T14 | `relation "sync_..." does not exist` | migrations not applied | restart the backend; read the migration error |
| T15 | Ship UI shows **Access Restricted** for a vessel persona | roles not loaded | import the file (it replaces the role tables; 36 roles) |
| T16 | Sync icon not in the header | role has no **Sync, view** | use Vessel Admin or grant Sync (Vessel Admin yes, Vessel User no) |
| T18 | Entry saved on the ship is not visible on the Office page | page already open, or another month | reload; Rest Hours is stored per month |
| T19 | Same field edited on both sides ends different | known limitation G9 | settle on Conflict review (choose the owner's value) |
| T20 | `docker` commands fail (engine not found) | Docker Desktop not running (**seen 10 Dec** after a restart) | start Docker Desktop and wait until it says running |
| T21 | `npm run start:prod` fails: `'NODE_ENV' is not recognized` | Unix syntax | PM2 or `npx cross-env` (section 7) |
| T22 | `psql` not recognized | PostgreSQL `bin` not on `PATH` | add it, reopen the terminal |
| T23 | New ship: Sync page empty or "You do not have permission"; Vessel Admin menu stays on "Loading vessels" | a new ship has no users | log in with a SAIL admin (role Sail Admin or Vessel Admin), or use `/ship-setup` (4.4) |
| T24 | `This ship is running as SHIP-X, but the file is for SHIP-Y` / `This server has no sync instance id` | `SYNC_INSTANCE_ID` missing or different | set it to the file's id, restart, import again |
| T25 | `This ship already has a different API key` (or ship id, vessel) | a new key was made, or the file is for another vessel | import with `--replace` (script) or the "replace" box |
| T26 | `This ship's software is older than the office` | Office has newer migrations | update the ship code, start it, import again |
| T27 | Office: file not made (address, vessel, ship inactive) | address not set; vessel not in `master_vessels`; ship deactivated | set the address; activate the ship; pick a vessel from the list |
| T28 | Bootstrap admin not created | variable empty or not a positive whole number; not a `SHIP-` ship; ship already has a key or users | check the `Ship setup:` log line; fix `.env`, restart |
| T29 | Sync Now pulls **0 rows** on a rebuilt ship although the Office has data | the Office kept the old ship's delivery checkpoints | make a new provisioning file (clears them) |
| T30 | Fleet overview shows **Problems**, or Sync now ends partial ("the office did not take every row") | usually a `unique key` clash: the same natural key under another id | open Conflict review, filter by data type; `rh_daily_records_v2` clashes are settled automatically (G18) |
| T31 | Dashboard banner critical: clock | same as T2 | fix the time zone |
| T32 | Banner warns of log backlog or stuck rows | ship could not send for long, or rows fail every cycle | restore the link and Sync now; fix the cause (T11) |
| T33 | **Test connection** fails | wrong address, Office down, key refused, clocks more than 5 s apart (the message says which) | as T6 to T9, T4 |
| T34 | Fleet overview missing | you are on a ship (Office only) or lack Sync view | open it on the Office |
| T35 | Provisioning preview lists a blocker and Download stays off | ship deactivated, no Office address, vessel not in the list | fix the cause named |
| T36 | **Choose a value** greyed out | the other side owns the field, whole-row conflict, removed record, field sync does not carry | accept the owner's value or **Dismiss** |
| T37 | After choosing a value the other side still shows the old one | it travels at the next cycle | Sync now |
| T38 | A batch shows as running for hours | the ship lost power or link after the Office opened it | closed as failed after 6 h by the daily clean-up |
| T39 | An open drift finding | a write skipped capture, or the other side changed the same field | find the write path without `capturedInsert`/`capturedUpdate`, or settle the conflict |
| T40 | `Import check failed for <table>` / `Nothing was saved` | a table did not take all rows (rolled back) | fix the named cause and import again |
| T41 | The person who imported gets 403 right after | the import replaced the user list and their id is not an Office user | log in as a real Office user and reload |
| T42 | Ship Vessel or Rest Hours page says **No vessel assigned to your account** | the browser profile has no vessel (development persona) | set `myVessels` as in 4.4 (F5); on a real vessel the parent app supplies it |
| T43 | `npm run test:isolated` shows every file failing, "no tests" | run from Git Bash with a lowercase `/d/` path | run it from PowerShell at `D:\crewdevnov12` |

---

## 10. Known limitations and gaps

Each line says what is not implemented or not verified. IDs are kept from earlier versions.

| ID | Limitation | Status / what is needed |
|---|---|---|
| G1 | A real Office-and-ship **pair** has not been run. All runs use one PC (Office on the host, ship in Docker) | run one full cycle on two machines |
| G2 | **Initial data covers reference data and this vessel's crew only.** Ship-owned data (for example Rest Hours the Office already holds) is not rebuilt on a new or wiped ship (**Verified 10 Dec**, F4). Other modules may need more tables | decide per module whether ship-owned data must be restorable from the Office |
| G4 | Schema drift: `master_data_entries.mde_uuid` exists on the Office without a migration. The import tolerates it (columns matched by name) | add the migration |
| G5 | Multi-company Office is built (master table `tenant_instances`) and proven by the script (8C), but a real ship through a multi-company Office was **not** run | one full cycle with a real ship; set `OFFICE-<name>` per company at onboarding |
| G6 | **Partly closed 15 Dec:** the production build now runs as a ship from the kit (Option K) with real token checking and syncs against a lab Office. Still **not tested**: PM2, and real SAIL login on a vessel (G22) | test on a Windows vessel with real `JWT_SECRET` and `TZ=UTC` in PM2; fix `start:prod` |
| G7 | No TLS or reverse proxy configuration for the sync endpoints | HTTPS termination and a firewall rule for outbound calls |
| G8 | The ship database user is the Postgres superuser | a dedicated application role |
| G9 | **Conflicts can diverge when the non-owner edits later.** A conflict is recorded only when the receiver's own change is newer, so if the owner's edit is the older one the owner's side accepts the later value without a record and the two sides differ. The side that recorded the conflict can choose the owner's value on the Conflict review page and both then agree (**Verified earlier**, 8 Dec). The silent acceptance is not shown on the screen | decide the intended rule (design decision, not changed) |
| G10 | **File attachments do not sync.** A plan attachment's row syncs, the file does not; ship add and delete are blocked | file sync after Crewing answers which files, direction, size and link speed |
| G11 | Only Rest Hours and vessel planning were tested end to end. Crewing, Appraisal, Promotion and Accounts tables are classified on the development database only | per-module registration and test |
| G12 | The kit has `install-service.bat` (PM2, `TZ=UTC`, `kill_timeout` 40000) but it was **not run**; start-on-boot is untested. No MSI installer | documented service set-up; `TZ` in `ecosystem.config.cjs` |
| G14 | The provisioning file is not encrypted (key and user list in clear) | optional passphrase and a warning on the page |
| G15 | A new file for a running ship resets its delivery checkpoints, so it re-pulls once (safe, heavy). The page warns | optionally reset at import time |
| G16 | The setup page and its import route take no login while the ship is blank | provision on a private network; optional one-time code |
| G18 | Duplicate natural key in `rh_daily_records_v2`: fixed (partial unique index `0314`, deterministic ids). **Verified earlier** (8 Dec). Pairs that already exist under two ids are left as they are. The key uses the rank text, so "OS" and "Ordinary Seaman" for one person-month would not clash (none in the development data) | none |
| G19 | All four Sync pages share one **Sync** menu; no per-page permissions | menus and a migration like `0311` if needed |
| G20 | Not built from Technical: File Queue (needs G10) | later |
| G22 | **First-admin login on a real vessel is not proven.** The ship verifies the parent app's token with `JWT_SECRET` and makes no call to the Office; the project owner confirmed (8 Dec) that the SAIL app can issue such a token offline. Not tried with the real app | test with the real app on a vessel |
| G23 | The ship key is in clear text on the Office on purpose (as Technical). Whoever can read the Office database or its backups can read the keys | restrict database and backup access; `scripts/decrypt-ship-keys.ts` converts old encrypted keys |
| G24 | A development Office database registers more both-editable tables (16 to 17) than the 2 the migrations create. They belong to Crewing, Appraisal, Promotion and Accounts and are outside this release; a ship built from the repo captures only the 2 | each module registers its tables by migration |
| G25 | Crew data is Office-owned and goes one way, office to ship. A person moved to another vessel leaves the first ship with the old row. `crew_sea_service` now syncs too (0320, 10 Dec; it was not synced before). **Verified earlier** (8 Dec); the move case (an existing assignment gets a new vessel) was lab-verified 10 Dec and needed 0321 | decide whether a ship must be told when an assignment moves away |
| G26 | The version check compares only the newest migration file name | compare the whole list or a count plus hash |
| G28 | **Re-delivery of a field log is not skipped** (no `log_uuid` de-duplication): a log delivered twice is applied twice (harmless for last-write values, wrong for a counter). The clock check compares the database with the application on one host, not the ship with the Office | add de-duplication; decide whether to measure ship-versus-office drift |
| G30 | Menu ids differ between the Office and a ship built from migrations. The import copes (whole-table replace) but the root cause stays | fixed menu ids or match by `muid` |
| G31 | The `crew_dev` lockfile points at a Replit proxy (G31 in 8B). The ship kit rewrites the URLs in its own copy (verified), the repo lockfile is unchanged | regenerate it against the public registry |
| G34 | Open decisions: operations (who is alerted, backup schedule); the scope sign-off; Crewing Part B (masters, users, roles, ranks one way to the ship, on-board screens, pilot vessel, revoke speed). The SAIL app token answer is in (G22) | owners of those decisions |
| G36 | Operations: no alert to a person; no screen for the log or drift findings; the drift check covers only the both-editable tables and reports a field edited on both sides; the stop handling was tested on Linux only; no automatic backup; an Office restore loses later ship data | decide with operations |
| G38 | **Automated tests are few** (F1): 14 files, 182 tests, 3 failing. No automated tests for the engine, applier, provisioning, conflict review or operations in the repository | write regression tests for the sync engine and applier; repair the 3 stale fixtures |
| G39 | Dashboard card "Waiting to send" counts field changes only (F2); the ship's Rest Hours Dashboard lists the whole fleet (F3) | small UI fixes |
| G40 | **Code state:** the fix in `client/src/hooks/useRankNormalization.ts`, the migration renumbering (0289 to 0318) and `0319` are in the working tree and **not committed**. `0319` ran on the lab copy but not on the real development database (the dev server applies it at its next start). A provisioning file with a ship key is in the git index (F7) | commit, and remove the file from the index |

---

## 11. Final setup checklist

**Vessel computer (Windows)**
- [ ] Node.js 22 and PostgreSQL 17 installed; `node -v` and `psql --version` work; the PostgreSQL service is running
- [ ] `.env` has `DATABASE_URL`, `SYNC_INSTANCE_ID=SHIP-<NAME>`, `SESSION_SECRET`, and no `MASTER_DATABASE_URL`
- [ ] Backend started with `TZ=UTC`; the UI answers on its port

**Database**
- [ ] `SHOW timezone;` is `UTC` in a new session; the Office database is UTC too and its Node runs with `TZ=UTC`
- [ ] `schema_migrations` holds every migration of the branch (343 on a blank database, newest `0319`), no error in the log
- [ ] `\dt sync_*` shows the sync tables; `sync_table_config` has BOTH_EDITABLE 2, ONE_WAY 6, SHIP_ONLY 6
- [ ] The log shows `Change capture on: instance 'SHIP-...'` and `Clock OK`

**Registration and import**
- [ ] The vessel exists in Office `master_vessels`; the Office address for vessels is set
- [ ] Provisioning file downloaded (the ship now appears in `sync_ships`, active, right `vessel_uuid`)
- [ ] File imported on the ship (setup page, or logged in as a SAIL admin); the page reloaded; the file deleted from the transfer stick and the ship
- [ ] `sync_settings` has `instance_id`, `vessel_uuid`, `shore_url`, `sync_api_key`; `SYNC_INSTANCE_ID` equals the file's ship id
- [ ] Multi-company Office: each company's `sync_settings.instance_id` is `OFFICE-<name>`

**Connection and first sync**
- [ ] The vessel computer can reach the Office address outbound; **Test connection** succeeds
- [ ] **Sync now** completes with no error; `sync_failed_rows` is empty; both `sync_batches` tables show `completed`
- [ ] Dashboard banner Healthy; Office Fleet overview shows the ship as Synced
- [ ] An Office change reached the ship and a ship entry reached the Office
- [ ] Auto sync decided (off, or an interval of 5 to 10 080 minutes)

---

## 12. File and endpoint reference

| Area | Path |
|---|---|
| Protocol and admin routes | `server/v2/sync/syncRoutes.ts` |
| Machine auth | `syncAuth.ts` |
| Engine, HTTP client, gather, timer | `syncEngine.ts`, `syncHttpClient.ts`, `syncGather.ts`, `autoSyncScheduler.ts` |
| Office service and repository | `syncService.ts`, `syncRepository.ts` |
| Role, clock, capture on start-up | `syncRole.ts`, `syncClock.ts`, `initSyncCapture.ts`, `syncStartup.ts` |
| Applier, ownership, apply order | `syncApplier.ts`, `fieldOwnership.ts`, `applyOrder.ts`, `rhPostApply.ts` |
| Conflict review | `syncConflictResolve.ts`, `syncHistory.ts`; screen `client/src/modules/sync/SyncConflictReviewPage.tsx` |
| Dashboard pieces | `syncHealth.ts`, `syncPrune.ts`, `syncSettings.ts`, `syncConnection.ts`, `syncFleet.ts` |
| Provisioning and setup | `provisioning.ts`, `shipSetupRoutes.ts`, `shipBootstrap.ts`, `scripts/import-ship-bundle.ts`, `ShipSetupPage.tsx`, `ConnectToOfficeCard.tsx`, `SyncProvisioningPage.tsx` |
| Operations | `syncDiag.ts`, `syncDrift.ts`, `syncHealthScheduler.ts`, `syncShutdown.ts`, `syncStop.ts` |
| UI | `client/src/components/SyncNowButton.tsx`, `client/src/modules/sync/*` |
| Multi-company proof | `scripts/verify-sync-multitenancy.ts` |
| Migrations | `0302` to `0319` (sync tables, checkpoints, ships, aliases, failed rows, Sync menu, office address, key re-issue, daily-record key, crew one way, conflict review, drift, apply-order fix, trigger drop); the 30 renamed ones are listed in the Phase Plan |
| Tests | `tests/unit/sync-capture-guard`, `-capture-registration`, `-capture-repositories`, `-field-log-sink`, `-tenant-key`, `rest-hours-sync-capture` (`npm run test:isolated`) |

| API | Who | Purpose |
|---|---|---|
| `POST /api/sync/initiate`, `/push`, `/pull`, `/complete`; `GET /api/sync/ping` | ship to Office, machine auth | the sync protocol and the connection test |
| `GET /api/v2/sync/status`, `/health`, `/table-stats`, `/settings` | person (Sync view); ships allowed (settings: ship only) | state, clock, health, counts, settings |
| `POST /api/v2/sync/trigger` | person (Sync edit); ship only | Sync now |
| `PUT /api/v2/sync/settings` | person (Sync edit); ship only | timer, Office address, chunk size, wait time, retention |
| `GET /api/v2/sync/batches`, `/conflicts`, `/conflicts/summary`, `/conflicts/:id`, `/pending-logs`, `/failed-rows` | person (Sync view) | history and problems |
| `POST /api/v2/sync/conflicts/:id/resolve`, `/conflicts/dismiss`, `/conflicts/:id/reopen` | person (Sync edit); ships allowed | settle conflicts |
| `POST /api/v2/sync/prune`, `/test-connection` | person (Sync edit); ship allowed | clean-up, connection test |
| `GET /api/v2/sync/diag-logs`, `/diag-log`, `/drift`; `POST /drift/scan` | person (Sync view or edit); ships allowed | sync log and drift check |
| `GET /api/v2/sync/fleet-overview` | Office only | ships with status |
| `GET /api/v2/sync/provision/vessels`, `/provision/preview`; `POST /provision/bundle` | Office only | provisioning |
| `GET/POST /api/v2/sync/ships`, `/:id/rotate-key`, `/deactivate`, `/activate`; `GET/PUT /shore-url` | Office only | ship registry and Office address |
| `POST /api/v2/sync/provision/import` | person (Sync edit); ship only | import on a set-up ship |
| `GET /api/ship-setup/state`, `POST /api/ship-setup/import` | no login; blank ship only | first-time setup |
