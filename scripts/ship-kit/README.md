# SAIL Crewing: vessel kit

Sets up the Crewing server on a vessel PC (Windows) so it can load its starter data from the Office and sync.

## Before you start
- Node.js 22 (LTS) and PostgreSQL 17 installed on the vessel PC. Remember the `postgres` password.
- Internet **once**, during setup, to download the packages. After that the vessel works offline.
- From the Office administrator: the **ship id** (for example `SHIP-GASMIA`) and the **starter file** (`SHIP-<NAME>-provisioning.json.gz`), both from Sync, Provisioning on the Office.
- From the SAIL team: the **JWT secret** (the same one the parent app signs logins with).

## Steps
1. Unzip this kit to a folder such as `C:\sail\crewing-ship`.
2. Double-click **setup.bat** and answer the questions. It makes the database (set to UTC), writes `.env` and installs the packages.
3. Double-click **start.bat**. Wait for `serving on port` and `[Sync] Clock OK` (the first start builds the database, about a minute).
4. Open `http://localhost:<port>/crewing/ship-setup` (no login needed), choose the starter file and click **Import**. Wait for "The ship is set up". Delete the file afterwards (it holds the ship's key).
5. Open `http://localhost:<port>/crewing/` and sign in through the SAIL login. Until the starter file is imported, a SAIL user whose role is **Sail Admin** or **Vessel Admin** is let in as Vessel Admin (the role comes from the signed login token). After the import, only the users in the starter file can sign in.
6. Go to **Sync, Dashboard**, click **Test connection**, then **Sync now**.
7. To keep it running and start it with Windows, close start.bat and run **install-service.bat** once.

## Good to know
- The page is at `/crewing/`. The login address was built into the page when this kit was made (see `KIT-VERSION.txt`); one kit holds one address.
- Sync refuses to run unless the database and the app are on UTC. `setup.bat` sets the database, `start.bat` and the service set the app.
- If you change `.env` by hand, keep every value in double quotes, and never add `AUTH_BYPASS` or `SYNC_SHORE_URL`.
- To update the vessel: stop the server, replace `dist`, `migrations`, `package.json` and `package-lock.json` from the new kit (keep `.env`), run `setup.bat` and answer `n` to recreate `.env`, then start it again. New migrations run on start.
- On Windows, PM2 stops the server by force, so a sync that is running at that moment is cut. Nothing is lost (it is sent next time), but stop it when the Dashboard shows no sync in progress. This was not tested.
- Sync log files are in `.private\sync-logs`; PM2 logs in `logs\`.

## Files
`setup.bat` / `setup.mjs` first-time setup and checks, `start.bat` run in a window, `install-service.bat` + `ecosystem.config.cjs` PM2 service, `.env.template` what `.env` holds, `dist\` the app, `migrations\` the database changes, `server\assets\fonts` fonts for PDFs.
