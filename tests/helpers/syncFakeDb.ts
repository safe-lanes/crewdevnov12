import { PgDialect } from "drizzle-orm/pg-core";

// A small scripted stand-in for the database behind the sync modules (applier, gather,
// checkpoints, auth, provisioning). It answers by the TEXT of the statement, records every
// statement with its parameters, and turns a nested transaction() into a savepoint stand-in.
//
// It is not a database: a test says "when a statement contains X, answer Y" and then looks at
// what was sent. Behaviour that only Postgres can show (GREATEST, ON CONFLICT, jsonb) is proven
// by the scratch-database scripts (npm run verify:sync:office), not here.

const dialect = new PgDialect();

export interface Call {
  text: string;
  params: unknown[];
}

type Matcher = string | RegExp;
type ReplyValue = any[] | { rows: any[] } | undefined;
type Reply = ReplyValue | ((call: Call) => ReplyValue | Promise<ReplyValue>);

interface Rule {
  match: Matcher;
  reply: Reply;
  once: boolean;
  used: boolean;
}

const hits = (m: Matcher, text: string) => (typeof m === "string" ? text.includes(m) : m.test(text));

// A Postgres error as the pg driver raises it (code and detail), for 23505 and friends.
export function pgError(code: string, detail = "", message = `pg error ${code}`): Error {
  return Object.assign(new Error(message), { code, detail });
}

export class FakeDb {
  calls: Call[] = [];
  savepoints = 0;
  rollbacks = 0;
  private rules: Rule[] = [];

  // First rule (in the order added) whose matcher is in the statement answers. A reply may be a
  // function, and may throw. `once` rules are used up by their first hit.
  on(match: Matcher, reply: Reply, opts: { once?: boolean } = {}): this {
    this.rules.push({ match, reply, once: !!opts.once, used: false });
    return this;
  }

  // Same, but ahead of every rule added so far (to override a shared setup for one test).
  onFirst(match: Matcher, reply: Reply, opts: { once?: boolean } = {}): this {
    this.rules.unshift({ match, reply, once: !!opts.once, used: false });
    return this;
  }

  // The next statement containing `match` fails with `error`, then the rule is gone.
  failOnce(match: Matcher, error: Error): this {
    return this.on(match, () => { throw error; }, { once: true });
  }

  async execute(q: any): Promise<{ rows: any[] }> {
    const { sql: text, params } = dialect.sqlToQuery(q);
    const call: Call = { text, params };
    this.calls.push(call);
    for (const rule of this.rules) {
      if (rule.used || !hits(rule.match, text)) continue;
      if (rule.once) rule.used = true;
      const out = typeof rule.reply === "function" ? await rule.reply(call) : rule.reply;
      if (Array.isArray(out)) return { rows: out };
      return out ?? { rows: [] };
    }
    return { rows: [] };
  }

  // Nested transaction = savepoint. A throw is a rollback and is rethrown, like the real thing.
  async transaction<T>(fn: (t: FakeDb) => Promise<T>): Promise<T> {
    this.savepoints++;
    try {
      return await fn(this);
    } catch (err) {
      this.rollbacks++;
      throw err;
    }
  }

  // Statements that contain `match`.
  where(match: Matcher): Call[] {
    return this.calls.filter((c) => hits(match, c.text));
  }

  count(match: Matcher): number {
    return this.where(match).length;
  }

  clear(): void {
    this.calls = [];
    this.savepoints = 0;
    this.rollbacks = 0;
  }
}

// ---- schema answers shared by the applier and gather tests ----------------------------

export interface FakeTable {
  // One sync_table_config row (snake_case, as the table has it).
  config: Record<string, unknown>;
  columns: string[];
}

// Answers the two reads getTableSyncConfig() and tableColumns() make:
//   FROM sync_table_config            -> every configured table
//   information_schema.columns (name) -> that table's columns (none = the table does not exist)
export function withSchema(db: FakeDb, tables: Record<string, FakeTable>): FakeDb {
  db.on("FROM sync_table_config", () =>
    Object.entries(tables).map(([table_name, t]) => ({
      table_name, skip_columns: [], row_filter: null, parent_table: null, parent_fk_column: null,
      parent_identity_column: null, apply_order: 100, keep_id: false, vessel_column: null, ...t.config,
    })),
  );
  db.on("information_schema.columns", (c) => {
    const t = tables[String(c.params[0])];
    return t ? t.columns.map((column_name) => ({ column_name })) : [];
  });
  return db;
}
