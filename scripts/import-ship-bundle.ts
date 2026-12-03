// Loads a ship provisioning file into THIS ship's database, from the command line.
//
// Why a script: a new ship has no users or roles until the file is imported, so
// nobody can log in to the screen to import it. Whoever can run this on the ship
// computer already holds the database password, so no extra login is needed.
// Later imports can be done from Sync > "Connect to the office" by a Vessel Admin.
//
//   npx tsx --env-file=.env scripts/import-ship-bundle.ts <file.json.gz> [--replace]
//
// Needs: DATABASE_URL (the ship's database) and SYNC_INSTANCE_ID (or the database
// setting) equal to the ship id in the file, and TZ=UTC for the app afterwards.
// The API key in the file is never printed.

import { readFileSync } from "node:fs";
import { getBaseDb } from "../server/v2/db";
import { importBundleFile } from "../server/v2/sync/provisioning";
import { SyncRequestError } from "../server/v2/sync/syncService";

async function main() {
  const args = process.argv.slice(2);
  const replace = args.includes("--replace");
  const path = args.find((a) => !a.startsWith("--"));
  if (!path) {
    console.error("Usage: npx tsx --env-file=.env scripts/import-ship-bundle.ts <file.json.gz> [--replace]");
    process.exit(2);
  }
  let file: Buffer;
  try {
    file = readFileSync(path);
  } catch (err: any) {
    console.error(`Cannot read ${path}: ${err?.message ?? err}`);
    process.exit(2);
  }
  try {
    const r = await importBundleFile(getBaseDb() as any, file, { replaceExisting: replace });
    console.log(`Imported for ${r.instanceId} (vessel ${r.vesselUuid}): ${r.totalRows} rows in ${r.tables.filter((t) => t.rowCount > 0).length} lists.`);
    console.log("The ship is set up. Start it with TZ=UTC and use Sync Now.");
    process.exit(0);
  } catch (err: any) {
    if (err instanceof SyncRequestError) console.error(`Not imported: ${err.message}`);
    else console.error(`Import failed, nothing was saved: ${err?.message ?? err}`);
    process.exit(1);
  }
}

main();
