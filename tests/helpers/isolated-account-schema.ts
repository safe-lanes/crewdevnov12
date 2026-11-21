import { Pool } from "pg";
import { randomUUID } from "node:crypto";

/** Disposable schema, never a new/unregistered cluster or a public fallback. */
export async function isolatedAccountSchema(prefix: string) {
  if (process.env.TEST_DATABASE_VERIFIED !== "true" || !process.env.TEST_DATABASE_URL)
    throw new Error("Registered test database verification is required.");
  if (!/^[a-z_]+$/.test(prefix)) throw new Error("Invalid test schema prefix");
  const schema = `${prefix}_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
  return { pool, async dispose() {
    await pool.end();
    try { await admin.query(`DROP SCHEMA "${schema}" CASCADE`); }
    finally { await admin.end(); }
  } };
}
