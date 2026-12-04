import { z } from "zod";
import { sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

// Cast a text column to DATE, returning NULL for invalid values rather
// than raising. pg_input_is_valid (PG 16+) catches calendar errors like
// 2024-02-30 that a regex shape-check alone cannot.
export function dateExpr(textCol: PgColumn | SQL): SQL {
  return sql`CASE WHEN ${textCol} ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' AND pg_input_is_valid(${textCol}, 'date') THEN ${textCol}::date ELSE NULL END`;
}

export const dateFilter = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(s + "T00:00:00Z");
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Invalid calendar date")
  .optional();

// A crew member counts as still on board until an actual sign-off date is
// recorded. Some flows (e.g. confirming a relief in Planning) write an empty
// string into sign_off_date, so treat '' the same as NULL.
export function noSignOffExpr(signOffCol: PgColumn | SQL): SQL {
  return sql`NULLIF(${signOffCol}, '') IS NULL`;
}

export function fullNameExpr(
  first: PgColumn | SQL,
  middle: PgColumn | SQL,
  family: PgColumn | SQL,
): SQL<string> {
  return sql<string>`TRIM(BOTH ' ' FROM CONCAT_WS(' ', NULLIF(${first}, ''), NULLIF(${middle}, ''), NULLIF(${family}, '')))`;
}

// Rank ID conversion, Stage 8: a report's rank filter matches the rank exactly as saved (as
// before) or the rank as shown now (its current Rank Master name, found through the record's
// code). `live` is the record's live rank expression from the module's shared rank columns.
// A position number such as AB_2 is kept on both sides, so positions stay distinct.
export function rankFilterExpr(saved: PgColumn | SQL, live: SQL, value: string): SQL {
  return sql`(${saved} = ${value} OR ${live} = rank_live_text(${value}::text, resolve_rank_code(${value}::text)))`;
}
