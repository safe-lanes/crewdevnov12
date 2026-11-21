// @vitest-environment node
// Disposable schema in the identity-verified test database only.
// npx vitest run tests/integration/training-attachment-reference.test.ts --reporter=dot
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq, getTableColumns, getTableName } from "drizzle-orm";
import * as schema from "../../shared/v2/crew-pool/schema";
import { ensureTrainingAttachmentReference } from "../../server/v2/crew-pool/services/trainingAttachmentReference";

vi.mock("../../server/v2/db", () => ({ getDb: () => { throw new Error("Application DB must not be accessed"); } }));

const tables = [schema.crewMembersV2, schema.crewDocuments, schema.crewVisas, schema.crewEducation,
  schema.crewLicenses, schema.crewTrainingCourses, schema.crewSeaService, schema.crewPreJoiningMedicals,
  schema.crewDoctorVisits, schema.crewBriefings, schema.crewDebriefings];

describe("training reference allocation on disposable PostgreSQL", () => {
  const schemaName = `training_reference_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle>;

  beforeAll(async () => {
    if (process.env.TEST_DATABASE_VERIFIED !== "true" || !process.env.TEST_DATABASE_URL)
      throw new Error("Registered test database verification is required.");
    admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    await admin.query(`CREATE SCHEMA "${schemaName}"`);
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schemaName}`, max: 8 });
    db = drizzle(pool);
    // Preserve the original column fixture, in this empty private schema.
    // No public fallback or development connection is permitted.
    for (const table of tables) {
      const columns = Object.values(getTableColumns(table)).map(column =>
        `"${column.name}" ${column.getSQLType()}${column.name === "is_deleted" ? " DEFAULT false" : ""}`,
      );
      await pool.query(`CREATE TABLE "${getTableName(table)}" (${columns.join(", ")})`);
    }
  }, 60000);

  afterAll(async () => {
    await pool?.end();
    if (admin) {
      try { await admin.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`); }
      finally { await admin.end(); }
    }
  }, 60000);

  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const table of tables) await pool.query(`TRUNCATE TABLE "${getTableName(table)}"`);
    await db.insert(schema.crewMembersV2).values({ crewUuid: "crew-1", empNo: "K 1027" });
  });
  afterEach(() => vi.restoreAllMocks());

  const seed = async (trainUuid: string, extra: Partial<typeof schema.crewTrainingCourses.$inferInsert> = {}) => {
    const [row] = await db.insert(schema.crewTrainingCourses).values({
      trainUuid, crewUuid: "crew-1", trainingCourse: "Advanced Fire Fighting", abbr: "AFF",
      attachmentRef: null, certificateNo: "CERT-123", ...extra,
    }).returning();
    return row;
  };

  it("executes allocation SQL, preserves training fields and remains idempotent", async () => {
    const row = await seed("first");
    const first = await ensureTrainingAttachmentReference(row, db);
    const repeat = await ensureTrainingAttachmentReference(row, db);
    expect(first.attachmentRef).toBe("K 1027-T_AFF");
    expect(repeat.attachmentRef).toBe(first.attachmentRef);
    const [stored] = await db.select().from(schema.crewTrainingCourses);
    expect(stored).toMatchObject({ certificateNo: "CERT-123", trainingCourse: "Advanced Fire Fighting", attachmentRef: "K 1027-T_AFF" });
  });

  it("reserves a conflicting reference for only one simultaneous training save", async () => {
    const rows = await Promise.all([seed("a"), seed("b")]);
    const result = await Promise.all(rows.map(row => ensureTrainingAttachmentReference(row, db)));
    expect(result.filter(row => row.attachmentRef === "K 1027-T_AFF")).toHaveLength(1);
    expect(result.filter(row => row.attachmentRef === null)).toHaveLength(1);
    expect(await db.select().from(schema.crewTrainingCourses)).toHaveLength(2);
  });

  it("concurrent retries on one record return the same stored reference", async () => {
    const row = await seed("a");
    const results = await Promise.all(Array.from({ length: 6 }, () => ensureTrainingAttachmentReference(row, db)));
    expect(results.every(result => result.attachmentRef === "K 1027-T_AFF")).toBe(true);
  });

  it("recognizes case/whitespace conflicts in a different attachment section", async () => {
    await db.insert(schema.crewVisas).values({ visaUuid: "visa", crewUuid: "crew-1", attachmentRef: "\t k 1027-t_aff\n" });
    expect((await ensureTrainingAttachmentReference(await seed("a"), db)).attachmentRef).toBeNull();
  });

  it("uses persisted fields after partial edits and preserves non-null references", async () => {
    const stale = await seed("a");
    await db.update(schema.crewTrainingCourses).set({ abbr: " ", trainingCourse: "Chemical Tanker" })
      .where(eq(schema.crewTrainingCourses.trainUuid, "a"));
    expect((await ensureTrainingAttachmentReference(stale, db)).attachmentRef).toBe("K 1027-T_Chemical Tanker");
    await db.update(schema.crewTrainingCourses).set({ attachmentRef: "", abbr: "CHANGED" })
      .where(eq(schema.crewTrainingCourses.trainUuid, "a"));
    expect((await ensureTrainingAttachmentReference(stale, db)).attachmentRef).toBe("");
  });

  it("times out reference lock contention without losing saved training data", async () => {
    const row = await seed("a");
    const blocker = await pool.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT pg_advisory_xact_lock(29102026, hashtext($1))", ["crew-1"]);
      const result = await ensureTrainingAttachmentReference(row, db);
      expect(result).toEqual(row);
      expect(console.warn).toHaveBeenCalled();
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
    }
    expect(await db.select().from(schema.crewTrainingCourses)).toHaveLength(1);
    expect((await ensureTrainingAttachmentReference(row, db)).attachmentRef).toBe("K 1027-T_AFF");
  });

  it("applies the existing backfill twice without altering non-null references", async () => {
    await seed("a", { trainingCourse: "Chemical Tanker" });
    await seed("b", { attachmentRef: "EXISTING" });
    await seed("c", { attachmentRef: "" });
    await seed("d", { trainingCourse: null });
    const migration = await readFile(new URL("../../migrations/0202_backfill_training_attachment_ref.sql", import.meta.url), "utf8");
    await pool.query(migration);
    const first = await pool.query("SELECT train_uuid, attachment_ref FROM crew_training_courses ORDER BY train_uuid");
    await pool.query(migration);
    const second = await pool.query("SELECT train_uuid, attachment_ref FROM crew_training_courses ORDER BY train_uuid");
    expect(second.rows).toEqual(first.rows);
    expect(second.rows.map(row => row.attachment_ref)).toEqual(["crew-1-T_Chemical Tanker", "EXISTING", "", null]);
  });
});
