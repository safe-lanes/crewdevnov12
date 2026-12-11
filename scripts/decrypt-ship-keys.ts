// One-off: turns ship API keys that were stored ENCRYPTED ("enc:v1:...", the G23 change of 7 Dec 2026)
// back into clear text, as in the Technical project. After the review of 10 Dec 2026 the office keeps the
// key in clear text and needs no SYNC_KEY_ENCRYPTION_SECRET any more; this script is only for databases that
// already hold encrypted values (any office database that ran commit 909fc6b49 or later).
//
// What it touches (nothing else):
//   sync_ships.api_key             company / single-company database
//   tenant_instances.sync_api_key  master database (only if the table exists)
//
// Safe by design:
//   * dry run by default; --apply writes; one transaction per database;
//   * a sync_ships key is written only if sha256(decrypted) equals that ship's api_key_hash, so a wrong
//     secret can never put a wrong key in place;
//   * a value that cannot be decrypted is listed and left alone. Then the key of that ship must be replaced
//     (Ships tab, new key) and the ship re-provisioned; this cuts that ship off until it is.
//
// Secret: SYNC_KEY_ENCRYPTION_SECRET, or --dev for the built-in development secret (a dev machine that never
// set the variable). The secret is never printed.
//
//   npx tsx --env-file=.env scripts/decrypt-ship-keys.ts --dev                     (DATABASE_URL, dry run)
//   npx tsx --env-file=.env scripts/decrypt-ship-keys.ts --dev --apply
//   SYNC_KEY_ENCRYPTION_SECRET=... npx tsx scripts/decrypt-ship-keys.ts --apply postgres://.../company postgres://.../master
//
// Delete this script once every database has been converted.

import { createDecipheriv, createHash, scryptSync } from "node:crypto";
import pg from "pg";

const PREFIX = "enc:v1:";
const SALT = "sail-sync-ship-key-v1";
const DEV_ONLY_SECRET = "development-only-sync-key-secret";

export function decryptStoredKey(stored: string, secret: string): string {
  if (!stored.startsWith(PREFIX)) return stored;
  const parts = stored.slice(PREFIX.length).split(":");
  if (parts.length !== 3) throw new Error("not in the expected format");
  const [iv, tag, body] = parts.map((p) => Buffer.from(p, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", scryptSync(secret, SALT, 32), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

const sha256hex = (v: string) => createHash("sha256").update(v, "utf8").digest("hex");

export interface Outcome { converted: string[]; unreadable: string[]; }

export async function convertDatabase(client: pg.Client, secret: string, apply: boolean): Promise<Outcome> {
  const out: Outcome = { converted: [], unreadable: [] };

  const ships = await client.query(`SELECT to_regclass('public.sync_ships') AS t`);
  if (ships.rows[0]?.t) {
    const rows = await client.query(`SELECT instance_id, api_key, api_key_hash FROM sync_ships WHERE api_key LIKE $1`, [PREFIX + "%"]);
    for (const r of rows.rows) {
      const label = `sync_ships ${r.instance_id}`;
      try {
        const plain = decryptStoredKey(String(r.api_key), secret);
        if (sha256hex(plain) !== String(r.api_key_hash)) throw new Error("decrypted key does not match the stored hash");
        if (apply) await client.query(`UPDATE sync_ships SET api_key = $2 WHERE instance_id = $1 AND api_key = $3`, [r.instance_id, plain, r.api_key]);
        out.converted.push(label);
      } catch (e: any) {
        out.unreadable.push(`${label}: ${e?.message ?? e}`);
      }
    }
  }

  const master = await client.query(`SELECT to_regclass('public.tenant_instances') AS t`);
  if (master.rows[0]?.t) {
    const rows = await client.query(`SELECT instance_id, sync_api_key FROM tenant_instances WHERE sync_api_key LIKE $1`, [PREFIX + "%"]);
    for (const r of rows.rows) {
      const label = `tenant_instances ${r.instance_id}`;
      try {
        const plain = decryptStoredKey(String(r.sync_api_key), secret);
        if (apply) await client.query(`UPDATE tenant_instances SET sync_api_key = $2, updated_at = NOW() WHERE instance_id = $1 AND sync_api_key = $3`, [r.instance_id, plain, r.sync_api_key]);
        out.converted.push(label);
      } catch (e: any) {
        out.unreadable.push(`${label}: ${e?.message ?? e} (wrong secret?)`);
      }
    }
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const dev = args.includes("--dev");
  const urls = args.filter((a) => !a.startsWith("--"));
  if (urls.length === 0 && process.env.DATABASE_URL) urls.push(process.env.DATABASE_URL);
  if (urls.length === 0) { console.error("Give a database URL, or set DATABASE_URL."); process.exit(2); }
  const secret = (process.env.SYNC_KEY_ENCRYPTION_SECRET ?? "").trim() || (dev ? DEV_ONLY_SECRET : "");
  if (!secret) { console.error("Set SYNC_KEY_ENCRYPTION_SECRET (the value the office used), or pass --dev for a machine that never set it."); process.exit(2); }

  let failed = false;
  for (const url of urls) {
    const label = url.replace(/\/\/[^@]*@/, "//***@");
    const client = new pg.Client({ connectionString: url });
    try {
      await client.connect();
      await client.query("BEGIN");
      const r = await convertDatabase(client, secret, apply);
      await client.query(apply ? "COMMIT" : "ROLLBACK");
      if (r.converted.length === 0 && r.unreadable.length === 0) console.log(`${label}: no encrypted keys, nothing to do`);
      else console.log(`${label}: ${apply ? "converted" : "would convert"} ${r.converted.length}, could not read ${r.unreadable.length}`);
      for (const c of r.converted) console.log(`   ${apply ? "converted" : "would convert"}: ${c}`);
      for (const u of r.unreadable) { failed = true; console.log(`   NOT CHANGED: ${u}`); }
    } catch (err: any) {
      failed = true;
      try { await client.query("ROLLBACK"); } catch { /* ignore */ }
      console.error(`${label}: FAILED, nothing changed: ${err?.message ?? err}`);
    } finally {
      await client.end().catch(() => undefined);
    }
  }
  if (failed) console.log("\nA key that was NOT CHANGED stays encrypted and is no longer readable by the office. Replace that ship's key (Ships tab) and re-provision the ship.");
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && /decrypt-ship-keys/.test(process.argv[1])) void main();
