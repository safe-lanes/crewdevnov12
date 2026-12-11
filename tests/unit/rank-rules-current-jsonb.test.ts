import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// oil_major_rules.rules is jsonb (migration 0023) but rank_rules_current() was only ever defined for text
// (migration 0288), so GET /oil-major-rules and Check Compliance answered 500 ("function
// rank_rules_current(jsonb) does not exist"). Migration 0322 adds the jsonb form. This pins both down.

const repo = join(__dirname, "..", "..");
const migrations = readdirSync(join(repo, "migrations")).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const read = (f: string) => readFileSync(join(repo, "migrations", f), "utf8");

describe("rank_rules_current exists for the column type the table really has", () => {
  const columnType = /rules\s+(JSONB|JSON|TEXT)\b/i.exec(read("0023_add_oil_major_rules_table.sql"))?.[1]?.toLowerCase();

  it("the table creates rules as jsonb", () => {
    expect(columnType).toBe("jsonb");
  });

  // Overloads of rank_rules_current defined by the migrations, by argument type.
  const defined = new Set<string>();
  for (const f of migrations) {
    for (const m of read(f).matchAll(/CREATE OR REPLACE FUNCTION\s+(?:public\.)?rank_rules_current\(\s*\w+\s+(\w+)\s*\)/gi)) {
      defined.add(m[1].toLowerCase());
    }
  }

  it("a function for the column's own type is defined by a migration", () => {
    expect([...defined]).toContain(columnType);
  });

  it("the text form is kept for a database whose column is text", () => {
    expect([...defined]).toContain("text");
  });

  it("the jsonb form returns jsonb, as the text form returns its own type", () => {
    const sql = read("0322_oil_major_rules_jsonb_rank_rules_current.sql");
    expect(sql).toMatch(/rank_rules_current\(rules jsonb\) RETURNS jsonb/);
    expect(sql).toContain("NOT EXISTS (SELECT 1 FROM adm_rank_rename_history_v2) THEN RETURN rules");
    expect(sql).toContain("rank_json_pairs_current(rules::json)");
  });
});
